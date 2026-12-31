/**
 * @file backend/src/services/approvalQueueService.js
 * @description Unified approval queue listing, submission, and biometric sign-off decision engine.
 */

import { q } from "../db/index.js";
import {
  VALID_REQUEST_TYPES,
  appendApprovalAuditLog,
  ensureApprovalSchema,
  getApprovalThreshold,
  listApprovalAuditLog,
  setApprovalThreshold,
  verifyApprovalAuditChain,
} from "./approvalAuditService.js";

export {
  appendApprovalAuditLog,
  ensureApprovalSchema,
  getApprovalThreshold,
  listApprovalAuditLog,
  setApprovalThreshold,
  verifyApprovalAuditChain,
};

export async function submitApprovalItem({
  requestType,
  entityId = null,
  title,
  summary = "",
  amount = null,
  locationId = null,
  payload = {},
  user = null,
}) {
  await ensureApprovalSchema();
  const cleanType = VALID_REQUEST_TYPES.has(String(requestType || ""))
    ? String(requestType)
    : "bulk_edit";
  const cleanTitle = String(title || "Approval request").trim().slice(0, 200);
  const cleanAmount = amount != null && Number.isFinite(Number(amount)) ? Number(amount) : null;
  const cleanLocId = locationId && /^\d+$/.test(String(locationId)) ? Number(locationId) : null;

  const ins = await q(
    `INSERT INTO public.approval_queue_items (
       request_type, entity_id, title, summary, amount, location_id, payload,
       status, requested_by_user_id, requested_by_name
     ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,'pending',$8,$9)
     RETURNING *`,
    [
      cleanType,
      entityId != null ? String(entityId) : null,
      cleanTitle,
      String(summary || "").slice(0, 1000),
      cleanAmount,
      cleanLocId,
      JSON.stringify(payload || {}),
      user?.id ? Number(user.id) : null,
      String(user?.full_name || user?.name || user?.email || "User").slice(0, 150),
    ],
  );
  const created = ins.rows[0];

  await appendApprovalAuditLog({
    approvalItemId: created.id,
    requestType: cleanType,
    action: "queued",
    user,
    biometricVerified: false,
    biometricMethod: "none",
    entityId: created.entity_id,
    amount: cleanAmount,
    details: { title: cleanTitle, summary: created.summary },
  });

  return created;
}

