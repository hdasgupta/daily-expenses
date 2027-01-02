/**
 * @file backend/src/controllers/dietChart/recipeEnrichmentCache.js
 * @description Short-TTL per-user PostgreSQL enrichment cache for GET /recipes (usage, stock-outs, feedback, approx prices).
 * @exports getRecipeEnrichment, invalidateRecipeEnrichmentCache, enrichRecipeItem
 */

import { q } from "../../db/index.js";

const ENRICHMENT_TTL_MS = 60 * 1000;
const cacheByUser = new Map();
const inFlightByUser = new Map();

export function invalidateRecipeEnrichmentCache() {
  cacheByUser.clear();
}

async function loadRecipeEnrichmentFromDb(userId, ensureFeedbackTable, convertUnitQty) {
  await ensureFeedbackTable().catch(() => {});
  const [
    usageResult,
    stockOutResult,
    plannedStockOutResult,
    feedbackResult,
    stockOutBatchItemsRes,
    plannedStockOutItemsRes,
    purchasedApproxRes,
    expenseApproxRes,
  ] = await Promise.all([
    q(
      `SELECT COALESCE(recipe_snapshot->>'id', '') AS recipe_id,
                LOWER(COALESCE(recipe_snapshot->>'name', '')) AS recipe_name,
                COALESCE(meal, '') AS meal,
                EXTRACT(DOW FROM chart_date)::int AS weekday,
                COUNT(*)::int AS total_count,
                COUNT(*) FILTER (WHERE user_id = $1)::int AS user_count
           FROM (SELECT * FROM public.food_chart_entries WHERE COALESCE(is_deleted, FALSE) = FALSE) food_chart_entries
          GROUP BY COALESCE(recipe_snapshot->>'id', ''),
                   LOWER(COALESCE(recipe_snapshot->>'name', '')),
                   COALESCE(meal, ''),
                   EXTRACT(DOW FROM chart_date)::int`,
      [userId],
    ),
    q(
      `SELECT DISTINCT LOWER(TRIM(recipe_name)) AS recipe_name
           FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) inventory_transactions
          WHERE txn_type = 'stock_out'
            AND COALESCE(quantity, 0) > 0
            AND recipe_name IS NOT NULL
            AND TRIM(recipe_name) <> ''`,
    ).catch(() => ({ rows: [] })),
    q(`SELECT DISTINCT recipe_key FROM public.recipe_planned_stock_outs`).catch(() => ({ rows: [] })),
    q(`SELECT recipe_id, LOWER(TRIM(recipe_name)) AS recipe_name, status FROM public.recipe_feedback`).catch(
      () => ({ rows: [] }),
    ),
    q(
      `WITH latest_batch AS (
           SELECT DISTINCT ON (LOWER(TRIM(recipe_name)))
                  LOWER(TRIM(recipe_name)) AS recipe_key,
                  txn_date,
                  COALESCE(food_timing, '') AS food_timing
             FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) inventory_transactions
            WHERE txn_type = 'stock_out'
              AND COALESCE(quantity, 0) > 0
              AND recipe_name IS NOT NULL
              AND TRIM(recipe_name) <> ''
            ORDER BY LOWER(TRIM(recipe_name)), txn_date DESC, id DESC
         )
         SELECT lb.recipe_key, t.item_id, SUM(t.quantity)::float8 AS qty, u.name AS unit_name
           FROM latest_batch lb
           JOIN (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) t
             ON LOWER(TRIM(t.recipe_name)) = lb.recipe_key
            AND t.txn_type = 'stock_out'
            AND COALESCE(t.quantity, 0) > 0
            AND t.txn_date = lb.txn_date
            AND COALESCE(t.food_timing, '') = lb.food_timing
           LEFT JOIN public.units u ON u.id = t.unit_id
          GROUP BY lb.recipe_key, t.item_id, u.name`,
    ).catch(() => ({ rows: [] })),
    q(
      `SELECT p.recipe_key, p.item_id, p.quantity::float8 AS qty, u.name AS unit_name
         FROM public.recipe_planned_stock_outs p
         LEFT JOIN public.units u ON u.id = p.unit_id
        WHERE COALESCE(p.quantity, 0) > 0`,
    ).catch(() => ({ rows: [] })),
    q(
      `SELECT DISTINCT ON (m.item_id)
              m.item_id,
              COALESCE(m.purchased_quantity, m.quantity)::float8 AS qty,
              u.name AS unit_name,
              COALESCE(e.total_cost, m.approximate_cost)::float8 AS approx_cost
         FROM (SELECT * FROM public.marketing_list_items WHERE COALESCE(is_deleted, FALSE) = FALSE) m
         LEFT JOIN (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e ON e.id = m.expense_id
         LEFT JOIN public.units u ON u.id = COALESCE(m.purchased_unit_id, m.unit_id)
        WHERE m.item_id IS NOT NULL
          AND LOWER(COALESCE(m.status, '')) = 'purchased'
          AND COALESCE(e.total_cost, m.approximate_cost, 0) > 0
          AND COALESCE(m.purchased_quantity, m.quantity, 0) > 0
        ORDER BY m.item_id, m.purchase_date DESC NULLS LAST, m.id DESC`,
    ).catch(() => ({ rows: [] })),
    q(
      `SELECT DISTINCT ON (e.item_id)
              e.item_id,
              e.quantity::float8 AS qty,
              u.name AS unit_name,
              e.total_cost::float8 AS approx_cost
         FROM (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e
         LEFT JOIN public.units u ON u.id = e.unit_id
        WHERE e.item_id IS NOT NULL
          AND COALESCE(e.total_cost, 0) > 0
          AND COALESCE(e.quantity, 0) > 0
        ORDER BY e.item_id, e.expense_date DESC, e.id DESC`,
    ).catch(() => ({ rows: [] })),
  ]);

  const stockOutRecipeSet = new Set(
    (stockOutResult?.rows || []).map((r) => String(r.recipe_name || "").trim().toLowerCase()).filter(Boolean),
  );
  const plannedStockOutSet = new Set(
    (plannedStockOutResult?.rows || []).map((r) => String(r.recipe_key || "").trim().toLowerCase()).filter(Boolean),
  );

  const approxPriceByItemId = new Map();
  for (const row of purchasedApproxRes?.rows || []) {
    const itemId = String(row.item_id || "");
    const approxCost = Number(row.approx_cost || 0);
    const qty = Number(row.qty || 0);
    if (itemId && approxCost > 0 && qty > 0) {
      approxPriceByItemId.set(itemId, { unitPrice: approxCost / qty, unitName: row.unit_name || "" });
    }
  }
  for (const row of expenseApproxRes?.rows || []) {
    const itemId = String(row.item_id || "");
    if (!itemId || approxPriceByItemId.has(itemId)) continue;
    const approxCost = Number(row.approx_cost || 0);
    const qty = Number(row.qty || 0);
    if (approxCost > 0 && qty > 0) {
      approxPriceByItemId.set(itemId, { unitPrice: approxCost / qty, unitName: row.unit_name || "" });
    }
  }

  const approxRecipePriceByKey = new Map();
  const recipeMatchedCount = new Map();
  const recipesWithLatestStockOut = new Set();
  for (const row of stockOutBatchItemsRes?.rows || []) {
    const rKey = String(row.recipe_key || "").trim().toLowerCase();
    if (rKey) recipesWithLatestStockOut.add(rKey);
    const pInfo = approxPriceByItemId.get(String(row.item_id || ""));
    if (!rKey || !pInfo) continue;
    const converted = convertUnitQty(row.qty, row.unit_name, pInfo.unitName);
    if (converted === null) continue;
    approxRecipePriceByKey.set(rKey, (approxRecipePriceByKey.get(rKey) || 0) + converted * pInfo.unitPrice);
    recipeMatchedCount.set(rKey, (recipeMatchedCount.get(rKey) || 0) + 1);
  }
  for (const row of plannedStockOutItemsRes?.rows || []) {
    const rKey = String(row.recipe_key || "").trim().toLowerCase();
    if (!rKey || recipesWithLatestStockOut.has(rKey)) continue;
    const pInfo = approxPriceByItemId.get(String(row.item_id || ""));
    if (!pInfo) continue;
    const converted = convertUnitQty(row.qty, row.unit_name, pInfo.unitName);
    if (converted === null) continue;
    approxRecipePriceByKey.set(rKey, (approxRecipePriceByKey.get(rKey) || 0) + converted * pInfo.unitPrice);
    recipeMatchedCount.set(rKey, (recipeMatchedCount.get(rKey) || 0) + 1);
  }

  const feedbackById = new Map();
  const feedbackByName = new Map();
  let feedbackSig = "";
  for (const row of feedbackResult?.rows || []) {
    const st = ["like", "dislike"].includes(row.status) ? row.status : "none";
    if (row.recipe_id) feedbackById.set(String(row.recipe_id), st);
    if (row.recipe_name) feedbackByName.set(String(row.recipe_name), st);
    feedbackSig += `${row.recipe_id}:${st}|`;
  }

  let signatureHash = 0;
  const byId = new Map();
  const byName = new Map();
  const byIdMeal = new Map();
  const byNameMeal = new Map();
  const byIdMealWeekday = new Map();
  const byNameMealWeekday = new Map();

  for (const row of usageResult.rows) {
    const total = Number(row.total_count || 0);
    const userCount = Number(row.user_count || 0);
    const mealName = String(row.meal || "").trim();
    const weekday = Number.isInteger(Number(row.weekday)) ? Number(row.weekday) : null;
    const mealWeekdayKey = mealName && weekday != null ? `${mealName}|${weekday}` : "";
    const sig = `${row.recipe_id}|${row.recipe_name}|${mealName}|${weekday ?? ""}|${total}|${userCount}`;
    for (let i = 0; i < sig.length; i += 1) {
      signatureHash = ((signatureHash << 5) - signatureHash + sig.charCodeAt(i)) | 0;
    }
    if (row.recipe_id) {
      const prev = byId.get(row.recipe_id) || { total: 0, user: 0 };
      byId.set(row.recipe_id, { total: prev.total + total, user: prev.user + userCount });
      if (mealName) {
        const prevMeals = byIdMeal.get(row.recipe_id) || {};
        prevMeals[mealName] = (prevMeals[mealName] || 0) + total;
        byIdMeal.set(row.recipe_id, prevMeals);
      }
      if (mealWeekdayKey) {
        const prevMw = byIdMealWeekday.get(row.recipe_id) || {};
        prevMw[mealWeekdayKey] = (prevMw[mealWeekdayKey] || 0) + total;
        byIdMealWeekday.set(row.recipe_id, prevMw);
      }
    }
    if (row.recipe_name) {
      const prev = byName.get(row.recipe_name) || { total: 0, user: 0 };
      byName.set(row.recipe_name, { total: prev.total + total, user: prev.user + userCount });
      if (mealName) {
        const prevMeals = byNameMeal.get(row.recipe_name) || {};
        prevMeals[mealName] = (prevMeals[mealName] || 0) + total;
        byNameMeal.set(row.recipe_name, prevMeals);
      }
      if (mealWeekdayKey) {
        const prevMw = byNameMealWeekday.get(row.recipe_name) || {};
        prevMw[mealWeekdayKey] = (prevMw[mealWeekdayKey] || 0) + total;
        byNameMealWeekday.set(row.recipe_name, prevMw);
      }
    }
  }

  let feedbackHash = 0;
  for (let i = 0; i < feedbackSig.length; i += 1) {
    feedbackHash = ((feedbackHash << 5) - feedbackHash + feedbackSig.charCodeAt(i)) | 0;
  }
  let approxSig = 0;
  for (const [k, v] of approxRecipePriceByKey.entries()) {
    const s = `${k}:${v.toFixed(2)}`;
    for (let i = 0; i < s.length; i += 1) {
      approxSig = ((approxSig << 5) - approxSig + s.charCodeAt(i)) | 0;
    }
  }

  return {
    usageRowCount: usageResult.rows.length,
    stockOutRecipeSet,
    plannedStockOutSet,
    approxRecipePriceByKey,
    recipeMatchedCount,
    feedbackById,
    feedbackByName,
    byId,
    byName,
    byIdMeal,
    byNameMeal,
    byIdMealWeekday,
    byNameMealWeekday,
    signatureHash,
    feedbackHash,
    approxSig,
  };
}

