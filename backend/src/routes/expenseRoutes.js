/**
 * @file backend/src/routes/expenseRoutes.js
 * @description Express route definitions for Expense Routes.
 * @exports createExpenseRouter
 */

import { Router } from "express";
import * as expenseController from "../controllers/expenseController.js";
import * as bulkUploadController from "../controllers/bulkUploadController.js";
import { auth, permit, permitAny, requireAdmin } from "../middleware/auth.js";

export function createExpenseRouter(upload) {
  const router = Router();

  router.get("/expenses", auth, permit("add-expense"), expenseController.list);
  router.get(
    "/expenses/anomalies",
    auth,
    requireAdmin,
    permit("add-expense"),
    expenseController.scanAnomalies,
  );
  router.post(
    "/expenses/anomalies/accept",
    auth,
    requireAdmin,
    permit("add-expense"),
    expenseController.acceptAnomaly,
  );
  router.post(
    "/expenses/anomalies/accept-all",
    auth,
    requireAdmin,
    permit("add-expense"),
    expenseController.acceptAllAnomalies,
  );
  router.delete(
    "/expenses/anomalies/:id",
    auth,
    requireAdmin,
    permit("add-expense"),
    expenseController.rejectAnomaly,
  );
  router.post(
    "/expenses/check-anomalies",
    auth,
    permit("add-expense"),
    expenseController.checkAnomalies,
  );
  router.post("/expenses", auth, permit("add-expense"), expenseController.create);
  router.put("/expenses/:id", auth, permit("add-expense"), expenseController.update);
  router.delete("/expenses/:id", auth, permit("add-expense"), expenseController.remove);
  router.post("/expenses/:id/restore", auth, permit("add-expense"), expenseController.restore);
  router.post(
    "/expenses/:id/proof",
    auth,
    permit("add-expense"),
    upload.single("proof"),
    expenseController.uploadProof,
  );
  router.get(
    "/expenses/proofs/duplicate-pdfs",
    auth,
    requireAdmin,
    permit("add-expense"),
    expenseController.listDuplicatePdfProofs,
  );
  router.post(
    "/expenses/proofs/deduplicate-pdfs",
    auth,
    requireAdmin,
    permit("add-expense"),
    expenseController.removeDuplicatePdfProofs,
  );
  router.get(
    "/expenses/proofs/unlinked-pdfs",
    auth,
    requireAdmin,
    permit("add-expense"),
    expenseController.listUnlinkedPdfProofs,
  );
  router.post(
    "/expenses/proofs/delete-unlinked-pdfs",
    auth,
    requireAdmin,
    permit("add-expense"),
    expenseController.removeUnlinkedPdfProofs,
  );
  router.post(
    "/expenses/proofs/remap-unlinked-pdfs",
    auth,
    requireAdmin,
    permit("add-expense"),
    expenseController.remapUnlinkedPdfProofs,
  );
  router.get(
    "/expenses/proofs/missing-proof-expenses",
    auth,
    requireAdmin,
    permit("add-expense"),
    expenseController.listMissingProofs,
  );
  router.get(
    "/expenses/proofs/expenses-by-date",
    auth,
    requireAdmin,
    permit("add-expense"),
    expenseController.listProofExpensesByDate,
  );
  router.get(
    "/expenses/proofs/unlinked-pdf-file",
    auth,
    requireAdmin,
    permit("add-expense"),
    expenseController.unlinkedPdfFile,
  );
  router.get("/expenses/:id/proof-url", auth, permit("add-expense"), expenseController.proofUrl);
  router.get(
    "/expenses/:id/proof-file",
    auth,
    permitAny(["add-expense", "report", "dashboard", "marketing-list"]),
    expenseController.proofFile,
  );

  router.post(
    "/bulk-upload/expenses",
    auth,
    permit("bulk-upload-expenses"),
    upload.single("file"),
    bulkUploadController.expenses,
  );
  router.post(
    "/bulk-upload/categories-items",
    auth,
    permit("bulk-upload-categories-items"),
    upload.single("file"),
    bulkUploadController.categoriesItems,
  );

  return router;
}
