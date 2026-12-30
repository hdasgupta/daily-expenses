/**
 * @file backend/src/services/inventory/dietChartStockOuts.js
 * @description Lists diet-chart stock-out entries and past-7-day missing stock-out recipes.
 */

import { q } from "../../db/index.js";
import { todayIso } from "../../utils/dates.js";
import {
  convertQty,
  ensureInventorySchema,
  resolveMovementUnitAndQty,
} from "./inventoryUnitsAndSchema.js";
import { covAddDays } from "./dietChartStockCoverage.js";

export async function listDietChartStockOuts({ date, locationId = "" } = {}) {
  await ensureInventorySchema();
  const cleanDate =
    date && /^\d{4}-\d{2}-\d{2}$/.test(String(date).slice(0, 10))
      ? String(date).slice(0, 10)
      : todayIso();
  const cleanLoc = /^\d+$/.test(String(locationId || "").trim()) ? String(locationId).trim() : "";

  const [res, unitsRes, approxRes, expApproxRes] = await Promise.all([
    q(
      `SELECT t.id,
            t.item_id,
            i.name AS item_name,
            i.category_id,
            c.name AS category_name,
            t.quantity::float8 AS quantity,
            t.unit_id,
            u.name AS unit_name,
            t.food_timing,
            t.recipe_name,
            t.notes
       FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) t
       JOIN public.items i ON i.id = t.item_id
       JOIN public.categories c ON c.id = i.category_id
       LEFT JOIN public.units u ON u.id = t.unit_id
      WHERE COALESCE(t.is_deleted, FALSE) = FALSE
        AND t.txn_type = 'stock_out'
        AND t.txn_date = $1::date
        AND NULLIF(TRIM(COALESCE(t.recipe_name, '')), '') IS NOT NULL
        AND ($2 = '' OR t.location_id = NULLIF($2, '')::bigint OR t.location_id IS NULL)
      ORDER BY t.id DESC`,
      [cleanDate, cleanLoc],
    ),
    q(`SELECT id, name FROM public.units ORDER BY id ASC`),
    q(
      `SELECT DISTINCT ON (m.item_id)
              m.item_id,
              m.purchase_date::text AS price_date,
              COALESCE(NULLIF(m.approximate_cost, 0), NULLIF(e.total_cost, 0))::float8 AS approx_cost,
              COALESCE(NULLIF(m.quantity, 0), NULLIF(m.purchased_quantity, 0), NULLIF(e.quantity, 0))::float8 AS qty,
              COALESCE(m.unit_id, m.purchased_unit_id, e.unit_id) AS unit_id,
              COALESCE(u.name, pu.name, eu.name) AS unit_name
         FROM (SELECT * FROM public.marketing_list_items WHERE COALESCE(is_deleted, FALSE) = FALSE) m
         LEFT JOIN (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e ON e.id = m.expense_id AND COALESCE(e.is_deleted, FALSE) = FALSE
         LEFT JOIN public.units u ON u.id = m.unit_id
         LEFT JOIN public.units pu ON pu.id = m.purchased_unit_id
         LEFT JOIN public.units eu ON eu.id = e.unit_id
        WHERE COALESCE(m.is_deleted, FALSE) = FALSE
          AND m.status = 'purchased'
          AND m.item_id IS NOT NULL
          AND m.purchase_date <= $1::date
          AND COALESCE(NULLIF(m.approximate_cost, 0), NULLIF(e.total_cost, 0), 0) > 0
        ORDER BY m.item_id,
                 m.purchase_date DESC,
                 (COALESCE(NULLIF(m.quantity, 0), NULLIF(m.purchased_quantity, 0), NULLIF(e.quantity, 0), 0) > 0) DESC,
                 m.updated_at DESC,
                 m.id DESC`,
      [cleanDate],
    ).catch(() => ({ rows: [] })),
    q(
      `SELECT DISTINCT ON (e.item_id)
              e.item_id,
              e.expense_date::text AS price_date,
              e.total_cost::float8 AS approx_cost,
              e.quantity::float8 AS qty,
              e.unit_id,
              u.name AS unit_name
         FROM (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e
         LEFT JOIN public.units u ON u.id = e.unit_id
        WHERE COALESCE(e.is_deleted, FALSE) = FALSE
          AND e.item_id IS NOT NULL
          AND e.expense_date <= $1::date
          AND COALESCE(e.total_cost, 0) > 0
          AND COALESCE(e.quantity, 0) > 0
        ORDER BY e.item_id, e.expense_date DESC, e.id DESC`,
      [cleanDate],
    ).catch(() => ({ rows: [] })),
  ]);
  const allUnits = unitsRes.rows || [];
  const approxByItemId = new Map();
  for (const row of approxRes?.rows || []) {
    const itemId = String(row.item_id || "");
    const approxCost = Number(row.approx_cost || 0);
    const qty = Number(row.qty || 0);
    if (itemId && approxCost > 0 && qty > 0) {
      approxByItemId.set(itemId, {
        unitPrice: approxCost / qty,
        unitId: row.unit_id || null,
        unitName: row.unit_name || "",
        priceDate: String(row.price_date || ""),
      });
    }
  }
  for (const row of expApproxRes?.rows || []) {
    const itemId = String(row.item_id || "");
    if (!itemId) continue;
    const approxCost = Number(row.approx_cost || 0);
    const qty = Number(row.qty || 0);
    const expDate = String(row.price_date || "");
    const existing = approxByItemId.get(itemId);
    if (approxCost > 0 && qty > 0 && (!existing || (expDate && expDate > existing.priceDate))) {
      approxByItemId.set(itemId, {
        unitPrice: approxCost / qty,
        unitId: row.unit_id || null,
        unitName: row.unit_name || "",
        priceDate: expDate,
      });
    }
  }

  return (res.rows || []).map((row) => {
    const resolved = resolveMovementUnitAndQty(row.quantity, row.unit_id, row.unit_name, allUnits);
    const pInfo = approxByItemId.get(String(row.item_id || ""));
    let approxPrice = null;
    if (pInfo) {
      const converted = convertQty(
        resolved.quantity,
        resolved.unitId,
        resolved.unitName,
        pInfo.unitId,
        pInfo.unitName,
      );
      if (converted !== null) {
        approxPrice = Math.round(converted * pInfo.unitPrice * 100) / 100;
      }
    }
    return {
      id: Number(row.id),
      itemId: Number(row.item_id),
      itemName: row.item_name,
      categoryId: Number(row.category_id),
      categoryName: row.category_name,
      quantity: resolved.quantity,
      unitId: resolved.unitId,
      unitName: resolved.unitName,
      approxPrice,
      foodTiming: row.food_timing || "",
      recipeName: row.recipe_name || "",
      notes: row.notes || "",
    };
  });
}


