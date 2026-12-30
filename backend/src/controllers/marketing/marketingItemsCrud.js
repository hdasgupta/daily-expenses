/**
 * @file backend/src/controllers/marketing/marketingItemsCrud.js
 * @description CRUD handlers for marketing list items (list, create, update, remove, restore).
 */

import { assertEditorCanModifyRecord } from "../../middleware/auth.js";
import { isOneWeekOldOrOlder, todayIso } from "../../utils/dates.js";
import { q } from "../../db/index.js";
import { extractConflictMeta, resolveFieldLevelMerge } from "../../utils/conflictMerge.js";
import {
  ONE_WEEK_MARKETING_LOCK_ERROR,
  ensureMarketingItemCostSchema,
  estimateCostFromLastItem,
  itemSelect,
  normalizeApproximateCost,
  recordLocationGpsSelection,
} from "./marketingHelpers.js";

export async function listItems(req, res) {
  await ensureMarketingItemCostSchema();
  const result = await q(`${itemSelect} ORDER BY m.purchase_date DESC, m.id DESC`);
  res.json(result.rows);
}


export async function createItem(req, res) {
  await ensureMarketingItemCostSchema();
  const b = req.body || {};
  if (!String(b.itemName || "").trim() || !b.purchaseDate) {
    return res.status(400).json({ error: "Item name and purchase date are required" });
  }
  if (!String(b.categoryId || "").trim()) {
    return res.status(400).json({ error: "Category is required" });
  }
  if (isOneWeekOldOrOlder(b.purchaseDate)) {
    return res.status(403).json({ error: ONE_WEEK_MARKETING_LOCK_ERROR });
  }
  let approximateCost = normalizeApproximateCost(b.approximateCost ?? b.approximate_cost);
  if (!approximateCost && b.autoCalculateCost !== false) {
    approximateCost = await estimateCostFromLastItem({
      itemId: b.itemId,
      itemName: b.itemName,
      quantity: b.quantity,
      unitId: b.unitId,
    });
  }
  const result = await q(
    `INSERT INTO public.marketing_list_items(category_id,item_id,item_name,quantity,unit_id,approximate_cost,purchase_date,location_id,created_by,updated_by)
     VALUES(NULLIF($1,'')::bigint,NULLIF($2,'')::bigint,$3,NULLIF($4,'')::numeric,NULLIF($5,'')::bigint,NULLIF($6,'')::numeric,$7,NULLIF($8,'')::bigint,$9,$9) RETURNING *`,
    [
      String(b.categoryId || ""),
      String(b.itemId || ""),
      String(b.itemName).trim(),
      String(b.quantity ?? ""),
      String(b.unitId || ""),
      approximateCost,
      b.purchaseDate,
      String(b.locationId || ""),
      req.user.id,
    ],
  );

  if (b.locationId) {
    void recordLocationGpsSelection({
      locationId: b.locationId,
      userId: req.user?.id,
      latitude: b.latitude ?? b.lat,
      longitude: b.longitude ?? b.lng,
      source: "marketing-item-create",
    }).catch(() => {});
  }

  res.status(201).json(result.rows[0]);
}

