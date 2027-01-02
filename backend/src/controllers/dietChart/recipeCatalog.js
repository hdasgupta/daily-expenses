/**
 * @file backend/src/controllers/dietChart/recipeCatalog.js
 * @description Static recipe catalog loading, snapshot normalization, unit conversion, feedback schema, and listRecipes.
 */

import { q } from "../../db/index.js";
import { todayIso } from "../../utils/dates.js";
import {
  STATIC_RECIPES_VERSION,
  ensureMongoRecipesLoaded,
  getStaticRecipesVersion,
  refreshMongoRecipeCache,
  searchRecipesInMongo,
  staticRecipes,
  staticRecipesById,
  staticRecipesByName,
  staticRecipesLowerNames,
} from "../../services/mongoRecipeStore.js";
import {
  isPaginatedRecipeRequest,
  parseRecipeQueryParams,
  sortAndPaginateEnrichedRecipes,
} from "./recipeCatalogPagination.js";

export {
  STATIC_RECIPES_VERSION,
  ensureMongoRecipesLoaded,
  getStaticRecipesVersion,
  refreshMongoRecipeCache,
  staticRecipes,
  staticRecipesById,
  staticRecipesByName,
  staticRecipesLowerNames,
};

export function normalizeRecipeSnapshot(snapshot, recipeId = null) {
  let parsed = snapshot;
  if (typeof parsed === "string") {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      parsed = null;
    }
  }
  if (parsed && typeof parsed === "object" && parsed.name) {
    const fallback =
      (parsed.id && staticRecipesById.get(String(parsed.id))) ||
      staticRecipesByName.get(
        String(parsed.name || "")
          .trim()
          .toLowerCase(),
      ) ||
      null;
    if (fallback) {
      return {
        ...fallback,
        ...parsed,
        ingredients:
          Array.isArray(parsed.ingredients) && parsed.ingredients.length
            ? parsed.ingredients
            : fallback.ingredients || [],
        steps:
          Array.isArray(parsed.steps) && parsed.steps.length ? parsed.steps : fallback.steps || [],
      };
    }
    return parsed;
  }
  if (recipeId && staticRecipesById.has(String(recipeId))) {
    return staticRecipesById.get(String(recipeId));
  }
  return (
    parsed || { name: "Recipe", category: "Other", region: "Indian", ingredients: [], steps: [] }
  );
}

export const RECIPE_UNIT_FAMILY = {
  kg: { family: "mass", toBase: 1000 },
  kilogram: { family: "mass", toBase: 1000 },
  kilograms: { family: "mass", toBase: 1000 },
  kilo: { family: "mass", toBase: 1000 },
  g: { family: "mass", toBase: 1 },
  gm: { family: "mass", toBase: 1 },
  gms: { family: "mass", toBase: 1 },
  gram: { family: "mass", toBase: 1 },
  grams: { family: "mass", toBase: 1 },
  l: { family: "volume", toBase: 1000 },
  ltr: { family: "volume", toBase: 1000 },
  liter: { family: "volume", toBase: 1000 },
  liters: { family: "volume", toBase: 1000 },
  litre: { family: "volume", toBase: 1000 },
  litres: { family: "volume", toBase: 1000 },
  ml: { family: "volume", toBase: 1 },
  milliliter: { family: "volume", toBase: 1 },
  millilitre: { family: "volume", toBase: 1 },
  milliliters: { family: "volume", toBase: 1 },
  millilitres: { family: "volume", toBase: 1 },
};

export function convertRecipeUnitQty(qty, fromUnitName, toUnitName) {
  const n = Number(qty);
  if (!Number.isFinite(n) || n <= 0) return null;
  const fNorm = String(fromUnitName || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z]/g, "");
  const tNorm = String(toUnitName || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z]/g, "");
  if (!fNorm && !tNorm) return n;
  if (fNorm === tNorm) return n;
  const fMeta = RECIPE_UNIT_FAMILY[fNorm];
  const tMeta = RECIPE_UNIT_FAMILY[tNorm];
  if (fMeta && tMeta && fMeta.family === tMeta.family) {
    return (n * fMeta.toBase) / tMeta.toBase;
  }
  return null;
}

