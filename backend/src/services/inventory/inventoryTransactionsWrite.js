/**
 * @file backend/src/services/inventory/inventoryTransactionsWrite.js
 * @description Recording inventory transactions and syncing purchases into stock-in.
 */

import { pool, q } from "../../db/index.js";
import { dateMinusDays, todayIso } from "../../utils/dates.js";
import { convertQty, ensureInventorySchema } from "./inventoryUnitsAndSchema.js";

export async function recordInventoryTransaction({
  locationId = null,
  itemId,
  txnType = "stock_in",
  quantity,
  unitId = null,
  txnDate = null,
  notes = "",
  foodTiming = null,
  recipeName = null,
  sourceType = "manual",
  sourceId = null,
  userId = null,
}) {
  await ensureInventorySchema();
  const cleanLoc = /^\d+$/.test(String(locationId || "").trim()) ? Number(locationId) : null;
  const cleanItem = /^\d+$/.test(String(itemId || "").trim()) ? Number(itemId) : null;
  const cleanUnit = /^\d+$/.test(String(unitId || "").trim()) ? Number(unitId) : null;
  const cleanType = ["stock_in", "stock_out", "adjustment"].includes(txnType)
    ? txnType
    : "stock_in";
  const numQty = Number(quantity);

  if (
    !cleanItem ||
    !Number.isFinite(numQty) ||
    numQty < 0 ||
    (cleanType !== "adjustment" && numQty <= 0)
  ) {
    const err = new Error("Valid item and quantity are required.");
    err.status = 400;
    throw err;
  }
  if (cleanType === "stock_out" && sourceType === "manual" && !String(notes || "").trim()) {
    const err = new Error("Note is required for stock out.");
    err.status = 400;
    throw err;
  }

  const cleanDate =
    txnDate && /^\d{4}-\d{2}-\d{2}$/.test(String(txnDate).slice(0, 10))
      ? String(txnDate).slice(0, 10)
      : todayIso();

  // Check idempotency if sourceId is provided
  if (sourceId != null && sourceType) {
    const dup = await q(
      `SELECT id FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) inventory_transactions
        WHERE source_type = $1 AND source_id = $2::bigint AND item_id = $3::bigint
        LIMIT 1`,
      [sourceType, sourceId, cleanItem],
    );
    if (dup.rowCount > 0) {
      return { skipped: true, reason: "duplicate_source" };
    }
  }

  const existingBalRes = cleanLoc
    ? await q(
        `SELECT b.*, u.name AS unit_name
           FROM public.inventory_balances b
           LEFT JOIN public.units u ON u.id = b.unit_id
          WHERE b.location_id = $1::bigint AND b.item_id = $2::bigint
          LIMIT 1`,
        [cleanLoc, cleanItem],
      )
    : await q(
        `SELECT b.*, u.name AS unit_name
           FROM public.inventory_balances b
           LEFT JOIN public.units u ON u.id = b.unit_id
          WHERE b.location_id IS NULL AND b.item_id = $1::bigint
          LIMIT 1`,
        [cleanItem],
      );

  const srcUnitRes = cleanUnit
    ? await q(`SELECT id, name FROM public.units WHERE id = $1`, [cleanUnit])
    : { rows: [] };
  const srcUnitName = srcUnitRes.rows[0]?.name || "";

  let balanceRow = existingBalRes.rows[0] || null;
  let effectiveLoc = cleanLoc;
  if (!balanceRow && !cleanLoc) {
    const anyBalRes = await q(
      `SELECT b.*, u.name AS unit_name
         FROM public.inventory_balances b
         LEFT JOIN public.units u ON u.id = b.unit_id
        WHERE b.item_id = $1::bigint
        ORDER BY b.updated_at DESC
        LIMIT 2`,
      [cleanItem],
    );
    if (anyBalRes.rowCount === 1) {
      balanceRow = anyBalRes.rows[0];
      effectiveLoc = balanceRow.location_id ?? null;
    }
  }
  let effectiveQty = numQty;
  let effectiveUnitId = cleanUnit;

  let actualDeductedQty = cleanType === "stock_out" ? 0 : null;
  if (balanceRow) {
    if (balanceRow.unit_id && cleanUnit) {
      const converted = convertQty(
        numQty,
        cleanUnit,
        srcUnitName,
        balanceRow.unit_id,
        balanceRow.unit_name,
      );
      if (converted !== null) {
        effectiveQty = converted;
        effectiveUnitId = balanceRow.unit_id;
      }
    } else if (balanceRow.unit_id && !cleanUnit) {
      effectiveUnitId = balanceRow.unit_id;
    }

    const prevQty = Number(balanceRow.quantity_on_hand || 0);
    let nextQty = prevQty;
    if (cleanType === "stock_in") nextQty = prevQty + effectiveQty;
    else if (cleanType === "stock_out") {
      // Allow stock_out to go down to -2% of the most recent stock_in ("last bought") quantity.
      const lastInRes = await q(
        `SELECT t.quantity::float8 AS quantity,
                t.unit_id,
                u.name AS unit_name
           FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) t
           LEFT JOIN public.units u ON u.id = t.unit_id
          WHERE t.item_id = $1
            AND t.txn_type = 'stock_in'
            AND COALESCE(t.quantity, 0) > 0
            AND ($2::bigint IS NULL OR t.location_id = $2::bigint OR t.location_id IS NULL)
          ORDER BY (CASE WHEN $2::bigint IS NOT NULL AND t.location_id = $2::bigint THEN 0 ELSE 1 END) ASC,
                   t.txn_date DESC,
                   t.id DESC
          LIMIT 1`,
        [cleanItem, effectiveLoc],
      );
      let minAllowedQty = 0;
      if (lastInRes.rowCount) {
        const lastRow = lastInRes.rows[0];
        let lastBoughtQty = Number(lastRow.quantity || 0);
        if (balanceRow.unit_id && lastRow.unit_id) {
          const convertedLast = convertQty(
            lastBoughtQty,
            lastRow.unit_id,
            lastRow.unit_name,
            balanceRow.unit_id,
            balanceRow.unit_name,
          );
          if (convertedLast !== null) lastBoughtQty = convertedLast;
        }
        if (Number.isFinite(lastBoughtQty) && lastBoughtQty > 0) {
          minAllowedQty = -Math.round(lastBoughtQty * 0.02 * 1000) / 1000;
        }
      }
      nextQty = Math.max(minAllowedQty, prevQty - effectiveQty);
    } else nextQty = effectiveQty;

    nextQty = Math.round(nextQty * 1000) / 1000;
    actualDeductedQty =
      cleanType === "stock_out" ? Math.round(Math.max(0, prevQty - nextQty) * 1000) / 1000 : null;

    const becameOutOfStock = prevQty > 0 && nextQty <= 0;
    const updated = await q(
      `UPDATE public.inventory_balances
          SET quantity_on_hand = $2,
              unit_id = COALESCE(unit_id, $3),
              pinned_at = CASE
                WHEN $5::boolean AND COALESCE(is_pinned, false) THEN now()
                ELSE pinned_at
              END,
              updated_by = $4,
              updated_at = now()
        WHERE id = $1
        RETURNING *`,
      [balanceRow.id, nextQty, effectiveUnitId, userId, becameOutOfStock],
    );
    balanceRow = updated.rows[0];
  } else {
    const initialQty = cleanType === "stock_out" ? 0 : Math.round(effectiveQty * 1000) / 1000;
    const inserted = await q(
      `INSERT INTO public.inventory_balances (location_id, item_id, unit_id, quantity_on_hand, reorder_level, updated_by)
       VALUES ($1, $2, $3, $4, 0, $5)
       RETURNING *`,
      [effectiveLoc, cleanItem, effectiveUnitId, initialQty, userId],
    );
    balanceRow = inserted.rows[0];
  }

  const cleanRecipeName =
    cleanType === "stock_out" && String(recipeName || "").trim()
      ? String(recipeName).trim().slice(0, 255)
      : null;
  const cleanFoodTiming =
    cleanType === "stock_out" && cleanRecipeName && String(foodTiming || "").trim()
      ? String(foodTiming).trim().slice(0, 80)
      : null;

  const txn = await q(
    `INSERT INTO public.inventory_transactions
      (location_id, item_id, txn_type, quantity, deducted_quantity, unit_id, source_type, source_id, txn_date, notes, food_timing, recipe_name, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::date, $10, $11, $12, $13)
     RETURNING *`,
    [
      effectiveLoc,
      cleanItem,
      cleanType,
      Math.round(effectiveQty * 1000) / 1000,
      actualDeductedQty,
      effectiveUnitId,
      sourceType,
      sourceId ? Number(sourceId) : null,
      cleanDate,
      String(notes || "").trim() || null,
      cleanFoodTiming,
      cleanRecipeName,
      userId,
    ],
  );

  return { balance: balanceRow, transaction: txn.rows[0] };
}