export async function updateItem(req, res) {
  try {
    await assertEditorCanModifyRecord(q, {
      table: "public.marketing_list_items",
      id: req.params.id,
      user: req.user,
    });
  } catch (err) {
    return res.status(err.status || 403).json({ error: err.message });
  }
  await ensureMarketingItemCostSchema();
  const b = req.body || {};
  const conflictMeta = extractConflictMeta(b, req);
  const existing = await q(
    `SELECT m.status,
            m.category_id,
            m.item_id,
            m.item_name,
            m.quantity,
            m.unit_id,
            m.approximate_cost,
            m.location_id,
            m.updated_at,
            m.purchase_date::text AS purchase_date,
            (m.updated_at AT TIME ZONE 'Asia/Kolkata')::date::text AS updated_date_ist,
            e.expense_date::text AS expense_date
       FROM (SELECT * FROM public.marketing_list_items WHERE COALESCE(is_deleted, FALSE) = FALSE) m
       LEFT JOIN (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e ON e.id = m.expense_id
      WHERE m.id=$1`,
    [req.params.id],
  );
  if (!existing.rowCount) return res.status(404).json({ error: "Marketing item not found" });
  if (isOneWeekOldOrOlder(existing.rows[0].purchase_date)) {
    return res.status(403).json({ error: ONE_WEEK_MARKETING_LOCK_ERROR });
  }
  if (existing.rows[0].status === "purchased") {
    const today = todayIso();
    const pDate = String(existing.rows[0].purchase_date || "").slice(0, 10);
    const uDate = String(existing.rows[0].updated_date_ist || "").slice(0, 10);
    const eDate = String(existing.rows[0].expense_date || "").slice(0, 10);
    if (pDate !== today && uDate !== today && eDate !== today) {
      return res.status(409).json({ error: "Purchased items can only be edited on the same day" });
    }
    const approximateCost = normalizeApproximateCost(b.approximateCost ?? b.approximate_cost);
    const purchasedMerge = resolveFieldLevelMerge({
      currentRow: existing.rows[0],
      incoming: {
        quantity: b.quantity ?? "",
        unitId: b.unitId || "",
        approximateCost,
      },
      conflictMeta,
      fieldMap: [
        { payloadKey: "quantity", dbKey: "quantity" },
        { payloadKey: "unitId", dbKey: "unit_id" },
        { payloadKey: "approximateCost", dbKey: "approximate_cost", aliases: ["approximate_cost"] },
      ],
    });
    const r = await q(
      `UPDATE public.marketing_list_items
          SET quantity = NULLIF($2,'')::numeric,
              unit_id = NULLIF($3,'')::bigint,
              purchased_quantity = CASE WHEN purchased_quantity IS NOT NULL THEN NULLIF($2,'')::numeric ELSE purchased_quantity END,
              purchased_unit_id = CASE WHEN purchased_unit_id IS NOT NULL THEN NULLIF($3,'')::bigint ELSE purchased_unit_id END,
              approximate_cost = NULLIF($4,'')::numeric,
              updated_by = $5,
              updated_at = now()
        WHERE id = $1
        RETURNING *`,
      [
        req.params.id,
        String(purchasedMerge.values.quantity ?? ""),
        String(purchasedMerge.values.unitId ?? ""),
        normalizeApproximateCost(purchasedMerge.values.approximateCost),
        req.user.id,
      ],
    );
    return res.json({
      ...r.rows[0],
      conflictMerged: purchasedMerge.conflictMerged,
      preservedServerFields: purchasedMerge.preservedServerFields,
      appliedClientFields: purchasedMerge.appliedClientFields,
    });
  }
  if (existing.rows[0].status !== "pending") {
    return res.status(409).json({ error: "Removed items are read-only" });
  }
  if (!String(b.itemName || "").trim() || !b.purchaseDate) {
    return res.status(400).json({ error: "Item name and purchase date are required" });
  }
  if (!String(b.categoryId || "").trim()) {
    return res.status(400).json({ error: "Category is required" });
  }
  if (isOneWeekOldOrOlder(b.purchaseDate)) {
    return res.status(403).json({ error: ONE_WEEK_MARKETING_LOCK_ERROR });
  }
  if (isOneWeekOldOrOlder(b.purchaseDate)) {
    return res.status(403).json({ error: ONE_WEEK_MARKETING_LOCK_ERROR });
  }
  let approximateCost = normalizeApproximateCost(b.approximateCost ?? b.approximate_cost);
  if (!approximateCost && b.autoCalculateCost !== false) {
    approximateCost = await estimateCostFromLastItem({
      itemId: b.itemId,
      itemName: b.itemName,
      quantity: b.quantity,
      unitId: b.unitId,
    });
  }
  const pendingMerge = resolveFieldLevelMerge({
    currentRow: existing.rows[0],
    incoming: {
      categoryId: b.categoryId || "",
      itemId: b.itemId || "",
      itemName: String(b.itemName).trim(),
      quantity: b.quantity ?? "",
      unitId: b.unitId || "",
      approximateCost,
      purchaseDate: b.purchaseDate,
      locationId: b.locationId || "",
    },
    conflictMeta,
    fieldMap: [
      { payloadKey: "categoryId", dbKey: "category_id" },
      { payloadKey: "itemId", dbKey: "item_id" },
      { payloadKey: "itemName", dbKey: "item_name" },
      { payloadKey: "quantity", dbKey: "quantity" },
      { payloadKey: "unitId", dbKey: "unit_id" },
      { payloadKey: "approximateCost", dbKey: "approximate_cost", aliases: ["approximate_cost"] },
      { payloadKey: "purchaseDate", dbKey: "purchase_date" },
      { payloadKey: "locationId", dbKey: "location_id" },
    ],
  });
  const mv = pendingMerge.values;
  const r = await q(
    `UPDATE public.marketing_list_items SET category_id=NULLIF($2,'')::bigint,item_id=NULLIF($3,'')::bigint,item_name=$4,quantity=NULLIF($5,'')::numeric,unit_id=NULLIF($6,'')::bigint,approximate_cost=NULLIF($7,'')::numeric,purchase_date=$8,location_id=NULLIF($9,'')::bigint,updated_by=$10,updated_at=now() WHERE id=$1 RETURNING *`,
    [
      req.params.id,
      String(mv.categoryId ?? ""),
      String(mv.itemId ?? ""),
      String(mv.itemName ?? "").trim(),
      String(mv.quantity ?? ""),
      String(mv.unitId ?? ""),
      normalizeApproximateCost(mv.approximateCost),
      String(mv.purchaseDate || "").slice(0, 10),
      String(mv.locationId ?? ""),
      req.user.id,
    ],
  );

  if (mv.locationId) {
    void recordLocationGpsSelection({
      locationId: mv.locationId,
      userId: req.user?.id,
      latitude: b.latitude ?? b.lat,
      longitude: b.longitude ?? b.lng,
      source: "marketing-item-update",
    }).catch(() => {});
  }

  res.json({
    ...r.rows[0],
    conflictMerged: pendingMerge.conflictMerged,
    preservedServerFields: pendingMerge.preservedServerFields,
    appliedClientFields: pendingMerge.appliedClientFields,
  });
}

