/**
 * @file backend/src/controllers/dietChart/zeroWasteAutoMenu.js
 * @description Zero-Waste Auto-Menu Generator for future dates combining current Inventory stock,
 *              planned Marketing List stock, Recipe Master ingredient mappings + like/dislike
 *              feedback, 14-day repeat avoidance, and Holiday Calendar festive flagging.
 */

import { q } from "../../db/index.js";
import { listHolidays } from "../../models/holidayModel.js";
import { getIngredientMappingLookup, getSkippedIngredientKeys } from "../../services/ingredientMappingService.js";
import { todayIso } from "../../utils/dates.js";
import { recordLocationGpsSelection } from "../marketingController.js";
import {
  ensureRecipeFeedbackTable,
  normalizeRecipeSnapshot,
  staticRecipes,
  staticRecipesById,
} from "./recipeCatalog.js";
import { MEAL_ORDER, WEEKDAY_NAMES } from "./dietChartAutoAdd.js";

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
  const today = todayIso();
  const tomorrow = shiftIso(today, 1);
  const rawDate = String(b.date || "").slice(0, 10);
  const validRaw = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : tomorrow;
  // Always generate for future dates only (starting tomorrow if selected date is today or in the past)
  const weekStart = validRaw > today ? validRaw : tomorrow;
  const weekDates = Array.from({ length: 7 }, (_, i) => shiftIso(weekStart, i));
  const weekEnd = weekDates[weekDates.length - 1];
  const lookbackStart = shiftIso(weekStart, -14);
  const locationId = b.locationId ? Number(b.locationId) : null;
  const seed = Number(b.seed || 0) || 0;

  await ensureRecipeFeedbackTable().catch(() => {});

  const [
    existingWeekRes,
    recent14Res,
    mealHistoryRes,
    feedbackRes,
    inventoryRes,
    plannedMarketingRes,
    holidaysList,
    mappingLookup,
    skippedKeysList,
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
    q(
      `SELECT recipe_id, LOWER(TRIM(COALESCE(recipe_name,''))) AS recipe_name, status
         FROM public.recipe_feedback`,
    ).catch(() => ({ rows: [] })),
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
    q(
      `SELECT m.item_id,
              COALESCE(NULLIF(TRIM(i.name), ''), NULLIF(TRIM(m.item_name), ''), 'Item') AS item_name,
              c.name AS category_name,
              MIN(m.purchase_date::text) AS earliest_purchase_date,
              SUM(COALESCE(m.quantity, 0))::numeric AS planned_qty
         FROM public.marketing_list_items m
         LEFT JOIN public.items i ON i.id = m.item_id
         LEFT JOIN public.categories c ON c.id = COALESCE(m.category_id, i.category_id)
        WHERE COALESCE(m.is_deleted, FALSE) = FALSE
          AND LOWER(COALESCE(m.status, 'pending')) = 'pending'
          AND m.purchase_date BETWEEN $1::date AND $2::date
          AND ($3::bigint IS NULL OR m.location_id = $3::bigint OR m.location_id IS NULL)
        GROUP BY m.item_id,
                 COALESCE(NULLIF(TRIM(i.name), ''), NULLIF(TRIM(m.item_name), ''), 'Item'),
                 c.name`,
      [today, weekEnd, locationId],
    ).catch(() => ({ rows: [] })),
    listHolidays().catch(() => []),
    getIngredientMappingLookup().catch(() => new Map()),
    getSkippedIngredientKeys().catch(() => []),
  ]);
  const skippedIngSet = new Set(
    (Array.isArray(skippedKeysList) ? skippedKeysList : []).map((k) => normalizeKey(k)).filter(Boolean),
  );

  // 1. Existing occupied slots in target future week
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
    mealAffinity.set(`${r.meal}|${r.recipe_name}`, Number(r.cnt || 0));
  }

  // 4. Recipe feedback (like / dislike)
  const feedbackById = new Map();
  const feedbackByName = new Map();
  for (const r of feedbackRes.rows || []) {
    const st = String(r.status || "").toLowerCase();
    if (r.recipe_id) feedbackById.set(String(r.recipe_id), st);
    if (r.recipe_name) feedbackByName.set(String(r.recipe_name), st);
  }

  // 5. Merge current inventory stock + planned marketing list stock
  const stockByItemId = new Map();
  const stockByItemName = new Map();

  for (const row of inventoryRes.rows || []) {
    const qty = Number(row.qty || 0);
    const reorder = Number(row.reorder_level || 0);
    const isSurplus = reorder > 0 ? qty >= reorder * 1.5 : qty >= 2;
    const isNearingReorder = reorder > 0 && qty > 0 && qty <= reorder * 1.25;
    const isPerishable = PERISHABLE_CAT_RE.test(String(row.category_name || ""));
    const weight = (isSurplus ? 3 : 1.2) + (isPerishable ? 2.5 : 0) + (isNearingReorder ? 1.5 : 0);
    const info = {
      key: `id:${row.item_id}`,
      itemId: String(row.item_id),
      itemName: String(row.item_name || ""),
      categoryName: String(row.category_name || ""),
      currentQty: qty,
      plannedQty: 0,
      earliestPurchaseDate: null,
      hasCurrent: true,
      hasPlanned: false,
      isSurplus,
      isPerishable,
      isNearingReorder,
      weight,
    };
    stockByItemId.set(info.itemId, info);
    stockByItemName.set(normalizeKey(info.itemName), info);
  }

  for (const row of plannedMarketingRes.rows || []) {
    const itemId = row.item_id != null ? String(row.item_id) : "";
    const itemName = String(row.item_name || "").trim();
    const normName = normalizeKey(itemName);
    const plannedQty = Number(row.planned_qty || 0);
    const earliestPurchaseDate = String(row.earliest_purchase_date || "").slice(0, 10) || null;
    const isPerishable = PERISHABLE_CAT_RE.test(String(row.category_name || ""));
    const plannedWeight = 2.6 + (isPerishable ? 2.0 : 0);

    const existing =
      (itemId && stockByItemId.get(itemId)) || (normName && stockByItemName.get(normName)) || null;
    if (existing) {
      existing.plannedQty += plannedQty;
      existing.hasPlanned = true;
      existing.earliestPurchaseDate = existing.earliestPurchaseDate
        ? existing.earliestPurchaseDate < (earliestPurchaseDate || "9999-99-99")
          ? existing.earliestPurchaseDate
          : earliestPurchaseDate
        : earliestPurchaseDate;
      existing.weight += plannedWeight;
    } else if (itemName) {
      const info = {
        key: itemId ? `id:${itemId}` : `name:${normName}`,
        itemId,
        itemName,
        categoryName: String(row.category_name || ""),
        currentQty: 0,
        plannedQty,
        earliestPurchaseDate,
        hasCurrent: false,
        hasPlanned: true,
        isSurplus: false,
        isPerishable,
        isNearingReorder: false,
        weight: plannedWeight,
      };
      if (itemId) stockByItemId.set(itemId, info);
      if (normName) stockByItemName.set(normName, info);
    }
  }

  // 6. Holiday map for the future week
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
    if (fb === "dislike") continue;

    const allIngNames = extractRecipeIngredientNames(recipe);
    const requiredIngNames = allIngNames.filter((ing) => !skippedIngSet.has(ing));
    if (!requiredIngNames.length) continue;

    const matchedItems = [];
    const seenKeys = new Set();
    let allMatched = true;

    for (const ing of requiredIngNames) {
      const mapped = mappingLookup instanceof Map ? mappingLookup.get(ing) : null;
      let stockInfo = null;
      if (mapped?.itemId && stockByItemId.has(String(mapped.itemId))) {
        stockInfo = stockByItemId.get(String(mapped.itemId));
      } else if (mapped?.itemName && stockByItemName.has(normalizeKey(mapped.itemName))) {
        stockInfo = stockByItemName.get(normalizeKey(mapped.itemName));
      } else if (stockByItemName.has(ing)) {
        stockInfo = stockByItemName.get(ing);
      }
      if (!stockInfo) {
        allMatched = false;
        break;
      }
      if (!seenKeys.has(stockInfo.key)) {
        seenKeys.add(stockInfo.key);
        matchedItems.push(stockInfo);
      }
    }

    if (!allMatched || !matchedItems.length) continue;

    const searchBlob = `${recipe.name || ""} ${recipe.category || ""} ${recipe.region || ""}`;
    const isFestiveRecipe = FESTIVE_RECIPE_RE.test(searchBlob);

    evaluatedRecipes.push({
      recipe,
      idStr,
      nameLower,
      feedback: fb,
      isRecent14: recent14Set.has(nameLower),
      ingCount: matchedItems.length,
      matchedItems,
      isFestiveRecipe,
      searchBlob,
    });
  }

  // 8. Pick best recipes for each open slot across the 7 future dates
  const usedInGeneratedWeek = new Set(existingNamesInWeek);
  const currentUtilizedCounts = new Map();
  const plannedUtilizedCounts = new Map();
  let totalSuggested = 0;
  let totalExistingSkipped = 0;
  let festiveDaysCount = 0;

  const days = weekDates.map((isoDate) => {
    const dt = new Date(`${isoDate}T00:00:00Z`);
    const weekday = WEEKDAY_NAMES[dt.getUTCDay()] || "";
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

        // Only count planned marketing items that are scheduled on or before this future date
        let dayStockScore = 0;
        const availableForDay = [];
        for (const mi of item.matchedItems) {
          const plannedReady =
            mi.hasPlanned && (!mi.earliestPurchaseDate || mi.earliestPurchaseDate <= isoDate);
          if (mi.hasCurrent || plannedReady) {
            availableForDay.push({
              ...mi,
              source: mi.hasCurrent && plannedReady ? "both" : mi.hasCurrent ? "current" : "planned",
            });
            dayStockScore += mi.weight;
          }
        }

        // Require 100% of required ingredients to be in current stock or planned on/before isoDate
        if (availableForDay.length < item.matchedItems.length) continue;
        const coveragePct = 100;

        let score = dayStockScore * 3.2 + coveragePct / 20;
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

        if (seed > 0) {
          score += seededNoise(seed, `${isoDate}|${meal}|${item.idStr}`) * 6;
        }

        scored.push({ item, score, availableForDay, coveragePct });
      }

      scored.sort((a, b) => b.score - a.score);
      const winner = scored[0] || null;
      if (winner) {
        const { item: best, availableForDay, coveragePct } = winner;
        usedInGeneratedWeek.add(best.nameLower);
        totalSuggested += 1;
        for (const mi of availableForDay) {
          if (mi.source === "current" || mi.source === "both") {
            currentUtilizedCounts.set(mi.itemName, (currentUtilizedCounts.get(mi.itemName) || 0) + 1);
          }
          if (mi.source === "planned" || mi.source === "both") {
            plannedUtilizedCounts.set(mi.itemName, (plannedUtilizedCounts.get(mi.itemName) || 0) + 1);
          }
        }
        meals[meal] = [
          {
            recipeId: best.idStr,
            recipeName: best.recipe.name,
            category: best.recipe.category || "",
            servings: Number(best.recipe.servings || 2),
            feedback: best.feedback,
            stockCoveragePct: coveragePct,
            matchedItems: availableForDay.slice(0, 4).map((m) => ({
              itemName: m.itemName,
              source: m.source,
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

  const combinedTopMap = new Map();
  for (const [name, uses] of currentUtilizedCounts.entries()) {
    combinedTopMap.set(name, { name, uses, source: plannedUtilizedCounts.has(name) ? "both" : "current" });
  }
  for (const [name, uses] of plannedUtilizedCounts.entries()) {
    if (!combinedTopMap.has(name)) {
      combinedTopMap.set(name, { name, uses, source: "planned" });
    }
  }
  const topUtilizedItems = Array.from(combinedTopMap.values())
    .sort((a, b) => b.uses - a.uses)
    .slice(0, 8);

  return res.json({
    weekStart,
    weekEnd,
    locationId,
    seed,
    summary: {
      totalSuggested,
      totalExistingSkipped,
      festiveDaysCount,
      currentStockUtilizedCount: currentUtilizedCounts.size,
      plannedStockUtilizedCount: plannedUtilizedCounts.size,
      stockItemsUtilizedCount: combinedTopMap.size,
      avoidedRepeatCount: recent14Set.size,
      topUtilizedItems,
    },
    days,
  });
}

export async function applyZeroWasteWeeklyMenu(req, res) {
  const b = req.body || {};
  const today = todayIso();
  const locationId = b.locationId ? Number(b.locationId) : null;
  const entries = Array.isArray(b.entries) ? b.entries : [];
  if (!entries.length) {
    return res.status(400).json({ error: "No menu entries provided to apply." });
  }

  let addedCount = 0;
  let skippedCount = 0;
  const addedIds = [];

  for (const item of entries) {
    const date = String(item?.date || "").slice(0, 10);
    const meal = String(item?.meal || "").trim();
    const recipeId = String(item?.recipeId || "").trim();
    const servings = Math.max(0.5, Number(item?.servings || 2) || 2);

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date <= today || !MEAL_ORDER.includes(meal) || !recipeId) {
      skippedCount += 1;
      continue;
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
