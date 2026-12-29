/**
 * @file backend/src/controllers/dietChartController.js
 * @description Express request controller for Diet Chart Controller.
 * @exports listRecipes, createRecipe, updateRecipe, deleteRecipe, listDietChart, addDietChartEntry, +12 more
 */

import { assertEditorCanModifyRecord, assertEditorCanModifyRecords } from "../middleware/auth.js";
import { isOneWeekOldOrOlder, todayIso } from "../utils/dates.js";
import {
  buildDietChartRecipeExcel,
  enumerateDateRange,
} from "../services/dietChartRecipeExcelService.js";
import { buildDietChartRecipeHtml } from "../services/dietChartRecipeHtmlService.js";
import { buildInteractiveHtmlReport } from "../services/interactiveTableHtmlService.js";
import {
  getPlannedStockOutForRecipe,
  listDietChartStockOuts,
} from "../services/inventoryService.js";
import { listHolidays } from "../models/holidayModel.js";
import { readFileSync } from "node:fs";
import { q } from "../db/index.js";
import {
  doesLocationMatch,
  doesRequestMatchRecipe,
  isWithinThreeDayRequestWindow,
} from "../utils/recipeMatch.js";
import { recordLocationGpsSelection } from "./marketingController.js";
import {
  markRecipeYouTubeVideoUnmatching,
  searchRecipeOnYouTube,
} from "../services/youtubeRecipeSearchService.js";

// The recipe catalogue is version-controlled project data. Update recipes.json and redeploy to change it.
const staticRecipes = JSON.parse(
  readFileSync(new URL("../data/recipes.json", import.meta.url), "utf8"),
);
const staticRecipesById = new Map(staticRecipes.map((r) => [String(r.id), r]));
const staticRecipesLowerNames = staticRecipes.map((r) =>
  String(r.name || "")
    .trim()
    .toLowerCase(),
);
const staticRecipesByName = new Map(
  staticRecipes.map((r, idx) => [staticRecipesLowerNames[idx], r]),
);
const STATIC_RECIPES_VERSION = `${staticRecipes.length}-${staticRecipes[staticRecipes.length - 1]?.id || "0"}`;

