/**
 * @file backend/src/services/inventory/weeklyRecipeProjection.js
 * @description Loads live balances, stock-outs, mappings, and pending purchases for weekly recipe stock projection.
 */

import { q } from "../../db/index.js";
import { todayIso } from "../../utils/dates.js";
import { getIngredientMappingLookup } from "../ingredientMappingService.js";
import { convertQty, ensureInventorySchema } from "./inventoryUnitsAndSchema.js";
import { ensureRecipePlannedStockOutTable } from "./recipePlannedStockOut.js";
import { simulateWeeklyStockProjection } from "./weeklyProjectionSimulator.js";

export async function getWeeklyRecipeStockProjection({ startDate, endDate, locationId = "" } = {}) {
  await ensureInventorySchema();
  const cleanStart = String(startDate || "").slice(0, 10);
  const cleanEnd = String(endDate || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanStart) || !/^\d{4}-\d{2}-\d{2}$/.test(cleanEnd)) {
    const err = new Error("Valid startDate and endDate are required.");
    err.status = 400;
    throw err;
  }
  const cleanLoc = /^\d+$/.test(String(locationId || "").trim()) ? String(locationId).trim() : "";

  // 1. Load planned diet chart entries in chronological order (date -> meal -> sort_order)
  let chartRes = await q(
    `SELECT id,
            chart_date::text AS date,
            meal,
            location_id AS "locationId",
            recipe_id AS "recipeId",
            recipe_snapshot AS recipe,
            servings,
            sort_order AS "sortOrder"
       FROM (SELECT * FROM public.food_chart_entries WHERE COALESCE(is_deleted, FALSE) = FALSE) food_chart_entries
      WHERE chart_date BETWEEN $1::date AND $2::date
        AND ($3 = '' OR location_id = NULLIF($3, '')::bigint OR location_id IS NULL)
      ORDER BY chart_date ASC,
               CASE meal
                 WHEN 'Breakfast' THEN 1
                 WHEN 'Lunch' THEN 2
                 WHEN 'Evening Snacks' THEN 3
                 ELSE 4
               END,
               sort_order ASC,
               id ASC`,
    [cleanStart, cleanEnd, cleanLoc],
  );
  if (!chartRes.rows.length && cleanLoc) {
    chartRes = await q(
      `SELECT id,
              chart_date::text AS date,
              meal,
              location_id AS "locationId",
              recipe_id AS "recipeId",
              recipe_snapshot AS recipe,
              servings,
              sort_order AS "sortOrder"
         FROM (SELECT * FROM public.food_chart_entries WHERE COALESCE(is_deleted, FALSE) = FALSE) food_chart_entries
        WHERE chart_date BETWEEN $1::date AND $2::date
        ORDER BY chart_date ASC,
                 CASE meal
                   WHEN 'Breakfast' THEN 1
                   WHEN 'Lunch' THEN 2
                   WHEN 'Evening Snacks' THEN 3
                   ELSE 4
                 END,
                 sort_order ASC,
                 id ASC`,
      [cleanStart, cleanEnd],
    );
  }
  const entries = chartRes.rows || [];
  if (!entries.length) {
    return { byEntryId: {} };
  }

  // 2. Load live inventory balances (prefer locationId if present, else global sum per item_id)
  const balRes = await q(
    `SELECT b.location_id,
            b.item_id,
            i.name AS item_name,
            b.unit_id,
            u.name AS unit_name,
            b.quantity_on_hand::float8 AS quantity_on_hand
       FROM public.inventory_balances b
       JOIN public.items i ON i.id = b.item_id
       LEFT JOIN public.units u ON u.id = b.unit_id
      WHERE COALESCE(i.show_in_inventory, true) = true`,
  );

  const locStock = {};
  const globalStock = {};
  for (const r of balRes.rows || []) {
    const idKey = String(r.item_id || "");
    if (!idKey) continue;
    const qty = Number(r.quantity_on_hand || 0);
    if (cleanLoc && String(r.location_id || "") === cleanLoc) {
      if (!locStock[idKey]) {
        locStock[idKey] = {
          qty,
          unitId: r.unit_id ? String(r.unit_id) : "",
          unitName: r.unit_name || "",
          itemName: r.item_name || "",
        };
      } else {
        locStock[idKey].qty += qty;
      }
    }
    if (!globalStock[idKey]) {
      globalStock[idKey] = {
        qty,
        unitId: r.unit_id ? String(r.unit_id) : "",
        unitName: r.unit_name || "",
        itemName: r.item_name || "",
      };
    } else {
      const converted = convertQty(
        qty,
        r.unit_id ? String(r.unit_id) : "",
        r.unit_name || "",
        globalStock[idKey].unitId,
        globalStock[idKey].unitName,
      );
      globalStock[idKey].qty += converted !== null ? converted : qty;
    }
  }

  const initialStock = {};
  const workingStock = {};
  for (const idKey of new Set([...Object.keys(globalStock), ...Object.keys(locStock)])) {
    const src = (cleanLoc && locStock[idKey]) || globalStock[idKey];
    if (src) {
      initialStock[idKey] = { ...src };
      workingStock[idKey] = { ...src };
    }
  }

  // 3. Load already-registered stock-outs in this week (with actual items) so we don't double-deduct them
  const regRes = await q(
    `SELECT t.txn_date::text AS txn_date,
            LOWER(TRIM(COALESCE(t.food_timing, ''))) AS food_timing,
            LOWER(TRIM(COALESCE(t.recipe_name, ''))) AS recipe_name,
            t.item_id,
            i.name AS item_name,
            t.quantity::float8 AS quantity,
            u.name AS unit_name
       FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) t
       LEFT JOIN public.items i ON i.id = t.item_id
       LEFT JOIN public.units u ON u.id = t.unit_id
      WHERE t.txn_type = 'stock_out'
        AND COALESCE(t.quantity, 0) > 0
        AND t.txn_date BETWEEN $1::date AND $2::date
        AND TRIM(COALESCE(t.recipe_name, '')) <> ''
        AND ($3 = '' OR t.location_id = NULLIF($3, '')::bigint OR t.location_id IS NULL)
      ORDER BY t.id ASC`,
    [cleanStart, cleanEnd, cleanLoc],
  );
  const alreadyDeductedKeys = new Set();
  const actualStockOutByKey = new Map();
  for (const r of regRes.rows || []) {
    const exactKey = `${r.txn_date}|${r.food_timing}|${r.recipe_name}`;
    const fallbackKey = `${r.txn_date}||${r.recipe_name}`;
    alreadyDeductedKeys.add(exactKey);
    for (const k of [exactKey, fallbackKey]) {
      if (!actualStockOutByKey.has(k)) actualStockOutByKey.set(k, []);
      const list = actualStockOutByKey.get(k);
      const itemIdStr = r.item_id != null ? String(r.item_id) : "";
      const itemNameStr = r.item_name || "Item";
      const unitNameStr = r.unit_name || "";
      const existing = list.find(
        (x) =>
          (itemIdStr && x.itemId === itemIdStr && x.unitName === unitNameStr) ||
          (!itemIdStr && x.itemName === itemNameStr && x.unitName === unitNameStr),
      );
      if (existing) {
        existing.quantity += Number(r.quantity || 0);
      } else {
        list.push({
          itemId: itemIdStr,
          itemName: itemNameStr,
          quantity: Number(r.quantity || 0),
          unitName: unitNameStr,
        });
      }
    }
  }

  // 4. Load planned stock-out items + historical last stock-out items per recipe name
  const recipeNames = [
    ...new Set(
      entries
        .map((e) => String(e?.recipe?.name || e?.recipe?.recipeName || "").trim())
        .filter(Boolean),
    ),
  ];

  const plannedStockOutByRecipe = {};
  const lastStockOutByRecipe = {};
  if (recipeNames.length) {
    const lowerNames = recipeNames.map((n) => n.toLowerCase());
    await ensureRecipePlannedStockOutTable();
    const plannedRes = await q(
      `SELECT p.recipe_key,
              p.item_id,
              i.name AS item_name,
              p.quantity::float8 AS quantity,
              p.unit_id,
              u.name AS unit_name
         FROM public.recipe_planned_stock_outs p
         JOIN public.items i ON i.id = p.item_id
         LEFT JOIN public.units u ON u.id = p.unit_id
        WHERE p.recipe_key = ANY($1::text[])
        ORDER BY p.id ASC`,
      [lowerNames],
    ).catch(() => ({ rows: [] }));
    for (const r of plannedRes.rows || []) {
      const k = String(r.recipe_key || "")
        .trim()
        .toLowerCase();
      if (!k) continue;
      if (!plannedStockOutByRecipe[k]) plannedStockOutByRecipe[k] = [];
      plannedStockOutByRecipe[k].push({
        itemId: String(r.item_id || ""),
        itemName: r.item_name || "Item",
        quantity: Number(r.quantity || 0),
        unitId: r.unit_id ? String(r.unit_id) : "",
        unitName: r.unit_name || "",
      });
    }
    const histRes = await q(
      `WITH ranked AS (
         SELECT t.id,
                t.item_id,
                i.name AS item_name,
                t.quantity::float8 AS quantity,
                t.unit_id,
                u.name AS unit_name,
                t.txn_date::text AS txn_date,
                LOWER(TRIM(COALESCE(t.food_timing, ''))) AS timing_key,
                LOWER(TRIM(t.recipe_name)) AS rec_key,
                t.location_id,
                CASE WHEN $2 <> '' AND t.location_id = NULLIF($2, '')::bigint THEN 0 ELSE 1 END AS loc_rank
           FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) t
           JOIN public.items i ON i.id = t.item_id
           LEFT JOIN public.units u ON u.id = t.unit_id
          WHERE t.txn_type = 'stock_out'
            AND COALESCE(t.quantity, 0) > 0
            AND LOWER(TRIM(COALESCE(t.recipe_name, ''))) = ANY($1::text[])
       ),
       best_exec AS (
         SELECT DISTINCT ON (rec_key)
                rec_key,
                txn_date,
                timing_key,
                loc_rank
           FROM ranked
          ORDER BY rec_key, loc_rank ASC, txn_date DESC, id DESC
       )
       SELECT r.rec_key,
              r.item_id,
              r.item_name,
              SUM(r.quantity)::float8 AS quantity,
              r.unit_id,
              r.unit_name
         FROM ranked r
         JOIN best_exec b
           ON b.rec_key = r.rec_key
          AND b.txn_date = r.txn_date
          AND b.timing_key = r.timing_key
          AND b.loc_rank = r.loc_rank
        GROUP BY r.rec_key, r.item_id, r.item_name, r.unit_id, r.unit_name`,
      [lowerNames, cleanLoc],
    );
    for (const r of histRes.rows || []) {
      const k = r.rec_key;
      if (!lastStockOutByRecipe[k]) lastStockOutByRecipe[k] = [];
      const existingItem = lastStockOutByRecipe[k].find((x) => x.itemId === String(r.item_id));
      if (!existingItem) {
        lastStockOutByRecipe[k].push({
          itemId: String(r.item_id),
          itemName: r.item_name || "Item",
          quantity: Number(r.quantity || 0),
          unitId: r.unit_id ? String(r.unit_id) : "",
          unitName: r.unit_name || "",
        });
      } else {
        const converted = convertQty(
          Number(r.quantity || 0),
          r.unit_id ? String(r.unit_id) : "",
          r.unit_name || "",
          existingItem.unitId,
          existingItem.unitName,
        );
        existingItem.quantity += converted !== null ? converted : Number(r.quantity || 0);
      }
    }
  }

  // 5. Load ingredient mappings as fallback for recipes without prior stock-out history
  const mappedByIngKey = {};
  try {
    const mapRes = await q(
      `SELECT m.ingredient_key,
              m.item_id,
              i.name AS item_name
         FROM public.ingredient_mappings m
         JOIN public.items i ON i.id = m.item_id
        WHERE m.mapping_status = 'mapped'`,
    );
    for (const r of mapRes.rows || []) {
      const k = String(r.ingredient_key || "")
        .trim()
        .toLowerCase()
        .replace(/\s+/g, " ");
      if (k && r.item_id) {
        mappedByIngKey[k] = {
          itemId: String(r.item_id),
          itemName: r.item_name || "Item",
        };
      }
    }
  } catch {
    // ignore if ingredient_mappings does not exist
  }

  // 5b. Load pending ("to be purchased") marketing list items up through cleanEnd so future
  // inventory projections account for scheduled purchases on or before each meal date.
  const todayStr = todayIso();
  let pendingPurchases = [];
  try {
    const pendRes = await q(
      `SELECT m.id,
              m.purchase_date::text AS purchase_date,
              m.item_id,
              COALESCE(i.name, m.item_name, 'Item') AS item_name,
              m.quantity::float8 AS quantity,
              m.unit_id,
              u.name AS unit_name
         FROM (SELECT * FROM public.marketing_list_items WHERE COALESCE(is_deleted, FALSE) = FALSE) m
         LEFT JOIN public.items i ON i.id = m.item_id
         LEFT JOIN public.units u ON u.id = m.unit_id
        WHERE LOWER(TRIM(COALESCE(m.status, ''))) = 'pending'
          AND m.item_id IS NOT NULL
          AND COALESCE(m.quantity, 0) > 0
          AND m.purchase_date IS NOT NULL
          AND m.purchase_date <= $1::date
          AND m.purchase_date >= $2::date
          AND ($3 = '' OR m.location_id = NULLIF($3, '')::bigint)
        ORDER BY m.purchase_date ASC, m.id ASC`,
      [cleanEnd, todayStr, cleanLoc],
    );
    pendingPurchases = pendRes.rows || [];
  } catch {
    pendingPurchases = [];
  }
  let nextPurchaseIdx = 0;
  const appliedPendingQtyByItem = {};

  const applyPendingPurchasesUpTo = (targetDate) => {
    while (nextPurchaseIdx < pendingPurchases.length) {
      const pRow = pendingPurchases[nextPurchaseIdx];
      const pDate = String(pRow?.purchase_date || "").slice(0, 10);
      if (!pDate || pDate > targetDate) break;
      nextPurchaseIdx += 1;

      const idKey = String(pRow.item_id || "");
      const qty = Number(pRow.quantity || 0);
      if (!idKey || !Number.isFinite(qty) || qty <= 0) continue;

      const unitId = pRow.unit_id ? String(pRow.unit_id) : "";
      const unitName = pRow.unit_name || "";

      if (!workingStock[idKey]) {
        workingStock[idKey] = {
          qty,
          unitId,
          unitName,
          itemName: pRow.item_name || "Item",
        };
        appliedPendingQtyByItem[idKey] = (appliedPendingQtyByItem[idKey] || 0) + qty;
      } else {
        const converted = convertQty(
          qty,
          unitId,
          unitName,
          workingStock[idKey].unitId,
          workingStock[idKey].unitName,
        );
        const addAmt = converted !== null ? converted : qty;
        workingStock[idKey].qty += addAmt;
        appliedPendingQtyByItem[idKey] = (appliedPendingQtyByItem[idKey] || 0) + addAmt;
      }
    }
  };


  return simulateWeeklyStockProjection({
    entries,
    alreadyDeductedKeys,
    actualStockOutByKey,
    initialStock,
    workingStock,
    appliedPendingQtyByItem,
    applyPendingPurchasesUpTo,
    plannedStockOutByRecipe,
    lastStockOutByRecipe,
    mappedByIngKey,
    todayStr,
  });
}
