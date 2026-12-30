/**
 * @file backend/src/services/inventory/recipeLastStockOut.js
 * @description Resolves the most recent stock-out batch (with planned fallback) for a recipe.
 */

import { q } from "../../db/index.js";
import { getIngredientMappingLookup } from "../ingredientMappingService.js";
import {
  convertQty,
  ensureInventorySchema,
  resolveMovementUnitAndQty,
} from "./inventoryUnitsAndSchema.js";
import { getPlannedStockOutForRecipe } from "./recipePlannedStockOut.js";

export async function getLastStockOutForRecipe({
  recipeName,
  locationId = "",
  includePlanned = true,
  date = "",
  foodTiming = "",
} = {}) {
  await ensureInventorySchema();
  const cleanName = String(recipeName || "").trim();
  if (!cleanName) {
    const err = new Error("Recipe name is required.");
    err.status = 400;
    throw err;
  }
  const loadApproxUnitPrices = async () => {
    const [approxRes, expApproxRes] = await Promise.all([
      q(
        `SELECT DISTINCT ON (m.item_id)
                m.item_id,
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
            AND COALESCE(NULLIF(m.approximate_cost, 0), NULLIF(e.total_cost, 0), 0) > 0
          ORDER BY m.item_id,
                   (COALESCE(NULLIF(m.quantity, 0), NULLIF(m.purchased_quantity, 0), NULLIF(e.quantity, 0), 0) > 0) DESC,
                   m.purchase_date DESC,
                   m.updated_at DESC,
                   m.id DESC`,
      ).catch(() => ({ rows: [] })),
      q(
        `SELECT DISTINCT ON (e.item_id)
                e.item_id,
                e.total_cost::float8 AS approx_cost,
                e.quantity::float8 AS qty,
                e.unit_id,
                u.name AS unit_name
           FROM (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e
           LEFT JOIN public.units u ON u.id = e.unit_id
          WHERE COALESCE(e.is_deleted, FALSE) = FALSE
            AND e.item_id IS NOT NULL
            AND COALESCE(e.total_cost, 0) > 0
            AND COALESCE(e.quantity, 0) > 0
          ORDER BY e.item_id, e.expense_date DESC, e.id DESC`,
      ).catch(() => ({ rows: [] })),
    ]);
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
        });
      }
    }
    for (const row of expApproxRes?.rows || []) {
      const itemId = String(row.item_id || "");
      if (!itemId || approxByItemId.has(itemId)) continue;
      const approxCost = Number(row.approx_cost || 0);
      const qty = Number(row.qty || 0);
      if (approxCost > 0 && qty > 0) {
        approxByItemId.set(itemId, {
          unitPrice: approxCost / qty,
          unitId: row.unit_id || null,
          unitName: row.unit_name || "",
        });
      }
    }
    return approxByItemId;
  };

  if (includePlanned) {
    const planned = await getPlannedStockOutForRecipe({ recipeName: cleanName }).catch(() => ({
      items: [],
    }));
    if (Array.isArray(planned?.items) && planned.items.length > 0) {
      const approxByItemId = await loadApproxUnitPrices();
      let totalApproxPrice = 0;
      let hasAnyPrice = false;
      const pricedItems = planned.items.map((it, idx) => {
        const pInfo = approxByItemId.get(String(it.itemId || ""));
        let approxPrice = null;
        if (pInfo) {
          const converted = convertQty(
            Number(it.quantity || 0),
            it.unitId || null,
            it.unitName || "",
            pInfo.unitId,
            pInfo.unitName,
          );
          if (converted !== null) {
            approxPrice = Math.round(converted * pInfo.unitPrice * 100) / 100;
            totalApproxPrice += approxPrice;
            hasAnyPrice = true;
          }
        }
        return {
          ...it,
          id: it.id ?? `planned-${it.itemId}-${idx}`,
          approxPrice,
        };
      });
      return {
        recipeName: cleanName,
        source: "planned",
        date: null,
        foodTiming: null,
        totalApproxPrice: hasAnyPrice ? Math.round(totalApproxPrice * 100) / 100 : null,
        items: pricedItems,
      };
    }
  }
  const cleanLoc = /^\d+$/.test(String(locationId || "").trim()) ? String(locationId).trim() : "";
  const cleanDate =
    date && /^\d{4}-\d{2}-\d{2}$/.test(String(date).slice(0, 10)) ? String(date).slice(0, 10) : "";
  const cleanTiming = String(foodTiming || "").trim();

  let latest = null;
  if (cleanDate) {
    const exactRes = await q(
      `SELECT t.txn_date::text AS txn_date,
              t.food_timing,
              t.recipe_name,
              t.location_id
         FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) t
        WHERE COALESCE(t.is_deleted, FALSE) = FALSE
          AND t.txn_type = 'stock_out'
          AND COALESCE(t.quantity, 0) > 0
          AND LOWER(TRIM(COALESCE(t.recipe_name, ''))) = LOWER(TRIM($1))
          AND t.txn_date = $2::date
          AND ($3 = '' OR t.location_id = NULLIF($3, '')::bigint OR t.location_id IS NULL)
          AND ($4 = '' OR LOWER(TRIM(COALESCE(t.food_timing, ''))) = LOWER(TRIM($4)))
        ORDER BY t.id DESC
        LIMIT 1`,
      [cleanName, cleanDate, cleanLoc, cleanTiming],
    );
    latest = exactRes.rows?.[0] || null;
    if (!latest && cleanTiming) {
      const sameDateAnyTiming = await q(
        `SELECT t.txn_date::text AS txn_date,
                t.food_timing,
                t.recipe_name,
                t.location_id
           FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) t
          WHERE COALESCE(t.is_deleted, FALSE) = FALSE
            AND t.txn_type = 'stock_out'
            AND COALESCE(t.quantity, 0) > 0
            AND LOWER(TRIM(COALESCE(t.recipe_name, ''))) = LOWER(TRIM($1))
            AND t.txn_date = $2::date
            AND ($3 = '' OR t.location_id = NULLIF($3, '')::bigint OR t.location_id IS NULL)
          ORDER BY t.id DESC
          LIMIT 1`,
        [cleanName, cleanDate, cleanLoc],
      );
      latest = sameDateAnyTiming.rows?.[0] || null;
    }
    if (!latest && cleanLoc) {
      const sameDateAnyLoc = await q(
        `SELECT t.txn_date::text AS txn_date,
                t.food_timing,
                t.recipe_name,
                t.location_id
           FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) t
          WHERE COALESCE(t.is_deleted, FALSE) = FALSE
            AND t.txn_type = 'stock_out'
            AND COALESCE(t.quantity, 0) > 0
            AND LOWER(TRIM(COALESCE(t.recipe_name, ''))) = LOWER(TRIM($1))
            AND t.txn_date = $2::date
          ORDER BY t.id DESC
          LIMIT 1`,
        [cleanName, cleanDate],
      );
      latest = sameDateAnyLoc.rows?.[0] || null;
    }
  } else {
    const latestRes = await q(
      `SELECT t.txn_date::text AS txn_date,
              t.food_timing,
              t.recipe_name,
              t.location_id
         FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) t
        WHERE COALESCE(t.is_deleted, FALSE) = FALSE
          AND t.txn_type = 'stock_out'
          AND COALESCE(t.quantity, 0) > 0
          AND LOWER(TRIM(COALESCE(t.recipe_name, ''))) = LOWER(TRIM($1))
          AND ($2 = '' OR t.location_id = NULLIF($2, '')::bigint OR t.location_id IS NULL)
        ORDER BY t.txn_date DESC, t.id DESC
        LIMIT 1`,
      [cleanName, cleanLoc],
    );
    latest = latestRes.rows?.[0] || null;
    if (!latest && cleanLoc) {
      const fallbackRes = await q(
        `SELECT t.txn_date::text AS txn_date,
                t.food_timing,
                t.recipe_name,
                t.location_id
           FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) t
          WHERE COALESCE(t.is_deleted, FALSE) = FALSE
            AND t.txn_type = 'stock_out'
            AND COALESCE(t.quantity, 0) > 0
            AND LOWER(TRIM(COALESCE(t.recipe_name, ''))) = LOWER(TRIM($1))
          ORDER BY t.txn_date DESC, t.id DESC
          LIMIT 1`,
        [cleanName],
      );
      latest = fallbackRes.rows?.[0] || null;
    }
  }

  if (!latest) {
    return {
      recipeName: cleanName,
      date: null,
      foodTiming: null,
      items: [],
    };
  }

  const [itemsRes, unitsRes, approxRes, expApproxRes] = await Promise.all([
    q(
      `SELECT t.id,
            t.item_id,
            i.name AS item_name,
            i.category_id,
            c.name AS category_name,
            t.quantity::float8 AS quantity,
            t.unit_id,
            u.name AS unit_name,
            ml.name AS location_name,
            t.food_timing,
            t.notes
       FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) t
       JOIN public.items i ON i.id = t.item_id
       JOIN public.categories c ON c.id = i.category_id
       LEFT JOIN public.units u ON u.id = t.unit_id
       LEFT JOIN public.marketing_locations ml ON ml.id = t.location_id
      WHERE COALESCE(t.is_deleted, FALSE) = FALSE
        AND t.txn_type = 'stock_out'
        AND COALESCE(t.quantity, 0) > 0
        AND LOWER(TRIM(COALESCE(t.recipe_name, ''))) = LOWER(TRIM($1))
        AND t.txn_date = $2::date
        AND COALESCE(t.food_timing, '') = COALESCE($3, '')
      ORDER BY t.id DESC`,
      [cleanName, latest.txn_date, latest.food_timing || ""],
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
      [latest.txn_date],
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
      [latest.txn_date],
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

  const mappedItems = (itemsRes.rows || []).map((row) => {
      const resolved = resolveMovementUnitAndQty(
        row.quantity,
        row.unit_id,
        row.unit_name,
        allUnits,
      );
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
        categoryId: row.category_id ? Number(row.category_id) : null,
        categoryName: row.category_name,
        quantity: resolved.quantity,
        unitId: resolved.unitId,
        unitName: resolved.unitName,
        approxPrice,
        locationName: row.location_name || "",
        notes: row.notes || "",
      };
    });
  const pricedMapped = mappedItems.filter((it) => it.approxPrice != null);
  const totalApproxPrice =
    pricedMapped.length > 0
      ? Math.round(pricedMapped.reduce((sum, it) => sum + Number(it.approxPrice || 0), 0) * 100) / 100
      : null;

  return {
    recipeName: latest.recipe_name || cleanName,
    source: "actual",
    date: latest.txn_date,
    foodTiming: latest.food_timing || null,
    totalApproxPrice,
    items: mappedItems,
  };
}

