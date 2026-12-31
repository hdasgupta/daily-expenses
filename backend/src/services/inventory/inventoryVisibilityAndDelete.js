/**
 * @file backend/src/services/inventory/inventoryVisibilityAndDelete.js
 * @description Diet-chart day deduction, category/item visibility toggles, and stock-out soft-delete/restore.
 */

import { pool, q } from "../../db/index.js";
import { dateMinusDays, todayIso } from "../../utils/dates.js";
import { getIngredientMappingLookup } from "../ingredientMappingService.js";
import {
  convertQty,
  ensureInventorySchema,
  normalizeUnitName,
} from "./inventoryUnitsAndSchema.js";
import { recordInventoryTransaction } from "./inventoryTransactionsWrite.js";

export async function deductDietChartDayFromInventory({ date, locationId = "", userId = null }) {
  await ensureInventorySchema();
  const cleanDate = String(date || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
    const err = new Error("Valid date (YYYY-MM-DD) is required.");
    err.status = 400;
    throw err;
  }
  const cleanLoc = /^\d+$/.test(String(locationId || "").trim()) ? String(locationId).trim() : "";

  const [entriesRes, balancesRes, unitsRes] = await Promise.all([
    cleanLoc
      ? q(
          `SELECT id, location_id, recipe_snapshot AS recipe, servings
             FROM (SELECT * FROM public.food_chart_entries WHERE COALESCE(is_deleted, FALSE) = FALSE) food_chart_entries
            WHERE chart_date = $1::date
              AND (location_id = $2::bigint OR location_id IS NULL)`,
          [cleanDate, cleanLoc],
        )
      : q(
          `SELECT id, location_id, recipe_snapshot AS recipe, servings
             FROM (SELECT * FROM public.food_chart_entries WHERE COALESCE(is_deleted, FALSE) = FALSE) food_chart_entries
            WHERE chart_date = $1::date`,
          [cleanDate],
        ),
    q(
      `SELECT b.item_id, b.location_id, b.unit_id, i.name AS item_name
         FROM public.inventory_balances b
         JOIN public.items i ON i.id = b.item_id
        WHERE ($1 = '' OR b.location_id = NULLIF($1, '')::bigint OR b.location_id IS NULL)
          AND b.quantity_on_hand > 0`,
      [cleanLoc],
    ),
    q(`SELECT id, name FROM public.units`),
  ]);

  const [mappingLookup] = await Promise.all([getIngredientMappingLookup()]);
  const balanceByItemId = new Map();
  for (const b of balancesRes.rows || []) {
    if (!balanceByItemId.has(Number(b.item_id))) {
      balanceByItemId.set(Number(b.item_id), b);
    }
  }

  const unitByName = new Map();
  for (const u of unitsRes.rows || []) {
    unitByName.set(normalizeUnitName(u.name), u.id);
  }

  const balanceByItemName = new Map();
  for (const b of balancesRes.rows || []) {
    const norm = String(b.item_name || "")
      .trim()
      .toLowerCase();
    if (norm && !balanceByItemName.has(norm)) {
      balanceByItemName.set(norm, b);
    }
  }

  let deductedCount = 0;
  let skippedAlreadyDeducted = 0;
  const unmatchedIngredients = new Set();

  for (const entry of entriesRes.rows || []) {
    const recipe = entry.recipe || {};
    const baseServings = Math.max(1, Number(recipe.servings) || 2);
    const ratio = Math.max(0.25, Number(entry.servings) || baseServings) / baseServings;
    const ingredients = Array.isArray(recipe.ingredients) ? recipe.ingredients : [];

    for (const ing of ingredients) {
      const ingName = String(ing?.name || "")
        .trim()
        .toLowerCase();
      const rawQty = Number(ing?.quantity);
      if (!ingName || !Number.isFinite(rawQty) || rawQty <= 0) continue;

      const mappedEntry = mappingLookup.get(ingName);
      if (mappedEntry?.mappingStatus === "skipped") {
        continue;
      }
      let matched = mappedEntry?.itemId ? balanceByItemId.get(mappedEntry.itemId) : null;
      if (!matched) {
        matched = balanceByItemName.get(ingName);
      }
      if (!matched) {
        for (const [bName, bRow] of balanceByItemName.entries()) {
          if (ingName.includes(bName) || bName.includes(ingName)) {
            matched = bRow;
            break;
          }
        }
      }
      if (!matched) {
        unmatchedIngredients.add(ing.name);
        continue;
      }

      const scaledQty = Math.round(rawQty * ratio * 1000) / 1000;
      const ingUnitId = unitByName.get(normalizeUnitName(ing?.unit)) || matched.unit_id;
      const res = await recordInventoryTransaction({
        locationId: entry.location_id || (cleanLoc ? Number(cleanLoc) : matched.location_id),
        itemId: matched.item_id,
        txnType: "stock_out",
        quantity: scaledQty,
        unitId: ingUnitId,
        txnDate: cleanDate,
        notes: `Diet Chart: ${recipe.name || "Recipe"}`,
        sourceType: "food_chart",
        sourceId: entry.id,
        userId,
      });
      if (res?.skipped) {
        skippedAlreadyDeducted += 1;
      } else {
        deductedCount += 1;
      }
    }
  }

  return {
    deductedCount,
    skippedAlreadyDeducted,
    unmatchedCount: unmatchedIngredients.size,
  };
}

