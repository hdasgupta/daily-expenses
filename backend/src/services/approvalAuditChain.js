/**
 * @file backend/src/services/approvalAuditChain.js
 * @description Schema bootstrap and SHA-256 hash-chained tamper-evident audit trail for Approvals.
 */

import crypto from "node:crypto";
import { q } from "../db/index.js";

export const DEFAULT_HIGH_VALUE_THRESHOLD = 2000;
export const THRESHOLD_SETTING_KEY = "approval_high_value_threshold";
let schemaReadyPromise = null;

async function runSafeDdl(sql) {
  try {
    await q(sql);
  } catch (err) {
    // Ignore concurrent CREATE TABLE/INDEX IF NOT EXISTS races (pg_type_typname_nsp_index / duplicate_table)
    if (err?.code === "23505" || err?.code === "42P07") {
      return;
    }
    throw err;
  }
}

export async function ensureApprovalQueueSchema() {
  if (!schemaReadyPromise) {
    schemaReadyPromise = (async () => {
      await runSafeDdl(`
        CREATE TABLE IF NOT EXISTS public.app_settings (
          setting_key TEXT PRIMARY KEY,
          setting_value TEXT NOT NULL,
          updated_by BIGINT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
      `);
      await runSafeDdl(`
        CREATE TABLE IF NOT EXISTS public.approval_queue_items (
          id BIGSERIAL PRIMARY KEY,
          entity_type VARCHAR(40) NOT NULL,
          entity_id VARCHAR(120) NOT NULL DEFAULT '',
          title VARCHAR(255) NOT NULL,
          summary TEXT NOT NULL DEFAULT '',
          amount NUMERIC(12,2) NOT NULL DEFAULT 0,
          location_id BIGINT NULL,
          requested_by_user_id BIGINT NULL,
          requested_by_name VARCHAR(150) NOT NULL DEFAULT '',
          status VARCHAR(30) NOT NULL DEFAULT 'pending',
          metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          decided_at TIMESTAMPTZ NULL,
          decided_by_user_id BIGINT NULL
        )
      `);
      await runSafeDdl(`
        CREATE TABLE IF NOT EXISTS public.approval_audit_log (
          id BIGSERIAL PRIMARY KEY,
          entity_type VARCHAR(40) NOT NULL,
          entity_id VARCHAR(120) NOT NULL,
          action VARCHAR(40) NOT NULL,
          approver_user_id BIGINT NULL,
          approver_name VARCHAR(150) NOT NULL DEFAULT '',
          approver_role VARCHAR(40) NOT NULL DEFAULT '',
          biometric_verified BOOLEAN NOT NULL DEFAULT FALSE,
          biometric_method VARCHAR(60) NOT NULL DEFAULT 'web_fallback',
          biometric_nonce VARCHAR(120) NOT NULL DEFAULT '',
          reason TEXT NOT NULL DEFAULT '',
          amount NUMERIC(12,2) NOT NULL DEFAULT 0,
          location_id BIGINT NULL,
          payload_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
          prev_hash VARCHAR(64) NOT NULL,
          entry_hash VARCHAR(64) NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
      `);
      await runSafeDdl(`
        CREATE INDEX IF NOT EXISTS idx_approval_audit_entity
          ON public.approval_audit_log(entity_type, entity_id)
      `);
    })().catch((err) => {
      schemaReadyPromise = null;
      throw err;
    });
  }
  return schemaReadyPromise;
}

export function computeAuditHash({
  prevHash,
  entityType,
  entityId,
  action,
  approverUserId,
  biometricVerified,
  biometricMethod,
  amount,
  reason,
  createdAtIso,
}) {
  const canonical = [
    String(prevHash || "GENESIS"),
    String(entityType || ""),
    String(entityId || ""),
    String(action || ""),
    String(approverUserId ?? ""),
    biometricVerified ? "1" : "0",
    String(biometricMethod || ""),
    Number(amount || 0).toFixed(2),
    String(reason || "").trim(),
    String(createdAtIso || ""),
  ].join("|");
  return crypto.createHash("sha256").update(canonical).digest("hex");
}

