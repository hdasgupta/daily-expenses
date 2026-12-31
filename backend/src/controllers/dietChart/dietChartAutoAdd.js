/**
 * @file backend/src/controllers/dietChart/dietChartAutoAdd.js
 * @description Automated daily and weekly recipe suggestion/auto-add handlers for diet charts.
 */

import { isOneWeekOldOrOlder } from "../../utils/dates.js";
import { listHolidays } from "../../models/holidayModel.js";
import { q } from "../../db/index.js";
import { recordLocationGpsSelection } from "../marketingController.js";
import {
  normalizeRecipeSnapshot,
  staticRecipes,
  staticRecipesById,
  staticRecipesByName,
} from "./recipeCatalog.js";
import { ONE_WEEK_DIET_CHART_LOCK_ERROR } from "./dietChartCrud.js";

export const WEEKDAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];
export const MEAL_ORDER = ["Breakfast", "Lunch", "Evening Snacks", "Dinner"];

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

export function getSundayToSaturdayBounds(dateStr) {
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

