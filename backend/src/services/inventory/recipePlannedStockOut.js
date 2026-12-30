/**
 * @file backend/src/services/inventory/recipePlannedStockOut.js
 * @description Planned stock-out templates per recipe (schema, fetch, and save).
 */

import { pool, q } from "../../db/index.js";
import {
  convertQty,
  ensureInventorySchema,
  normalizeUnitName,
  resolveUnitMeta,
} from "./inventoryUnitsAndSchema.js";

let recipePlannedStockOutTableReady = false;
export async function ensureRecipePlannedStockOutTable() {
  if (recipePlannedStockOutTableReady) return;
  await q(`
    CREATE TABLE IF NOT EXISTS public.recipe_planned_stock_outs (
      id BIGSERIAL PRIMARY KEY,
      recipe_key TEXT NOT NULL,
      recipe_name TEXT NOT NULL,
      item_id BIGINT NOT NULL REFERENCES public.items(id) ON DELETE CASCADE,
      category_id BIGINT REFERENCES public.categories(id) ON DELETE SET NULL,
      quantity NUMERIC(14,4) NOT NULL CHECK (quantity > 0),
      unit_id BIGINT REFERENCES public.units(id) ON DELETE SET NULL,
      updated_by BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (recipe_key, item_id)
    )
  `);
  await q(
    `CREATE INDEX IF NOT EXISTS idx_recipe_planned_stock_outs_key ON public.recipe_planned_stock_outs(recipe_key)`,
  );
  recipePlannedStockOutTableReady = true;
}

export async function getPlannedStockOutForRecipe({ recipeName } = {}) {
  await ensureInventorySchema();
  await ensureRecipePlannedStockOutTable();
  const cleanName = String(recipeName || "").trim();
  if (!cleanName) {
    const err = new Error("Recipe name is required.");
    err.status = 400;
    throw err;
  }
  const recipeKey = cleanName.toLowerCase();
  const res = await q(
    `SELECT p.item_id,
            i.name AS item_name,
            COALESCE(p.category_id, i.category_id) AS category_id,
            c.name AS category_name,
            p.quantity::float8 AS quantity,
            p.unit_id,
            u.name AS unit_name
       FROM public.recipe_planned_stock_outs p
       JOIN public.items i ON i.id = p.item_id
       LEFT JOIN public.categories c ON c.id = COALESCE(p.category_id, i.category_id)
       LEFT JOIN public.units u ON u.id = p.unit_id
      WHERE p.recipe_key = $1
      ORDER BY p.id ASC`,
    [recipeKey],
  );
  return {
    recipeName: cleanName,
    items: (res.rows || []).map((r) => ({
      itemId: Number(r.item_id),
      itemName: r.item_name,
      categoryId: r.category_id ? Number(r.category_id) : null,
      categoryName: r.category_name || "",
      quantity: Number(r.quantity || 0),
      unitId: r.unit_id ? Number(r.unit_id) : null,
      unitName: r.unit_name || "",
    })),
  };
}