function normalizeRecipeSnapshot(snapshot, recipeId = null) {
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

const RECIPE_UNIT_FAMILY = {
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

function convertRecipeUnitQty(qty, fromUnitName, toUnitName) {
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
async function ensureRecipeFeedbackTable() {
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
    const etag = `W/"recipes-${STATIC_RECIPES_VERSION}-${userId || "anon"}-${usageResult.rows.length}-${stockOutRecipeSet.size}-${plannedStockOutSet.size}-${feedbackHash >>> 0}-${approxSig >>> 0}-${signatureHash >>> 0}"`;
    res.set("ETag", etag);
    if (req.headers["if-none-match"] === etag) {
      return res.status(304).end();
    }

    const used = [];
    const unused = [];

    for (let i = 0; i < staticRecipes.length; i += 1) {
      const recipe = staticRecipes[i];
      const idStats = byId.get(String(recipe.id)) || { total: 0, user: 0 };
      const nameStats = byName.get(staticRecipesLowerNames[i]) || { total: 0, user: 0 };
      const idMealStats = byIdMeal.get(String(recipe.id)) || {};
      const nameMealStats = byNameMeal.get(staticRecipesLowerNames[i]) || {};
      const usageByMeal = {};
      for (const mKey of new Set([...Object.keys(idMealStats), ...Object.keys(nameMealStats)])) {
        const count = Math.max(idMealStats[mKey] || 0, nameMealStats[mKey] || 0);
        if (count > 0) usageByMeal[mKey] = count;
      }
      const idMwStats = byIdMealWeekday.get(String(recipe.id)) || {};
      const nameMwStats = byNameMealWeekday.get(staticRecipesLowerNames[i]) || {};
      const usageByMealWeekday = {};
      for (const mwKey of new Set([...Object.keys(idMwStats), ...Object.keys(nameMwStats)])) {
        const count = Math.max(idMwStats[mwKey] || 0, nameMwStats[mwKey] || 0);
        if (count > 0) usageByMealWeekday[mwKey] = count;
      }
      const usageCount = Math.max(idStats.total, nameStats.total);
      const userUsageCount = Math.max(idStats.user, nameStats.user);
      const item = {
        ...recipe,
        usageCount,
        userUsageCount,
        usageByMeal,
        usageByMealWeekday,
        hasRecentStockOut: stockOutRecipeSet.has(staticRecipesLowerNames[i]),
        hasPlannedStockOut: plannedStockOutSet.has(staticRecipesLowerNames[i]),
        approxRecipePrice: recipeMatchedCount.get(staticRecipesLowerNames[i])
          ? Math.round((approxRecipePriceByKey.get(staticRecipesLowerNames[i]) || 0) * 100) / 100
          : null,
        feedback:
          feedbackById.get(String(recipe.id)) ||
          feedbackByName.get(staticRecipesLowerNames[i]) ||
          "none",
      };
      if (usageCount > 0 || userUsageCount > 0) {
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

export async function listDietChart(req, res) {
  res.set("Cache-Control", "private, no-cache");
  const date = String(req.query.date || "").slice(0, 10);
  const startDate = String(req.query.startDate || "").slice(0, 10);
  const endDate = String(req.query.endDate || "").slice(0, 10);
  const hasRange = /^\d{4}-\d{2}-\d{2}$/.test(startDate) && /^\d{4}-\d{2}-\d{2}$/.test(endDate);
  const locationId = String(req.query.locationId || "").trim();
  const strictLocation = String(req.query.strictLocation || "") === "true";

  if (!hasRange && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return res.status(400).json({ error: "A valid chart date or date range is required" });
  }

  const orderClause = `ORDER BY chart_date ASC,
               CASE meal
                 WHEN 'Breakfast' THEN 1
                 WHEN 'Lunch' THEN 2
                 WHEN 'Evening Snacks' THEN 3
                 ELSE 4
               END,
               sort_order,
               id`;

  const dateWhere = hasRange ? "chart_date BETWEEN $1::date AND $2::date" : "chart_date = $1::date";
  const locationParamIdx = hasRange ? "$3" : "$2";
  const baseParams = hasRange ? [startDate, endDate, locationId] : [date, locationId];

  const fceDateWhere = hasRange
    ? "fce.chart_date BETWEEN $1::date AND $2::date"
    : "fce.chart_date = $1::date";
  const fceOrderClause = orderClause.replace(/\b(chart_date|meal|sort_order|id)\b/g, "fce.$1");

  let result = await q(
    `SELECT fce.id,
            fce.chart_date::text AS date,
            fce.meal,
            fce.location_id AS "locationId",
            fce.recipe_id AS "recipeId",
            fce.recipe_snapshot AS recipe,
            fce.servings,
            fce.sort_order AS "sortOrder",
            cr.name AS "createdByRole"
       FROM (SELECT * FROM public.food_chart_entries WHERE COALESCE(is_deleted, FALSE) = FALSE) fce
       LEFT JOIN public.users cu ON cu.id = fce.user_id
       LEFT JOIN public.roles cr ON cr.id = cu.role_id
      WHERE ${fceDateWhere}
        AND (${locationParamIdx} = '' OR fce.location_id = NULLIF(${locationParamIdx}, '')::bigint OR fce.location_id IS NULL)
      ${fceOrderClause}`,
    baseParams,
  );

  // If the client auto-selected a different default location on Android vs Web
  // and that location has no entries for this date, fall back to showing all
  // planned entries for the date unless strictLocation=true was explicitly passed.
  if (!result.rows.length && locationId && !strictLocation) {
    result = await q(
      `SELECT fce.id,
              fce.chart_date::text AS date,
              fce.meal,
              fce.location_id AS "locationId",
              fce.recipe_id AS "recipeId",
              fce.recipe_snapshot AS recipe,
              fce.servings,
              fce.sort_order AS "sortOrder",
              cr.name AS "createdByRole"
         FROM (SELECT * FROM public.food_chart_entries WHERE COALESCE(is_deleted, FALSE) = FALSE) fce
         LEFT JOIN public.users cu ON cu.id = fce.user_id
         LEFT JOIN public.roles cr ON cr.id = cu.role_id
        WHERE ${fceDateWhere}
        ${fceOrderClause}`,
      hasRange ? [startDate, endDate] : [date],
    );
  }

  let acknowledgedRequests = [];
  if (result.rows.length > 0) {
    try {
      const rangeStart = hasRange ? startDate : date;
      const rangeEnd = hasRange ? endDate : date;
      const rrRes = await q(
        `SELECT rr.id,
                rr.request_date::text AS request_date,
                to_char((COALESCE(rr.acknowledged_at, rr.created_at) AT TIME ZONE 'Asia/Kolkata')::date, 'YYYY-MM-DD') AS ack_date,
                rr.diet_timing,
                rr.location_id,
                rr.recipe_id,
                rr.recipe_name,
                rr.source,
                rr.requested_by_name
           FROM public.recipe_requests rr
          WHERE rr.status = 'acknowledged'
            AND (
              rr.request_date BETWEEN ($1::date - INTERVAL '2 days')::date AND $2::date
              OR (COALESCE(rr.acknowledged_at, rr.created_at) AT TIME ZONE 'Asia/Kolkata')::date
                 BETWEEN ($1::date - INTERVAL '2 days')::date AND $2::date
            )
          ORDER BY rr.acknowledged_at DESC NULLS LAST, rr.id DESC`,
        [rangeStart, rangeEnd],
      );
      acknowledgedRequests = rrRes.rows || [];
    } catch {
      // Non-fatal if recipe_requests table does not exist yet
    }
  }

  const rows = result.rows.map((row) => {
    const normalizedRecipe = normalizeRecipeSnapshot(row.recipe, row.recipeId);
    const rowDate = String(row.date || "").slice(0, 10);
    const rowMeal = String(row.meal || "").trim().toLowerCase();
    const rowLoc = row.locationId != null ? String(row.locationId) : "";
    const entryRec = {
      recipeId: String(normalizedRecipe?.id || row.recipeId || "").trim(),
      recipeName: String(normalizedRecipe?.name || "").trim(),
    };

    const matchedReq = acknowledgedRequests.find((gr) => {
      if (!doesLocationMatch(gr.location_id, rowLoc)) return false;
      if (!doesRequestMatchRecipe(gr, entryRec)) return false;

      const reqDate = String(gr.request_date || "").slice(0, 10);
      const ackDate = String(gr.ack_date || "").slice(0, 10);
      const reqMeal = String(gr.diet_timing || "").trim().toLowerCase();

      // Match either exact requested (date, meal) OR any existing Diet Chart recipe within 3 days including today
      if (reqDate === rowDate && reqMeal === rowMeal) return true;
      return isWithinThreeDayRequestWindow(rowDate, { requestDate: reqDate, ackDate });
    });

    return {
      ...row,
      recipe: normalizedRecipe,
      requestedByGuest: Boolean(matchedReq),
      requestedByName: matchedReq?.requested_by_name || "",
      requestedRecipeName: matchedReq?.recipe_name || "",
    };
  });

  res.json(rows);
}

const ONE_WEEK_DIET_CHART_LOCK_ERROR =
  "Food chart entries that are 1 week old or older cannot be edited.";

export async function addDietChartEntry(req, res) {
  const b = req.body || {};
  const date = String(b.date || "").slice(0, 10);
  const meal = String(b.meal || "");
  const locationId = /^\d+$/.test(String(b.locationId || "").trim())
    ? String(b.locationId).trim()
    : "";
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !["Breakfast", "Lunch", "Evening Snacks", "Dinner"].includes(meal) ||
    !b.recipeId
  ) {
    return res.status(400).json({ error: "Date, meal and recipe are required" });
  }
  if (isOneWeekOldOrOlder(date)) {
    return res.status(403).json({ error: ONE_WEEK_DIET_CHART_LOCK_ERROR });
  }
  const snapshot = staticRecipes.find((recipe) => String(recipe.id) === String(b.recipeId));
  if (!snapshot) {
    return res.status(404).json({ error: "Recipe not found in the static catalogue" });
  }

  // Validate that no duplicate recipe is entered for the same date, meal timing, and location
  const numericRecipeId = /^\d+$/.test(String(b.recipeId || "").trim())
    ? String(b.recipeId).trim()
    : null;
  const duplicateCheck = await q(
    `SELECT id, recipe_snapshot->>'name' AS name
       FROM (SELECT * FROM public.food_chart_entries WHERE COALESCE(is_deleted, FALSE) = FALSE) food_chart_entries
      WHERE chart_date = $1::date
        AND meal = $2
        AND location_id IS NOT DISTINCT FROM NULLIF($3, '')::bigint
        AND (
          recipe_snapshot->>'id' = $4
          OR LOWER(TRIM(recipe_snapshot->>'name')) = LOWER(TRIM($5))
          OR ($6::bigint IS NOT NULL AND recipe_id = $6::bigint)
        )
      LIMIT 1`,
    [date, meal, locationId, String(snapshot.id), String(snapshot.name), numericRecipeId],
  );

  if (duplicateCheck.rowCount > 0) {
    return res.status(409).json({
      error: `"${snapshot.name}" is already scheduled for ${meal} on this date and location. Duplicate recipes are not allowed for the same timing.`,
    });
  }

  const servings = Math.max(0.25, Number(b.servings) || Number(snapshot.servings) || 2);
  const order = await q(
    "SELECT COALESCE(MAX(sort_order),-1)+1 AS n FROM (SELECT * FROM public.food_chart_entries WHERE COALESCE(is_deleted, FALSE) = FALSE) food_chart_entries WHERE chart_date=$1::date AND meal=$2",
    [date, meal],
  );
  const result = await q(
    `INSERT INTO public.food_chart_entries(user_id,chart_date,meal,location_id,recipe_id,recipe_snapshot,servings,sort_order)
     VALUES($1,$2::date,$3,NULLIF($4,'')::bigint,NULL,$5::jsonb,$6,$7)
     RETURNING id,chart_date::text AS date,meal,location_id AS "locationId",recipe_id AS "recipeId",recipe_snapshot AS recipe,servings,sort_order AS "sortOrder"`,
    [req.user.id, date, meal, locationId, JSON.stringify(snapshot), servings, order.rows[0].n],
  );

  if (locationId) {
    void recordLocationGpsSelection({
      locationId,
      userId: req.user?.id,
      latitude: b.latitude ?? b.lat,
      longitude: b.longitude ?? b.lng,
      source: "diet-chart-add",
    }).catch(() => {});
  }

  const row = result.rows[0];
  res.status(201).json({
    ...row,
    recipe: normalizeRecipeSnapshot(row.recipe, row.recipeId),
  });
}

export async function updateDietChartEntry(req, res) {
  try {
    await assertEditorCanModifyRecord(q, {
      table: "public.food_chart_entries",
      id: req.params.id,
      user: req.user,
      ownerColumn: "user_id",
    });
  } catch (err) {
    return res.status(err.status || 403).json({ error: err.message });
  }
  const servings = Math.max(0.25, Number(req.body?.servings) || 0);
  if (!servings) return res.status(400).json({ error: "A valid serving quantity is required" });
  const existing = await q("SELECT chart_date, meal, location_id, recipe_id, recipe_snapshot FROM (SELECT * FROM public.food_chart_entries WHERE COALESCE(is_deleted, FALSE) = FALSE) food_chart_entries WHERE id = $1", [
    req.params.id,
  ]);
  if (!existing.rowCount) return res.status(404).json({ error: "Food chart entry not found" });
  if (isOneWeekOldOrOlder(existing.rows[0].chart_date)) {
    return res.status(403).json({ error: ONE_WEEK_DIET_CHART_LOCK_ERROR });
  }
  const result = await q(
    `UPDATE public.food_chart_entries
        SET servings = $2,
            updated_by = $3,
            updated_at = now()
      WHERE id = $1
        AND COALESCE(is_deleted, FALSE) = FALSE
      RETURNING id,chart_date::text AS date,meal,location_id AS "locationId",recipe_id AS "recipeId",recipe_snapshot AS recipe,servings,sort_order AS "sortOrder"`,
    [req.params.id, servings, req.user?.id ?? null],
  );
  if (!result.rowCount) return res.status(404).json({ error: "Food chart entry not found" });
  const row = result.rows[0];
  res.json({
    ...row,
    recipe: normalizeRecipeSnapshot(row.recipe, row.recipeId),
  });
}

export async function removeDietChartEntry(req, res) {
  try {
    await assertEditorCanModifyRecord(q, {
      table: "public.food_chart_entries",
      id: req.params.id,
      user: req.user,
      ownerColumn: "user_id",
    });
  } catch (err) {
    return res.status(err.status || 403).json({ error: err.message });
  }
  const existing = await q(
    `SELECT chart_date::text AS chart_date, meal, location_id, recipe_id, recipe_snapshot
       FROM (SELECT * FROM public.food_chart_entries WHERE COALESCE(is_deleted, FALSE) = FALSE) food_chart_entries
      WHERE id = $1`,
    [req.params.id],
  );
  if (!existing.rowCount) return res.status(404).json({ error: "Food chart entry not found" });
  if (isOneWeekOldOrOlder(existing.rows[0].chart_date)) {
    return res.status(403).json({ error: ONE_WEEK_DIET_CHART_LOCK_ERROR });
  }
  const result = await q(
    `UPDATE public.food_chart_entries
        SET is_deleted = TRUE,
            deleted_by = $2,
            deleted_at = now(),
            updated_by = $2,
            updated_at = now()
      WHERE id = $1
        AND COALESCE(is_deleted, FALSE) = FALSE
      RETURNING id`,
    [req.params.id, req.user?.id ?? null],
  );
  if (!result.rowCount) return res.status(404).json({ error: "Food chart entry not found" });
  try {
    const info = existing.rows[0];
    const deletedEntry = {
      recipeId: String(info.recipe_snapshot?.id || info.recipe_id || "").trim(),
      recipeName: String(info.recipe_snapshot?.name || "").trim(),
    };
    const chartDate = String(info.chart_date || "").slice(0, 10);
    const meal = String(info.meal || "").trim().toLowerCase();
    const locId = info.location_id != null ? String(info.location_id) : "";

    if (chartDate && (deletedEntry.recipeId || deletedEntry.recipeName)) {
      const ackRes = await q(
        `SELECT id,
                request_date::text AS request_date,
                to_char((COALESCE(acknowledged_at, created_at) AT TIME ZONE 'Asia/Kolkata')::date, 'YYYY-MM-DD') AS ack_date,
                diet_timing,
                location_id,
                recipe_id,
                recipe_name,
                source
           FROM public.recipe_requests
          WHERE status = 'acknowledged'
            AND (
              request_date BETWEEN ($1::date - INTERVAL '2 days')::date AND $1::date
              OR (COALESCE(acknowledged_at, created_at) AT TIME ZONE 'Asia/Kolkata')::date
                 BETWEEN ($1::date - INTERVAL '2 days')::date AND $1::date
            )`,
        [chartDate],
      );

      const candidates = (ackRes.rows || []).filter((rr) => {
        if (!doesLocationMatch(rr.location_id, locId)) return false;
        if (!doesRequestMatchRecipe(rr, deletedEntry)) return false;
        const reqDate = String(rr.request_date || "").slice(0, 10);
        const ackDate = String(rr.ack_date || "").slice(0, 10);
        const reqMeal = String(rr.diet_timing || "").trim().toLowerCase();
        return (
          (reqDate === chartDate && reqMeal === meal) ||
          isWithinThreeDayRequestWindow(chartDate, { requestDate: reqDate, ackDate })
        );
      });

      if (candidates.length > 0) {
        const activeRes = await q(
          `SELECT chart_date::text AS chart_date,
                  meal,
                  location_id,
                  COALESCE(recipe_snapshot->>'id', '') AS recipe_id,
                  COALESCE(recipe_snapshot->>'name', '') AS recipe_name
             FROM public.food_chart_entries
            WHERE COALESCE(is_deleted, FALSE) = FALSE
              AND chart_date BETWEEN ($1::date - INTERVAL '2 days')::date AND ($1::date + INTERVAL '2 days')::date`,
          [chartDate],
        );
        const activeEntries = activeRes.rows || [];

        for (const rr of candidates) {
          const reqDate = String(rr.request_date || "").slice(0, 10);
          const ackDate = String(rr.ack_date || "").slice(0, 10);
          const reqMeal = String(rr.diet_timing || "").trim().toLowerCase();

          const stillHasActive = activeEntries.some((ae) => {
            if (!doesLocationMatch(rr.location_id, ae.location_id)) return false;
            if (!doesRequestMatchRecipe(rr, ae)) return false;
            const aeDate = String(ae.chart_date || "").slice(0, 10);
            const aeMeal = String(ae.meal || "").trim().toLowerCase();
            return (
              (aeDate === reqDate && aeMeal === reqMeal) ||
              isWithinThreeDayRequestWindow(aeDate, { requestDate: reqDate, ackDate })
            );
          });

          if (!stillHasActive) {
            await q(
              `UPDATE public.recipe_requests
                  SET status = 'rejected',
                      rejection_reason = COALESCE(NULLIF(TRIM(rejection_reason), ''), 'Removed from Diet Chart')
                WHERE id = $1::bigint
                  AND status = 'acknowledged'`,
              [rr.id],
            );
          }
        }
      }
    }
  } catch {
    // Non-fatal
  }
  res.json({ ok: true, id: result.rows[0].id });
}

export async function resetDietChartEntries(req, res) {
  const date = String(req.query?.date ?? req.body?.date ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return res.status(400).json({ error: "A valid date (YYYY-MM-DD) is required" });
  }
  if (isOneWeekOldOrOlder(date)) {
    return res.status(403).json({ error: ONE_WEEK_DIET_CHART_LOCK_ERROR });
  }
  const rawLocationId = String(req.query?.locationId ?? req.body?.locationId ?? "").trim();
  const locationId = /^\d+$/.test(rawLocationId) ? rawLocationId : "";
  const meals = ["Breakfast", "Lunch", "Evening Snacks", "Dinner"];

  const actorId = req.user?.id ?? null;
  const result = locationId
    ? await q(
        `UPDATE public.food_chart_entries
            SET is_deleted = TRUE,
                deleted_by = $4,
                deleted_at = now(),
                updated_by = $4,
                updated_at = now()
          WHERE chart_date = $1::date
            AND meal = ANY($2::text[])
            AND (location_id = $3::bigint OR location_id IS NULL)
            AND COALESCE(is_deleted, FALSE) = FALSE
          RETURNING id`,
        [date, meals, locationId, actorId],
      )
    : await q(
        `UPDATE public.food_chart_entries
            SET is_deleted = TRUE,
                deleted_by = $3,
                deleted_at = now(),
                updated_by = $3,
                updated_at = now()
          WHERE chart_date = $1::date
            AND meal = ANY($2::text[])
            AND COALESCE(is_deleted, FALSE) = FALSE
          RETURNING id`,
        [date, meals, actorId],
      );

  res.json({
    ok: true,
    deletedCount: result.rowCount,
    deletedIds: result.rows.map((r) => r.id),
  });
}

export async function restoreDietChartEntry(req, res) {
  try {
    await assertEditorCanModifyRecord(q, {
      table: "public.food_chart_entries",
      id: req.params.id,
      user: req.user,
      ownerColumn: "user_id",
    });
  } catch (err) {
    return res.status(err.status || 403).json({ error: err.message });
  }
  const result = await q(
    `UPDATE public.food_chart_entries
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
    return res.status(404).json({ error: "Deleted food chart entry not found" });
  }
  res.json({ ok: true, restored: true, id: result.rows[0].id });
}

export async function restoreDietChartEntriesBulk(req, res) {
  const b = req.body || {};
  const ids = [
    ...new Set(
      (Array.isArray(b.ids) ? b.ids : [])
        .map((id) => String(id))
        .filter((id) => /^\d+$/.test(id)),
    ),
  ];
  if (!ids.length) {
    return res.status(400).json({ error: "Entry IDs are required" });
  }
  try {
    await assertEditorCanModifyRecords(q, {
      table: "public.food_chart_entries",
      ids,
      user: req.user,
      ownerColumn: "user_id",
    });
  } catch (err) {
    return res.status(err.status || 403).json({ error: err.message });
  }
  const result = await q(
    `UPDATE public.food_chart_entries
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
    ids: result.rows.map((r) => r.id),
  });
}

export async function getRecipeMasterPreferences(req, res) {
  res.set("Cache-Control", "private, no-cache");
  const userId = req.user?.id;
  if (!userId) {
    return res.json({ searchText: "", selectedIngredients: [], category: "All" });
  }
  try {
    const result = await q(
      `SELECT search_text, selected_ingredients, category
         FROM public.recipe_master_user_preferences
        WHERE user_id = $1`,
      [userId],
    );
    const row = result.rows[0];
    return res.json({
      searchText: String(row?.search_text || ""),
      selectedIngredients: Array.isArray(row?.selected_ingredients)
        ? row.selected_ingredients.map((item) => String(item || "").trim()).filter(Boolean)
        : [],
      category: String(row?.category || "All") || "All",
    });
  } catch {
    return res.json({ searchText: "", selectedIngredients: [], category: "All" });
  }
}

export async function saveRecipeMasterPreferences(req, res) {
  const userId = req.user?.id;
  if (!userId) {
    return res.status(401).json({ error: "Authentication required" });
  }
  const searchText = String(req.body?.searchText || "").slice(0, 200);
  const selectedIngredients = Array.isArray(req.body?.selectedIngredients)
    ? req.body.selectedIngredients
        .map((item) => String(item || "").trim())
        .filter(Boolean)
        .slice(0, 50)
    : [];
  const category =
    String(req.body?.category || "All")
      .trim()
      .slice(0, 100) || "All";

  await q(
    `INSERT INTO public.recipe_master_user_preferences
       (user_id, search_text, selected_ingredients, category, updated_at)
     VALUES ($1, $2, $3::jsonb, $4, now())
     ON CONFLICT (user_id) DO UPDATE
       SET search_text = EXCLUDED.search_text,
           selected_ingredients = EXCLUDED.selected_ingredients,
           category = EXCLUDED.category,
           updated_at = now()`,
    [userId, searchText, JSON.stringify(selectedIngredients), category],
  );

  return res.json({ searchText, selectedIngredients, category });
}

const WEEKDAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];
const MEAL_ORDER = ["Breakfast", "Lunch", "Evening Snacks", "Dinner"];

export async function autoAddDietChartRecipes(req, res) {
  const b = req.body || {};
  const date = String(b.date || "").slice(0, 10);
  const locationId = /^\d+$/.test(String(b.locationId || "").trim())
    ? String(b.locationId).trim()
    : "";
  const minCount = Math.max(1, Number.parseInt(b.minCount, 10) || 5);

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return res.status(400).json({ error: "A valid chart date is required" });
  }
  if (isOneWeekOldOrOlder(date)) {
    return res.status(403).json({ error: ONE_WEEK_DIET_CHART_LOCK_ERROR });
  }

  const parsedDate = new Date(`${date}T00:00:00Z`);
  const weekdayName = WEEKDAY_NAMES[parsedDate.getUTCDay()] || "this weekday";

  // Check which meals already have at least one recipe on this date & location
  const existingRes = await q(
    `SELECT DISTINCT meal
       FROM (SELECT * FROM public.food_chart_entries WHERE COALESCE(is_deleted, FALSE) = FALSE) food_chart_entries
      WHERE chart_date = $1::date
        AND ($2 = '' OR location_id = NULLIF($2, '')::bigint OR location_id IS NULL)`,
    [date, locationId],
  );
  const existingMeals = new Set((existingRes.rows || []).map((r) => r.meal));

  const added = [];
  const skippedExisting = [];
  const noHistory = [];

  for (const meal of MEAL_ORDER) {
    if (existingMeals.has(meal)) {
      skippedExisting.push(meal);
      continue;
    }

    const histRes = await q(
      `SELECT COALESCE(recipe_snapshot->>'id', '') AS snap_id,
              LOWER(TRIM(COALESCE(recipe_snapshot->>'name', ''))) AS snap_name_lower,
              COUNT(*)::int AS total_count,
              COUNT(*) FILTER (
                WHERE $3 <> '' AND location_id = NULLIF($3, '')::bigint
              )::int AS loc_count,
              ROUND(AVG(servings)::numeric, 2) AS avg_servings,
              (ARRAY_AGG(recipe_snapshot ORDER BY chart_date DESC, id DESC))[1] AS latest_snapshot
         FROM (SELECT * FROM public.food_chart_entries WHERE COALESCE(is_deleted, FALSE) = FALSE) food_chart_entries
        WHERE EXTRACT(DOW FROM chart_date::date) = EXTRACT(DOW FROM $1::date)
          AND meal = $2
          AND chart_date <> $1::date
          AND COALESCE(recipe_snapshot->>'name', '') <> ''
        GROUP BY COALESCE(recipe_snapshot->>'id', ''),
                 LOWER(TRIM(COALESCE(recipe_snapshot->>'name', '')))
       HAVING COUNT(*) >= $4
        ORDER BY
          CASE
            WHEN ($3 <> '' AND COUNT(*) FILTER (WHERE location_id = NULLIF($3, '')::bigint) >= $4)
              THEN 0
            ELSE 1
          END ASC,
          COUNT(*) FILTER (WHERE $3 <> '' AND location_id = NULLIF($3, '')::bigint) DESC,
          COUNT(*) DESC,
          MAX(chart_date) DESC`,
      [date, meal, locationId, minCount],
    );

    const allMatches = histRes.rows || [];
    const locMatches = locationId
      ? allMatches.filter((row) => Number(row.loc_count || 0) >= minCount)
      : [];
    const selectedMatches = locMatches.length > 0 ? locMatches : allMatches;

    if (!selectedMatches.length) {
      noHistory.push(meal);
      continue;
    }

    const orderRes = await q(
      "SELECT COALESCE(MAX(sort_order),-1)+1 AS n FROM (SELECT * FROM public.food_chart_entries WHERE COALESCE(is_deleted, FALSE) = FALSE) food_chart_entries WHERE chart_date=$1::date AND meal=$2",
      [date, meal],
    );
    let nextSortOrder = Number(orderRes.rows[0]?.n || 0);
    const seenNamesInMeal = new Set();
    let mealAddedCount = 0;

    for (const match of selectedMatches) {
      const canonicalSnapshot =
        (match.snap_id && staticRecipesById.get(String(match.snap_id))) ||
        (match.snap_name_lower && staticRecipesByName.get(match.snap_name_lower)) ||
        normalizeRecipeSnapshot(match.latest_snapshot, null);

      if (!canonicalSnapshot || !canonicalSnapshot.name) {
        continue;
      }

      const normName = String(canonicalSnapshot.name).trim().toLowerCase();
      if (seenNamesInMeal.has(normName)) {
        continue;
      }
      seenNamesInMeal.add(normName);

      const servings = Math.max(
        0.25,
        Number(match.avg_servings) || Number(canonicalSnapshot.servings) || 2,
      );

      await q(
        `INSERT INTO public.food_chart_entries(user_id,chart_date,meal,location_id,recipe_id,recipe_snapshot,servings,sort_order)
         VALUES($1,$2::date,$3,NULLIF($4,'')::bigint,NULL,$5::jsonb,$6,$7)`,
        [
          req.user.id,
          date,
          meal,
          locationId,
          JSON.stringify(canonicalSnapshot),
          servings,
          nextSortOrder,
        ],
      );
      nextSortOrder += 1;
      mealAddedCount += 1;

      added.push({
        meal,
        recipeName: canonicalSnapshot.name,
        count: Number(match.loc_count >= minCount ? match.loc_count : match.total_count),
        totalCount: Number(match.total_count),
        servings,
      });
    }

    if (mealAddedCount === 0) {
      noHistory.push(meal);
    }
  }

  if (locationId) {
    void recordLocationGpsSelection({
      locationId,
      userId: req.user?.id,
      latitude: b.latitude ?? b.lat,
      longitude: b.longitude ?? b.lng,
      source: "diet_chart_auto_add",
    });
  }

  return res.json({
    date,
    weekdayName,
    minCount,
    added,
    skippedExisting,
    noHistory,
  });
}

function getSundayToSaturdayBounds(dateStr) {
  const [y, m, d] = String(dateStr).split("-").map(Number);
  const utc = Date.UTC(y, m - 1, d);
  const dow = new Date(utc).getUTCDay(); // 0 = Sun .. 6 = Sat
  const weekDates = [];
  for (let i = 0; i < 7; i += 1) {
    const dt = new Date(utc + (i - dow) * 86400000);
    weekDates.push(dt.toISOString().slice(0, 10));
  }
  return {
    weekStart: weekDates[0],
    weekEnd: weekDates[6],
    weekDates,
  };
}

function countMatchedAvailableIngredients(recipe, availableTokens) {
  if (!availableTokens.size || !Array.isArray(recipe?.ingredients)) {
    return { matched: 0, ratio: 0 };
  }
  let matched = 0;
  const total = recipe.ingredients.length || 1;
  for (const ing of recipe.ingredients) {
    const ingName = String(ing?.name || "")
      .trim()
      .toLowerCase();
    if (!ingName) continue;
    let found = availableTokens.has(ingName);
    if (!found) {
      for (const avail of availableTokens) {
        if (ingName.includes(avail) || avail.includes(ingName)) {
          found = true;
          break;
        }
      }
    }
    if (found) matched += 1;
  }
  return { matched, ratio: matched / total };
}

export async function getDietChartWeekStatus(req, res) {
  res.set("Cache-Control", "private, no-cache");
  const date = String(req.query.date || "").slice(0, 10);
  const locationId = /^\d+$/.test(String(req.query.locationId || "").trim())
    ? String(req.query.locationId).trim()
    : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return res.status(400).json({ error: "A valid chart date is required" });
  }

  const { weekStart, weekEnd } = getSundayToSaturdayBounds(date);
  const countRes = await q(
    `SELECT COUNT(*)::int AS cnt
       FROM (SELECT * FROM public.food_chart_entries WHERE COALESCE(is_deleted, FALSE) = FALSE) food_chart_entries
      WHERE chart_date BETWEEN $1::date AND $2::date
        AND ($3 = '' OR location_id = NULLIF($3, '')::bigint OR location_id IS NULL)`,
    [weekStart, weekEnd, locationId],
  );
  const count = Number(countRes.rows[0]?.cnt || 0);
  return res.json({
    weekStart,
    weekEnd,
    count,
    isEmpty: count === 0,
  });
}

export async function autoAddWeeklyDietChartRecipes(req, res) {
  const b = req.body || {};
  const date = String(b.date || "").slice(0, 10);
  const locationId = /^\d+$/.test(String(b.locationId || "").trim())
    ? String(b.locationId).trim()
    : "";

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return res.status(400).json({ error: "A valid chart date is required" });
  }

  const { weekStart, weekEnd, weekDates } = getSundayToSaturdayBounds(date);
  if (weekDates.some((d) => isOneWeekOldOrOlder(d))) {
    return res.status(403).json({ error: ONE_WEEK_DIET_CHART_LOCK_ERROR });
  }

  const existingRes = await q(
    `SELECT COUNT(*)::int AS cnt
       FROM (SELECT * FROM public.food_chart_entries WHERE COALESCE(is_deleted, FALSE) = FALSE) food_chart_entries
      WHERE chart_date BETWEEN $1::date AND $2::date
        AND ($3 = '' OR location_id = NULLIF($3, '')::bigint OR location_id IS NULL)`,
    [weekStart, weekEnd, locationId],
  );
  if (Number(existingRes.rows[0]?.cnt || 0) > 0) {
    return res.status(409).json({
      error: `Food chart for ${weekStart} to ${weekEnd} already has recipes.`,
    });
  }

  // Fetch available/planned/purchased ingredients from Marketing List around this week
  const mktRes = await q(
    `SELECT DISTINCT LOWER(TRIM(COALESCE(m.item_name, i.name, ''))) AS ing_name
       FROM (SELECT * FROM public.marketing_list_items WHERE COALESCE(is_deleted, FALSE) = FALSE) m
       LEFT JOIN public.items i ON i.id = m.item_id
      WHERE m.status <> 'removed'
        AND m.purchase_date BETWEEN ($1::date - INTERVAL '7 days') AND $2::date
        AND ($3 = '' OR m.location_id = NULLIF($3, '')::bigint OR m.location_id IS NULL)
        AND COALESCE(m.item_name, i.name, '') <> ''`,
    [weekStart, weekEnd, locationId],
  );
  const invRes = await q(
    `SELECT DISTINCT LOWER(TRIM(i.name)) AS ing_name
       FROM public.inventory_balances b
       JOIN public.items i ON i.id = b.item_id
      WHERE b.quantity_on_hand > 0
        AND ($1 = '' OR b.location_id = NULLIF($1, '')::bigint OR b.location_id IS NULL)`,
    [locationId],
  ).catch(() => ({ rows: [] }));
  const availableTokens = new Set(
    [...(mktRes.rows || []), ...(invRes.rows || [])]
      .map((r) => String(r.ing_name || "").trim())
      .filter(Boolean),
  );

  // Fetch historical weekday + meal usage outside this target week
  const histRes = await q(
    `SELECT EXTRACT(DOW FROM chart_date::date)::int AS dow,
            meal,
            COALESCE(recipe_snapshot->>'id', '') AS snap_id,
            LOWER(TRIM(COALESCE(recipe_snapshot->>'name', ''))) AS snap_name_lower,
            COUNT(*)::int AS total_count,
            COUNT(*) FILTER (
              WHERE $3 <> '' AND location_id = NULLIF($3, '')::bigint
            )::int AS loc_count,
            ROUND(AVG(servings)::numeric, 2) AS avg_servings,
            (ARRAY_AGG(recipe_snapshot ORDER BY chart_date DESC, id DESC))[1] AS latest_snapshot
       FROM (SELECT * FROM public.food_chart_entries WHERE COALESCE(is_deleted, FALSE) = FALSE) food_chart_entries
      WHERE NOT (chart_date BETWEEN $1::date AND $2::date)
        AND COALESCE(recipe_snapshot->>'name', '') <> ''
      GROUP BY EXTRACT(DOW FROM chart_date::date)::int,
               meal,
               COALESCE(recipe_snapshot->>'id', ''),
               LOWER(TRIM(COALESCE(recipe_snapshot->>'name', '')))`,
    [weekStart, weekEnd, locationId],
  );

  // Group history by "dow|meal"
  const histBySlot = new Map();
  for (const row of histRes.rows || []) {
    const key = `${row.dow}|${row.meal}`;
    if (!histBySlot.has(key)) histBySlot.set(key, []);
    histBySlot.get(key).push(row);
  }

  let addedCount = 0;
  const addedByDay = [];

  for (let dow = 0; dow < 7; dow += 1) {
    const targetDate = weekDates[dow];
    const dayAdded = [];

    for (const meal of MEAL_ORDER) {
      const candidates = histBySlot.get(`${dow}|${meal}`) || [];
      if (!candidates.length) continue;

      const enriched = [];
      for (const c of candidates) {
        const canonicalSnapshot =
          (c.snap_id && staticRecipesById.get(String(c.snap_id))) ||
          (c.snap_name_lower && staticRecipesByName.get(c.snap_name_lower)) ||
          normalizeRecipeSnapshot(c.latest_snapshot, null);
        if (!canonicalSnapshot || !canonicalSnapshot.name) continue;

        const { matched, ratio } = countMatchedAvailableIngredients(
          canonicalSnapshot,
          availableTokens,
        );
        const locCount = Number(c.loc_count || 0);
        const totalCount = Number(c.total_count || 0);
        const score =
          (locCount >= 5 ? 1000 : locCount * 20) + totalCount * 8 + matched * 30 + ratio * 50;

        enriched.push({
          row: c,
          snapshot: canonicalSnapshot,
          locCount,
          totalCount,
          matchedIngredients: matched,
          score,
        });
      }

      if (!enriched.length) continue;

      // Sort by combined history + marketing-list ingredient availability score
      enriched.sort((a, b) => b.score - a.score);

      // Prefer all recipes with >= 5 uses at this location (or overall), else pick top-scoring match
      const locHigh = locationId ? enriched.filter((e) => e.locCount >= 5) : [];
      const anyHigh = enriched.filter((e) => e.totalCount >= 5);
      const chosenList = locHigh.length ? locHigh : anyHigh.length ? anyHigh : [enriched[0]];

      const seenNames = new Set();
      let sortOrder = 0;

      for (const item of chosenList) {
        const normName = String(item.snapshot.name).trim().toLowerCase();
        if (seenNames.has(normName)) continue;
        seenNames.add(normName);

        const servings = Math.max(
          0.25,
          Number(item.row.avg_servings) || Number(item.snapshot.servings) || 2,
        );

        await q(
          `INSERT INTO public.food_chart_entries(user_id,chart_date,meal,location_id,recipe_id,recipe_snapshot,servings,sort_order)
           VALUES($1,$2::date,$3,NULLIF($4,'')::bigint,NULL,$5::jsonb,$6,$7)`,
          [
            req.user.id,
            targetDate,
            meal,
            locationId,
            JSON.stringify(item.snapshot),
            servings,
            sortOrder,
          ],
        );
        sortOrder += 1;
        addedCount += 1;
        dayAdded.push({
          meal,
          recipeName: item.snapshot.name,
          matchedIngredients: item.matchedIngredients,
        });
      }
    }

    if (dayAdded.length) {
      addedByDay.push({ date: targetDate, recipes: dayAdded });
    }
  }

  if (locationId) {
    void recordLocationGpsSelection({
      locationId,
      userId: req.user?.id,
      latitude: b.latitude ?? b.lat,
      longitude: b.longitude ?? b.lng,
      source: "diet_chart_weekly_auto_add",
    });
  }

  return res.json({
    weekStart,
    weekEnd,
    addedCount,
    availableIngredientCount: availableTokens.size,
    addedByDay,
  });
}