export async function listApprovalQueue({ status = "pending", requestType = "", locationId = "" } = {}) {
  await ensureApprovalSchema();
  const threshold = await getApprovalThreshold();
  const cleanStatus = ["pending", "approved", "rejected", "all"].includes(status) ? status : "pending";
  const cleanType = VALID_REQUEST_TYPES.has(String(requestType || "")) ? String(requestType) : "";
  const cleanLoc = /^\d+$/.test(String(locationId || "")) ? Number(locationId) : null;

  const [queueRes, decidedExpRes, pendingRecipeRes, highValExpRes] = await Promise.all([
    q(
      `SELECT a.*, l.name AS location_name
         FROM public.approval_queue_items a
         LEFT JOIN public.marketing_locations l ON l.id = a.location_id
        WHERE ($1::text = 'all' OR a.status = $1::text)
          AND ($2::text = '' OR a.request_type = $2::text)
          AND ($3::bigint IS NULL OR a.location_id = $3::bigint)
        ORDER BY a.created_at DESC
        LIMIT 120`,
      [cleanStatus, cleanType, cleanLoc],
    ),
    q(
      `SELECT entity_id FROM public.approval_queue_items
        WHERE request_type = 'high_value_expense' AND entity_id IS NOT NULL`,
    ),
    cleanStatus === "pending" && (!cleanType || cleanType === "recipe_request")
      ? q(
          `SELECT rr.id, rr.recipe_name, rr.diet_timing, rr.request_date::text AS request_date,
                  rr.location_id, l.name AS location_name, rr.notes,
                  rr.requested_by_user_id, u.full_name AS requested_by_name, rr.created_at
             FROM public.recipe_requests rr
             LEFT JOIN public.marketing_locations l ON l.id = rr.location_id
             LEFT JOIN public.users u ON u.id = rr.requested_by_user_id
            WHERE rr.status = 'pending'
              AND ($1::bigint IS NULL OR rr.location_id = $1::bigint)
            ORDER BY rr.created_at DESC
            LIMIT 60`,
          [cleanLoc],
        ).catch(() => ({ rows: [] }))
      : Promise.resolve({ rows: [] }),
    cleanStatus === "pending" && (!cleanType || cleanType === "high_value_expense")
      ? q(
          `SELECT e.id, e.expense_date::text AS expense_date, e.cost::numeric AS amount,
                  e.item_name, c.name AS category_name, e.location_id, l.name AS location_name,
                  e.user_id, u.full_name AS requested_by_name, e.created_at
             FROM public.expenses e
             LEFT JOIN public.categories c ON c.id = e.category_id
             LEFT JOIN public.marketing_locations l ON l.id = e.location_id
             LEFT JOIN public.users u ON u.id = e.user_id
            WHERE COALESCE(e.is_deleted, FALSE) = FALSE
              AND e.cost >= $1::numeric
              AND e.expense_date >= (CURRENT_DATE - INTERVAL '30 days')
              AND ($2::bigint IS NULL OR e.location_id = $2::bigint)
            ORDER BY e.expense_date DESC, e.id DESC
            LIMIT 60`,
          [threshold, cleanLoc],
        ).catch(() => ({ rows: [] }))
      : Promise.resolve({ rows: [] }),
  ]);

  const trackedExpIds = new Set((decidedExpRes.rows || []).map((r) => String(r.entity_id)));
  const items = [];

  for (const r of queueRes.rows || []) {
    items.push({
      id: String(r.id),
      source: "queue",
      requestType: r.request_type,
      entityId: r.entity_id,
      title: r.title,
      summary: r.summary || "",
      amount: r.amount != null ? Number(r.amount) : null,
      locationId: r.location_id ? String(r.location_id) : "",
      locationName: r.location_name || "",
      status: r.status,
      requestedByName: r.requested_by_name || "",
      decidedByName: r.decided_by_name || "",
      decidedAt: r.decided_at || null,
      decisionNote: r.decision_note || "",
      biometricVerified: Boolean(r.biometric_verified),
      biometricMethod: r.biometric_method || "",
      createdAt: r.created_at,
    });
  }

  for (const r of pendingRecipeRes.rows || []) {
    items.push({
      id: `recipe_request:${r.id}`,
      source: "recipe_request",
      requestType: "recipe_request",
      entityId: String(r.id),
      title: `Recipe Request: ${r.recipe_name || "Recipe"}`,
      summary: `${r.diet_timing || "Meal"} on ${String(r.request_date || "").slice(0, 10)}${r.notes ? ` · ${r.notes}` : ""}`,
      amount: null,
      locationId: r.location_id ? String(r.location_id) : "",
      locationName: r.location_name || "",
      status: "pending",
      requestedByName: r.requested_by_name || "Guest",
      decidedByName: "",
      decidedAt: null,
      decisionNote: "",
      biometricVerified: false,
      biometricMethod: "",
      createdAt: r.created_at,
    });
  }

  for (const e of highValExpRes.rows || []) {
    if (trackedExpIds.has(String(e.id))) continue;
    items.push({
      id: `expense:${e.id}`,
      source: "expense",
      requestType: "high_value_expense",
      entityId: String(e.id),
      title: `High-Value Expense: ${e.item_name || e.category_name || "Expense"}`,
      summary: `${e.category_name || "Expense"} · ${String(e.expense_date || "").slice(0, 10)} (≥ ₹${threshold})`,
      amount: Number(e.amount || 0),
      locationId: e.location_id ? String(e.location_id) : "",
      locationName: e.location_name || "",
      status: "pending",
      requestedByName: e.requested_by_name || "",
      decidedByName: "",
      decidedAt: null,
      decisionNote: "",
      biometricVerified: false,
      biometricMethod: "",
      createdAt: e.created_at,
    });
  }

  items.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());

  const counts = {
    total: items.length,
    high_value_expense: items.filter((i) => i.requestType === "high_value_expense").length,
    bulk_edit: items.filter((i) => i.requestType === "bulk_edit").length,
    recipe_request: items.filter((i) => i.requestType === "recipe_request").length,
  };

  return { threshold, counts, items };
}