export async function savePlannedStockOutForRecipe({
  recipeName,
  items = [],
  userId = null,
  confirmThresholdWarning = false,
} = {}) {
  await ensureInventorySchema();
  await ensureRecipePlannedStockOutTable();
  const cleanName = String(recipeName || "").trim();
  if (!cleanName) {
    const err = new Error("Recipe name is required.");
    err.status = 400;
    throw err;
  }
  const recipeKey = cleanName.toLowerCase();
  const cleanRows = [];
  const seenItemIds = new Set();
  for (const raw of Array.isArray(items) ? items : []) {
    const itemId = Number(raw?.itemId);
    const qty = Number(raw?.quantity);
    if (!Number.isFinite(itemId) || itemId <= 0 || !Number.isFinite(qty) || qty <= 0) continue;
    if (seenItemIds.has(itemId)) continue;
    seenItemIds.add(itemId);
    const categoryId = Number(raw?.categoryId);
    const unitId = Number(raw?.unitId);
    cleanRows.push({
      itemId,
      categoryId: Number.isFinite(categoryId) && categoryId > 0 ? categoryId : null,
      quantity: qty,
      unitId: Number.isFinite(unitId) && unitId > 0 ? unitId : null,
    });
  }

  if (cleanRows.length > 0 && !confirmThresholdWarning) {
    const itemIds = cleanRows.map((r) => r.itemId);
    const [actualRes, unitRes, itemRes] = await Promise.all([
      q(
        `SELECT t.txn_date::text AS txn_date,
                COALESCE(t.food_timing, '') AS food_timing,
                COALESCE(t.location_id, 0) AS location_id,
                LOWER(TRIM(COALESCE(t.recipe_name, ''))) AS recipe_key,
                t.item_id,
                t.quantity::float8 AS quantity,
                t.unit_id,
                u.name AS unit_name
           FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) t
           LEFT JOIN public.units u ON u.id = t.unit_id
          WHERE t.txn_type = 'stock_out'
            AND COALESCE(t.quantity, 0) > 0
            AND TRIM(COALESCE(t.recipe_name, '')) <> ''
            AND t.item_id = ANY($1::bigint[])`,
        [itemIds],
      ),
      q(`SELECT id, name FROM public.units`),
      q(`SELECT id, name FROM public.items WHERE id = ANY($1::bigint[])`, [itemIds]),
    ]);

    const unitNameById = new Map((unitRes?.rows || []).map((u) => [String(u.id), u.name || ""]));
    const itemNameById = new Map((itemRes?.rows || []).map((it) => [String(it.id), it.name || ""]));

    // Group actual transactions per (item_id, batch)
    const rowsByItem = new Map();
    for (const r of actualRes?.rows || []) {
      const iKey = String(r.item_id || "");
      if (!rowsByItem.has(iKey)) rowsByItem.set(iKey, []);
      rowsByItem.get(iKey).push(r);
    }

    const toComparisonBase = (quantity, unitId, unitName) => {
      const qty = Number(quantity);
      if (!Number.isFinite(qty) || qty <= 0) return null;
      const meta = resolveUnitMeta(unitName);
      if (meta) {
        const baseLabel = meta.family === "mass" ? "g" : meta.family === "volume" ? "ml" : "pcs";
        return {
          qty: qty * meta.toBase,
          family: meta.family,
          unitLabel: baseLabel,
        };
      }
      const norm = normalizeUnitName(unitName);
      return {
        qty,
        family: unitId ? `id:${unitId}` : norm ? `name:${norm}` : "raw",
        unitLabel: unitName || "",
      };
    };

    const report = [];
    for (const planned of cleanRows) {
      const iKey = String(planned.itemId);
      const actualRows = rowsByItem.get(iKey) || [];
      const itemName = itemNameById.get(iKey) || `Item #${planned.itemId}`;
      const plannedUnitName = planned.unitId ? unitNameById.get(String(planned.unitId)) || "" : "";
      const fallbackActualUnitId = actualRows[0]?.unit_id || null;
      const fallbackActualUnitName =
        actualRows[0]?.unit_name ||
        (fallbackActualUnitId ? unitNameById.get(String(fallbackActualUnitId)) || "" : "");

      const plannedBase = planned.unitId
        ? toComparisonBase(planned.quantity, planned.unitId, plannedUnitName)
        : toComparisonBase(planned.quantity, fallbackActualUnitId, fallbackActualUnitName);

      let hasHistory = false;
      let minActual = null;
      let maxActual = null;
      let minThreshold = null;
      let maxThreshold = null;
      let batchCount = 0;
      let isOutside = false;

      if (actualRows.length > 0 && plannedBase) {
        const batchSums = new Map();
        for (const ar of actualRows) {
          const arUnitName =
            ar.unit_name || (ar.unit_id ? unitNameById.get(String(ar.unit_id)) || "" : "");
          const arBase = toComparisonBase(ar.quantity, ar.unit_id, arUnitName);
          if (!arBase) continue;
          if (
            arBase.family !== plannedBase.family &&
            plannedBase.family !== "raw" &&
            arBase.family !== "raw"
          ) {
            continue;
          }
          const batchKey = `${ar.txn_date}|${ar.food_timing}|${ar.location_id}|${ar.recipe_key}`;
          batchSums.set(batchKey, (batchSums.get(batchKey) || 0) + arBase.qty);
        }
        const batchVals = Array.from(batchSums.values()).filter((v) => v > 0);
        if (batchVals.length > 0) {
          hasHistory = true;
          batchCount = batchVals.length;
          minActual = Math.min(...batchVals);
          maxActual = Math.max(...batchVals);
          minThreshold = minActual * 0.8;
          maxThreshold = maxActual * 1.2;
          if (plannedBase.qty < minThreshold - 1e-9 || plannedBase.qty > maxThreshold + 1e-9) {
            isOutside = true;
          }
        }
      }

      report.push({
        itemId: planned.itemId,
        itemName,
        plannedQty: Math.round(planned.quantity * 1000) / 1000,
        plannedUnit: plannedUnitName || fallbackActualUnitName || "",
        plannedBaseQty: plannedBase ? Math.round(plannedBase.qty * 1000) / 1000 : null,
        baseUnit: plannedBase?.unitLabel || "",
        minQty: hasHistory ? Math.round(minActual * 1000) / 1000 : null,
        maxQty: hasHistory ? Math.round(maxActual * 1000) / 1000 : null,
        minThresholdQty: hasHistory ? Math.round(minThreshold * 1000) / 1000 : null,
        maxThresholdQty: hasHistory ? Math.round(maxThreshold * 1000) / 1000 : null,
        unit: plannedBase?.unitLabel || plannedUnitName || "",
        batchCount,
        hasHistory,
        inRange: !hasHistory || !isOutside,
      });
    }

    const warnings = report.filter((r) => !r.inRange);
    if (warnings.length > 0) {
      return {
        requiresConfirmation: true,
        recipeName: cleanName,
        hasOutOfRange: true,
        report,
        warnings,
      };
    }
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(`DELETE FROM public.recipe_planned_stock_outs WHERE recipe_key = $1`, [
      recipeKey,
    ]);
    for (const row of cleanRows) {
      await client.query(
        `INSERT INTO public.recipe_planned_stock_outs
           (recipe_key, recipe_name, item_id, category_id, quantity, unit_id, updated_by, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, now())`,
        [
          recipeKey,
          cleanName,
          row.itemId,
          row.categoryId,
          row.quantity,
          row.unitId,
          userId || null,
        ],
      );
    }
    await client.query("COMMIT");
  } catch (txErr) {
    await client.query("ROLLBACK").catch(() => {});
    throw txErr;
  } finally {
    client.release();
  }

  const saved = await getPlannedStockOutForRecipe({ recipeName: cleanName });
  let approxRecipePrice = null;
  if (saved.items.length > 0) {
    const itemIds = [...new Set(saved.items.map((it) => Number(it.itemId)).filter((id) => id > 0))];
    if (itemIds.length > 0) {
      const [purchasedApproxRes, expenseApproxRes] = await Promise.all([
        q(
          `SELECT DISTINCT ON (m.item_id)
                  m.item_id,
                  COALESCE(NULLIF(m.approximate_cost, 0), NULLIF(e.total_cost, 0))::float8 AS approx_cost,
                  COALESCE(NULLIF(m.quantity, 0), NULLIF(m.purchased_quantity, 0), NULLIF(e.quantity, 0))::float8 AS qty,
                  COALESCE(u.name, pu.name, eu.name) AS unit_name
             FROM (SELECT * FROM public.marketing_list_items WHERE COALESCE(is_deleted, FALSE) = FALSE) m
             LEFT JOIN (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e ON e.id = m.expense_id
             LEFT JOIN public.units pu ON pu.id = m.purchased_unit_id
             LEFT JOIN public.units u ON u.id = m.unit_id
             LEFT JOIN public.units eu ON eu.id = e.unit_id
            WHERE m.status = 'purchased'
              AND m.item_id = ANY($1::bigint[])
              AND COALESCE(NULLIF(m.approximate_cost, 0), NULLIF(e.total_cost, 0), 0) > 0
            ORDER BY m.item_id,
                     (COALESCE(NULLIF(m.quantity, 0), NULLIF(m.purchased_quantity, 0), NULLIF(e.quantity, 0), 0) > 0) DESC,
                     m.purchase_date DESC,
                     m.updated_at DESC,
                     m.id DESC`,
          [itemIds],
        ).catch(() => ({ rows: [] })),
        q(
          `SELECT DISTINCT ON (e.item_id)
                  e.item_id,
                  e.total_cost::float8 AS approx_cost,
                  e.quantity::float8 AS qty,
                  u.name AS unit_name
             FROM (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e
             LEFT JOIN public.units u ON u.id = e.unit_id
            WHERE e.item_id = ANY($1::bigint[])
              AND COALESCE(e.total_cost, 0) > 0
              AND COALESCE(e.quantity, 0) > 0
            ORDER BY e.item_id, e.expense_date DESC, e.id DESC`,
          [itemIds],
        ).catch(() => ({ rows: [] })),
      ]);

      const priceMap = new Map();
      for (const row of purchasedApproxRes?.rows || []) {
        const id = String(row.item_id || "");
        const c = Number(row.approx_cost || 0);
        const qVal = Number(row.qty || 0);
        if (id && c > 0 && qVal > 0)
          priceMap.set(id, { unitPrice: c / qVal, unitName: row.unit_name || "" });
      }
      for (const row of expenseApproxRes?.rows || []) {
        const id = String(row.item_id || "");
        if (!id || priceMap.has(id)) continue;
        const c = Number(row.approx_cost || 0);
        const qVal = Number(row.qty || 0);
        if (c > 0 && qVal > 0)
          priceMap.set(id, { unitPrice: c / qVal, unitName: row.unit_name || "" });
      }

      let total = 0;
      let matchedCount = 0;
      for (const it of saved.items) {
        const pInfo = priceMap.get(String(it.itemId || ""));
        if (!pInfo) continue;
        const converted = convertQty(it.quantity, it.unitId, it.unitName, null, pInfo.unitName);
        if (converted === null) continue;
        total += converted * pInfo.unitPrice;
        matchedCount += 1;
      }
      if (matchedCount > 0) {
        approxRecipePrice = Math.round(total * 100) / 100;
      }
    }
  }
  return {
    recipeName: cleanName,
    count: saved.items.length,
    approxRecipePrice,
    items: saved.items,
  };
}