export async function exportWeeklyDietChartPdf(req, res) {
  const b = req.body || {};
  const rawDate = String(b.date || req.query?.date || todayIso()).slice(0, 10);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : todayIso();
  const rawLoc = String(b.locationId ?? req.query?.locationId ?? "").trim();
  const locationId = /^\d+$/.test(rawLoc) ? rawLoc : "";

  const { weekStart, weekEnd, weekDates } = getSundayToSaturdayBounds(date);

  const [entriesRes, locRes] = await Promise.all([
    locationId
      ? q(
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
              AND (location_id = $3::bigint OR location_id IS NULL)
            ORDER BY chart_date ASC, meal ASC, sort_order ASC, id ASC`,
          [weekStart, weekEnd, locationId],
        )
      : q(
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
            ORDER BY chart_date ASC, meal ASC, sort_order ASC, id ASC`,
          [weekStart, weekEnd],
        ),
    locationId
      ? q(`SELECT name FROM public.marketing_locations WHERE id = $1`, [locationId])
      : Promise.resolve({ rows: [] }),
  ]);

  const locationName = locRes.rows[0]?.name || "All locations";
  const normalizedEntries = (entriesRes.rows || []).map((row) => ({
    ...row,
    recipe: normalizeRecipeSnapshot(row.recipe, row.recipeId),
  }));

  const htmlRows = normalizedEntries.map((entry) => {
    const mealDate = String(entry.meal_date || entry.mealDate || entry.date || "").slice(0, 10);
    const mealType = String(entry.meal_type || entry.mealType || entry.slot || "Meal");
    const recipeName = String(
      entry.recipe?.name || entry.recipe_name || entry.recipeName || "Untitled",
    );
    const servings = Number(entry.servings || entry.quantity || 0);
    const notes = String(entry.notes || "").trim();
    return {
      mealDate,
      mealType,
      recipeName,
      servings: servings > 0 ? servings : "—",
      notes: notes || "—",
      _details: [
        { label: "Date", value: mealDate || "—" },
        { label: "Meal Timing", value: mealType },
        { label: "Recipe", value: recipeName },
        { label: "Servings", value: servings > 0 ? String(servings) : "—" },
        { label: "Notes", value: notes || "—" },
      ],
    };
  });

  const uniqueRecipes = new Set(htmlRows.map((r) => r.recipeName)).size;
  const html = buildInteractiveHtmlReport({
    title: `Weekly Diet Chart (${weekStart} to ${weekEnd})`,
    subtitle: locationName,
    storageKey: "weekly-diet-chart-theme",
    kpis: [
      { label: "Days Covered", value: String(weekDates.length) },
      { label: "Total Entries", value: String(htmlRows.length) },
      { label: "Unique Recipes", value: String(uniqueRecipes) },
      { label: "Location", value: locationName },
    ],
    sections: [
      {
        id: "schedule",
        label: "Weekly Schedule",
        columns: [
          { key: "mealDate", label: "Date" },
          { key: "mealType", label: "Timing" },
          { key: "recipeName", label: "Recipe" },
          { key: "servings", label: "Servings", align: "right" },
          { key: "notes", label: "Notes" },
        ],
        rows: htmlRows,
        emptyText: "No diet chart entries scheduled for this week.",
      },
    ],
  });

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="weekly-diet-chart-${weekStart}-to-${weekEnd}.html"`,
  );
  res.setHeader("Cache-Control", "no-store");
  res.send(html);
}

export async function exportDietChartRecipeExcel(req, res) {
  const b = req.body || {};
  const fallbackDate = todayIso();
  const rawStart = String(b.startDate || req.query?.startDate || fallbackDate).slice(0, 10);
  const rawEnd = String(b.endDate || req.query?.endDate || rawStart).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(rawStart) || !/^\d{4}-\d{2}-\d{2}$/.test(rawEnd)) {
    return res.status(400).json({ error: "Valid startDate and endDate (YYYY-MM-DD) are required" });
  }
  if (rawStart > rawEnd) {
    return res.status(400).json({ error: "startDate cannot be after endDate" });
  }
  const dates = enumerateDateRange(rawStart, rawEnd);
  if (dates.length > 366) {
    return res.status(400).json({ error: "Date range cannot exceed 366 days" });
  }

  const rawLoc = String(b.locationId ?? req.query?.locationId ?? "").trim();
  const locationId = /^\d+$/.test(rawLoc) ? rawLoc : "";

  const [entriesRes, locRes, holidays] = await Promise.all([
    locationId
      ? q(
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
              AND (location_id = $3::bigint OR location_id IS NULL)
            ORDER BY chart_date ASC,
                     CASE meal
                       WHEN 'Breakfast' THEN 1
                       WHEN 'Lunch' THEN 2
                       WHEN 'Evening Snacks' THEN 3
                       ELSE 4
                     END,
                     sort_order ASC,
                     id ASC`,
          [rawStart, rawEnd, locationId],
        )
      : q(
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
          [rawStart, rawEnd],
        ),
    locationId
      ? q(`SELECT name FROM public.marketing_locations WHERE id = $1`, [locationId])
      : Promise.resolve({ rows: [] }),
    listHolidays().catch(() => []),
  ]);

  const locationName = locRes.rows[0]?.name || "All locations";
  const normalizedEntries = (entriesRes.rows || []).map((row) => ({
    ...row,
    recipe: normalizeRecipeSnapshot(row.recipe, row.recipeId),
  }));

  const excelBuffer = await buildDietChartRecipeExcel({
    startDate: rawStart,
    endDate: rawEnd,
    locationName,
    dates,
    entries: normalizedEntries,
    holidays,
  });

  res.setHeader(
    "Content-Type",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  );
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="diet-chart-recipes-${rawStart}-to-${rawEnd}.xlsx"`,
  );
  res.send(excelBuffer);
}

export async function searchRecipeYouTube(req, res) {
  const recipeName = String(req.query?.recipeName || req.query?.name || "").trim();
  if (!recipeName) {
    return res.status(400).json({ error: "recipeName is required" });
  }
  const excludeIds = String(req.query?.excludeIds || "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
  const result = await searchRecipeOnYouTube(recipeName, excludeIds);
  res.json(result);
}

export async function unmatchRecipeYouTube(req, res) {
  const recipeName = String(req.body?.recipeName || "").trim();
  const videoId = String(req.body?.videoId || "").trim();
  if (!recipeName || !videoId) {
    return res.status(400).json({ error: "recipeName and videoId are required" });
  }
  const result = await markRecipeYouTubeVideoUnmatching({
    recipeName,
    videoId,
    userId: req.user?.id || null,
  });
  res.json(result);
}

export async function updateRecipeFeedback(req, res) {
  const recipeId = String(req.body?.recipeId || "").trim();
  const recipeName = String(req.body?.recipeName || "").trim();
  const status = String(req.body?.status || "")
    .trim()
    .toLowerCase();
  if (!recipeId || !["none", "like", "dislike"].includes(status)) {
    return res
      .status(400)
      .json({ error: "Valid recipeId and status (none, like, dislike) are required" });
  }
  await ensureRecipeFeedbackTable();
  if (status === "none") {
    await q(`DELETE FROM public.recipe_feedback WHERE recipe_id = $1`, [recipeId]);
  } else {
    await q(
      `INSERT INTO public.recipe_feedback (recipe_id, recipe_name, status, updated_by, updated_at)
       VALUES ($1, $2, $3, $4, now())
       ON CONFLICT (recipe_id)
       DO UPDATE SET recipe_name = EXCLUDED.recipe_name,
                     status = EXCLUDED.status,
                     updated_by = EXCLUDED.updated_by,
                     updated_at = now()`,
      [recipeId, recipeName || "Recipe", status, req.user?.id || null],
    );
  }
  res.json({ ok: true, recipeId, status });
}

async function buildDietChartPeriodHtml({ startDate, endDate, locationId = "" }) {
  const rawStart = startDate;
  const rawEnd = endDate;
  const [entriesRes, locRes, holidays] = await Promise.all([
    locationId
      ? q(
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
              AND (location_id = $3::bigint OR location_id IS NULL)
            ORDER BY chart_date ASC,
                     CASE meal
                       WHEN 'Breakfast' THEN 1
                       WHEN 'Lunch' THEN 2
                       WHEN 'Evening Snacks' THEN 3
                       ELSE 4
                     END,
                     sort_order ASC,
                     id ASC`,
          [rawStart, rawEnd, locationId],
        )
      : q(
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
          [rawStart, rawEnd],
        ),
    locationId
      ? q(`SELECT name FROM public.marketing_locations WHERE id = $1`, [locationId])
      : Promise.resolve({ rows: [] }),
    listHolidays().catch(() => []),
  ]);

  const enrichedEntries = (entriesRes.rows || []).map((row) => {
    const snap = row.recipe && typeof row.recipe === "object" ? row.recipe : {};
    const hasFull =
      Array.isArray(snap.ingredients) && snap.ingredients.length > 0 && Array.isArray(snap.steps);
    if (hasFull) return row;
    const byId =
      (row.recipeId != null && staticRecipesById.get(String(row.recipeId))) ||
      (snap.id != null && staticRecipesById.get(String(snap.id))) ||
      null;
    const byName =
      !byId && snap.name
        ? staticRecipes.find(
            (r) =>
              String(r.name || "")
                .trim()
                .toLowerCase() === String(snap.name).trim().toLowerCase(),
          ) || null
        : null;
    const catalog = byId || byName;
    if (!catalog) return row;
    return {
      ...row,
      recipe: {
        ...catalog,
        ...snap,
        ingredients:
          Array.isArray(snap.ingredients) && snap.ingredients.length > 0
            ? snap.ingredients
            : catalog.ingredients || [],
        steps:
          Array.isArray(snap.steps) && snap.steps.length > 0 ? snap.steps : catalog.steps || [],
      },
    };
  });

  // Resolve ACTUAL stock-outs entered from Diet Chart ONLY (exact date + meal + recipe, never historical)
  const uniqueDates = [
    ...new Set(
      enrichedEntries
        .map((row) => String(row?.date || "").slice(0, 10))
        .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)),
    ),
  ];
  const actualStockOutByEntryKey = {};
  const DATE_BATCH = 8;
  for (let i = 0; i < uniqueDates.length; i += DATE_BATCH) {
    const batch = uniqueDates.slice(i, i + DATE_BATCH);
    await Promise.all(
      batch.map(async (d) => {
        const dayRows = await listDietChartStockOuts({ date: d, locationId }).catch(() => []);
        if (!Array.isArray(dayRows)) return;
        for (const r of dayRows) {
          const rName = String(r?.recipeName || "")
            .trim()
            .toLowerCase();
          if (!rName) continue;
          const rMeal = String(r?.foodTiming || "")
            .trim()
            .toLowerCase();
          const mealKey = `${d}|${rMeal}|${rName}`;
          if (!actualStockOutByEntryKey[mealKey]) {
            actualStockOutByEntryKey[mealKey] = {
              source: "actual",
              date: d,
              foodTiming: r?.foodTiming || "",
              items: [],
            };
          }
          actualStockOutByEntryKey[mealKey].items.push(r);
          // Also keep date+recipe fallback only if foodTiming was blank on transaction
          if (!rMeal) {
            const blankKey = `${d}||${rName}`;
            if (blankKey !== mealKey) {
              if (!actualStockOutByEntryKey[blankKey]) {
                actualStockOutByEntryKey[blankKey] = {
                  source: "actual",
                  date: d,
                  foodTiming: "",
                  items: [],
                };
              }
              actualStockOutByEntryKey[blankKey].items.push(r);
            }
          }
        }
      }),
    );
  }

  // Resolve PLANNED stock-out templates per unique recipe (used only when no actual exists for that entry)
  const uniqueNames = new Map();
  for (const row of enrichedEntries) {
    const rName = String(row?.recipe?.name || "").trim();
    if (!rName) continue;
    const key = rName.toLowerCase();
    if (!uniqueNames.has(key)) uniqueNames.set(key, rName);
  }
  const plannedStockOutByRecipeKey = {};
  const entriesList = [...uniqueNames.entries()];
  const BATCH_SIZE = 10;
  for (let i = 0; i < entriesList.length; i += BATCH_SIZE) {
    const batch = entriesList.slice(i, i + BATCH_SIZE);
    await Promise.all(
      batch.map(async ([key, rName]) => {
        const plannedRes = await getPlannedStockOutForRecipe({ recipeName: rName }).catch(
          () => null,
        );
        const plannedItems = Array.isArray(plannedRes?.items) ? plannedRes.items : [];
        if (plannedItems.length > 0) {
          plannedStockOutByRecipeKey[key] = {
            source: "planned",
            date: "",
            foodTiming: "",
            items: plannedItems,
          };
        }
      }),
    );
  }

  const locationName = locRes.rows?.[0]?.name || "";
  const html = buildDietChartRecipeHtml({
    entries: enrichedEntries,
    startDate: rawStart,
    endDate: rawEnd,
    locationName,
    holidays,
    actualStockOutByEntryKey,
    plannedStockOutByRecipeKey,
  });

  return html;
}

