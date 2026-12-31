/**
 * @file backend/src/services/approvalQueueService.js
 * @description Biometric-protected manager approval queue for high-value expenses,
 *              bulk edits, and recipe requests.
 */

import { q } from "../db/index.js";
import {
  DEFAULT_HIGH_VALUE_THRESHOLD,
  THRESHOLD_SETTING_KEY,
  appendApprovalAuditEntry,
  ensureApprovalQueueSchema,
  listApprovalAuditLog,
  verifyApprovalAuditChain,
} from "./approvalAuditChain.js";

export { ensureApprovalQueueSchema, listApprovalAuditLog, verifyApprovalAuditChain };

export async function getHighValueThreshold() {
  await ensureApprovalQueueSchema();
  const res = await q(
    `SELECT setting_value FROM public.app_settings WHERE setting_key = $1 LIMIT 1`,
    [THRESHOLD_SETTING_KEY],
  );
  const num = Number(res.rows[0]?.setting_value);
  return Number.isFinite(num) && num >= 0 ? num : DEFAULT_HIGH_VALUE_THRESHOLD;
}

export async function getApprovalQueue({ locationId = null, type = "all", thresholdOverride = null }) {
  await ensureApprovalQueueSchema();
  const threshold =
    thresholdOverride != null && Number.isFinite(Number(thresholdOverride)) && Number(thresholdOverride) >= 0
      ? Number(thresholdOverride)
      : await getHighValueThreshold();
  const locParam = locationId ? Number(locationId) : null;

  const [decidedExpRes, highExpRes, recipeReqRes, bulkQueueRes, recentAuditRes] = await Promise.all([
    q(
      `SELECT DISTINCT entity_id
         FROM public.approval_audit_log
        WHERE entity_type = 'high_value_expense'
          AND action IN ('approved', 'rejected')`,
    ),
    q(
      `SELECT e.id, e.expense_date::text AS expense_date, e.total_cost, e.expense_type,
              e.comment, e.location_id, l.name AS location_name,
              c.name AS category_name, COALESCE(i.name, e.other_item, 'Expense') AS item_name,
              u.full_name AS created_by_name
         FROM public.expenses e
         LEFT JOIN public.marketing_locations l ON l.id = e.location_id
         LEFT JOIN public.categories c ON c.id = e.category_id
         LEFT JOIN public.items i ON i.id = e.item_id
         LEFT JOIN public.users u ON u.id = e.user_id
        WHERE COALESCE(e.is_deleted, FALSE) = FALSE
          AND COALESCE(e.total_cost, 0) >= $1::numeric
          AND e.expense_date >= (CURRENT_DATE - INTERVAL '30 days')
          AND ($2::bigint IS NULL OR e.location_id = $2::bigint)
        ORDER BY e.expense_date DESC, e.id DESC
        LIMIT 80`,
      [threshold, locParam],
    ).catch(() => ({ rows: [] })),
    q(
      `SELECT rr.id, rr.request_date::text AS request_date, rr.diet_timing,
              rr.recipe_name, rr.notes, rr.location_id, l.name AS location_name,
              rr.requested_by_name, rr.created_at
         FROM public.recipe_requests rr
         LEFT JOIN public.marketing_locations l ON l.id = rr.location_id
        WHERE COALESCE(rr.is_deleted, FALSE) = FALSE
          AND LOWER(COALESCE(rr.status, 'pending')) = 'pending'
          AND ($1::bigint IS NULL OR rr.location_id = $1::bigint)
        ORDER BY rr.request_date ASC, rr.id DESC
        LIMIT 80`,
      [locParam],
    ).catch(() => ({ rows: [] })),
    q(
      `SELECT q.id, q.entity_type, q.entity_id, q.title, q.summary, q.amount,
              q.location_id, l.name AS location_name, q.requested_by_name,
              q.metadata, q.created_at
         FROM public.approval_queue_items q
         LEFT JOIN public.marketing_locations l ON l.id = q.location_id
        WHERE q.status = 'pending'
          AND ($1::bigint IS NULL OR q.location_id = $1::bigint)
        ORDER BY q.created_at DESC
        LIMIT 80`,
      [locParam],
    ).catch(() => ({ rows: [] })),
    q(
      `SELECT id, entity_type, entity_id, action, approver_name, approver_role,
              biometric_verified, biometric_method, reason, amount,
              prev_hash, entry_hash, created_at
         FROM public.approval_audit_log
        ORDER BY id DESC
        LIMIT 25`,
    ).catch(() => ({ rows: [] })),
  ]);

  const decidedExpenseIds = new Set((decidedExpRes.rows || []).map((r) => String(r.entity_id)));

  const highValueItems = (highExpRes.rows || [])
    .filter((e) => !decidedExpenseIds.has(String(e.id)))
    .map((e) => ({
      queueKey: `high_value_expense:${e.id}`,
      entityType: "high_value_expense",
      entityId: String(e.id),
      title: `${e.item_name} (${e.category_name || "Expense"})`,
      summary: [
        e.expense_date,
        e.expense_type ? String(e.expense_type).toUpperCase() : null,
        e.comment ? String(e.comment).slice(0, 90) : null,
      ]
        .filter(Boolean)
        .join(" · "),
      amount: Number(e.total_cost || 0),
      locationId: e.location_id ? String(e.location_id) : "",
      locationName: e.location_name || "All locations",
      requestedBy: e.created_by_name || "Staff",
      date: e.expense_date,
    }));

  const recipeRequestItems = (recipeReqRes.rows || []).map((rr) => ({
    queueKey: `recipe_request:${rr.id}`,
    entityType: "recipe_request",
    entityId: String(rr.id),
    title: rr.recipe_name || "Recipe Request",
    summary: [rr.request_date, rr.diet_timing, rr.notes ? String(rr.notes).slice(0, 90) : null]
      .filter(Boolean)
      .join(" · "),
    amount: 0,
    locationId: rr.location_id ? String(rr.location_id) : "",
    locationName: rr.location_name || "All locations",
    requestedBy: rr.requested_by_name || "Guest",
    date: rr.request_date,
  }));

  const bulkEditItems = (bulkQueueRes.rows || []).map((b) => ({
    queueKey: `${b.entity_type}:${b.id}`,
    entityType: b.entity_type || "bulk_edit",
    entityId: String(b.id),
    title: b.title,
    summary: b.summary || "",
    amount: Number(b.amount || 0),
    locationId: b.location_id ? String(b.location_id) : "",
    locationName: b.location_name || "All locations",
    requestedBy: b.requested_by_name || "Staff",
    date: String(b.created_at || "").slice(0, 10),
  }));

  const allItems = [...highValueItems, ...recipeRequestItems, ...bulkEditItems];
  const filteredItems =
    type && type !== "all" ? allItems.filter((it) => it.entityType === type) : allItems;

  return {
    threshold,
    counts: {
      total: allItems.length,
      highValueExpenses: highValueItems.length,
      recipeRequests: recipeRequestItems.length,
      bulkEdits: bulkEditItems.length,
    },
    items: filteredItems,
    recentAudit: recentAuditRes.rows || [],
  };
}

