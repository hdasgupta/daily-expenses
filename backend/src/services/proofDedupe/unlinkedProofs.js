/**
 * @file backend/src/services/proofDedupe/unlinkedProofs.js
 * @description Discovery, remapping, and cleanup of unlinked S3 proof PDFs.
 */

import { q } from "../../db/index.js";
import { deleteObject, isStorageConfigured, listAllObjects } from "../storageService.js";
import { mapInBatches, parseExpenseIdFromProofKey } from "./pdfSignature.js";

export async function findUnlinkedS3Pdfs() {
  if (!isStorageConfigured()) {
    const err = new Error("S3-compatible storage is not configured.");
    err.statusCode = 400;
    throw err;
  }

  const [allObjects, linkedRes] = await Promise.all([
    listAllObjects(),
    q(
      `SELECT DISTINCT TRIM(proof_key) AS proof_key
         FROM (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) expenses
        WHERE proof_key IS NOT NULL
          AND TRIM(proof_key) <> ''`,
    ),
  ]);

  const linkedKeys = new Set(
    (linkedRes.rows || []).map((r) => String(r.proof_key || "").trim()).filter(Boolean),
  );
  const pdfObjects = allObjects.filter((obj) =>
    String(obj.key || "")
      .toLowerCase()
      .endsWith(".pdf"),
  );
  const rawUnlinked = pdfObjects
    .filter((obj) => !linkedKeys.has(String(obj.key || "").trim()))
    .sort((a, b) => {
      const ta = a.lastModified ? new Date(a.lastModified).getTime() : 0;
      const tb = b.lastModified ? new Date(b.lastModified).getTime() : 0;
      if (tb !== ta) return tb - ta;
      return String(b.key || "").localeCompare(String(a.key || ""));
    });

  const candidateIds = Array.from(
    new Set(
      rawUnlinked
        .map((obj) => parseExpenseIdFromProofKey(obj.key))
        .filter((id) => Number.isInteger(id) && id > 0),
    ),
  );

  const expenseById = new Map();
  if (candidateIds.length > 0) {
    const expRes = await q(
      `SELECT e.id,
              e.expense_date::text AS "expenseDate",
              e.total_cost::float8 AS amount,
              TRIM(COALESCE(e.proof_key, '')) AS "proofKey",
              COALESCE(i.name, e.other_item, c.name, 'Expense') AS "itemName"
         FROM (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e
         LEFT JOIN public.categories c ON c.id = e.category_id
         LEFT JOIN public.items i ON i.id = e.item_id
        WHERE e.id = ANY($1::bigint[])`,
      [candidateIds],
    );
    for (const row of expRes.rows || []) {
      expenseById.set(Number(row.id), row);
    }
  }

  // When multiple unlinked PDFs exist for the same missing-proof expense, pick the newest one to remap.
  const bestKeyForExpenseId = new Map();
  for (const obj of rawUnlinked) {
    const expId = parseExpenseIdFromProofKey(obj.key);
    if (!expId) continue;
    const exp = expenseById.get(expId);
    if (!exp || exp.proofKey) continue;
    const prev = bestKeyForExpenseId.get(expId);
    if (!prev || String(obj.lastModified || "") > String(prev.lastModified || "")) {
      bestKeyForExpenseId.set(expId, obj);
    }
  }

  let remappableCount = 0;
  const files = rawUnlinked.map((obj) => {
    const expId = parseExpenseIdFromProofKey(obj.key);
    const exp = expId ? expenseById.get(expId) : null;
    const best = expId ? bestKeyForExpenseId.get(expId) : null;
    const canRemap = Boolean(exp && !exp.proofKey && best && best.key === obj.key);
    let statusNote = "Orphaned (expense not found)";
    if (canRemap) {
      remappableCount += 1;
      statusNote = `Can remap to Expense #${exp.id}`;
    } else if (exp && exp.proofKey) {
      statusNote = `Expense #${exp.id} already has a proof`;
    } else if (exp && !exp.proofKey) {
      statusNote = `Older upload for Expense #${exp.id}`;
    }
    return {
      ...obj,
      parsedExpenseId: expId,
      canRemap,
      statusNote,
      remapExpense: exp
        ? {
            id: Number(exp.id),
            expenseDate: exp.expenseDate,
            amount: Number(exp.amount || 0),
            itemName: exp.itemName || "Expense",
          }
        : null,
    };
  });

  const totalBytesRecoverable = files.reduce((sum, f) => sum + Number(f.sizeBytes || 0), 0);

  return {
    scannedPdfs: pdfObjects.length,
    linkedPdfs: linkedKeys.size,
    totalUnlinkedFiles: files.length,
    remappableCount,
    totalBytesRecoverable,
    files,
  };
}