export async function autoRecordPurchaseStockIn({
  locationId = null,
  itemId = null,
  itemName = "",
  categoryId = null,
  quantity = null,
  unitId = null,
  txnDate = null,
  sourceType = "manual",
  sourceId = null,
  notes = "",
  userId = null,
}) {
  try {
    let resolvedItemId = /^\d+$/.test(String(itemId || "").trim()) ? Number(itemId) : null;
    if (!resolvedItemId && String(itemName || "").trim()) {
      const cleanCat = /^\d+$/.test(String(categoryId || "").trim()) ? Number(categoryId) : null;
      const lookup = cleanCat
        ? await q(
            `SELECT id FROM public.items WHERE category_id = $1 AND LOWER(TRIM(name)) = LOWER(TRIM($2)) LIMIT 1`,
            [cleanCat, String(itemName).trim()],
          )
        : await q(`SELECT id FROM public.items WHERE LOWER(TRIM(name)) = LOWER(TRIM($1)) LIMIT 1`, [
            String(itemName).trim(),
          ]);
      resolvedItemId = lookup.rows[0]?.id || null;
    }
    if (!resolvedItemId || !(Number(quantity) > 0)) return null;
    itemId = resolvedItemId;
    const visCheck = await q(
      `SELECT COALESCE(c.show_in_inventory, true) AS cat_vis,
              COALESCE(i.show_in_inventory, true) AS item_vis
         FROM public.items i
         JOIN public.categories c ON c.id = i.category_id
        WHERE i.id = $1::bigint
        LIMIT 1`,
      [itemId],
    );
    if (visCheck.rows[0]?.cat_vis === false || visCheck.rows[0]?.item_vis === false) return null;
    return await recordInventoryTransaction({
      locationId,
      itemId,
      txnType: "stock_in",
      quantity: Number(quantity),
      unitId,
      txnDate,
      notes,
      sourceType,
      sourceId,
      userId,
    });
  } catch (err) {
    console.error("autoRecordPurchaseStockIn skipped:", err?.message || err);
    return null;
  }
}