export async function decideApprovalItem({
  entityType,
  entityId,
  decision,
  reason = "",
  amount = 0,
  locationId = null,
  title = "",
  biometricVerified = false,
  biometricMethod = "web_fallback",
  biometricNonce = "",
  user,
}) {
  await ensureApprovalQueueSchema();
  const cleanType = String(entityType || "").trim();
  const cleanId = String(entityId || "").trim();
  const action = decision === "reject" || decision === "rejected" ? "rejected" : "approved";
  const cleanReason = String(reason || "").trim();

  if (!cleanType || !cleanId) {
    const err = new Error("entityType and entityId are required.");
    err.status = 400;
    throw err;
  }

  if (cleanType === "recipe_request") {
    const nextStatus = action === "approved" ? "acknowledged" : "rejected";
    await q(
      `UPDATE public.recipe_requests
          SET status = $1,
              acknowledged_by = CASE WHEN $1 = 'acknowledged' THEN $2 ELSE acknowledged_by END,
              acknowledged_at = CASE WHEN $1 = 'acknowledged' THEN now() ELSE acknowledged_at END,
              rejected_by = CASE WHEN $1 = 'rejected' THEN $2 ELSE rejected_by END,
              rejected_at = CASE WHEN $1 = 'rejected' THEN now() ELSE rejected_at END,
              rejection_reason = CASE WHEN $1 = 'rejected' THEN $3 ELSE rejection_reason END,
              updated_at = now()
        WHERE id = $4::bigint`,
      [nextStatus, user?.id || null, cleanReason || null, cleanId],
    ).catch(() => {});
  } else if (cleanType === "bulk_edit") {
    await q(
      `UPDATE public.approval_queue_items
          SET status = $1,
              decided_at = now(),
              decided_by_user_id = $2
        WHERE id = $3::bigint`,
      [action, user?.id || null, cleanId],
    ).catch(() => {});
  }

  const auditEntry = await appendApprovalAuditEntry({
    entityType: cleanType,
    entityId: cleanId,
    action,
    user,
    biometricVerified,
    biometricMethod,
    biometricNonce,
    reason: cleanReason,
    amount,
    locationId,
    payloadSnapshot: { title, decision: action },
  });

  return { ok: true, auditEntry };
}

