/**
 * @file backend/src/controllers/expenseController.js
 * @description Express request controller for Expense Controller.
 * @exports list, create, update, remove, uploadProof, proofUrl, +14 more
 */

import { q } from "../db/index.js";
import { assertEditorCanModifyRecord } from "../middleware/auth.js";
import {
  findExpense,
  listExpenses,
  saveExpense,
  deleteExpense,
  restoreExpense,
} from "../services/expenseService.js";
import { uploadExpenseProof } from "../services/proofService.js";
import {
  getObjectBuffer,
  headObjectMeta,
  isStorageConfigured,
  signedObjectUrl,
} from "../services/storageService.js";
import {
  deduplicatePdfProofs,
  deleteUnlinkedS3Pdfs,
  findDuplicatePdfProofs,
  findUnlinkedS3Pdfs,
  listExpensesByDateForProofMapping,
  listMissingProofExpenses,
  remapUnlinkedS3Pdfs,
} from "../services/proofDedupeService.js";
import {
  acceptAllExpenseAnomalies,
  acceptExpenseAnomaly,
  checkExpenseAnomalies,
  scanPastExpenseAnomalies,
} from "../services/expenseAnomalyService.js";
import { isOneWeekOldOrOlder, todayIso } from "../utils/dates.js";

const ONE_WEEK_EXPENSE_LOCK_ERROR = "Expenses that are 1 week old or older cannot be edited.";

function paging(req) {
  return {
    page: Math.max(1, Number(req.query.page) || 1),
    pageSize:
      [5, 10, 20, 50, 100].includes(Number(req.query.pageSize)) ||
      Number(req.query.pageSize) >= 1000
        ? Math.min(100000, Number(req.query.pageSize))
        : 10,
    search: String(req.query.search || ""),
    sortColumn: String(req.query.sortColumn || "expense_date"),
    sortDirection: req.query.sortDirection === "asc" ? "asc" : "desc",
  };
}

function today() {
  return todayIso();
}

export async function list(req, res) {
  const date = req.query.date || today();
  const locationId = req.query.locationId ? String(req.query.locationId).trim() : null;
  const categoryId = req.query.categoryId ? String(req.query.categoryId).trim() : null;
  res.json(await listExpenses({ date, locationId, categoryId, ...paging(req) }));
}

export async function create(req, res) {
  res.status(201).json(await saveExpense(req.body || {}, req.user.id));
}
export async function update(req, res) {
  try {
    await assertEditorCanModifyRecord(q, {
      table: "public.expenses",
      id: req.params.id,
      user: req.user,
    });
  } catch (err) {
    return res.status(err.status || 403).json({ error: err.message });
  }
  const existing = await findExpense(req.params.id);
  if (!existing) return res.status(404).json({ error: "Expense not found" });
  if (isOneWeekOldOrOlder(existing.expense_date)) {
    return res.status(403).json({ error: ONE_WEEK_EXPENSE_LOCK_ERROR });
  }
  const result = await saveExpense(req.body || {}, req.user.id, req.params.id);
  if (!result) return res.status(404).json({ error: "Expense not found" });
  res.json(result);
}
export async function remove(req, res) {
  try {
    await assertEditorCanModifyRecord(q, {
      table: "public.expenses",
      id: req.params.id,
      user: req.user,
    });
  } catch (err) {
    return res.status(err.status || 403).json({ error: err.message });
  }
  const existing = await findExpense(req.params.id);
  if (!existing) return res.status(404).json({ error: "Expense not found" });
  if (isOneWeekOldOrOlder(existing.expense_date)) {
    return res.status(403).json({ error: ONE_WEEK_EXPENSE_LOCK_ERROR });
  }
  await deleteExpense(req.params.id, req.user?.id ?? null);
  res.json({ ok: true, id: req.params.id });
}

export async function restore(req, res) {
  try {
    await assertEditorCanModifyRecord(q, {
      table: "public.expenses",
      id: req.params.id,
      user: req.user,
    });
  } catch (err) {
    return res.status(err.status || 403).json({ error: err.message });
  }
  const restoredId = await restoreExpense(req.params.id, req.user?.id ?? null);
  if (!restoredId) {
    return res.status(404).json({ error: "Deleted expense not found" });
  }
  res.json({ ok: true, restored: true, id: restoredId });
}

