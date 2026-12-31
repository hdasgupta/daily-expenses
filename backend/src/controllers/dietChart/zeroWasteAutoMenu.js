/**
 * @file backend/src/controllers/dietChart/zeroWasteAutoMenu.js
 * @description Zero-Waste Auto-Menu Generator combining Inventory stock, Recipe Master
 *              ingredient mappings + like/dislike feedback, 14-day repeat avoidance,
 *              and Holiday Calendar festive flagging for a full Sunday–Saturday week.
 */

import { q } from "../../db/index.js";
import { listHolidays } from "../../models/holidayModel.js";
import { getIngredientMappingLookup } from "../../services/ingredientMappingService.js";
import { isOneWeekOldOrOlder } from "../../utils/dates.js";
import { recordLocationGpsSelection } from "../marketingController.js";
import {
  ensureRecipeFeedbackTable,
  normalizeRecipeSnapshot,
  staticRecipes,
  staticRecipesById,
} from "./recipeCatalog.js";
import { MEAL_ORDER, WEEKDAY_NAMES, getSundayToSaturdayBounds } from "./dietChartAutoAdd.js";
import { ONE_WEEK_DIET_CHART_LOCK_ERROR } from "./dietChartCrud.js";

const PERISHABLE_CAT_RE = /(veg|fruit|dairy|milk|paneer|curd|fish|poultry|chicken|meat|mutton|egg|seafood|bread|bakery)/i;
const FESTIVE_RECIPE_RE = /(biryani|pulao|polao|payesh|kheer|halwa|sweet|sandesh|rasgulla|luchi|kochuri|paratha|mutton|prawn|chingri|ilish|paneer|special|festive|kalia|kosha|rezala|malai|polau)/i;

const MEAL_CATEGORY_HINTS = {
  Breakfast: /(breakfast|tea|tiffin|paratha|puri|luchi|kochuri|poha|upma|idli|dosa|oats|bread|toast|egg|omelette|halwa|roti|khichuri)/i,
  Lunch: /(rice|dal|curry|fish|chicken|mutton|sabzi|bharta|bhaja|shukto|posto|paneer|egg|khichuri|biryani|pulao|thali|gravy)/i,
  "Evening Snacks": /(snack|tea|coffee|chop|pakora|fritter|muri|chaat|noodle|chowmin|pasta|soup|biscuit|cake|sandwich|roll|samosa|cutlet|sweet|namkin)/i,
  Dinner: /(roti|paratha|rice|dal|curry|sabzi|paneer|chicken|egg|khichuri|fried rice|tadka|bharta|gravy|soup)/i,
};

