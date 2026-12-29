/**
 * @file backend/src/services/proofDedupeService.js
 * @description Backend business-logic service for Proof Dedupe Service.
 * @exports computePdfContentSignature, findDuplicatePdfProofs, deduplicatePdfProofs, findUnlinkedS3Pdfs, listExpensesByDateForProofMapping, listMissingProofExpenses, +2 more
 */

import crypto from "node:crypto";
import { q } from "../db/index.js";
import { runCpuInWorker } from "./cpuWorkerPool.js";
import {
  deleteObject,
  getObjectBuffer,
  headObjectMeta,
  isStorageConfigured,
  listAllObjects,
} from "./storageService.js";

function isPdfMagic(buffer) {
  return (
    Buffer.isBuffer(buffer) &&
    buffer.length >= 5 &&
    buffer.subarray(0, 5).toString("ascii") === "%PDF-"
  );
}

/**
 * Extracts deterministic SHA-256 signatures for all embedded `/Subtype /Image`
 * streams inside a PDF buffer so identical receipt images wrapped in different
 * PDF metadata/timestamps are still detected as duplicates.
 */
export function computePdfContentSignature(pdfBuffer) {
  const text = pdfBuffer.toString("latin1");
  const imageHashes = [];
  const streamToken = "stream";
  let searchPos = 0;

  while (searchPos < text.length) {
    const streamIdx = text.indexOf(streamToken, searchPos);
    if (streamIdx === -1) break;

    // Ensure "stream" is preceded by whitespace/dict end and followed by newline
    const prevChar = streamIdx > 0 ? text[streamIdx - 1] : " ";
    const afterStreamIdx = streamIdx + streamToken.length;
    const next1 = text[afterStreamIdx];
    const next2 = text[afterStreamIdx + 1];

    let dataStart = -1;
    if (next1 === "\r" && next2 === "\n") {
      dataStart = afterStreamIdx + 2;
    } else if (next1 === "\n" || next1 === "\r") {
      dataStart = afterStreamIdx + 1;
    }

    if (dataStart === -1 || !/[\s>\]]/.test(prevChar)) {
      searchPos = afterStreamIdx;
      continue;
    }

    const endStreamIdx = text.indexOf("endstream", dataStart);
    if (endStreamIdx === -1) break;

    // Inspect the preceding object dictionary (bounded lookback)
    const dictWindowStart = Math.max(0, streamIdx - 1200);
    const dictSlice = text.slice(dictWindowStart, streamIdx);
    const lastDictOpen = dictSlice.lastIndexOf("<<");
    const dictText = lastDictOpen !== -1 ? dictSlice.slice(lastDictOpen) : dictSlice;

    if (/\/Subtype\s*\/Image\b/.test(dictText)) {
      let dataEnd = endStreamIdx;
      if (dataEnd > dataStart && text[dataEnd - 1] === "\n") dataEnd -= 1;
      if (dataEnd > dataStart && text[dataEnd - 1] === "\r") dataEnd -= 1;

      if (dataEnd > dataStart) {
        const imgBytes = pdfBuffer.subarray(dataStart, dataEnd);
        const widthMatch = dictText.match(/\/Width\s+(\d+)/);
        const heightMatch = dictText.match(/\/Height\s+(\d+)/);
        const dims = `${widthMatch ? widthMatch[1] : ""}x${heightMatch ? heightMatch[1] : ""}`;
        const streamHash = crypto.createHash("sha256").update(imgBytes).digest("hex");
        imageHashes.push(`${dims}:${streamHash}`);
      }
    }

    searchPos = endStreamIdx + "endstream".length;
  }

  if (imageHashes.length > 0) {
    imageHashes.sort();
    const combined = crypto.createHash("sha256").update(imageHashes.join("|")).digest("hex");
    return `img:${combined}`;
  }

  const fullHash = crypto.createHash("sha256").update(pdfBuffer).digest("hex");
  return `pdf:${fullHash}`;
}

async function mapInBatches(items, batchSize, worker) {
  const results = [];
  for (let i = 0; i < items.length; i += batchSize) {
    const slice = items.slice(i, i + batchSize);
    const batchOut = await Promise.all(slice.map(worker));
    results.push(...batchOut);
  }
  return results;
}

