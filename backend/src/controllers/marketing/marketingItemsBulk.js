/**
 * @file backend/src/controllers/marketing/marketingItemsBulk.js
 * @description Purchase-marking and bulk operations for marketing list items.
 */

import { assertEditorCanModifyRecord, assertEditorCanModifyRecords } from "../../middleware/auth.js";
import { autoRecordPurchaseStockIn } from "../../services/inventoryService.js";
import { isOneWeekOldOrOlder } from "../../utils/dates.js";
import { q } from "../../db/index.js";
import { ONE_WEEK_MARKETING_LOCK_ERROR, ensureMarketingItemCostSchema } from "./marketingHelpers.js";

export async function markPurchased(req, res) {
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
  const existing = await q("SELECT purchase_date FROM (SELECT * FROM public.marketing_list_items WHERE COALESCE(is_deleted, FALSE) = FALSE) marketing_list_items WHERE id=$1", [
    req.params.id,
  ]);
  if (!existing.rowCount) {
    return res.status(404).json({ error: "Marketing item not found" });
  }
  if (isOneWeekOldOrOlder(existing.rows[0].purchase_date)) {
    return res.status(403).json({ error: ONE_WEEK_MARKETING_LOCK_ERROR });
  }
  const r = await q(
    `UPDATE public.marketing_list_items
        SET status='purchased',
            expense_id=$2,
            expense_price=$3,
            approximate_cost=COALESCE(approximate_cost, CASE WHEN $3::numeric > 0 THEN $3::numeric ELSE NULL END),
            purchased_quantity=NULLIF($4,'')::numeric,
            purchased_unit_id=NULLIF($5,'')::bigint,
            updated_by=$6,
            updated_at=now()
      WHERE id=$1 AND status='pending'
      RETURNING *`,
    [
      req.params.id,
      b.expenseId,
      b.price,
      String(b.quantity ?? ""),
      String(b.unitId || ""),
      req.user.id,
    ],
  );
  if (!r.rowCount) {
    return res.status(409).json({ error: "Item is no longer pending or does not exist" });
  }
  const purchased = r.rows[0];
  await autoRecordPurchaseStockIn({
    locationId: purchased.location_id,
    itemId: purchased.item_id,
    itemName: purchased.item_name,
    categoryId: purchased.category_id,
    quantity: purchased.purchased_quantity ?? purchased.quantity,
    unitId: purchased.purchased_unit_id ?? purchased.unit_id,
    txnDate: purchased.purchase_date,
    sourceType: "marketing_purchase",
    sourceId: purchased.id,
    notes: "Purchased from Marketing List",
    userId: req.user?.id || null,
  });
  res.json(purchased);
}

export async function markPurchasedBulk(req, res) {
  try {
    const _bulkIds = req.body?.ids || req.body?.itemIds || [];
    await assertEditorCanModifyRecords(q, {
      table: "public.marketing_list_items",
      ids: _bulkIds,
      user: req.user,
    });
  } catch (err) {
    return res.status(err.status || 403).json({ error: err.message });
  }
  await ensureMarketingItemCostSchema();
  const b = req.body || {};
  const ids = [
    ...new Set(
      (Array.isArray(b.itemIds) ? b.itemIds : [])
        .map((id) => String(id))
        .filter((id) => /^\d+$/.test(id)),
    ),
  ];
  if (!ids.length || !b.expenseId) {
    return res.status(400).json({ error: "Item IDs and expense ID are required" });
  }
  const lockCheck = await q(
    "SELECT id, purchase_date FROM (SELECT * FROM public.marketing_list_items WHERE COALESCE(is_deleted, FALSE) = FALSE) marketing_list_items WHERE id = ANY($1::bigint[])",
    [ids],
  );
  if (lockCheck.rows.some((row) => isOneWeekOldOrOlder(row.purchase_date))) {
    return res.status(403).json({ error: ONE_WEEK_MARKETING_LOCK_ERROR });
  }
  const result = await q(
    `UPDATE public.marketing_list_items
     SET status='purchased', expense_id=$2, expense_price=$3,
         approximate_cost = CASE
           WHEN approximate_cost IS NOT NULL AND approximate_cost > 0 THEN approximate_cost
           WHEN cardinality($1::bigint[]) = 1 AND $3::numeric > 0 THEN $3::numeric
           ELSE approximate_cost
         END,
         purchased_quantity=quantity, purchased_unit_id=unit_id,
         updated_by=$4, updated_at=now()
     WHERE id = ANY($1::bigint[]) AND status='pending'
       AND (SELECT COUNT(*) FROM (SELECT * FROM public.marketing_list_items WHERE COALESCE(is_deleted, FALSE) = FALSE) marketing_list_items WHERE id = ANY($1::bigint[]) AND status='pending') = cardinality($1::bigint[])
     RETURNING id, location_id, category_id, item_id, item_name, purchased_quantity, quantity, purchased_unit_id, unit_id, purchase_date`,
    [ids, b.expenseId, Number(b.price || 0), req.user.id],
  );
  if (result.rowCount !== ids.length) {
    return res.status(409).json({
      error:
        "One or more selected items are no longer pending. Refresh the Marketing List and try again.",
    });
  }
  for (const row of result.rows || []) {
    await autoRecordPurchaseStockIn({
      locationId: row.location_id,
      itemId: row.item_id,
      itemName: row.item_name,
      categoryId: row.category_id,
      quantity: row.purchased_quantity ?? row.quantity,
      unitId: row.purchased_unit_id ?? row.unit_id,
      txnDate: row.purchase_date,
      sourceType: "marketing_purchase",
      sourceId: row.id,
      notes: "Bulk purchased from Marketing List",
      userId: req.user?.id || null,
    });
  }
  res.json({
    ok: true,
    purchasedCount: result.rowCount,
    itemIds: result.rows.map((row) => row.id),
  });
}