let recipeFeedbackTableReady = false;
export async function ensureRecipeFeedbackTable() {
  if (recipeFeedbackTableReady) return;
  await q(`
    CREATE TABLE IF NOT EXISTS public.recipe_feedback (
      recipe_id TEXT PRIMARY KEY,
      recipe_name TEXT NOT NULL,
      status VARCHAR(16) NOT NULL DEFAULT 'none' CHECK (status IN ('none', 'like', 'dislike')),
      updated_by BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
  recipeFeedbackTableReady = true;
}

export async function listRecipes(req, res) {
  res.set("Cache-Control", "private, no-cache");
  try {
    const userId = req.user?.id || null;
    await ensureRecipeFeedbackTable().catch(() => {});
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
      q(
        `SELECT DISTINCT recipe_key
           FROM public.recipe_planned_stock_outs`,
      ).catch(() => ({ rows: [] })),
      q(
        `SELECT recipe_id, LOWER(TRIM(recipe_name)) AS recipe_name, status
             FROM public.recipe_feedback`,
      ).catch(() => ({ rows: [] })),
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
           SELECT lb.recipe_key,
                  t.item_id,
                  SUM(t.quantity)::float8 AS qty,
                  u.name AS unit_name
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
        `SELECT p.recipe_key,
                p.item_id,
                p.quantity::float8 AS qty,
                u.name AS unit_name
           FROM public.recipe_planned_stock_outs p
           LEFT JOIN public.units u ON u.id = p.unit_id`,
      ).catch(() => ({ rows: [] })),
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
                  u.name AS unit_name
             FROM (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e
             LEFT JOIN public.units u ON u.id = e.unit_id
            WHERE e.item_id IS NOT NULL
              AND COALESCE(e.total_cost, 0) > 0
              AND COALESCE(e.quantity, 0) > 0
            ORDER BY e.item_id, e.expense_date DESC, e.id DESC`,
      ).catch(() => ({ rows: [] })),
    ]);

    const stockOutRecipeSet = new Set(
      (stockOutResult?.rows || [])
        .map((r) =>
          String(r.recipe_name || "")
            .trim()
            .toLowerCase(),
        )
        .filter(Boolean),
    );
    const plannedStockOutSet = new Set(
      (plannedStockOutResult?.rows || [])
        .map((r) =>
          String(r.recipe_key || "")
            .trim()
            .toLowerCase(),
        )
        .filter(Boolean),
    );

    const approxPriceByItemId = new Map();
    for (const row of purchasedApproxRes?.rows || []) {
      const itemId = String(row.item_id || "");
      const approxCost = Number(row.approx_cost || 0);
      const qty = Number(row.qty || 0);
      if (itemId && approxCost > 0 && qty > 0) {
        approxPriceByItemId.set(itemId, {
          unitPrice: approxCost / qty,
          unitName: row.unit_name || "",
        });
      }
    }
    for (const row of expenseApproxRes?.rows || []) {
      const itemId = String(row.item_id || "");
      if (!itemId || approxPriceByItemId.has(itemId)) continue;
      const approxCost = Number(row.approx_cost || 0);
      const qty = Number(row.qty || 0);
      if (approxCost > 0 && qty > 0) {
        approxPriceByItemId.set(itemId, {
          unitPrice: approxCost / qty,
          unitName: row.unit_name || "",
        });
      }
    }

    const approxRecipePriceByKey = new Map();
    const recipeMatchedCount = new Map();
    const recipesWithLatestStockOut = new Set();
    for (const row of stockOutBatchItemsRes?.rows || []) {
      const rKey = String(row.recipe_key || "")
        .trim()
        .toLowerCase();
      if (rKey) recipesWithLatestStockOut.add(rKey);
      const pInfo = approxPriceByItemId.get(String(row.item_id || ""));
      if (!rKey || !pInfo) continue;
      const converted = convertRecipeUnitQty(row.qty, row.unit_name, pInfo.unitName);
      if (converted === null) continue;
      const prev = approxRecipePriceByKey.get(rKey) || 0;
      approxRecipePriceByKey.set(rKey, prev + converted * pInfo.unitPrice);
      recipeMatchedCount.set(rKey, (recipeMatchedCount.get(rKey) || 0) + 1);
    }
    for (const row of plannedStockOutItemsRes?.rows || []) {
      const rKey = String(row.recipe_key || "")
        .trim()
        .toLowerCase();
      if (!rKey || recipesWithLatestStockOut.has(rKey)) continue;
      const pInfo = approxPriceByItemId.get(String(row.item_id || ""));
      if (!pInfo) continue;
      const converted = convertRecipeUnitQty(row.qty, row.unit_name, pInfo.unitName);
      if (converted === null) continue;
      const prev = approxRecipePriceByKey.get(rKey) || 0;
      approxRecipePriceByKey.set(rKey, prev + converted * pInfo.unitPrice);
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
    const paginatedMode = isPaginatedRecipeRequest(req.query);
    const enrichRecipe = (recipe, lowerName) => {
      const idStr = String(recipe.id);
      const idStats = byId.get(idStr) || { total: 0, user: 0 };
      const nameStats = byName.get(lowerName) || { total: 0, user: 0 };
      const idMealStats = byIdMeal.get(idStr) || {};
      const nameMealStats = byNameMeal.get(lowerName) || {};
      const usageByMeal = {};
      for (const mKey of new Set([...Object.keys(idMealStats), ...Object.keys(nameMealStats)])) {
        const count = Math.max(idMealStats[mKey] || 0, nameMealStats[mKey] || 0);
        if (count > 0) usageByMeal[mKey] = count;
      }
      const idMwStats = byIdMealWeekday.get(idStr) || {};
      const nameMwStats = byNameMealWeekday.get(lowerName) || {};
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
        hasRecentStockOut: stockOutRecipeSet.has(lowerName),
        hasPlannedStockOut: plannedStockOutSet.has(lowerName),
        approxRecipePrice: recipeMatchedCount.get(lowerName)
          ? Math.round((approxRecipePriceByKey.get(lowerName) || 0) * 100) / 100
          : null,
        feedback: feedbackById.get(idStr) || feedbackByName.get(lowerName) || "none",
      };
    };

    if (paginatedMode) {
      const params = parseRecipeQueryParams(req.query);
      const mongoRes = await searchRecipesInMongo(params);
      const enriched = mongoRes.items.map((r) =>
        enrichRecipe(r, String(r.name || "").trim().toLowerCase()),
      );
      return res.json(sortAndPaginateEnrichedRecipes(enriched, params, mongoRes));
    }

    const etag = `W/"recipes-${STATIC_RECIPES_VERSION}-${userId || "anon"}-${usageResult.rows.length}-${stockOutRecipeSet.size}-${plannedStockOutSet.size}-${feedbackHash >>> 0}-${approxSig >>> 0}-${signatureHash >>> 0}"`;
    res.set("ETag", etag);
    if (req.headers["if-none-match"] === etag) {
      return res.status(304).end();
    }

    const used = [];
    const unused = [];
    for (let i = 0; i < staticRecipes.length; i += 1) {
      const item = enrichRecipe(staticRecipes[i], staticRecipesLowerNames[i]);
      if (item.usageCount > 0 || item.userUsageCount > 0) {
        used.push(item);
      } else {
        unused.push(item);
      }
    }

    if (used.length > 1) {
      used.sort((a, b) => {
        if (b.usageCount !== a.usageCount) return b.usageCount - a.usageCount;
        if (b.userUsageCount !== a.userUsageCount) return b.userUsageCount - a.userUsageCount;
        return String(a.name || "").localeCompare(String(b.name || ""));
      });
    }

    return res.json(used.length ? [...used, ...unused] : unused);
  } catch {
    return res.json(staticRecipes);
  }
}

const readOnlyRecipeResponse = (_req, res) =>
  res.status(405).json({
    error:
      "The recipe catalogue is read-only. Update backend/src/data/recipes.json and redeploy to change recipes.",
  });
export const createRecipe = readOnlyRecipeResponse;
export const updateRecipe = readOnlyRecipeResponse;
export const deleteRecipe = readOnlyRecipeResponse;