async function fetchExpensePdfRows() {
  const res = await q(
    `SELECT e.id,
            e.expense_date::text AS expense_date,
            e.total_cost::float8 AS amount,
            e.proof_key,
            c.name AS category_name,
            COALESCE(i.name, e.other_item, '') AS item_name
       FROM (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e
       LEFT JOIN public.categories c ON c.id = e.category_id
       LEFT JOIN public.items i ON i.id = e.item_id
      WHERE e.proof_key IS NOT NULL
        AND TRIM(e.proof_key) <> ''
      ORDER BY e.expense_date DESC, e.id DESC`,
  );
  return res.rows || [];
}

async function resolvePdfHashForKey(key) {
  const lower = String(key || "").toLowerCase();
  const looksLikePdfKey = lower.endsWith(".pdf") || lower.includes(".pdf?");
  if (!looksLikePdfKey) {
    const meta = await headObjectMeta(key);
    if (
      !meta ||
      !String(meta.contentType || "")
        .toLowerCase()
        .includes("pdf")
    ) {
      return null;
    }
  }
  try {
    const buf = await getObjectBuffer(key);
    if (!buf || !buf.length) return null;
    if (!looksLikePdfKey && !isPdfMagic(buf)) return null;
    const sha256 =
      buf.length >= 16_384
        ? await runCpuInWorker("pdf-signature", { buffer: buf })
        : computePdfContentSignature(buf);
    return {
      key,
      sha256,
      sizeBytes: buf.length,
    };
  } catch (err) {
    console.warn("Skipped unreadable S3 proof key during PDF scan", {
      key,
      error: err?.message || String(err),
    });
    return null;
  }
}

export async function findDuplicatePdfProofs() {
  if (!isStorageConfigured()) {
    const err = new Error("S3-compatible storage is not configured.");
    err.statusCode = 400;
    throw err;
  }

  const rows = await fetchExpensePdfRows();
  const rowsByKey = new Map();
  for (const r of rows) {
    const key = String(r.proof_key || "").trim();
    if (!key) continue;
    if (!rowsByKey.has(key)) rowsByKey.set(key, []);
    rowsByKey.get(key).push(r);
  }

  const distinctKeys = Array.from(rowsByKey.keys());
  const hashed = (await mapInBatches(distinctKeys, 8, resolvePdfHashForKey)).filter(Boolean);

  const byHash = new Map();
  for (const h of hashed) {
    if (!byHash.has(h.sha256)) {
      byHash.set(h.sha256, {
        sha256: h.sha256,
        sizeBytes: h.sizeBytes,
        keys: [],
      });
    }
    byHash.get(h.sha256).keys.push(h.key);
  }

  const groups = [];
  let totalDuplicateFiles = 0;
  let totalAffectedExpenses = 0;
  let totalBytesSaved = 0;

  for (const entry of byHash.values()) {
    if (entry.keys.length < 2) continue;

    const groupExpenses = [];
    for (const k of entry.keys) {
      for (const r of rowsByKey.get(k) || []) {
        groupExpenses.push(r);
      }
    }
    groupExpenses.sort((a, b) => {
      const d = String(b.expense_date || "").localeCompare(String(a.expense_date || ""));
      return d !== 0 ? d : Number(b.id) - Number(a.id);
    });

    const countByKey = new Map(entry.keys.map((k) => [k, (rowsByKey.get(k) || []).length]));
    const firstKey = groupExpenses[0]?.proof_key || entry.keys[0];
    const keepKey = [...entry.keys].sort((a, b) => {
      const diff = (countByKey.get(b) || 0) - (countByKey.get(a) || 0);
      if (diff !== 0) return diff;
      if (a === firstKey) return -1;
      if (b === firstKey) return 1;
      return a.localeCompare(b);
    })[0];

    const duplicateKeys = entry.keys.filter((k) => k !== keepKey);
    const bytesSaved = entry.sizeBytes * duplicateKeys.length;

    totalDuplicateFiles += duplicateKeys.length;
    totalAffectedExpenses += groupExpenses.length;
    totalBytesSaved += bytesSaved;

    groups.push({
      sha256: entry.sha256,
      sizeBytes: entry.sizeBytes,
      keepKey,
      duplicateKeys,
      bytesSaved,
      expenses: groupExpenses.map((e) => ({
        id: Number(e.id),
        expenseDate: String(e.expense_date || "").slice(0, 10),
        amount: Number(e.amount || 0),
        categoryName: e.category_name || "",
        itemName: e.item_name || "",
        proofKey: e.proof_key,
        willKeep: e.proof_key === keepKey,
      })),
    });
  }
  groups.sort((a, b) => {
    const da = String(a.expenses?.[0]?.expenseDate || "");
    const db = String(b.expenses?.[0]?.expenseDate || "");
    const cmp = db.localeCompare(da);
    return cmp !== 0 ? cmp : Number(b.expenses?.[0]?.id || 0) - Number(a.expenses?.[0]?.id || 0);
  });

  const sharedProofs = [];
  for (const h of hashed) {
    const linkedRows = rowsByKey.get(h.key) || [];
    if (linkedRows.length < 2) continue;
    const sorted = [...linkedRows].sort((a, b) => {
      const d = String(b.expense_date || "").localeCompare(String(a.expense_date || ""));
      return d !== 0 ? d : Number(b.id) - Number(a.id);
    });
    sharedProofs.push({
      proofKey: h.key,
      sha256: h.sha256,
      sizeBytes: h.sizeBytes,
      expenseCount: sorted.length,
      expenses: sorted.map((e) => ({
        id: Number(e.id),
        expenseDate: String(e.expense_date || "").slice(0, 10),
        amount: Number(e.amount || 0),
        categoryName: e.category_name || "",
        itemName: e.item_name || "",
      })),
    });
  }
  sharedProofs.sort((a, b) => {
    const da = String(a.expenses?.[0]?.expenseDate || "");
    const db = String(b.expenses?.[0]?.expenseDate || "");
    const cmp = db.localeCompare(da);
    return cmp !== 0 ? cmp : b.expenseCount - a.expenseCount;
  });

  return {
    scannedKeys: distinctKeys.length,
    scannedPdfs: hashed.length,
    groups,
    sharedProofs,
    totalDuplicateFiles,
    totalAffectedExpenses,
    totalBytesSaved,
  };
}