export async function uploadProof(req, res) {
  try {
    await assertEditorCanModifyRecord(q, {
      table: "public.expenses",
      id: req.params.id,
      user: req.user,
    });
  } catch (err) {
    return res.status(err.status || 403).json({ error: err.message });
  }
  if (!req.file) return res.status(400).json({ error: "A proof file is required" });
  const expense = await findExpense(req.params.id);
  if (!expense) return res.status(404).json({ error: "Expense not found" });
  if (isOneWeekOldOrOlder(expense.expense_date)) {
    return res.status(403).json({ error: ONE_WEEK_EXPENSE_LOCK_ERROR });
  }
  const key = await uploadExpenseProof(req.params.id, req.file);
  res.json({ ok: true, proofKey: key });
}

export async function proofUrl(req, res) {
  const expense = await findExpense(req.params.id);
  if (!expense?.proof_key) return res.status(404).json({ error: "Proof not found" });
  const url = await signedObjectUrl(expense.proof_key);
  if (!url) return res.status(503).json({ error: "Storage is not configured" });
  res.json({ url });
}

export async function proofFile(req, res) {
  const expense = await findExpense(req.params.id);
  if (!expense?.proof_key) return res.status(404).json({ error: "Proof not found" });
  const [buffer, meta] = await Promise.all([
    getObjectBuffer(expense.proof_key),
    headObjectMeta(expense.proof_key),
  ]);
  const contentType = meta?.contentType || "application/pdf";
  res.setHeader("Content-Type", contentType);
  res.setHeader("Content-Disposition", `inline; filename="expense-proof-${expense.id}.pdf"`);
  res.setHeader("Cache-Control", "private, max-age=300");
  res.send(buffer);
}

export async function listDuplicatePdfProofs(req, res) {
  const result = await findDuplicatePdfProofs();
  res.json(result);
}

export async function removeDuplicatePdfProofs(req, res) {
  const hashes = Array.isArray(req.body?.hashes) ? req.body.hashes : null;
  const result = await deduplicatePdfProofs({ hashes });
  res.json(result);
}

export async function listUnlinkedPdfProofs(req, res) {
  const result = await findUnlinkedS3Pdfs();
  res.json(result);
}

export async function removeUnlinkedPdfProofs(req, res) {
  const keys = Array.isArray(req.body?.keys) ? req.body.keys : null;
  const result = await deleteUnlinkedS3Pdfs({ keys });
  res.json(result);
}

export async function remapUnlinkedPdfProofs(req, res) {
  const keys = Array.isArray(req.body?.keys) ? req.body.keys : null;
  const mappings = Array.isArray(req.body?.mappings) ? req.body.mappings : null;
  const result = await remapUnlinkedS3Pdfs({ keys, mappings });
  res.json(result);
}

export async function listMissingProofs(req, res) {
  const result = await listMissingProofExpenses();
  res.json(result);
}

export async function listProofExpensesByDate(req, res) {
  const result = await listExpensesByDateForProofMapping(req.query?.date);
  res.json(result);
}

export async function unlinkedPdfFile(req, res) {
  const key = String(req.query.key || "").trim();
  if (!key || !key.toLowerCase().endsWith(".pdf")) {
    return res.status(400).json({ error: "A valid PDF S3 key is required." });
  }
  if (!isStorageConfigured()) {
    return res.status(503).json({ error: "Storage is not configured" });
  }
  const buffer = await getObjectBuffer(key);
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", 'inline; filename="unlinked-proof.pdf"');
  res.setHeader("Cache-Control", "private, max-age=300");
  res.send(buffer);
}

export async function checkAnomalies(req, res) {
  const body = req.body || {};
  const result = await checkExpenseAnomalies({
    expenseDate: body.expenseDate,
    totalCost: body.totalCost,
    locationId: body.locationId,
    survivorIds: Array.isArray(body.survivorIds) ? body.survivorIds : [],
    excludeId: body.excludeId ?? null,
  });
  res.json(result);
}

export async function scanAnomalies(_req, res) {
  const result = await scanPastExpenseAnomalies();
  res.json(result);
}

export async function acceptAnomaly(req, res) {
  const { anomalyType, anomalyKey } = req.body || {};
  const result = await acceptExpenseAnomaly({
    anomalyType,
    anomalyKey,
    userId: req.user?.id ?? null,
  });
  res.json(result);
}

export async function rejectAnomaly(req, res) {
  const existing = await findExpense(req.params.id);
  if (!existing) return res.status(404).json({ error: "Expense not found" });
  await deleteExpense(req.params.id, req.user?.id ?? null);
  res.json({ ok: true, deletedId: existing.id });
}

export async function acceptAllAnomalies(req, res) {
  const items = Array.isArray(req.body?.items) ? req.body.items : [];
  const result = await acceptAllExpenseAnomalies({
    items,
    userId: req.user?.id ?? null,
  });
  res.json(result);
}