export async function getRecipeEnrichment(userId, ensureFeedbackTable, convertUnitQty, { forceFresh = false } = {}) {
  const key = String(userId || "anon");
  const now = Date.now();
  if (!forceFresh) {
    const hit = cacheByUser.get(key);
    if (hit && hit.expiresAt > now) {
      return hit.data;
    }
    if (inFlightByUser.has(key)) {
      return inFlightByUser.get(key);
    }
  }

  const promise = loadRecipeEnrichmentFromDb(userId, ensureFeedbackTable, convertUnitQty)
    .then((data) => {
      if (cacheByUser.size >= 40) {
        const oldestKey = cacheByUser.keys().next().value;
        if (oldestKey) cacheByUser.delete(oldestKey);
      }
      cacheByUser.set(key, { data, expiresAt: Date.now() + ENRICHMENT_TTL_MS });
      return data;
    })
    .finally(() => {
      inFlightByUser.delete(key);
    });

  inFlightByUser.set(key, promise);
  return promise;
}

export function enrichRecipeItem(recipe, lowerName, e) {
  const idStr = String(recipe.id);
  const idStats = e.byId.get(idStr) || { total: 0, user: 0 };
  const nameStats = e.byName.get(lowerName) || { total: 0, user: 0 };
  const idMealStats = e.byIdMeal.get(idStr) || {};
  const nameMealStats = e.byNameMeal.get(lowerName) || {};
  const usageByMeal = {};
  for (const mKey of new Set([...Object.keys(idMealStats), ...Object.keys(nameMealStats)])) {
    const count = Math.max(idMealStats[mKey] || 0, nameMealStats[mKey] || 0);
    if (count > 0) usageByMeal[mKey] = count;
  }
  const idMwStats = e.byIdMealWeekday.get(idStr) || {};
  const nameMwStats = e.byNameMealWeekday.get(lowerName) || {};
  const usageByMealWeekday = {};
  for (const mwKey of new Set([...Object.keys(idMwStats), ...Object.keys(nameMwStats)])) {
    const count = Math.max(idMwStats[mwKey] || 0, nameMwStats[mwKey] || 0);
    if (count > 0) usageByMealWeekday[mwKey] = count;
  }
  const usageCount = Math.max(idStats.total, nameStats.total);
  const userUsageCount = Math.max(idStats.user, nameStats.user);
  return {
    ...recipe,
    usageCount,
    userUsageCount,
    usageByMeal,
    usageByMealWeekday,
    hasRecentStockOut: e.stockOutRecipeSet.has(lowerName),
    hasPlannedStockOut: e.plannedStockOutSet.has(lowerName),
    approxRecipePrice: e.recipeMatchedCount.get(lowerName)
      ? Math.round((e.approxRecipePriceByKey.get(lowerName) || 0) * 100) / 100
      : null,
    feedback: e.feedbackById.get(idStr) || e.feedbackByName.get(lowerName) || "none",
  };
}