export async function decideApprovalItem({
  id,
  decision,
  note = "",
  biometricVerified = false,
  biometricMethod = "",
  user = null,
}) {
  await ensureApprovalSchema();
  const cleanDecision = decision === "rejected" ? "rejected" : "approved";
  const cleanNote = String(note || "").trim().slice(0, 500) || null;
  const actorId = user?.id ? Number(user.id) : null;
  const actorName = String(user?.full_name || user?.name || user?.email || "Manager").slice(0, 150);
  const cleanMethod = String(biometricMethod || (biometricVerified ? "android_biometric" : "web_fallback")).slice(0, 40);
  const rawId = String(id || "").trim();

  if (rawId.startsWith("recipe_request:")) {
    const rrId = rawId.split(":")[1];
    if (!/^\d+$/.test(String(rrId || ""))) {
      const err = new Error("Invalid recipe request ID.");
      err.statusCode = 400;
      throw err;
    }
    const nextStatus = cleanDecision === "approved" ? "acknowledged" : "rejected";
    const upd = await q(
      `UPDATE public.recipe_requests
          SET status = $2,
              rejection_reason = CASE WHEN $2 = 'rejected' THEN COALESCE($3, rejection_reason) ELSE rejection_reason END,
              acknowledged_at = NOW(),
              acknowledged_by_user_id = $4::bigint
        WHERE id = $1::bigint
        RETURNING id, recipe_name, location_id, request_date::text AS request_date, diet_timing`,
      [rrId, nextStatus, cleanNote, actorId],
    );
    const rr = upd.rows[0];
    if (!rr) {
      const err = new Error("Recipe request not found.");
      err.statusCode = 404;
      throw err;
    }
    const audit = await appendApprovalAuditLog({
      approvalItemId: null,
      requestType: "recipe_request",
      action: cleanDecision === "approved" ? "recipe_acknowledged" : "recipe_rejected",
      user,
      biometricVerified,
      biometricMethod: cleanMethod,
      entityId: String(rr.id),
      details: {
        recipeName: rr.recipe_name,
        requestDate: rr.request_date,
        dietTiming: rr.diet_timing,
        note: cleanNote,
      },
    });
    return { status: cleanDecision, entityId: String(rr.id), audit };
  }

  if (rawId.startsWith("expense:")) {
    const expId = rawId.split(":")[1];
    if (!/^\d+$/.test(String(expId || ""))) {
      const err = new Error("Invalid expense ID.");
      err.statusCode = 400;
      throw err;
    }
    const expRes = await q(
      `SELECT e.id, e.expense_date::text AS expense_date, e.cost::numeric AS amount,
              e.item_name, c.name AS category_name, e.location_id, e.user_id,
              u.full_name AS requested_by_name
         FROM public.expenses e
         LEFT JOIN public.categories c ON c.id = e.category_id
         LEFT JOIN public.users u ON u.id = e.user_id
        WHERE e.id = $1::bigint`,
      [expId],
    );
    const exp = expRes.rows[0];
    if (!exp) {
      const err = new Error("Expense not found.");
      err.statusCode = 404;
      throw err;
    }
    const ins = await q(
      `INSERT INTO public.approval_queue_items (
         request_type, entity_id, title, summary, amount, location_id,
         status, requested_by_user_id, requested_by_name,
         decided_by_user_id, decided_by_name, decided_at, decision_note,
         biometric_verified, biometric_method
       ) VALUES ('high_value_expense',$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,NOW(),$11,$12,$13)
       RETURNING *`,
      [
        String(exp.id),
        `High-Value Expense: ${exp.item_name || exp.category_name || "Expense"}`,
        `${exp.category_name || "Expense"} · ${String(exp.expense_date || "").slice(0, 10)}`,
        Number(exp.amount || 0),
        exp.location_id || null,
        cleanDecision,
        exp.user_id || null,
        exp.requested_by_name || "",
        actorId,
        actorName,
        cleanNote,
        Boolean(biometricVerified),
        cleanMethod,
      ],
    );
    const saved = ins.rows[0];
    const audit = await appendApprovalAuditLog({
      approvalItemId: saved.id,
      requestType: "high_value_expense",
      action: cleanDecision,
      user,
      biometricVerified,
      biometricMethod: cleanMethod,
      entityId: String(exp.id),
      amount: Number(exp.amount || 0),
      details: { title: saved.title, expenseDate: exp.expense_date, note: cleanNote },
    });
    return { item: saved, audit };
  }

  if (!/^\d+$/.test(rawId)) {
    const err = new Error("Invalid approval item ID.");
    err.statusCode = 400;
    throw err;
  }
  const upd = await q(
    `UPDATE public.approval_queue_items
        SET status = $2,
            decided_by_user_id = $3::bigint,
            decided_by_name = $4,
            decided_at = NOW(),
            decision_note = $5,
            biometric_verified = $6,
            biometric_method = $7
      WHERE id = $1::bigint
      RETURNING *`,
    [rawId, cleanDecision, actorId, actorName, cleanNote, Boolean(biometricVerified), cleanMethod],
  );
  const item = upd.rows[0];
  if (!item) {
    const err = new Error("Approval item not found.");
    err.statusCode = 404;
    throw err;
  }

  const audit = await appendApprovalAuditLog({
    approvalItemId: item.id,
    requestType: item.request_type,
    action: cleanDecision,
    user,
    biometricVerified,
    biometricMethod: cleanMethod,
    entityId: item.entity_id,
    amount: item.amount != null ? Number(item.amount) : null,
    details: { title: item.title, note: cleanNote },
  });

  return { item, audit };
}
