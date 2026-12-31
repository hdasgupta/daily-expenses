/**
 * @file backend/src/services/approvalAuditService.js
 * @description Approval schema bootstrap, high-value threshold settings, and SHA-256 hash-chained tamper-evident audit trail.
 */

import crypto from "node:crypto";
import { q } from "../db/index.js";

const THRESHOLD_SETTING_KEY = "approval_high_value_threshold";
const DEFAULT_HIGH_VALUE_THRESHOLD = 5000;
export const VALID_REQUEST_TYPES = new Set(["high_value_expense", "bulk_edit", "recipe_request"]);

let schemaReadyPromise = null;

function canonicalJson(obj) {
  if (obj === null || typeof obj !== "object") return JSON.stringify(obj);
  if (Array.isArray(obj)) return `[${obj.map(canonicalJson).join(",")}]`;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(",")}}`;
}

function computeAuditHash({
  prevHash,
  approvalItemId,
  requestType,
  action,
  actorUserId,
  biometricVerified,
  entityId,
  amount,
  details,
  createdAtIso,
}) {
  const payload = [
    String(prevHash || "GENESIS"),
    String(approvalItemId ?? ""),
    String(requestType || ""),
    String(action || ""),
    String(actorUserId ?? ""),
    biometricVerified ? "1" : "0",
    String(entityId ?? ""),
    amount != null && Number.isFinite(Number(amount)) ? Number(amount).toFixed(2) : "",
    canonicalJson(details || {}),
    String(createdAtIso || ""),
  ].join("|");
  return crypto.createHash("sha256").update(payload).digest("hex");
}

export async function ensureApprovalSchema() {
  if (!schemaReadyPromise) {
    schemaReadyPromise = (async () => {
      await q(`
        CREATE TABLE IF NOT EXISTS public.app_settings (
          key VARCHAR(120) PRIMARY KEY,
          value TEXT NOT NULL DEFAULT '',
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
      `);
      await q(`
        CREATE TABLE IF NOT EXISTS public.approval_queue_items (
          id BIGSERIAL PRIMARY KEY,
          request_type VARCHAR(40) NOT NULL,
          entity_id VARCHAR(120),
          title VARCHAR(200) NOT NULL,
          summary TEXT,
          amount NUMERIC(12,2),
          location_id BIGINT,
          payload JSONB NOT NULL DEFAULT '{}'::jsonb,
          status VARCHAR(20) NOT NULL DEFAULT 'pending',
          requested_by_user_id BIGINT,
          requested_by_name VARCHAR(150),
          decided_by_user_id BIGINT,
          decided_by_name VARCHAR(150),
          decided_at TIMESTAMPTZ,
          decision_note TEXT,
          biometric_verified BOOLEAN NOT NULL DEFAULT FALSE,
          biometric_method VARCHAR(40),
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
      `);
      await q(`
        CREATE INDEX IF NOT EXISTS idx_approval_queue_status_type
          ON public.approval_queue_items (status, request_type, created_at DESC)
      `);
      await q(`
        CREATE TABLE IF NOT EXISTS public.approval_audit_log (
          id BIGSERIAL PRIMARY KEY,
          approval_item_id BIGINT,
          request_type VARCHAR(40) NOT NULL,
          action VARCHAR(40) NOT NULL,
          actor_user_id BIGINT,
          actor_name VARCHAR(150),
          actor_role VARCHAR(40),
          biometric_verified BOOLEAN NOT NULL DEFAULT FALSE,
          biometric_method VARCHAR(40),
          entity_id VARCHAR(120),
          amount NUMERIC(12,2),
          details JSONB NOT NULL DEFAULT '{}'::jsonb,
          prev_hash VARCHAR(64) NOT NULL,
          entry_hash VARCHAR(64) NOT NULL,
          created_at_iso VARCHAR(40) NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
      `);
      await q(`
        CREATE INDEX IF NOT EXISTS idx_approval_audit_created
          ON public.approval_audit_log (id DESC)
      `);
    })().catch((err) => {
      schemaReadyPromise = null;
      throw err;
    });
  }
  return schemaReadyPromise;
}

export async function getApprovalThreshold() {
  await ensureApprovalSchema();
  const res = await q(`SELECT value FROM public.app_settings WHERE key = $1`, [THRESHOLD_SETTING_KEY]);
  const parsed = Number(res.rows[0]?.value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_HIGH_VALUE_THRESHOLD;
}

export async function setApprovalThreshold(amount) {
  await ensureApprovalSchema();
  const clean = Math.round(Number(amount) * 100) / 100;
  if (!Number.isFinite(clean) || clean < 100) {
    const err = new Error("Threshold must be at least ₹100.");
    err.statusCode = 400;
    throw err;
  }
  await q(
    `INSERT INTO public.app_settings (key, value, updated_at)
     VALUES ($1, $2, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [THRESHOLD_SETTING_KEY, String(clean)],
  );
  return clean;
}

export async function appendApprovalAuditLog({
  approvalItemId = null,
  requestType,
  action,
  user = null,
  biometricVerified = false,
  biometricMethod = "",
  entityId = null,
  amount = null,
  details = {},
}) {
  await ensureApprovalSchema();
  const lastRes = await q(`SELECT entry_hash FROM public.approval_audit_log ORDER BY id DESC LIMIT 1`);
  const prevHash = lastRes.rows[0]?.entry_hash || "GENESIS";
  const createdAtIso = new Date().toISOString();
  const actorUserId = user?.id ? Number(user.id) : null;
  const actorName = String(user?.full_name || user?.name || user?.email || "System").slice(0, 150);
  const actorRole = String(user?.role || "").slice(0, 40);
  const cleanAmount = amount != null && Number.isFinite(Number(amount)) ? Number(amount) : null;
  const cleanMethod = String(biometricMethod || (biometricVerified ? "android_biometric" : "web_fallback")).slice(0, 40);

  const entryHash = computeAuditHash({
    prevHash,
    approvalItemId,
    requestType,
    action,
    actorUserId,
    biometricVerified: Boolean(biometricVerified),
    entityId,
    amount: cleanAmount,
    details,
    createdAtIso,
  });

  const ins = await q(
    `INSERT INTO public.approval_audit_log (
       approval_item_id, request_type, action, actor_user_id, actor_name, actor_role,
       biometric_verified, biometric_method, entity_id, amount, details,
       prev_hash, entry_hash, created_at_iso
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13,$14)
     RETURNING *`,
    [
      approvalItemId,
      String(requestType || "high_value_expense"),
      String(action || "approved"),
      actorUserId,
      actorName,
      actorRole,
      Boolean(biometricVerified),
      cleanMethod,
      entityId != null ? String(entityId) : null,
      cleanAmount,
      JSON.stringify(details || {}),
      prevHash,
      entryHash,
      createdAtIso,
    ],
  );
  return ins.rows[0];
}

export async function verifyApprovalAuditChain() {
  await ensureApprovalSchema();
  const res = await q(`SELECT * FROM public.approval_audit_log ORDER BY id ASC`);
  const rows = res.rows || [];
  let expectedPrev = "GENESIS";
  let brokenAtId = null;

  for (const row of rows) {
    if (String(row.prev_hash || "") !== expectedPrev) {
      brokenAtId = row.id;
      break;
    }
    const recomputed = computeAuditHash({
      prevHash: row.prev_hash,
      approvalItemId: row.approval_item_id,
      requestType: row.request_type,
      action: row.action,
      actorUserId: row.actor_user_id,
      biometricVerified: Boolean(row.biometric_verified),
      entityId: row.entity_id,
      amount: row.amount != null ? Number(row.amount) : null,
      details: row.details || {},
      createdAtIso: row.created_at_iso,
    });
    if (recomputed !== String(row.entry_hash || "")) {
      brokenAtId = row.id;
      break;
    }
    expectedPrev = row.entry_hash;
  }

  return {
    valid: brokenAtId === null,
    totalEntries: rows.length,
    brokenAtId,
    latestHash: rows.length ? rows[rows.length - 1].entry_hash : "GENESIS",
    verifiedAt: new Date().toISOString(),
  };
}

export async function listApprovalAuditLog({ limit = 100, requestType = "" } = {}) {
  await ensureApprovalSchema();
  const safeLimit = Math.min(250, Math.max(10, Number(limit) || 100));
  const cleanType = VALID_REQUEST_TYPES.has(String(requestType || "")) ? String(requestType) : "";
  const [rowsRes, verification] = await Promise.all([
    q(
      `SELECT id, approval_item_id, request_type, action, actor_user_id, actor_name, actor_role,
              biometric_verified, biometric_method, entity_id, amount, details,
              prev_hash, entry_hash, created_at_iso, created_at
         FROM public.approval_audit_log
        WHERE ($1::text = '' OR request_type = $1::text)
        ORDER BY id DESC
        LIMIT $2`,
      [cleanType, safeLimit],
    ),
    verifyApprovalAuditChain(),
  ]);
  return {
    rows: rowsRes.rows || [],
    verification,
  };
}
