import crypto from "node:crypto";
import { q } from "../db/index.js";
import {
  deleteObject,
  getObjectBuffer,
  headObjectMeta,
  isStorageConfigured,
} from "./storageService.js";

function isPdfMagic(buffer) {
  return Buffer.isBuffer(buffer) && buffer.length >= 5 && buffer.subarray(0, 5).toString("ascii") === "%PDF-";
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
       FROM public.expenses e
       LEFT JOIN public.categories c ON c.id = e.category_id
       LEFT JOIN public.items i ON i.id = e.item_id
      WHERE e.proof_key IS NOT NULL
        AND TRIM(e.proof_key) <> ''
      ORDER BY e.expense_date ASC, e.id ASC`,
  );
  return res.rows || [];
}

async function resolvePdfHashForKey(key) {
  const lower = String(key || "").toLowerCase();
  const looksLikePdfKey = lower.endsWith(".pdf") || lower.includes(".pdf?");
  if (!looksLikePdfKey) {
    const meta = await headObjectMeta(key);
    if (!meta || !String(meta.contentType || "").toLowerCase().includes("pdf")) {
      return null;
    }
  }
  try {
    const buf = await getObjectBuffer(key);
    if (!buf || !buf.length) return null;
    if (!looksLikePdfKey && !isPdfMagic(buf)) return null;
    const sha256 = crypto.createHash("sha256").update(buf).digest("hex");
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

    // Gather all expenses pointing to any key in this duplicate content group
    const groupExpenses = [];
    for (const k of entry.keys) {
      for (const r of rowsByKey.get(k) || []) {
        groupExpenses.push(r);
      }
    }
    groupExpenses.sort((a, b) => {
      const d = String(a.expense_date || "").localeCompare(String(b.expense_date || ""));
      return d !== 0 ? d : Number(a.id) - Number(b.id);
    });

    // Keep the key with the most references (tie-break by earliest expense)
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

  return {
    scannedKeys: distinctKeys.length,
    scannedPdfs: hashed.length,
    groups,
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

  const targetGroups = filterSet
    ? scan.groups.filter((g) => filterSet.has(g.sha256))
    : scan.groups;

  let remappedExpenses = 0;
  let deletedFiles = 0;
  let bytesFreed = 0;

  for (const group of targetGroups) {
    if (!group.keepKey || !group.duplicateKeys.length) continue;

    // Re-verify content hashes immediately before mutating DB or S3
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
      const stillUsed = await q(
        `SELECT 1 FROM public.expenses WHERE proof_key = $1 LIMIT 1`,
        [dupKey],
      );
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