export async function exportDietChartRecipeHtml(req, res) {
  const b = req.body || {};
  const fallbackDate = todayIso();
  const rawStart = String(b.startDate || req.query?.startDate || fallbackDate).slice(0, 10);
  const rawEnd = String(b.endDate || req.query?.endDate || rawStart).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(rawStart) || !/^\d{4}-\d{2}-\d{2}$/.test(rawEnd)) {
    return res.status(400).json({ error: "Valid startDate and endDate (YYYY-MM-DD) are required" });
  }
  if (rawStart > rawEnd) {
    return res.status(400).json({ error: "startDate cannot be after endDate" });
  }
  const dates = enumerateDateRange(rawStart, rawEnd);
  if (dates.length > 366) {
    return res.status(400).json({ error: "Date range cannot exceed 366 days" });
  }

  const rawLoc = String(b.locationId ?? req.query?.locationId ?? "").trim();
  const locationId = /^\d+$/.test(rawLoc) ? rawLoc : "";

  const html = await buildDietChartPeriodHtml({ startDate: rawStart, endDate: rawEnd, locationId });
  const fileName = `diet-chart-recipes-${rawStart}-to-${rawEnd}.html`;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
  res.setHeader("Cache-Control", "no-store");
  res.send(html);
}

export async function exportWeeklyDietChartHtml(req, res) {
  const b = req.body || {};
  const rawDate = String(b.date || req.query?.date || todayIso()).slice(0, 10);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : todayIso();
  const rawLoc = String(b.locationId ?? req.query?.locationId ?? "").trim();
  const locationId = /^\d+$/.test(rawLoc) ? rawLoc : "";

  const { weekStart, weekEnd } = getSundayToSaturdayBounds(date);
  const html = await buildDietChartPeriodHtml({
    startDate: weekStart,
    endDate: weekEnd,
    locationId,
  });
  const fileName = `weekly-diet-chart-${weekStart}-to-${weekEnd}.html`;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
  res.setHeader("Cache-Control", "no-store");
  res.send(html);
}