export async function listExpensesByDateForProofMapping(dateStr) {
  const cleanDate = String(dateStr || "")
    .trim()
    .slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
    const err = new Error("A valid YYYY-MM-DD date is required.");
    err.statusCode = 400;
    throw err;
  }
  const res = await q(
    `SELECT e.id,
            e.expense_date::text AS "expenseDate",
            e.total_cost::float8 AS amount,
            e.expense_type AS "expenseType",
            e.quantity::float8 AS quantity,
            COALESCE(u.name, '') AS "unitName",
            COALESCE(c.name, '') AS "categoryName",
            COALESCE(i.name, e.other_item, c.name, 'Expense') AS "itemName",
            COALESCE(ml.name, '') AS "locationName",
            COALESCE(e.comment, '') AS comment,
            TRIM(COALESCE(e.proof_key, '')) AS "proofKey"
       FROM (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e
       LEFT JOIN public.categories c ON c.id = e.category_id
       LEFT JOIN public.items i ON i.id = e.item_id
       LEFT JOIN public.units u ON u.id = e.unit_id
       LEFT JOIN public.marketing_locations ml ON ml.id = e.location_id
      WHERE e.expense_date = $1::date
      ORDER BY e.id ASC`,
    [cleanDate],
  );
  const expenses = (res.rows || []).map((row) => ({
    ...row,
    id: Number(row.id),
    amount: Number(row.amount || 0),
    hasProof: Boolean(row.proofKey),
  }));
  return { date: cleanDate, expenses };
}

export async function listMissingProofExpenses() {
  const [missingRes, mappedRes] = await Promise.all([
    q(
      `SELECT e.id,
              e.expense_date::text AS "expenseDate",
              e.total_cost::float8 AS amount,
              e.expense_type AS "expenseType",
              COALESCE(i.name, e.other_item, c.name, 'Expense') AS "itemName",
              COALESCE(c.name, '') AS "categoryName"
         FROM (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e
         LEFT JOIN public.categories c ON c.id = e.category_id
         LEFT JOIN public.items i ON i.id = e.item_id
        WHERE e.proof_key IS NULL OR TRIM(e.proof_key) = ''
        ORDER BY e.expense_date DESC, e.id DESC`,
    ),
    q(
      `SELECT e.id,
              e.expense_date::text AS "expenseDate",
              e.total_cost::float8 AS amount
         FROM (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e
        WHERE e.proof_key IS NOT NULL AND TRIM(e.proof_key) <> ''
        ORDER BY e.expense_date DESC, e.id DESC`,
    ),
  ]);
  return {
    expenses: missingRes.rows || [],
    mappedExpenses: mappedRes.rows || [],
  };
}

export async function remapUnlinkedS3Pdfs({ keys = null, mappings = null } = {}) {
  const scan = await findUnlinkedS3Pdfs();
  const unlinkedKeySet = new Set(scan.files.map((f) => f.key));

  let targets = [];
  if (Array.isArray(mappings) && mappings.length > 0) {
    const seenPairs = new Set();
    const seenExpenseIds = new Set();
    for (const m of mappings) {
      const key = String(m?.key || "").trim();
      const expenseId = Number(m?.expenseId);
      if (!key || !Number.isInteger(expenseId) || expenseId <= 0) continue;
      if (!unlinkedKeySet.has(key)) continue;
      const pairKey = `${key}::${expenseId}`;
      if (seenPairs.has(pairKey) || seenExpenseIds.has(expenseId)) continue;
      seenPairs.add(pairKey);
      seenExpenseIds.add(expenseId);
      targets.push({ key, expenseId });
    }
  } else {
    const keyFilter = Array.isArray(keys) ? new Set(keys.map((k) => String(k || "").trim())) : null;
    targets = scan.files
      .filter((f) => f.canRemap && f.remapExpense?.id && (!keyFilter || keyFilter.has(f.key)))
      .map((f) => ({ key: f.key, expenseId: f.remapExpense.id }));
  }

  let remappedCount = 0;
  const failedKeys = [];
  for (const item of targets) {
    try {
      const upd = await q(
        `UPDATE public.expenses
            SET proof_key = $1,
                updated_at = now()
          WHERE id = $2::bigint
            AND (proof_key IS NULL OR TRIM(proof_key) = '')`,
        [item.key, item.expenseId],
      );
      if (Number(upd.rowCount || 0) > 0) {
        remappedCount += 1;
      }
    } catch (err) {
      console.warn("Failed to remap unlinked S3 PDF", {
        key: item.key,
        expenseId: item.expenseId,
        error: err?.message || String(err),
      });
      failedKeys.push(item.key);
    }
  }

  return {
    remappedCount,
    failedKeys,
  };
}

export async function deleteUnlinkedS3Pdfs({ keys = null } = {}) {
  const scan = await findUnlinkedS3Pdfs();
  const keyFilter = Array.isArray(keys) ? new Set(keys.map((k) => String(k || "").trim())) : null;
  const targets = keyFilter ? scan.files.filter((f) => keyFilter.has(f.key)) : scan.files;

  let deletedFiles = 0;
  let bytesFreed = 0;
  const failedKeys = [];

  await mapInBatches(targets, 5, async (item) => {
    try {
      await deleteObject(item.key);
      deletedFiles += 1;
      bytesFreed += Number(item.sizeBytes || 0);
    } catch (err) {
      console.warn("Failed to delete unlinked S3 PDF", {
        key: item.key,
        error: err?.message || String(err),
      });
      failedKeys.push(item.key);
    }
  });

  return {
    deletedFiles,
    bytesFreed,
    failedKeys,
  };
}