export async function setCategoryInventoryVisibility({ categoryId, showInInventory }) {
  await ensureInventorySchema();
  const cleanCat = /^\d+$/.test(String(categoryId || "").trim()) ? Number(categoryId) : null;
  if (!cleanCat) {
    const err = new Error("Valid category is required.");
    err.status = 400;
    throw err;
  }
  const res = await q(
    `UPDATE public.categories
        SET show_in_inventory = $2,
            updated_at = now()
      WHERE id = $1
      RETURNING id, name, COALESCE(show_in_inventory, true) AS show_in_inventory`,
    [cleanCat, showInInventory !== false],
  );
  return res.rows[0] || null;
}

export async function listItemsVisibility({ categoryId }) {
  await ensureInventorySchema();
  const cleanCat = /^\d+$/.test(String(categoryId || "").trim()) ? Number(categoryId) : null;
  if (!cleanCat) return [];
  const res = await q(
    `SELECT id, name, category_id, COALESCE(show_in_inventory, true) AS show_in_inventory
       FROM public.items
      WHERE category_id = $1
      ORDER BY LOWER(name) ASC, id ASC`,
    [cleanCat],
  );
  return res.rows || [];
}

export async function setItemInventoryVisibility({ itemId, showInInventory }) {
  await ensureInventorySchema();
  const cleanItem = /^\d+$/.test(String(itemId || "").trim()) ? Number(itemId) : null;
  if (!cleanItem) {
    const err = new Error("Valid item is required.");
    err.status = 400;
    throw err;
  }
  const res = await q(
    `UPDATE public.items
        SET show_in_inventory = $2,
            updated_at = now()
      WHERE id = $1
      RETURNING id, name, category_id, COALESCE(show_in_inventory, true) AS show_in_inventory`,
    [cleanItem, showInInventory !== false],
  );
  return res.rows[0] || null;
}

export async function deleteTodayStockOutTransaction({ transactionId, userId = null }) {
  await ensureInventorySchema();
  const cleanId = /^\d+$/.test(String(transactionId || "").trim()) ? Number(transactionId) : null;
  if (!cleanId) {
    const err = new Error("Valid stock movement ID is required.");
    err.status = 400;
    throw err;
  }

  const txnRes = await q(
    `SELECT t.id,
            t.location_id,
            t.item_id,
            t.txn_type,
            t.quantity,
            t.deducted_quantity,
            t.unit_id,
            TO_CHAR(t.txn_date, 'YYYY-MM-DD') AS txn_date_iso,
            u.name AS unit_name
       FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) t
       LEFT JOIN public.units u ON u.id = t.unit_id
      WHERE t.id = $1
      LIMIT 1`,
    [cleanId],
  );
  const txn = txnRes.rows?.[0];
  if (!txn) {
    const err = new Error("Stock movement not found.");
    err.status = 404;
    throw err;
  }
  if (txn.txn_type !== "stock_out") {
    const err = new Error("Only Stock Out movements can be deleted.");
    err.status = 400;
    throw err;
  }
  const minAllowedDate = dateMinusDays(6);
  const maxAllowedDate = todayIso();
  if (!txn.txn_date_iso || txn.txn_date_iso < minAllowedDate || txn.txn_date_iso > maxAllowedDate) {
    const err = new Error("Only Stock Out movements from the last 7 days can be deleted.");
    err.status = 400;
    throw err;
  }

  const cleanLoc = txn.location_id ? Number(txn.location_id) : null;
  const cleanItem = Number(txn.item_id);
  const txnQty = Number(txn.quantity || 0);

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

  let balanceRow = existingBalRes.rows?.[0] || null;
  const hasRecordedDeducted =
    txn.deducted_quantity !== null &&
    txn.deducted_quantity !== undefined &&
    Number.isFinite(Number(txn.deducted_quantity));
  let restoreQty = hasRecordedDeducted ? Math.max(0, Number(txn.deducted_quantity)) : txnQty;

  if (balanceRow) {
    if (!hasRecordedDeducted && balanceRow.unit_id && txn.unit_id) {
      const converted = convertQty(
        txnQty,
        txn.unit_id,
        txn.unit_name,
        balanceRow.unit_id,
        balanceRow.unit_name,
      );
      if (converted !== null) {
        restoreQty = converted;
      }
    }
    const nextQty =
      Math.round((Number(balanceRow.quantity_on_hand || 0) + restoreQty) * 1000) / 1000;
    const updated = await q(
      `UPDATE public.inventory_balances
          SET quantity_on_hand = $2,
              updated_by = $3,
              updated_at = now()
        WHERE id = $1
        RETURNING *`,
      [balanceRow.id, nextQty, userId],
    );
    balanceRow = updated.rows[0];
  } else {
    const initialQty = Math.round(restoreQty * 1000) / 1000;
    const inserted = await q(
      `INSERT INTO public.inventory_balances (location_id, item_id, unit_id, quantity_on_hand, reorder_level, updated_by)
       VALUES ($1, $2, $3, $4, 0, $5)
       RETURNING *`,
      [cleanLoc, cleanItem, txn.unit_id || null, initialQty, userId],
    );
    balanceRow = inserted.rows[0];
  }

  await q(
    `UPDATE public.inventory_transactions
        SET is_deleted = TRUE,
            deleted_by = $2,
            deleted_at = now(),
            updated_by = $2,
            updated_at = now()
      WHERE id = $1
        AND COALESCE(is_deleted, FALSE) = FALSE`,
    [cleanId, userId ?? null],
  );

  return {
    deletedId: cleanId,
    restoredQuantity: Math.round(restoreQty * 1000) / 1000,
    balance: balanceRow,
  };
}