export async function createApprovalQueueItem({
  entityType = "bulk_edit",
  entityId = "",
  title,
  summary = "",
  amount = 0,
  locationId = null,
  metadata = {},
  user,
}) {
  await ensureApprovalQueueSchema();
  const cleanTitle = String(title || "").trim();
  if (!cleanTitle) {
    const err = new Error("Title is required.");
    err.status = 400;
    throw err;
  }
  const ins = await q(
    `INSERT INTO public.approval_queue_items(
       entity_type, entity_id, title, summary, amount, location_id,
       requested_by_user_id, requested_by_name, metadata
     )
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)
     RETURNING *`,
    [
      String(entityType || "bulk_edit").slice(0, 40),
      String(entityId || "").slice(0, 120),
      cleanTitle.slice(0, 255),
      String(summary || "").slice(0, 1000),
      Number(amount || 0) || 0,
      locationId ? Number(locationId) : null,
      user?.id || null,
      String(user?.full_name || user?.name || user?.email || "Staff").slice(0, 150),
      JSON.stringify(metadata || {}),
    ],
  );
  return ins.rows[0];
}

export async function updateHighValueThreshold({
  threshold,
  biometricVerified = false,
  biometricMethod = "web_fallback",
  biometricNonce = "",
  user,
}) {
  await ensureApprovalQueueSchema();
  const num = Number(threshold);
  if (!Number.isFinite(num) || num < 0) {
    const err = new Error("Valid non-negative threshold amount is required.");
    err.status = 400;
    throw err;
  }
  await q(
    `INSERT INTO public.app_settings(setting_key, setting_value, updated_by, updated_at)
     VALUES ($1, $2, $3, now())
     ON CONFLICT (setting_key) DO UPDATE
       SET setting_value = EXCLUDED.setting_value,
           updated_by = EXCLUDED.updated_by,
           updated_at = now()`,
    [THRESHOLD_SETTING_KEY, String(num), user?.id || null],
  );
  const auditEntry = await appendApprovalAuditEntry({
    entityType: "approval_policy",
    entityId: THRESHOLD_SETTING_KEY,
    action: "threshold_updated",
    user,
    biometricVerified,
    biometricMethod,
    biometricNonce,
    reason: `Updated high-value expense approval threshold to ₹${num}`,
    amount: num,
    payloadSnapshot: { threshold: num },
  });
  return { threshold: num, auditEntry };
}