function normalizeKey(str) {
  return String(str || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function shiftIso(isoDate, deltaDays) {
  const [y, m, d] = String(isoDate).slice(0, 10).split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function seededNoise(seed, key) {
  const str = `${seed}:${key}`;
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1000) / 1000;
}

function extractRecipeIngredientNames(recipe) {
  const list = Array.isArray(recipe?.ingredients) ? recipe.ingredients : [];
  const names = [];
  for (const ing of list) {
    const raw = typeof ing === "string" ? ing : ing?.name || ing?.ingredient || "";
    const norm = normalizeKey(raw);
    if (norm) names.push(norm);
  }
  return [...new Set(names)];
}

export async function previewZeroWasteWeeklyMenu(req, res) {
  const b = req.body || {};
  const rawDate = String(b.date || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
    return res.status(400).json({ error: "Valid date (YYYY-MM-DD) is required" });
  }
  const locationId = b.locationId ? Number(b.locationId) : null;
  const seed = Number(b.seed || 0) || 0;
  const { weekStart, weekEnd, weekDates } = getSundayToSaturdayBounds(rawDate);
  const lookbackStart = shiftIso(weekStart, -14);

  await ensureRecipeFeedbackTable().catch(() => {});

  const [
    existingWeekRes,
    recent14Res,
    mealHistoryRes,
    feedbackRes,
    inventoryRes,
    holidaysList,
    mappingLookup,
  ] = await Promise.all([
    q(
      `SELECT chart_date::text AS chart_date, meal,
              LOWER(TRIM(COALESCE(recipe_snapshot->>'name',''))) AS recipe_name
         FROM public.food_chart_entries
        WHERE COALESCE(is_deleted, FALSE) = FALSE
          AND chart_date BETWEEN $1::date AND $2::date
          AND ($3::bigint IS NULL OR location_id = $3::bigint)`,
      [weekStart, weekEnd, locationId],
    ),
    q(
      `SELECT DISTINCT LOWER(TRIM(COALESCE(recipe_snapshot->>'name',''))) AS recipe_name
         FROM public.food_chart_entries
        WHERE COALESCE(is_deleted, FALSE) = FALSE
          AND chart_date >= $1::date
          AND chart_date < $2::date
          AND ($3::bigint IS NULL OR location_id = $3::bigint)
          AND COALESCE(recipe_snapshot->>'name','') <> ''`,
      [lookbackStart, weekStart, locationId],
    ),
    q(
      `SELECT meal,
              LOWER(TRIM(COALESCE(recipe_snapshot->>'name',''))) AS recipe_name,
              COUNT(*)::int AS cnt
         FROM public.food_chart_entries
        WHERE COALESCE(is_deleted, FALSE) = FALSE
          AND COALESCE(recipe_snapshot->>'name','') <> ''
        GROUP BY meal, LOWER(TRIM(COALESCE(recipe_snapshot->>'name','')))`,
    ),
    q(`SELECT recipe_id, LOWER(TRIM(COALESCE(recipe_name,''))) AS recipe_name, status FROM public.recipe_feedback`).catch(
      () => ({ rows: [] }),
    ),
    q(
      `SELECT b.item_id, i.name AS item_name, c.name AS category_name,
              SUM(COALESCE(b.quantity_on_hand, 0))::numeric AS qty,
              MAX(COALESCE(b.reorder_level, 0))::numeric AS reorder_level
         FROM public.inventory_balances b
         JOIN public.items i ON i.id = b.item_id
         LEFT JOIN public.categories c ON c.id = i.category_id
        WHERE ($1::bigint IS NULL OR b.location_id = $1::bigint OR b.location_id IS NULL)
          AND COALESCE(b.quantity_on_hand, 0) > 0
        GROUP BY b.item_id, i.name, c.name`,
      [locationId],
    ),
    listHolidays().catch(() => []),
    getIngredientMappingLookup().catch(() => new Map()),
  ]);

  // 1. Existing occupied slots in target week
  const occupiedSlots = new Set();
  const existingNamesInWeek = new Set();
  for (const r of existingWeekRes.rows || []) {
    occupiedSlots.add(`${String(r.chart_date).slice(0, 10)}|${r.meal}`);
    if (r.recipe_name) existingNamesInWeek.add(r.recipe_name);
  }

  // 2. 14-day recent dishes to avoid repeating
  const recent14Set = new Set(
    (recent14Res.rows || []).map((r) => String(r.recipe_name || "")).filter(Boolean),
  );

  // 3. Historical meal affinity map
  const mealAffinity = new Map();
  for (const r of mealHistoryRes.rows || []) {
    const key = `${r.meal}|${r.recipe_name}`;
    mealAffinity.set(key, Number(r.cnt || 0));
  }

  // 4. Recipe feedback (like / dislike)
  const feedbackById = new Map();
  const feedbackByName = new Map();
  for (const r of feedbackRes.rows || []) {
    const st = String(r.status || "").toLowerCase();
    if (r.recipe_id) feedbackById.set(String(r.recipe_id), st);
    if (r.recipe_name) feedbackByName.set(String(r.recipe_name), st);
  }

  // 5. Inventory stock lookup & surplus/perishable priority
  const stockByItemId = new Map();
  const stockByItemName = new Map();
  const priorityStockItems = [];
  for (const row of inventoryRes.rows || []) {
    const qty = Number(row.qty || 0);
    const reorder = Number(row.reorder_level || 0);
    const isSurplus = reorder > 0 ? qty >= reorder * 1.5 : qty >= 2;
    const isNearingReorder = reorder > 0 && qty > 0 && qty <= reorder * 1.25;
    const isPerishable = PERISHABLE_CAT_RE.test(String(row.category_name || ""));
    const weight = (isSurplus ? 3 : 1) + (isPerishable ? 2.5 : 0) + (isNearingReorder ? 1.5 : 0);
    const info = {
      itemId: String(row.item_id),
      itemName: String(row.item_name || ""),
      categoryName: String(row.category_name || ""),
      qty,
      reorderLevel: reorder,
      isSurplus,
      isPerishable,
      isNearingReorder,
      weight,
    };
    stockByItemId.set(info.itemId, info);
    stockByItemName.set(normalizeKey(info.itemName), info);
    if (isSurplus || isPerishable || isNearingReorder) {
      priorityStockItems.push(info);
    }
  }
  priorityStockItems.sort((a, b) => b.weight - a.weight || b.qty - a.qty);

  // 6. Holiday map for the week
  const holidayByDate = new Map();
  for (const h of holidaysList || []) {
    const d = String(h.holiday_date || h.date || "").slice(0, 10);
    if (d) {
      holidayByDate.set(d, String(h.name || h.title || "Holiday").trim());
    }
  }

  // 7. Pre-evaluate all static recipes once
  const evaluatedRecipes = [];
  for (const recipe of staticRecipes) {
    const idStr = String(recipe.id || "");
    const nameLower = normalizeKey(recipe.name);
    if (!nameLower) continue;

    const fb = feedbackById.get(idStr) || feedbackByName.get(nameLower) || "none";
    if (fb === "dislike") continue; // Never suggest disliked recipes

    const ingNames = extractRecipeIngredientNames(recipe);
    const matchedItems = [];
    const matchedItemIds = new Set();
    let stockScore = 0;

    for (const ing of ingNames) {
      const mapped = mappingLookup instanceof Map ? mappingLookup.get(ing) : null;
      let stockInfo = null;
      if (mapped?.itemId && stockByItemId.has(String(mapped.itemId))) {
        stockInfo = stockByItemId.get(String(mapped.itemId));
      } else if (mapped?.itemName && stockByItemName.has(normalizeKey(mapped.itemName))) {
        stockInfo = stockByItemName.get(normalizeKey(mapped.itemName));
      } else if (stockByItemName.has(ing)) {
        stockInfo = stockByItemName.get(ing);
      }
      if (stockInfo && !matchedItemIds.has(stockInfo.itemId)) {
        matchedItemIds.add(stockInfo.itemId);
        matchedItems.push(stockInfo);
        stockScore += stockInfo.weight;
      }
    }

    const stockCoveragePct = ingNames.length
      ? Math.round((matchedItems.length / ingNames.length) * 100)
      : 0;
    const searchBlob = `${recipe.name || ""} ${recipe.category || ""} ${recipe.region || ""}`;
    const isFestiveRecipe = FESTIVE_RECIPE_RE.test(searchBlob);

    evaluatedRecipes.push({
      recipe,
      idStr,
      nameLower,
      feedback: fb,
      isRecent14: recent14Set.has(nameLower),
      stockScore,
      stockCoveragePct,
      matchedItems,
      isFestiveRecipe,
      searchBlob,
    });
  }

  // 8. Pick best recipes for each open slot across Sunday–Saturday
  const usedInGeneratedWeek = new Set(existingNamesInWeek);
  const utilizedItemCounts = new Map();
  let totalSuggested = 0;
  let totalExistingSkipped = 0;
  let festiveDaysCount = 0;

  const days = weekDates.map((isoDate) => {
    const dt = new Date(`${isoDate}T00:00:00Z`);
    const dow = dt.getUTCDay();
    const weekday = WEEKDAY_NAMES[dow] || "";
    const holidayName = holidayByDate.get(isoDate) || "";
    const isHoliday = Boolean(holidayName);
    const isFestive = isHoliday;
    if (isFestive) festiveDaysCount += 1;

    const meals = {};
    for (const meal of MEAL_ORDER) {
      const slotKey = `${isoDate}|${meal}`;
      if (occupiedSlots.has(slotKey)) {
        totalExistingSkipped += 1;
        meals[meal] = [];
        continue;
      }

      const hintRe = MEAL_CATEGORY_HINTS[meal];
      const scored = [];
      for (const item of evaluatedRecipes) {
        if (usedInGeneratedWeek.has(item.nameLower)) continue;
        // Prefer dishes not served in last 14 days
        let score = item.stockScore * 3.2 + (item.stockCoveragePct / 20);
        if (item.isRecent14) score -= 50;
        if (item.feedback === "like") score += 8;

        const histCnt = mealAffinity.get(`${meal}|${item.nameLower}`) || 0;
        if (histCnt > 0) score += Math.min(12, histCnt * 2.5);
        if (hintRe && hintRe.test(item.searchBlob)) score += 6;

        if (isFestive && (meal === "Lunch" || meal === "Dinner")) {
          if (item.isFestiveRecipe) score += 14;
        } else if (item.isFestiveRecipe && meal === "Breakfast") {
          score -= 3;
        }

        // Slight deterministic jitter when user clicks Regenerate (seed > 0)
        if (seed > 0) {
          score += seededNoise(seed, `${isoDate}|${meal}|${item.idStr}`) * 6;
        }

        scored.push({ item, score });
      }

      scored.sort((a, b) => b.score - a.score);
      const best = scored[0]?.item || null;
      if (best) {
        usedInGeneratedWeek.add(best.nameLower);
        totalSuggested += 1;
        for (const mi of best.matchedItems) {
          utilizedItemCounts.set(mi.itemName, (utilizedItemCounts.get(mi.itemName) || 0) + 1);
        }
        meals[meal] = [
          {
            recipeId: best.idStr,
            recipeName: best.recipe.name,
            category: best.recipe.category || "",
            servings: Number(best.recipe.servings || 2),
            feedback: best.feedback,
            stockCoveragePct: best.stockCoveragePct,
            matchedItems: best.matchedItems.slice(0, 4).map((m) => ({
              itemName: m.itemName,
              isSurplus: m.isSurplus,
              isPerishable: m.isPerishable,
            })),
            isFestiveSpecial: Boolean(isFestive && best.isFestiveRecipe),
            avoidedRepeat: !best.isRecent14,
          },
        ];
      } else {
        meals[meal] = [];
      }
    }

    return {
      date: isoDate,
      weekday,
      isHoliday,
      holidayName,
      isFestive,
      meals,
    };
  });

  const topUtilizedItems = Array.from(utilizedItemCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([name, uses]) => ({ name, uses }));

  return res.json({
    weekStart,
    weekEnd,
    locationId,
    seed,
    summary: {
      totalSuggested,
      totalExistingSkipped,
      festiveDaysCount,
      stockItemsUtilizedCount: utilizedItemCounts.size,
      avoidedRepeatCount: recent14Set.size,
      topUtilizedItems,
      priorityStockCount: priorityStockItems.length,
    },
    days,
  });
}

export async function applyZeroWasteWeeklyMenu(req, res) {
  const b = req.body || {};
  const locationId = b.locationId ? Number(b.locationId) : null;
  const entries = Array.isArray(b.entries) ? b.entries : [];
  if (!entries.length) {
    return res.status(400).json({ error: "No menu entries provided to apply." });
  }

  const isAdmin = String(req.user?.role || "").toLowerCase() === "admin";
  let addedCount = 0;
  let skippedCount = 0;
  const addedIds = [];

  for (const item of entries) {
    const date = String(item?.date || "").slice(0, 10);
    const meal = String(item?.meal || "").trim();
    const recipeId = String(item?.recipeId || "").trim();
    const servings = Math.max(0.5, Number(item?.servings || 2) || 2);

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !MEAL_ORDER.includes(meal) || !recipeId) {
      skippedCount += 1;
      continue;
    }
    if (!isAdmin && isOneWeekOldOrOlder(date)) {
      return res.status(403).json({ error: ONE_WEEK_DIET_CHART_LOCK_ERROR });
    }

    const recipe = staticRecipesById.get(recipeId);
    if (!recipe) {
      skippedCount += 1;
      continue;
    }

    const dup = await q(
      `SELECT 1 FROM public.food_chart_entries
        WHERE COALESCE(is_deleted, FALSE) = FALSE
          AND chart_date = $1::date
          AND meal = $2
          AND ($3::bigint IS NULL OR location_id = $3::bigint)
          AND LOWER(TRIM(COALESCE(recipe_snapshot->>'name',''))) = LOWER(TRIM($4))
        LIMIT 1`,
      [date, meal, locationId, recipe.name],
    );
    if (dup.rows.length) {
      skippedCount += 1;
      continue;
    }

    const maxOrder = await q(
      `SELECT COALESCE(MAX(sort_order), -1) + 1 AS n
         FROM public.food_chart_entries
        WHERE COALESCE(is_deleted, FALSE) = FALSE
          AND chart_date = $1::date
          AND meal = $2`,
      [date, meal],
    );
    const snapshot = normalizeRecipeSnapshot(recipe);
    const ins = await q(
      `INSERT INTO public.food_chart_entries(user_id,chart_date,meal,location_id,recipe_id,recipe_snapshot,servings,sort_order)
       VALUES($1,$2::date,$3,$4,$5,$6::jsonb,$7,$8)
       RETURNING id`,
      [
        req.user?.id || null,
        date,
        meal,
        locationId,
        recipe.id,
        JSON.stringify(snapshot),
        servings,
        Number(maxOrder.rows[0]?.n || 0),
      ],
    );
    addedCount += 1;
    if (ins.rows[0]?.id) addedIds.push(ins.rows[0].id);
  }

  if (locationId && addedCount > 0) {
    void recordLocationGpsSelection({
      locationId,
      userId: req.user?.id || null,
      source: "zero-waste-auto-menu",
    }).catch(() => {});
  }

  return res.json({
    addedCount,
    skippedCount,
    addedIds,
  });
}