export async function removeItemsBulk(req, res) {
  try {
    const _bulkIds = req.body?.ids || req.body?.itemIds || [];
    await assertEditorCanModifyRecords(q, {
      table: "public.marketing_list_items",
      ids: _bulkIds,
      user: req.user,
    });
  } catch (err) {
    return res.status(err.status || 403).json({ error: err.message });
  }
  const b = req.body || {};
  const ids = [
    ...new Set(
      (Array.isArray(b.itemIds) ? b.itemIds : [])
        .map((id) => String(id))
        .filter((id) => /^\d+$/.test(id)),
    ),
  ];
  if (!ids.length) {
    return res.status(400).json({ error: "Item IDs are required" });
  }
  const lockCheck = await q(
    "SELECT id, purchase_date FROM (SELECT * FROM public.marketing_list_items WHERE COALESCE(is_deleted, FALSE) = FALSE) marketing_list_items WHERE id = ANY($1::bigint[])",
    [ids],
  );
  if (lockCheck.rows.some((row) => isOneWeekOldOrOlder(row.purchase_date))) {
    return res.status(403).json({ error: ONE_WEEK_MARKETING_LOCK_ERROR });
  }
  const result = await q(
    `UPDATE public.marketing_list_items
        SET is_deleted = TRUE,
            deleted_by = $2,
            deleted_at = now(),
            updated_by = $2,
            updated_at = now()
     WHERE id = ANY($1::bigint[]) AND status='pending' AND COALESCE(is_deleted, FALSE) = FALSE
     RETURNING id`,
    [ids, req.user?.id ?? null],
  );
  res.json({
    ok: true,
    deleted: true,
    deletedCount: result.rowCount,
    itemIds: result.rows.map((row) => row.id),
  });
}

export async function restoreItemsBulk(req, res) {
  const b = req.body || {};
  const ids = [
    ...new Set(
      (Array.isArray(b.itemIds) ? b.itemIds : Array.isArray(b.ids) ? b.ids : [])
        .map((id) => String(id))
        .filter((id) => /^\d+$/.test(id)),
    ),
  ];
  if (!ids.length) {
    return res.status(400).json({ error: "Item IDs are required" });
  }
  try {
    await assertEditorCanModifyRecords(q, {
      table: "public.marketing_list_items",
      ids,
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
      WHERE id = ANY($1::bigint[])
        AND COALESCE(is_deleted, FALSE) = TRUE
      RETURNING id`,
    [ids, req.user?.id ?? null],
  );
  res.json({
    ok: true,
    restored: true,
    restoredCount: result.rowCount,
    itemIds: result.rows.map((row) => row.id),
  });
}

export async function changeDateBulk(req, res) {
  try {
    const _bulkIds = req.body?.ids || req.body?.itemIds || [];
    await assertEditorCanModifyRecords(q, {
      table: "public.marketing_list_items",
      ids: _bulkIds,
      user: req.user,
    });
  } catch (err) {
    return res.status(err.status || 403).json({ error: err.message });
  }
  const b = req.body || {};
  const ids = [
    ...new Set(
      (Array.isArray(b.itemIds) ? b.itemIds : [])
        .map((id) => String(id))
        .filter((id) => /^\d+$/.test(id)),
    ),
  ];
  const purchaseDate = String(b.purchaseDate || "").slice(0, 10);
  if (!ids.length || !/^\d{4}-\d{2}-\d{2}$/.test(purchaseDate)) {
    return res.status(400).json({ error: "Valid item IDs and purchase date are required" });
  }
  if (isOneWeekOldOrOlder(purchaseDate)) {
    return res.status(403).json({ error: ONE_WEEK_MARKETING_LOCK_ERROR });
  }
  const lockCheck = await q(
    "SELECT id, purchase_date FROM (SELECT * FROM public.marketing_list_items WHERE COALESCE(is_deleted, FALSE) = FALSE) marketing_list_items WHERE id = ANY($1::bigint[])",
    [ids],
  );
  if (lockCheck.rows.some((row) => isOneWeekOldOrOlder(row.purchase_date))) {
    return res.status(403).json({ error: ONE_WEEK_MARKETING_LOCK_ERROR });
  }
  const result = await q(
    `UPDATE public.marketing_list_items
        SET purchase_date = $2,
            updated_by = $3,
            updated_at = now()
      WHERE id = ANY($1::bigint[]) AND status='pending'
      RETURNING id, purchase_date`,
    [ids, purchaseDate, req.user?.id || null],
  );
  res.json({
    ok: true,
    updatedCount: result.rowCount,
    purchaseDate,
    itemIds: result.rows.map((row) => row.id),
  });
}