export async function restoreStockOutTransaction({ transactionId, userId = null }) {
  await ensureInventorySchema();
  const cleanId = /^\d+$/.test(String(transactionId || "").trim()) ? Number(transactionId) : null;
  if (!cleanId) {
    const err = new Error("Valid stock movement ID is required.");
    err.status = 400;
    throw err;
  }

  const txnRes = await q(
    `SELECT t.id,
            t.location_id,
            t.item_id,
            t.txn_type,
            t.quantity,
            t.deducted_quantity,
            t.unit_id,
            u.name AS unit_name
       FROM public.inventory_transactions t
       LEFT JOIN public.units u ON u.id = t.unit_id
      WHERE t.id = $1
        AND COALESCE(t.is_deleted, FALSE) = TRUE
      LIMIT 1`,
    [cleanId],
  );
  const txn = txnRes.rows?.[0];
  if (!txn) {
    const err = new Error("Deleted stock movement not found.");
    err.status = 404;
    throw err;
  }

  const cleanLoc = txn.location_id ? Number(txn.location_id) : null;
  const cleanItem = Number(txn.item_id);
  const txnQty = Number(txn.quantity || 0);

  let balanceRow = null;
  let deductQty = 0;

  if (txn.txn_type === "stock_out") {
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

    balanceRow = existingBalRes.rows?.[0] || null;
    const hasRecordedDeducted =
      txn.deducted_quantity !== null &&
      txn.deducted_quantity !== undefined &&
      Number.isFinite(Number(txn.deducted_quantity));
    deductQty = hasRecordedDeducted ? Math.max(0, Number(txn.deducted_quantity)) : txnQty;

    if (balanceRow) {
      if (!hasRecordedDeducted && balanceRow.unit_id && txn.unit_id) {
        const converted = convertQty(
          txnQty,
          txn.unit_id,
          txn.unit_name,
          balanceRow.unit_id,
          balanceRow.unit_name,
        );
        if (converted !== null) {
          deductQty = converted;
        }
      }
      const nextQty = Math.max(
        0,
        Math.round((Number(balanceRow.quantity_on_hand || 0) - deductQty) * 1000) / 1000,
      );
      const updated = await q(
        `UPDATE public.inventory_balances
            SET quantity_on_hand = $2,
                updated_by = $3,
                updated_at = now()
          WHERE id = $1
          RETURNING *`,
        [balanceRow.id, nextQty, userId],
      );
      balanceRow = updated.rows[0];
    }
  }

  await q(
    `UPDATE public.inventory_transactions
        SET is_deleted = FALSE,
            deleted_by = NULL,
            deleted_at = NULL,
            updated_by = $2,
            updated_at = now()
      WHERE id = $1
        AND COALESCE(is_deleted, FALSE) = TRUE`,
    [cleanId, userId ?? null],
  );

  return {
    ok: true,
    restoredId: cleanId,
    deductedQuantity: Math.round(deductQty * 1000) / 1000,
    balance: balanceRow,
  };
}

