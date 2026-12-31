/**
 * @file backend/src/controllers/approvalQueueController.js
 * @description Express handlers for the Biometric-Protected Approval Queue and tamper-evident audit log.
 */

import {
  createApprovalQueueItem,
  decideApprovalItem,
  getApprovalQueue,
  listApprovalAuditLog,
  updateHighValueThreshold,
  verifyApprovalAuditChain,
} from "../services/approvalQueueService.js";

export async function listQueue(req, res) {
  const locationId = req.query.locationId ? Number(req.query.locationId) : null;
  const type = String(req.query.type || "all").trim();
  const thresholdOverride = req.query.threshold !== undefined ? req.query.threshold : null;
  const data = await getApprovalQueue({ locationId, type, thresholdOverride });
  return res.json(data);
}

export async function enqueueItem(req, res) {
  const b = req.body || {};
  const item = await createApprovalQueueItem({
    entityType: b.entityType || "bulk_edit",
    entityId: b.entityId || "",
    title: b.title,
    summary: b.summary || "",
    amount: b.amount || 0,
    locationId: b.locationId || null,
    metadata: b.metadata || {},
    user: req.user,
  });
  return res.status(201).json(item);
}

export async function decideItem(req, res) {
  const b = req.body || {};
  const result = await decideApprovalItem({
    entityType: b.entityType,
    entityId: b.entityId,
    decision: b.decision,
    reason: b.reason || "",
    amount: b.amount || 0,
    locationId: b.locationId || null,
    title: b.title || "",
    biometricVerified: Boolean(b.biometricVerified),
    biometricMethod: b.biometricMethod || "web_fallback",
    biometricNonce: b.biometricNonce || "",
    user: req.user,
  });
  return res.json(result);
}

export async function setThreshold(req, res) {
  const b = req.body || {};
  const result = await updateHighValueThreshold({
    threshold: b.threshold,
    biometricVerified: Boolean(b.biometricVerified),
    biometricMethod: b.biometricMethod || "web_fallback",
    biometricNonce: b.biometricNonce || "",
    user: req.user,
  });
  return res.json(result);
}

export async function listAudit(req, res) {
  const rows = await listApprovalAuditLog({ limit: req.query.limit });
  return res.json({ rows });
}

export async function verifyChain(req, res) {
  const status = await verifyApprovalAuditChain();
  return res.json(status);
}