export async function syncRecentPurchasesToInventory({
  locationId = "",
  userId = null,
  days = 30,
}) {
  await ensureInventorySchema();
  const cleanLoc = /^\d+$/.test(String(locationId || "").trim()) ? String(locationId).trim() : "";
  const safeDays = Math.min(90, Math.max(1, Number(days) || 30));

  const mktRes = await q(
    `SELECT m.id,
            m.location_id,
            m.item_id,
            COALESCE(NULLIF(m.purchased_quantity, 0), m.quantity) AS qty,
            COALESCE(m.purchased_unit_id, m.unit_id) AS unit_id,
            m.purchase_date::text AS txn_date,
            m.item_name
       FROM (SELECT * FROM public.marketing_list_items WHERE COALESCE(is_deleted, FALSE) = FALSE) m
      WHERE m.status = 'purchased'
        AND m.item_id IS NOT NULL
        AND COALESCE(NULLIF(m.purchased_quantity, 0), m.quantity) > 0
        AND m.purchase_date >= ((now() AT TIME ZONE 'Asia/Kolkata')::date - ($2 || ' days')::interval)::date
        AND ($1 = '' OR m.location_id = NULLIF($1, '')::bigint)
      ORDER BY m.purchase_date ASC, m.id ASC`,
    [cleanLoc, safeDays],
  );

  const expRes = await q(
    `SELECT e.id,
            e.location_id,
            e.item_id,
            e.quantity AS qty,
            e.unit_id,
            e.expense_date::text AS txn_date
       FROM (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e
      WHERE e.item_id IS NOT NULL
        AND e.quantity > 0
        AND e.expense_date >= ((now() AT TIME ZONE 'Asia/Kolkata')::date - ($2 || ' days')::interval)::date
        AND ($1 = '' OR e.location_id = NULLIF($1, '')::bigint)
        AND NOT EXISTS (
          SELECT 1
            FROM (SELECT * FROM public.marketing_list_items WHERE COALESCE(is_deleted, FALSE) = FALSE) m
           WHERE m.expense_id = e.id
             AND m.status = 'purchased'
        )
      ORDER BY e.expense_date ASC, e.id ASC`,
    [cleanLoc, safeDays],
  );

  let syncedCount = 0;
  for (const row of mktRes.rows || []) {
    const res = await autoRecordPurchaseStockIn({
      locationId: row.location_id,
      itemId: row.item_id,
      quantity: row.qty,
      unitId: row.unit_id,
      txnDate: row.txn_date,
      sourceType: "marketing_purchase",
      sourceId: row.id,
      notes: "Synced from Marketing List purchase",
      userId,
    });
    if (res && !res.skipped) syncedCount += 1;
  }

  for (const row of expRes.rows || []) {
    const res = await autoRecordPurchaseStockIn({
      locationId: row.location_id,
      itemId: row.item_id,
      quantity: row.qty,
      unitId: row.unit_id,
      txnDate: row.txn_date,
      sourceType: "direct_expense",
      sourceId: row.id,
      notes: "Synced from Direct Expense",
      userId,
    });
    if (res && !res.skipped) syncedCount += 1;
  }

  return { syncedCount };
}

