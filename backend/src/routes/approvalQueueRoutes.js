/**
 * @file backend/src/routes/approvalQueueRoutes.js
 * @description Express routes for the Biometric-Protected Approval Queue.
 */

import { Router } from "express";
import * as approvalQueueController from "../controllers/approvalQueueController.js";
import { auth, requireManagerOrAdmin } from "../middleware/auth.js";

export function createApprovalQueueRouter() {
  const router = Router();
  router.get("/approvals/queue", auth, requireManagerOrAdmin, approvalQueueController.listQueue);
  router.post("/approvals/queue", auth, approvalQueueController.enqueueItem);
  router.post("/approvals/decide", auth, requireManagerOrAdmin, approvalQueueController.decideItem);
  router.put("/approvals/threshold", auth, requireManagerOrAdmin, approvalQueueController.setThreshold);
  router.get("/approvals/audit", auth, requireManagerOrAdmin, approvalQueueController.listAudit);
  router.get("/approvals/verify-chain", auth, requireManagerOrAdmin, approvalQueueController.verifyChain);
  return router;
}
