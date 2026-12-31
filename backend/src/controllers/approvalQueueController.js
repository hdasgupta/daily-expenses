/**
 * @file backend/src/controllers/approvalQueueController.js
 * @description Express controller for Biometric-Protected Approval Queue & Tamper-Evident Audit Trail.
 */

import {
  decideApprovalItem,
  listApprovalAuditLog,
  listApprovalQueue,
  setApprovalThreshold,
  submitApprovalItem,
  verifyApprovalAuditChain,
} from "../services/approvalQueueService.js";

export async function getApprovalQueue(req, res) {
  try {
    const data = await listApprovalQueue({
      status: String(req.query?.status || "pending"),
      requestType: String(req.query?.requestType || ""),
      locationId: String(req.query?.locationId || ""),
    });
    return res.json(data);
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err?.message || "Failed to load approval queue." });
  }
}

export async function createApprovalQueueItem(req, res) {
  try {
    const b = req.body || {};
    const created = await submitApprovalItem({
      requestType: b.requestType,
      entityId: b.entityId,
      title: b.title,
      summary: b.summary,
      amount: b.amount,
      locationId: b.locationId,
      payload: b.payload,
      user: req.user,
    });
    return res.status(201).json({ item: created });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err?.message || "Failed to queue approval request." });
  }
}

export async function decideApprovalQueueItem(req, res) {
  try {
    const b = req.body || {};
    const result = await decideApprovalItem({
      id: req.params.id,
      decision: b.decision,
      note: b.note,
      biometricVerified: Boolean(b.biometricVerified),
      biometricMethod: b.biometricMethod || "",
      user: req.user,
    });
    return res.json(result);
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err?.message || "Failed to process approval decision." });
  }
}

export async function updateApprovalThreshold(req, res) {
  try {
    const threshold = await setApprovalThreshold(req.body?.threshold);
    return res.json({ threshold });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err?.message || "Failed to update threshold." });
  }
}

export async function getApprovalAuditLog(req, res) {
  try {
    const data = await listApprovalAuditLog({
      limit: req.query?.limit,
      requestType: String(req.query?.requestType || ""),
    });
    return res.json(data);
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err?.message || "Failed to load audit log." });
  }
}

export async function verifyAuditLogIntegrity(_req, res) {
  try {
    const verification = await verifyApprovalAuditChain();
    return res.json(verification);
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err?.message || "Failed to verify audit chain." });
  }
}