export async function removeItem(req, res) {
  try {
    await assertEditorCanModifyRecord(q, {
      table: "public.marketing_list_items",
      id: req.params.id,
      user: req.user,
    });
  } catch (err) {
    return res.status(err.status || 403).json({ error: err.message });
  }
  const existing = await q(
    "SELECT status, purchase_date FROM (SELECT * FROM public.marketing_list_items WHERE COALESCE(is_deleted, FALSE) = FALSE) marketing_list_items WHERE id=$1",
    [req.params.id],
  );
  if (!existing.rowCount) return res.status(404).json({ error: "Marketing item not found" });
  if (isOneWeekOldOrOlder(existing.rows[0].purchase_date)) {
    return res.status(403).json({ error: ONE_WEEK_MARKETING_LOCK_ERROR });
  }
  const result = await q(
    `UPDATE public.marketing_list_items
        SET is_deleted = TRUE,
            deleted_by = $2,
            deleted_at = now(),
            updated_by = $2,
            updated_at = now()
     WHERE id=$1 AND status='pending' AND COALESCE(is_deleted, FALSE) = FALSE RETURNING id`,
    [req.params.id, req.user?.id ?? null],
  );
  if (!result.rowCount) {
    return res.status(409).json({
      error: "Purchased items cannot be deleted. Only pending items can be permanently deleted.",
    });
  }
  res.json({ ok: true, deleted: true, id: result.rows[0].id });
}

export async function restoreItem(req, res) {
  try {
    await assertEditorCanModifyRecord(q, {
      table: "public.marketing_list_items",
      id: req.params.id,
      user: req.user,
    });
  } catch (err) {
    return res.status(err.status || 403).json({ error: err.message });
  }
  const result = await q(
    `UPDATE public.marketing_list_items
        SET is_deleted = FALSE,
            deleted_by = NULL,
            deleted_at = NULL,
            updated_by = $2,
            updated_at = now()
      WHERE id = $1
        AND COALESCE(is_deleted, FALSE) = TRUE
      RETURNING id`,
    [req.params.id, req.user?.id ?? null],
  );
  if (!result.rowCount) {
    return res.status(404).json({ error: "Deleted marketing item not found" });
  }
  res.json({ ok: true, restored: true, id: result.rows[0].id });
}

