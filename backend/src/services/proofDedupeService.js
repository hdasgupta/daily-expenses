/**
 * @file backend/src/services/proofDedupeService.js
 * @description Duplicate proof PDF detection & deduplication service.
 */

import { q } from "../db/index.js";
import { deleteObject, isStorageConfigured } from "./storageService.js";
import {
  computePdfContentSignature,
  fetchExpensePdfRows,
  mapInBatches,
  resolvePdfHashForKey,
} from "./proofDedupe/pdfSignature.js";
export { computePdfContentSignature } from "./proofDedupe/pdfSignature.js";
export {
  findUnlinkedS3Pdfs,
  listExpensesByDateForProofMapping,
  listMissingProofExpenses,
  remapUnlinkedS3Pdfs,
  deleteUnlinkedS3Pdfs,
} from "./proofDedupe/unlinkedProofs.js";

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
