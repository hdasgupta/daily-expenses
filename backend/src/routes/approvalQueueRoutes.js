/**
 * @file backend/src/routes/approvalQueueRoutes.js
 * @description Express route definitions for Biometric-Protected Approval Queue & Audit Trail.
 */

import { Router } from "express";
import * as approvalQueueController from "../controllers/approvalQueueController.js";
import { auth, requireManagerOrAdmin } from "../middleware/auth.js";

export function createApprovalQueueRouter() {
  const router = Router();

  router.get("/approvals", auth, requireManagerOrAdmin, approvalQueueController.getApprovalQueue);
  router.post("/approvals", auth, approvalQueueController.createApprovalQueueItem);
  router.post("/approvals/:id/decide", auth, requireManagerOrAdmin, approvalQueueController.decideApprovalQueueItem);
  router.put("/approvals/threshold", auth, requireManagerOrAdmin, approvalQueueController.updateApprovalThreshold);
  router.get("/approvals/audit-log", auth, requireManagerOrAdmin, approvalQueueController.getApprovalAuditLog);
  router.get("/approvals/audit-log/verify", auth, requireManagerOrAdmin, approvalQueueController.verifyAuditLogIntegrity);

  return router;
}