export async function getPastSevenDaysMissingStockOutRecipes({ locationId = "" } = {}) {
  await ensureInventorySchema();
  const end = covAddDays(todayIso(), -1);
  const start = covAddDays(end, -6);
  const cleanLoc = /^\d+$/.test(String(locationId || "").trim()) ? String(locationId).trim() : "";

  const [dietRes, actualOutRes] = await Promise.all([
    q(
      `SELECT f.id,
              to_char(f.chart_date::date, 'YYYY-MM-DD') AS chart_date,
              f.meal,
              f.location_id,
              ml.name AS location_name,
              LOWER(TRIM(COALESCE(f.recipe_snapshot->>'name', ''))) AS recipe_key,
              COALESCE(f.recipe_snapshot->>'name', 'Recipe') AS recipe_name,
              f.servings
         FROM (SELECT * FROM public.food_chart_entries WHERE COALESCE(is_deleted, FALSE) = FALSE) f
         LEFT JOIN public.marketing_locations ml ON ml.id = f.location_id
        WHERE f.chart_date::date BETWEEN $1::date AND $2::date
          AND ($3 = '' OR f.location_id = NULLIF($3, '')::bigint OR f.location_id IS NULL)
          AND NULLIF(TRIM(COALESCE(f.recipe_snapshot->>'name', '')), '') IS NOT NULL
        ORDER BY f.chart_date::date DESC, f.meal ASC, f.sort_order ASC, f.id ASC`,
      [start, end, cleanLoc],
    ),
    q(
      `SELECT DISTINCT
              to_char(t.txn_date::date, 'YYYY-MM-DD') AS txn_date,
              COALESCE(t.location_id, 0)::text AS loc_key,
              LOWER(TRIM(COALESCE(t.food_timing, ''))) AS timing_key,
              LOWER(TRIM(COALESCE(t.recipe_name, ''))) AS recipe_key
         FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) t
        WHERE t.txn_type = 'stock_out'
          AND t.txn_date::date BETWEEN $1::date AND $2::date
          AND ($3 = '' OR t.location_id = NULLIF($3, '')::bigint OR t.location_id IS NULL)
          AND COALESCE(t.quantity, 0) > 0
          AND NULLIF(TRIM(COALESCE(t.recipe_name, '')), '') IS NOT NULL`,
      [start, end, cleanLoc],
    ),
  ]);

  const exactSet = new Set();
  const anyTimingSet = new Set();
  const anyLocExactSet = new Set();
  const anyLocAnyTimingSet = new Set();
  for (const row of actualOutRes.rows || []) {
    const td = String(row.txn_date || "").slice(0, 10);
    const lk = String(row.loc_key || "0");
    const tk = String(row.timing_key || "")
      .trim()
      .toLowerCase();
    const rk = String(row.recipe_key || "")
      .trim()
      .toLowerCase();
    if (!td || !rk) continue;
    exactSet.add(`${td}|${lk}|${tk}|${rk}`);
    if (!tk) anyTimingSet.add(`${td}|${lk}|${rk}`);
    if (lk === "0") {
      anyLocExactSet.add(`${td}|${tk}|${rk}`);
      if (!tk) anyLocAnyTimingSet.add(`${td}|${rk}`);
    }
  }

  const missingRecipes = [];
  for (const entry of dietRes.rows || []) {
    const d = String(entry.chart_date || "").slice(0, 10);
    const lk = entry.location_id ? String(entry.location_id) : "0";
    const mealName = String(entry.meal || "").trim();
    const tk = mealName.toLowerCase();
    const rk = String(entry.recipe_key || "")
      .trim()
      .toLowerCase();
    if (!d || !rk) continue;
    const matched =
      exactSet.has(`${d}|${lk}|${tk}|${rk}`) ||
      anyTimingSet.has(`${d}|${lk}|${rk}`) ||
      anyLocExactSet.has(`${d}|${tk}|${rk}`) ||
      anyLocAnyTimingSet.has(`${d}|${rk}`);
    if (matched) continue;
    missingRecipes.push({
      entryId: String(entry.id),
      chartDate: d,
      meal: mealName || "—",
      locationId: entry.location_id ? String(entry.location_id) : "",
      locationName: entry.location_name || "No Location",
      recipeName: String(entry.recipe_name || "Recipe").trim(),
      servings: entry.servings ?? null,
    });
  }

  return {
    startDate: start,
    endDate: end,
    missingRecipes,
  };
}
