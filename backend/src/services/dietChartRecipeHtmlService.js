/**
 * @file backend/src/services/dietChartRecipeHtmlService.js
 * @description Generates standalone interactive HTML report for Diet Chart Recipes.
 * @exports buildDietChartRecipeHtml
 */

import { DIET_CHART_RECIPE_STYLES } from "./dietChartRecipeHtml/styles.js";
import { DIET_CHART_RECIPE_SCRIPT } from "./dietChartRecipeHtml/script.js";

const MEAL_TIMINGS = ["Breakfast", "Lunch", "Evening Snacks", "Dinner"];

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeJsonForScript(obj) {
  return JSON.stringify(obj)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function todayKolkataIso() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const map = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${map.year}-${map.month}-${map.day}`;
}

function formatGeneratedTimestampKolkata() {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(new Date());
}

function formatDateParts(iso) {
  const clean = String(iso || "").slice(0, 10);
  const [y, m, d] = clean.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (Number.isNaN(dt.getTime())) {
    return { dateText: clean, dayText: "", isSunday: false };
  }
  const dateText = new Intl.DateTimeFormat("en-IN", {
    timeZone: "UTC",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(dt);
  const dayText = new Intl.DateTimeFormat("en-IN", {
    timeZone: "UTC",
    weekday: "short",
  }).format(dt);
  return {
    dateText,
    dayText,
    isSunday: dt.getUTCDay() === 0,
  };
}

export function buildDietChartRecipeHtml({
  entries = [],
  startDate = "",
  endDate = "",
  locationName = "",
  holidays = [],
  actualStockOutByEntryKey = {},
  plannedStockOutByRecipeKey = {},
  stockOutByRecipeKey = {},
} = {}) {
  const todayIso = todayKolkataIso();
  const holidayMap = new Map();
  for (const h of holidays || []) {
    const hDate = String(h?.holidayDate || h?.holiday_date || h?.date || "").slice(0, 10);
    if (hDate) holidayMap.set(hDate, String(h?.name || "Holiday").trim() || "Holiday");
  }

  const grouped = new Map();
  const mealTotals = { Breakfast: 0, Lunch: 0, "Evening Snacks": 0, Dinner: 0 };
  const recipesById = {};
  let totalRecipes = 0;
  let seq = 0;

  for (const entry of entries || []) {
    const iso = String(entry?.date || "").slice(0, 10);
    const meal = String(entry?.meal || "").trim();
    if (!iso || !MEAL_TIMINGS.includes(meal)) continue;
    if (!grouped.has(iso)) {
      grouped.set(iso, {
        Breakfast: [],
        Lunch: [],
        "Evening Snacks": [],
        Dinner: [],
      });
    }
    const rawRecipe = entry?.recipe && typeof entry.recipe === "object" ? entry.recipe : {};
    const isOutsideFood = Boolean(entry?.isOutsideFood || rawRecipe?.isOutsideFood);
    const name = String(rawRecipe.name || "Recipe").trim() || "Recipe";
    const key = name.toLowerCase();
    const recordId = `r-${seq++}`;
    const mealKey = meal.toLowerCase();
    const stockOut = isOutsideFood
      ? null
      : actualStockOutByEntryKey[`${iso}|${mealKey}|${key}`] ||
        actualStockOutByEntryKey[`${iso}||${key}`] ||
        plannedStockOutByRecipeKey[key] ||
        stockOutByRecipeKey[key] ||
        null;
    recipesById[recordId] = {
      id: rawRecipe.id != null ? String(rawRecipe.id) : recordId,
      name,
      isOutsideFood,
      category: rawRecipe.category || "",
      region: rawRecipe.region || "",
      prepMinutes: Number(rawRecipe.prepMinutes || 0),
      cookMinutes: Number(rawRecipe.cookMinutes || 0),
      servings: Number(entry?.servings || rawRecipe.servings || 2),
      approxRecipePrice:
        rawRecipe.approxRecipePrice != null && Number.isFinite(Number(rawRecipe.approxRecipePrice))
          ? Number(rawRecipe.approxRecipePrice)
          : null,
      ingredients: Array.isArray(rawRecipe.ingredients) ? rawRecipe.ingredients : [],
      steps: Array.isArray(rawRecipe.steps) ? rawRecipe.steps : [],
      notes: rawRecipe.notes || "",
      stockOut,
    };
    grouped.get(iso)[meal].push({
      recordId,
      name,
      isOutsideFood,
      stockOutSource: stockOut?.source || "",
    });
    mealTotals[meal] += 1;
    totalRecipes += 1;
  }

  const activeTimings = MEAL_TIMINGS.filter((m) => mealTotals[m] > 0);
  const columns = activeTimings.length ? activeTimings : MEAL_TIMINGS;

  const dateBlocks = [...grouped.keys()].sort().map((iso) => {
    const meals = grouped.get(iso);
    const rowSpan = Math.max(1, ...columns.map((m) => meals[m].length));
    const rows = Array.from({ length: rowSpan }, (_, idx) =>
      columns.map((m) => meals[m][idx] || null),
    );
    const { dateText, dayText, isSunday } = formatDateParts(iso);
    const holidayName = holidayMap.get(iso) || "";
    return {
      iso,
      dateText,
      dayText,
      isSunday,
      isToday: iso === todayIso,
      holidayName,
      isSpecialRed: isSunday || Boolean(holidayName),
      rowSpan,
      rows,
    };
  });

  const periodLabel =
    startDate && endDate
      ? `${formatDateParts(startDate).dateText} – ${formatDateParts(endDate).dateText}`
      : startDate || endDate || "";

  const generatedAt = formatGeneratedTimestampKolkata();

  const payload = {
    meta: {
      locationName: locationName || "All Locations",
      startDate,
      endDate,
      periodLabel,
      totalDays: dateBlocks.length,
      totalRecipes,
      mealTotals,
      generatedAt,
    },
    columns,
    dateBlocks,
    recipesById,
  };

  const titleText = `Recipe List${locationName ? ` – ${locationName}` : ""}${periodLabel ? ` (${periodLabel})` : ""}`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(titleText)}</title>
  <style>
${DIET_CHART_RECIPE_STYLES}
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card">
      <div class="top-bar">
        <div>
          <h1>Recipe List</h1>
          <p class="meta">
            ${escapeHtml(locationName || "All Locations")}${periodLabel ? ` · ${escapeHtml(periodLabel)}` : ""} · Generated ${escapeHtml(generatedAt)}
          </p>
          <div class="badges">
            <span class="badge">${dateBlocks.length} days</span>
            <span class="badge">${totalRecipes} recipes</span>
            <span class="badge">Offline Interactive HTML</span>
          </div>
        </div>
        <div class="toolbar">
          <input id="searchBox" class="search-input" type="search" placeholder="Search recipe or ingredient…" autocomplete="off" />
          <button id="themeBtn" class="btn" type="button" title="Toggle light/dark mode">Theme</button>
          <button id="printBtn" class="btn" type="button" title="Print schedule">Print</button>
        </div>
      </div>
      <p class="hint">Tap any recipe name to open its Recipe Details popup, then tap the Stock Out icon inside to view Actual (or Planned) stock-out.</p>
    </div>

    <div class="card" id="chartCard">
      <div class="charts-grid">
        <div class="chart-box" data-box="meal">
          <div class="chart-head">
            <h2>Meal Distribution</h2>
            <div class="chart-toggle">
              <button type="button" data-mode="donut" class="active">Donut</button>
              <button type="button" data-mode="bar">Bar</button>
            </div>
          </div>
          <div id="mealChart"></div>
        </div>
        <div class="chart-box" data-box="so">
          <div class="chart-head">
            <h2>Stock-Out Coverage</h2>
            <div class="chart-toggle">
              <button type="button" data-mode="bar" class="active">Bar</button>
              <button type="button" data-mode="donut">Donut</button>
            </div>
          </div>
          <div id="soChart"></div>
        </div>
      </div>
    </div>

    <div class="card">
      <div id="tableContainer" class="table-wrap"></div>
    </div>
  </div>

  <!-- Recipe Details Modal -->
  <div id="recipeModalBackdrop" class="modal-backdrop" role="dialog" aria-modal="true" aria-label="Recipe Details">
    <section class="modal">
      <div class="modal-head">
        <h2 id="rmTitle">Recipe</h2>
        <div class="modal-actions">
          <button id="rmStockOutBtn" class="btn" type="button" style="height:34px;padding:0 10px;font-size:0.78rem;">Stock Out</button>
          <button id="rmCloseBtn" class="icon-btn" type="button" aria-label="Close">×</button>
        </div>
      </div>
      <p id="rmMeta" class="modal-sub"></p>
      <div id="rmBody"></div>
    </section>
  </div>

  <!-- Stock Out Modal -->
  <div id="stockModalBackdrop" class="modal-backdrop top-layer" role="dialog" aria-modal="true" aria-label="Stock Out Details">
    <section class="modal compact">
      <div class="modal-head">
        <div>
          <h2 id="smTitle">Stock Out</h2>
          <p id="smSub" class="modal-sub" style="margin:2px 0 0;"></p>
        </div>
        <button id="smCloseBtn" class="icon-btn" type="button" aria-label="Close">×</button>
      </div>
      <div id="smBody" class="item-list"></div>
    </section>
  </div>

  <div id="chartTip" class="chart-tip" role="status" aria-live="polite"></div>
  <script id="recipe-data" type="application/json">${safeJsonForScript(payload)}</script>
  <script>
${DIET_CHART_RECIPE_SCRIPT}
  </script>
</body>
</html>
`;
}
