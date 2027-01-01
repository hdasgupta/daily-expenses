/**
 * @file backend/src/controllers/dietChart/dietChartExports.js
 * @description Weekly/daily diet chart Excel, PDF, and interactive HTML export handlers.
 */

import {
  buildDietChartRecipeExcel,
  enumerateDateRange,
} from "../../services/dietChartRecipeExcelService.js";
import { buildDietChartRecipeHtml } from "../../services/dietChartRecipeHtmlService.js";
import { buildInteractiveHtmlReport } from "../../services/interactiveTableHtmlService.js";
import {
  getPlannedStockOutForRecipe,
  listDietChartStockOuts,
} from "../../services/inventoryService.js";
import { q } from "../../db/index.js";
import { listHolidays } from "../../models/holidayModel.js";
import { todayIso } from "../../utils/dates.js";
import { normalizeRecipeSnapshot, staticRecipes, staticRecipesById } from "./recipeCatalog.js";
import { MEAL_ORDER, getSundayToSaturdayBounds } from "./dietChartAutoAdd.js";
import { appendOutsideFoodEntries } from "./outsideFoodHelper.js";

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

  await appendOutsideFoodEntries(enrichedEntries, { startDate: rawStart, endDate: rawEnd, locationId });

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