export async function appendApprovalAuditEntry({
  entityType,
  entityId,
  action,
  user,
  biometricVerified = false,
  biometricMethod = "web_fallback",
  biometricNonce = "",
  reason = "",
  amount = 0,
  locationId = null,
  payloadSnapshot = {},
}) {
  await ensureApprovalQueueSchema();
  const prevRes = await q(
    `SELECT entry_hash FROM public.approval_audit_log ORDER BY id DESC LIMIT 1`,
  );
  const prevHash = prevRes.rows[0]?.entry_hash || "GENESIS";
  const createdAtIso = new Date().toISOString();
  const approverUserId = user?.id ?? null;
  const approverName = String(user?.full_name || user?.name || user?.email || "Manager").trim();
  const approverRole = String(user?.role || "").trim().toLowerCase();
  const cleanAmount = Number.isFinite(Number(amount)) ? Number(amount) : 0;
  const cleanReason = String(reason || "").trim();

  const entryHash = computeAuditHash({
    prevHash,
    entityType,
    entityId,
    action,
    approverUserId,
    biometricVerified: Boolean(biometricVerified),
    biometricMethod,
    amount: cleanAmount,
    reason: cleanReason,
    createdAtIso,
  });

  const ins = await q(
    `INSERT INTO public.approval_audit_log(
       entity_type, entity_id, action, approver_user_id, approver_name, approver_role,
       biometric_verified, biometric_method, biometric_nonce, reason, amount,
       location_id, payload_snapshot, prev_hash, entry_hash, created_at
     )
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14,$15,$16::timestamptz)
     RETURNING *`,
    [
      entityType,
      String(entityId),
      action,
      approverUserId,
      approverName,
      approverRole,
      Boolean(biometricVerified),
      String(biometricMethod || "web_fallback").slice(0, 60),
      String(biometricNonce || "").slice(0, 120),
      cleanReason,
      cleanAmount,
      locationId ? Number(locationId) : null,
      JSON.stringify(payloadSnapshot || {}),
      prevHash,
      entryHash,
      createdAtIso,
    ],
  );
  return ins.rows[0];
}

export async function listApprovalAuditLog({ limit = 100 } = {}) {
  await ensureApprovalQueueSchema();
  const safeLimit = Math.min(500, Math.max(1, Number(limit) || 100));
  const res = await q(
    `SELECT a.*, l.name AS location_name
       FROM public.approval_audit_log a
       LEFT JOIN public.marketing_locations l ON l.id = a.location_id
      ORDER BY a.id DESC
      LIMIT $1`,
    [safeLimit],
  );
  return res.rows || [];
}

export async function verifyApprovalAuditChain() {
  await ensureApprovalQueueSchema();
  const res = await q(
    `SELECT id, entity_type, entity_id, action, approver_user_id,
            biometric_verified, biometric_method, amount, reason,
            prev_hash, entry_hash, created_at
       FROM public.approval_audit_log
      ORDER BY id ASC`,
  );
  const rows = res.rows || [];
  let expectedPrev = "GENESIS";
  for (const row of rows) {
    if (row.prev_hash !== expectedPrev) {
      return {
        valid: false,
        totalEntries: rows.length,
        brokenAtId: row.id,
        reason: "Previous hash link mismatch",
        verifiedAt: new Date().toISOString(),
      };
    }
    const createdAtIso =
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : new Date(row.created_at).toISOString();
    const recomputed = computeAuditHash({
      prevHash: row.prev_hash,
      entityType: row.entity_type,
      entityId: row.entity_id,
      action: row.action,
      approverUserId: row.approver_user_id,
      biometricVerified: Boolean(row.biometric_verified),
      biometricMethod: row.biometric_method,
      amount: Number(row.amount || 0),
      reason: row.reason || "",
      createdAtIso,
    });
    if (recomputed !== row.entry_hash) {
      return {
        valid: false,
        totalEntries: rows.length,
        brokenAtId: row.id,
        reason: "Entry SHA-256 digest mismatch",
        verifiedAt: new Date().toISOString(),
      };
    }
    expectedPrev = row.entry_hash;
  }
  return {
    valid: true,
    totalEntries: rows.length,
    brokenAtId: null,
    headHash: expectedPrev,
    verifiedAt: new Date().toISOString(),
  };
}