export async function deduplicatePdfProofs({ hashes = null } = {}) {
  const scan = await findDuplicatePdfProofs();
  const filterSet =
    Array.isArray(hashes) && hashes.length
      ? new Set(hashes.map((h) => String(h || "").trim()).filter(Boolean))
      : null;

  const targetGroups = filterSet ? scan.groups.filter((g) => filterSet.has(g.sha256)) : scan.groups;

  let remappedExpenses = 0;
  let deletedFiles = 0;
  let bytesFreed = 0;

  for (const group of targetGroups) {
    if (!group.keepKey || !group.duplicateKeys.length) continue;

    const keepCheck = await resolvePdfHashForKey(group.keepKey);
    if (!keepCheck || keepCheck.sha256 !== group.sha256) continue;

    const verifiedDupKeys = [];
    for (const dupKey of group.duplicateKeys) {
      const dupCheck = await resolvePdfHashForKey(dupKey);
      if (dupCheck && dupCheck.sha256 === group.sha256) {
        verifiedDupKeys.push(dupKey);
      }
    }
    if (!verifiedDupKeys.length) continue;

    const upd = await q(
      `UPDATE public.expenses
          SET proof_key = $1,
              updated_at = now()
        WHERE proof_key = ANY($2::text[])`,
      [group.keepKey, verifiedDupKeys],
    );
    remappedExpenses += Number(upd.rowCount || 0);

    for (const dupKey of verifiedDupKeys) {
      const stillUsed = await q(`SELECT 1 FROM (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) expenses WHERE proof_key = $1 LIMIT 1`, [
        dupKey,
      ]);
      if (stillUsed.rowCount === 0) {
        await deleteObject(dupKey);
        deletedFiles += 1;
        bytesFreed += group.sizeBytes;
      }
    }
  }

  return {
    processedGroups: targetGroups.length,
    remappedExpenses,
    deletedFiles,
    bytesFreed,
  };
}

function parseExpenseIdFromProofKey(key) {
  const m = /^expense-proofs\/(\d+)\/[^/]+\.pdf$/i.exec(String(key || "").trim());
  return m ? Number(m[1]) : null;
}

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
