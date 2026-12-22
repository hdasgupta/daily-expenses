/**
 * @file backend/src/services/dietChartRecipeHtmlService.js
 * @description Generates a self-contained, offline interactive HTML file for a diet chart period with merged dates, holiday/Sunday/today highlighting, live search, dark/light toggle, and modal popups for Recipe Details and Actual/Planned Stock-Out.
 * @exports buildDietChartRecipeHtml
 */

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
    const name = String(rawRecipe.name || "Recipe").trim() || "Recipe";
    const key = name.toLowerCase();
    const recordId = `r-${seq++}`;
    const mealKey = meal.toLowerCase();
    const stockOut =
      actualStockOutByEntryKey[`${iso}|${mealKey}|${key}`] ||
      actualStockOutByEntryKey[`${iso}||${key}`] ||
      plannedStockOutByRecipeKey[key] ||
      stockOutByRecipeKey[key] ||
      null;
    recipesById[recordId] = {
      id: rawRecipe.id != null ? String(rawRecipe.id) : recordId,
      name,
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
    :root {
      --bg: #f3f7fb;
      --card: #ffffff;
      --text: #102a43;
      --muted: #52677b;
      --line: #d4e0ec;
      --primary: #0f766e;
      --primary-soft: rgba(15, 118, 110, 0.12);
      --primary-date: rgba(15, 118, 110, 0.20);
      --danger: #b91c1c;
      --danger-soft: rgba(244, 63, 94, 0.10);
      --danger-date: rgba(244, 63, 94, 0.18);
      --band-a: #ffffff;
      --band-a-date: #dcebfa;
      --band-b: #ebf4fd;
      --band-b-date: #c5e0f7;
      --header-bg: #0e4f5c;
      --header-text: #ffffff;
      --footer-bg: #e2edf8;
      --chip-bg: #e6f2f1;
      --chip-text: #0f5c56;
      --badge-actual-bg: #dcfce7;
      --badge-actual-text: #166534;
      --badge-planned-bg: #fef3c7;
      --badge-planned-text: #92400e;
      --backdrop: rgba(8, 22, 33, 0.58);
      --shadow: 0 18px 42px rgba(10, 32, 50, 0.22);
    }
    html.dark {
      --bg: #0b1c26;
      --card: #122836;
      --text: #edf4f8;
      --muted: #9eb4c4;
      --line: #274457;
      --primary: #2dd4bf;
      --primary-soft: rgba(45, 212, 191, 0.14);
      --primary-date: rgba(45, 212, 191, 0.24);
      --danger: #fb7185;
      --danger-soft: rgba(244, 63, 94, 0.13);
      --danger-date: rgba(244, 63, 94, 0.22);
      --band-a: #122836;
      --band-a-date: #173446;
      --band-b: #163041;
      --band-b-date: #1c3d52;
      --header-bg: #0d3a45;
      --header-text: #f0f9ff;
      --footer-bg: #173446;
      --chip-bg: #1b3d4f;
      --chip-text: #a7f3d0;
      --badge-actual-bg: rgba(34, 197, 94, 0.2);
      --badge-actual-text: #86efac;
      --badge-planned-bg: rgba(245, 158, 11, 0.22);
      --badge-planned-text: #fcd34d;
      --backdrop: rgba(2, 8, 14, 0.72);
      --shadow: 0 22px 48px rgba(0, 0, 0, 0.45);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 14px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Oxygen, Ubuntu, sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.45;
    }
    .wrap { max-width: 1180px; margin: 0 auto; display: flex; flex-direction: column; gap: 14px; }
    .card {
      background: var(--card);
      border: 1px solid var(--line);
      border-radius: 14px;
      padding: 14px 16px;
      box-shadow: 0 4px 16px rgba(10, 32, 50, 0.06);
    }
    .top-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    h1 { margin: 0; font-size: 1.28rem; letter-spacing: -0.01em; }
    .meta { margin: 4px 0 0; font-size: 0.85rem; color: var(--muted); }
    .badges { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
    .badge {
      display: inline-flex;
      align-items: center;
      padding: 3px 10px;
      border-radius: 999px;
      font-size: 0.75rem;
      font-weight: 600;
      background: var(--chip-bg);
      color: var(--chip-text);
    }
    .toolbar {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: center;
    }
    .search-input {
      flex: 1 1 220px;
      min-width: 180px;
      height: 38px;
      padding: 0 12px;
      border-radius: 10px;
      border: 1px solid var(--line);
      background: var(--card);
      color: var(--text);
      font: inherit;
      font-size: 0.9rem;
    }
    .search-input:focus {
      outline: 2px solid var(--primary);
      outline-offset: 1px;
    }
    .btn {
      height: 38px;
      padding: 0 12px;
      border-radius: 10px;
      border: 1px solid var(--line);
      background: var(--card);
      color: var(--text);
      font: inherit;
      font-size: 0.84rem;
      font-weight: 600;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      white-space: nowrap;
    }
    .btn:hover { border-color: var(--primary); color: var(--primary); }
    .btn-primary {
      background: var(--primary);
      border-color: var(--primary);
      color: #ffffff;
    }
    html.dark .btn-primary { color: #052e2b; }
    .btn:disabled {
      opacity: 0.45;
      cursor: not-allowed;
      border-color: var(--line);
      color: var(--muted);
    }
    .table-wrap { overflow-x: auto; border-radius: 10px; border: 1px solid var(--line); }
    table { width: 100%; border-collapse: collapse; min-width: 640px; }
    thead th {
      position: sticky;
      top: 0;
      background: var(--header-bg);
      color: var(--header-text);
      text-align: left;
      padding: 10px 12px;
      font-size: 0.82rem;
      font-weight: 600;
      border: 1px solid rgba(255, 255, 255, 0.14);
      z-index: 2;
    }
    thead th.date-col { text-align: center; width: 140px; }
    tbody td {
      padding: 8px 11px;
      border: 1px solid var(--line);
      vertical-align: middle;
      font-size: 0.88rem;
    }
    tbody td.date-cell {
      text-align: center;
      font-weight: 600;
      white-space: nowrap;
      padding: 8px;
    }
    tbody td.date-cell.today-accent { box-shadow: inset 3px 0 0 var(--primary); color: var(--primary); }
    tbody td.date-cell.holiday-accent { box-shadow: inset 3px 0 0 var(--danger); color: var(--danger); }
    .day-sub { font-weight: 500; font-size: 0.8rem; color: var(--muted); }
    .today-pill {
      display: inline-block;
      margin-top: 4px;
      padding: 1px 8px;
      border-radius: 999px;
      font-size: 0.68rem;
      font-weight: 700;
      background: var(--primary);
      color: #ffffff;
    }
    html.dark .today-pill { color: #052e2b; }
    .holiday-name {
      margin-top: 3px;
      font-size: 0.74rem;
      font-weight: 600;
      white-space: normal;
      color: var(--danger);
    }
    .recipe-btn {
      background: none;
      border: none;
      padding: 0;
      margin: 0;
      color: inherit;
      font: inherit;
      font-weight: 500;
      text-align: left;
      cursor: pointer;
      display: inline-flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
      text-decoration: underline;
      text-decoration-color: rgba(15, 118, 110, 0.35);
      text-underline-offset: 2px;
    }
    html.dark .recipe-btn { text-decoration-color: rgba(45, 212, 191, 0.45); }
    .recipe-btn:hover { color: var(--primary); }
    .so-pill {
      display: inline-flex;
      align-items: center;
      padding: 1px 7px;
      border-radius: 999px;
      font-size: 0.68rem;
      font-weight: 700;
      text-decoration: none;
      letter-spacing: 0.01em;
    }
    .so-actual { background: var(--badge-actual-bg); color: var(--badge-actual-text); }
    .so-planned { background: var(--badge-planned-bg); color: var(--badge-planned-text); }
    .empty-cell { color: var(--muted); }
    tfoot td {
      background: var(--footer-bg);
      font-weight: 700;
      font-size: 0.85rem;
      padding: 9px 12px;
      border: 1px solid var(--line);
    }
    tfoot td.date-col { text-align: center; }
    .empty-msg { text-align: center; padding: 24px 12px; color: var(--muted); font-size: 0.92rem; }
    .hint { font-size: 0.78rem; color: var(--muted); margin: 8px 0 0; }
    .charts-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(290px, 1fr)); gap: 12px; }
    .chart-box { background: var(--band-b); border: 1px solid var(--line); border-radius: 12px; padding: 11px 13px; display: flex; flex-direction: column; gap: 8px; }
    .chart-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
    .chart-head h2 { margin: 0; font-size: 0.92rem; }
    .chart-toggle { display: inline-flex; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; background: var(--card); }
    .chart-toggle button { border: 0; background: transparent; color: var(--muted); font: inherit; font-size: 0.72rem; font-weight: 600; padding: 3px 8px; cursor: pointer; }
    .chart-toggle button.active { background: var(--primary); color: #fff; }
    html.dark .chart-toggle button.active { color: #052e2b; }
    .chart-donut-wrap { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 12px; }
    .chart-legend { display: flex; flex-direction: column; gap: 4px; flex: 1 1 140px; }
    .legend-item { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 0.78rem; padding: 2px 5px; border-radius: 6px; cursor: pointer; }
    .legend-item:hover { background: var(--primary-soft); }
    .legend-left { display: inline-flex; align-items: center; gap: 6px; }
    .legend-dot { width: 9px; height: 9px; border-radius: 3px; flex-shrink: 0; }
    .chart-svg { display: block; width: 100%; height: auto; }
    .chart-hit { cursor: pointer; transition: opacity 0.14s ease; }
    .chart-hit:hover { opacity: 0.85; }
    .chart-tip {
      position: fixed; pointer-events: none; z-index: 2000; display: none;
      background: var(--card); color: var(--text); border: 1px solid var(--line);
      border-radius: 9px; padding: 6px 9px; font-size: 0.78rem;
      box-shadow: 0 10px 26px rgba(10, 32, 50, 0.22);
    }
    .chart-tip strong { display: block; }

    /* Modal popups */
    .modal-backdrop {
      position: fixed;
      inset: 0;
      background: var(--backdrop);
      display: none;
      align-items: center;
      justify-content: center;
      padding: 14px;
      z-index: 1000;
    }
    .modal-backdrop.open { display: flex; }
    .modal-backdrop.top-layer { z-index: 1100; }
    .modal {
      width: min(560px, 100%);
      max-height: 88vh;
      overflow-y: auto;
      background: var(--card);
      color: var(--text);
      border: 1px solid var(--line);
      border-radius: 16px;
      padding: 16px 18px 20px;
      box-shadow: var(--shadow);
    }
    .modal.compact { width: min(460px, 100%); }
    .modal-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 10px;
      padding-bottom: 10px;
      border-bottom: 1px solid var(--line);
      margin-bottom: 12px;
    }
    .modal-head h2 { margin: 0; font-size: 1.08rem; line-height: 1.3; }
    .modal-actions { display: inline-flex; align-items: center; gap: 6px; flex-shrink: 0; }
    .icon-btn {
      width: 34px;
      height: 34px;
      border-radius: 9px;
      border: 1px solid var(--line);
      background: var(--card);
      color: var(--text);
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 1rem;
      line-height: 1;
    }
    .icon-btn:hover:not(:disabled) { border-color: var(--primary); color: var(--primary); }
    .icon-btn:disabled { opacity: 0.4; cursor: not-allowed; }
    .modal-sub { margin: 0 0 12px; font-size: 0.84rem; color: var(--muted); }
    .modal h3 { margin: 14px 0 8px; font-size: 0.94rem; }
    .item-list { display: flex; flex-direction: column; gap: 6px; }
    .item-row {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 10px;
      padding: 7px 10px;
      border-radius: 8px;
      background: var(--band-b);
      font-size: 0.87rem;
    }
    .item-row strong { white-space: nowrap; }
    .cat-tag {
      display: inline-block;
      margin-left: 6px;
      padding: 1px 6px;
      border-radius: 6px;
      font-size: 0.7rem;
      font-weight: 600;
      background: var(--chip-bg);
      color: var(--chip-text);
    }
    .steps { margin: 0; padding-left: 20px; display: flex; flex-direction: column; gap: 10px; }
    .steps li { font-size: 0.87rem; }
    .step-head { display: flex; justify-content: space-between; gap: 8px; font-weight: 600; }
    .step-min { font-size: 0.78rem; color: var(--muted); white-space: nowrap; }
    .steps p { margin: 3px 0 0; }
    .notes-box {
      padding: 9px 11px;
      border-radius: 8px;
      background: var(--primary-soft);
      font-size: 0.86rem;
    }
    @media print {
      body { background: #ffffff; padding: 0; }
      .toolbar, .hint, .modal-backdrop, .chart-toggle, .chart-tip { display: none !important; }
      .card { box-shadow: none; border: none; padding: 0; }
      .table-wrap { border: none; overflow: visible; }
      table { min-width: 0; }
      thead th { position: static; }
    }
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
    (function () {
      var data = JSON.parse(document.getElementById("recipe-data").textContent || "{}");
      var columns = data.columns || [];
      var dateBlocks = data.dateBlocks || [];
      var recipesById = data.recipesById || {};
      var currentRecipe = null;

      function esc(v) {
        return String(v == null ? "" : v)
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")
          .replace(/"/g, "&quot;")
          .replace(/'/g, "&#39;");
      }

      function fmtDateShort(iso) {
        var clean = String(iso || "").slice(0, 10);
        var parts = clean.split("-");
        if (parts.length !== 3) return clean;
        var dt = new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])));
        if (isNaN(dt.getTime())) return clean;
        return new Intl.DateTimeFormat("en-IN", {
          timeZone: "UTC",
          day: "2-digit",
          month: "short",
          year: "numeric",
        }).format(dt);
      }

      function matchesQuery(rec, q) {
        if (!q) return true;
        if (rec.name.toLowerCase().indexOf(q) !== -1) return true;
        if ((rec.category || "").toLowerCase().indexOf(q) !== -1) return true;
        if ((rec.region || "").toLowerCase().indexOf(q) !== -1) return true;
        for (var i = 0; i < (rec.ingredients || []).length; i++) {
          var ing = rec.ingredients[i];
          var ingName = typeof ing === "string" ? ing : (ing && ing.name) || "";
          if (ingName.toLowerCase().indexOf(q) !== -1) return true;
        }
        return false;
      }

      var PALETTE = ["#0f766e", "#2563eb", "#d97706", "#e11d48", "#7c3aed"];
      var SO_COLORS = ["#16a34a", "#d97706", "#94a3b8"];
      var chartModes = { meal: "donut", so: "bar" };
      var lastMealStats = [];
      var lastSoStats = [];
      var tipEl = document.getElementById("chartTip");
      function showTip(ev, title, detail) {
        if (!tipEl) return;
        tipEl.innerHTML = "<strong>" + esc(title) + "</strong><span>" + esc(detail) + "</span>";
        tipEl.style.display = "block";
        var x = (ev.clientX || (ev.touches && ev.touches[0] ? ev.touches[0].clientX : 100)) + 14;
        var y = (ev.clientY || (ev.touches && ev.touches[0] ? ev.touches[0].clientY : 100)) - 10;
        var w = tipEl.offsetWidth || 140, h = tipEl.offsetHeight || 42;
        if (x + w > window.innerWidth - 10) x = Math.max(10, x - w - 26);
        if (y + h > window.innerHeight - 10) y = Math.max(10, window.innerHeight - h - 10);
        tipEl.style.left = x + "px"; tipEl.style.top = y + "px";
      }
      function hideTip() { if (tipEl) tipEl.style.display = "none"; }
      function polarToXY(cx, cy, r, deg) {
        var rad = (deg - 90) * Math.PI / 180;
        return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
      }
      function arcPath(cx, cy, ro, ri, startDeg, endDeg) {
        if (endDeg - startDeg >= 359.9) endDeg = startDeg + 359.9;
        var p1 = polarToXY(cx, cy, ro, startDeg), p2 = polarToXY(cx, cy, ro, endDeg);
        var p3 = polarToXY(cx, cy, ri, endDeg), p4 = polarToXY(cx, cy, ri, startDeg);
        var lg = (endDeg - startDeg) > 180 ? 1 : 0;
        return "M" + p1[0].toFixed(2) + " " + p1[1].toFixed(2) + " A" + ro + " " + ro + " 0 " + lg + " 1 " + p2[0].toFixed(2) + " " + p2[1].toFixed(2) +
          " L" + p3[0].toFixed(2) + " " + p3[1].toFixed(2) + " A" + ri + " " + ri + " 0 " + lg + " 0 " + p4[0].toFixed(2) + " " + p4[1].toFixed(2) + " Z";
      }
      function drawMiniChart(elId, items, colors, mode, centerLbl) {
        var el = document.getElementById(elId);
        if (!el) return;
        var total = items.reduce(function (a, b) { return a + b.value; }, 0);
        if (mode === "donut") {
          var cx = 66, cy = 66, ro = 56, ri = 32, angle = 0;
          var svg = '<div class="chart-donut-wrap"><svg width="132" height="132" viewBox="0 0 132 132" role="img" aria-label="' + esc(centerLbl) + '">';
          var pos = items.filter(function (x) { return x.value > 0; });
          if (!pos.length || total <= 0) {
            svg += '<circle cx="' + cx + '" cy="' + cy + '" r="44" fill="none" stroke="var(--line)" stroke-width="24"></circle>';
          } else {
            for (var i = 0; i < pos.length; i++) {
              var it = pos[i], sweep = (it.value / total) * 360, sh = ((it.value / total) * 100).toFixed(1);
              var cIdx = items.indexOf(it);
              svg += '<path class="chart-hit" d="' + arcPath(cx, cy, ro, ri, angle, angle + sweep) + '" fill="' + colors[cIdx % colors.length] + '" stroke="var(--card)" stroke-width="1.5" data-lbl="' + esc(it.label) + '" data-detail="' + esc(it.value + " recipe(s) · " + sh + "%") + '"></path>';
              angle += sweep;
            }
          }
          svg += '<text x="' + cx + '" y="' + (cy - 3) + '" text-anchor="middle" font-size="9" fill="var(--muted)">' + esc(centerLbl) + '</text>';
          svg += '<text x="' + cx + '" y="' + (cy + 12) + '" text-anchor="middle" font-size="14" font-weight="700" fill="var(--text)">' + total + '</text></svg><div class="chart-legend">';
          for (var j = 0; j < items.length; j++) {
            var lj = items[j], ls = total > 0 ? ((lj.value / total) * 100).toFixed(1) : "0.0";
            svg += '<div class="legend-item chart-hit" data-lbl="' + esc(lj.label) + '" data-detail="' + esc(lj.value + " recipe(s) · " + ls + "%") + '">';
            svg += '<span class="legend-left"><span class="legend-dot" style="background:' + colors[j % colors.length] + ';"></span><span>' + esc(lj.label) + '</span></span>';
            svg += '<strong>' + lj.value + ' (' + ls + '%)</strong></div>';
          }
          el.innerHTML = svg + "</div></div>";
        } else {
          var maxV = 0;
          for (var m = 0; m < items.length; m++) if (items[m].value > maxV) maxV = items[m].value;
          var rowH = 26, lblW = 112, barW = 165, valW = 86, W = lblW + barW + valW, H = 8 + items.length * rowH;
          var bsvg = '<svg class="chart-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(centerLbl) + '">';
          for (var k = 0; k < items.length; k++) {
            var bk = items[k], pct = maxV > 0 ? (bk.value / maxV) * 100 : 0, bsh = total > 0 ? ((bk.value / total) * 100).toFixed(1) : "0.0";
            var y = 4 + k * rowH, bw = (pct / 100) * barW;
            bsvg += '<g class="chart-hit" data-lbl="' + esc(bk.label) + '" data-detail="' + esc(bk.value + " recipe(s) · " + bsh + "%") + '">';
            bsvg += '<text x="' + (lblW - 8) + '" y="' + (y + 15) + '" text-anchor="end" font-size="11" fill="var(--text)">' + esc(bk.label) + '</text>';
            bsvg += '<rect x="' + lblW + '" y="' + (y + 5) + '" width="' + barW + '" height="14" rx="7" fill="var(--line)" opacity="0.55"></rect>';
            if (bw > 0) bsvg += '<rect x="' + lblW + '" y="' + (y + 5) + '" width="' + Math.max(4, bw).toFixed(1) + '" height="14" rx="7" fill="' + colors[k % colors.length] + '"></rect>';
            bsvg += '<text x="' + (lblW + barW + 8) + '" y="' + (y + 15) + '" font-size="10.5" font-weight="600" fill="var(--text)">' + bk.value + ' (' + bsh + '%)</text>';
            bsvg += '<rect x="0" y="' + y + '" width="' + W + '" height="' + rowH + '" fill="transparent"></rect></g>';
          }
          el.innerHTML = bsvg + "</svg>";
        }
      }
      function updateCharts(totals, soCounts) {
        lastMealStats = columns.map(function (c) { return { label: c, value: totals[c] || 0 }; });
        lastSoStats = [
          { label: "Actual", value: soCounts.actual || 0 },
          { label: "Planned", value: soCounts.planned || 0 },
          { label: "None", value: soCounts.none || 0 },
        ];
        drawMiniChart("mealChart", lastMealStats, PALETTE, chartModes.meal, "Recipes");
        drawMiniChart("soChart", lastSoStats, SO_COLORS, chartModes.so, "Coverage");
      }

      function renderTable(query) {
        var q = String(query || "").trim().toLowerCase();
        var container = document.getElementById("tableContainer");
        var filteredBlocks = [];
        var totals = {};
        var totalCount = 0;
        var soCounts = { actual: 0, planned: 0, none: 0 };
        for (var c = 0; c < columns.length; c++) totals[columns[c]] = 0;

        for (var b = 0; b < dateBlocks.length; b++) {
          var blk = dateBlocks[b];
          var mealBuckets = [];
          var any = false;
          for (var m = 0; m < columns.length; m++) {
            var arr = [];
            for (var r = 0; r < blk.rows.length; r++) {
              var cell = blk.rows[r][m];
              if (!cell) continue;
              var rec = recipesById[cell.recordId];
              if (rec && matchesQuery(rec, q)) {
                arr.push(cell);
                totals[columns[m]] += 1;
                totalCount += 1;
                if (cell.stockOutSource === "actual") soCounts.actual += 1;
                else if (cell.stockOutSource === "planned") soCounts.planned += 1;
                else soCounts.none += 1;
                any = true;
              }
            }
            mealBuckets.push(arr);
          }
          if (!any) continue;
          var span = 1;
          for (var k = 0; k < mealBuckets.length; k++) {
            if (mealBuckets[k].length > span) span = mealBuckets[k].length;
          }
          var rows = [];
          for (var idx = 0; idx < span; idx++) {
            var rowCells = [];
            for (var col = 0; col < mealBuckets.length; col++) {
              rowCells.push(mealBuckets[col][idx] || null);
            }
            rows.push(rowCells);
          }
          filteredBlocks.push({
            iso: blk.iso,
            dateText: blk.dateText,
            dayText: blk.dayText,
            isToday: blk.isToday,
            isSpecialRed: blk.isSpecialRed,
            holidayName: blk.holidayName,
            rowSpan: span,
            rows: rows,
          });
        }

        updateCharts(totals, soCounts);
        if (filteredBlocks.length === 0) {
          container.innerHTML = '<div class="empty-msg">No recipes match your filter.</div>';
          return;
        }

        var html = '<table><thead><tr><th class="date-col">Date</th>';
        for (var h = 0; h < columns.length; h++) {
          html += '<th>' + esc(columns[h]) + '</th>';
        }
        html += '</tr></thead><tbody>';

        for (var bi = 0; bi < filteredBlocks.length; bi++) {
          var block = filteredBlocks[bi];
          var isAlt = bi % 2 === 1;
          var rowBg = block.isToday
            ? "var(--primary-soft)"
            : block.isSpecialRed
              ? "var(--danger-soft)"
              : isAlt
                ? "var(--band-b)"
                : "var(--band-a)";
          var dateBg = block.isToday
            ? "var(--primary-date)"
            : block.isSpecialRed
              ? "var(--danger-date)"
              : isAlt
                ? "var(--band-b-date)"
                : "var(--band-a-date)";
          var dateCls = "date-cell" + (block.isToday ? " today-accent" : block.isSpecialRed ? " holiday-accent" : "");

          for (var ri = 0; ri < block.rows.length; ri++) {
            html += '<tr>';
            if (ri === 0) {
              html += '<td class="' + dateCls + '" rowspan="' + block.rowSpan + '" style="background:' + dateBg + ';">';
              html += '<div>' + esc(block.dateText) + '</div>';
              if (block.dayText) html += '<div class="day-sub">(' + esc(block.dayText) + ')</div>';
              if (block.isToday) html += '<div class="today-pill">Today</div>';
              if (block.holidayName) html += '<div class="holiday-name">' + esc(block.holidayName) + '</div>';
              html += '</td>';
            }
            for (var ci = 0; ci < block.rows[ri].length; ci++) {
              var item = block.rows[ri][ci];
              html += '<td style="background:' + rowBg + ';">';
              if (item) {
                html += '<button type="button" class="recipe-btn" data-rid="' + esc(item.recordId) + '">';
                html += '<span>' + esc(item.name) + '</span>';
                if (item.stockOutSource === "actual") {
                  html += '<span class="so-pill so-actual" data-so-rid="' + esc(item.recordId) + '">Actual</span>';
                } else if (item.stockOutSource === "planned") {
                  html += '<span class="so-pill so-planned" data-so-rid="' + esc(item.recordId) + '">Planned</span>';
                }
                html += '</button>';
              } else {
                html += '<span class="empty-cell">—</span>';
              }
              html += '</td>';
            }
            html += '</tr>';
          }
        }

        html += '</tbody><tfoot><tr><td class="date-col">Total (' + totalCount + ')</td>';
        for (var fi = 0; fi < columns.length; fi++) {
          html += '<td>' + (totals[columns[fi]] || 0) + '</td>';
        }
        html += '</tr></tfoot></table>';
        container.innerHTML = html;
      }

      function openRecipeModal(recordId) {
        var rec = recipesById[recordId];
        if (!rec) return;
        currentRecipe = rec;
        document.getElementById("rmTitle").textContent = rec.name;

        var metaParts = [];
        if (rec.category) metaParts.push(rec.category);
        if (rec.region) metaParts.push(rec.region);
        metaParts.push("Prep " + (rec.prepMinutes || 0) + " min");
        metaParts.push("Cook " + (rec.cookMinutes || 0) + " min");
        metaParts.push("Serves " + (rec.servings || 2));
        if (rec.approxRecipePrice != null) metaParts.push("₹" + Number(rec.approxRecipePrice).toFixed(2));
        document.getElementById("rmMeta").textContent = metaParts.join(" · ");

        var soBtn = document.getElementById("rmStockOutBtn");
        if (rec.stockOut && rec.stockOut.items && rec.stockOut.items.length > 0) {
          soBtn.disabled = false;
          soBtn.textContent = rec.stockOut.source === "actual" ? "Actual Stock Out" : "Planned Stock Out";
          soBtn.title = "View " + soBtn.textContent;
        } else {
          soBtn.disabled = true;
          soBtn.textContent = "No Stock Out";
          soBtn.title = "No actual or planned stock-out available";
        }

        var body = "";
        var ings = rec.ingredients || [];
        body += "<h3>Ingredients</h3>";
        if (ings.length) {
          body += '<div class="item-list">';
          for (var i = 0; i < ings.length; i++) {
            var ing = ings[i];
            var iName = typeof ing === "string" ? ing : (ing && ing.name) || "Ingredient";
            var iQty = typeof ing === "string"
              ? "As needed"
              : ([ing.quantity, ing.unit].filter(Boolean).join(" ") || "As needed");
            body += '<div class="item-row"><span>' + esc(iName) + '</span><strong>' + esc(iQty) + '</strong></div>';
          }
          body += "</div>";
        } else {
          body += '<p class="modal-sub">No ingredient list available.</p>';
        }

        var steps = rec.steps || [];
        if (steps.length) {
          body += '<h3>Preparation</h3><ol class="steps">';
          for (var s = 0; s < steps.length; s++) {
            var st = steps[s];
            var isObj = st && typeof st === "object";
            var heading = (isObj && st.section) || ("Step " + (s + 1));
            var mins = (isObj && st.minutes) || 0;
            var txt = isObj ? (st.text || "") : String(st || "");
            body += '<li><div class="step-head"><span>' + esc(heading) + '</span><span class="step-min">' + esc(mins) + ' min</span></div><p>' + esc(txt) + '</p></li>';
          }
          body += "</ol>";
        }

        if (rec.notes) {
          body += '<h3>Notes</h3><div class="notes-box">' + esc(rec.notes) + '</div>';
        }

        document.getElementById("rmBody").innerHTML = body;
        document.getElementById("recipeModalBackdrop").classList.add("open");
      }

      function openStockModal(rec) {
        if (!rec || !rec.stockOut || !rec.stockOut.items || !rec.stockOut.items.length) return;
        var isActual = rec.stockOut.source === "actual";
        document.getElementById("smTitle").textContent = isActual ? "Actual Stock Out" : "Planned Stock Out";
        var subParts = [rec.name];
        if (isActual && rec.stockOut.date) subParts.push(fmtDateShort(rec.stockOut.date));
        if (isActual && rec.stockOut.foodTiming) subParts.push(rec.stockOut.foodTiming);
        if (!isActual) subParts.push("Saved planned template");
        document.getElementById("smSub").textContent = subParts.join(" · ");

        var html = "";
        for (var i = 0; i < rec.stockOut.items.length; i++) {
          var it = rec.stockOut.items[i];
          var qtyParts = [];
          if (it.quantity != null && it.quantity !== "") qtyParts.push(it.quantity);
          if (it.unitName || it.unit) qtyParts.push(it.unitName || it.unit);
          html += '<div class="item-row"><span>' + esc(it.itemName || "Item");
          if (it.categoryName) html += '<span class="cat-tag">' + esc(it.categoryName) + '</span>';
          html += '</span><strong>' + esc(qtyParts.join(" ") || "—") + '</strong></div>';
        }
        document.getElementById("smBody").innerHTML = html;
        document.getElementById("stockModalBackdrop").classList.add("open");
      }

      document.getElementById("tableContainer").addEventListener("click", function (e) {
        var soPill = e.target.closest("[data-so-rid]");
        if (soPill) {
          e.stopPropagation();
          var rec = recipesById[soPill.getAttribute("data-so-rid")];
          if (rec) openStockModal(rec);
          return;
        }
        var btn = e.target.closest("[data-rid]");
        if (btn) openRecipeModal(btn.getAttribute("data-rid"));
      });

      document.getElementById("rmStockOutBtn").addEventListener("click", function () {
        if (currentRecipe) openStockModal(currentRecipe);
      });
      document.getElementById("rmCloseBtn").addEventListener("click", function () {
        document.getElementById("recipeModalBackdrop").classList.remove("open");
      });
      document.getElementById("smCloseBtn").addEventListener("click", function () {
        document.getElementById("stockModalBackdrop").classList.remove("open");
      });
      document.getElementById("recipeModalBackdrop").addEventListener("mousedown", function (e) {
        if (e.target === this) this.classList.remove("open");
      });
      document.getElementById("stockModalBackdrop").addEventListener("mousedown", function (e) {
        if (e.target === this) this.classList.remove("open");
      });
      document.addEventListener("keydown", function (e) {
        if (e.key === "Escape") {
          var sm = document.getElementById("stockModalBackdrop");
          var rm = document.getElementById("recipeModalBackdrop");
          if (sm.classList.contains("open")) sm.classList.remove("open");
          else if (rm.classList.contains("open")) rm.classList.remove("open");
        }
      });

      document.getElementById("searchBox").addEventListener("input", function () {
        renderTable(this.value);
      });

      document.getElementById("printBtn").addEventListener("click", function () {
        window.print();
      });

      function applyTheme(mode) {
        if (mode === "dark") document.documentElement.classList.add("dark");
        else document.documentElement.classList.remove("dark");
        document.getElementById("themeBtn").textContent = mode === "dark" ? "Light" : "Dark";
      }
      var savedTheme = "light";
      try { savedTheme = localStorage.getItem("recipe-list-theme") || "light"; } catch (e) {}
      applyTheme(savedTheme);
      document.getElementById("themeBtn").addEventListener("click", function () {
        var next = document.documentElement.classList.contains("dark") ? "light" : "dark";
        applyTheme(next);
        try { localStorage.setItem("recipe-list-theme", next); } catch (e) {}
      });

      var cc = document.getElementById("chartCard");
      if (cc) {
        cc.addEventListener("click", function (ev) {
          var modeBtn = ev.target.closest("[data-mode]");
          if (modeBtn) {
            var box = modeBtn.closest("[data-box]");
            var m = modeBtn.getAttribute("data-mode");
            var bName = box.getAttribute("data-box");
            chartModes[bName] = m;
            var all = box.querySelectorAll("[data-mode]");
            for (var z = 0; z < all.length; z++) all[z].classList.remove("active");
            modeBtn.classList.add("active");
            if (bName === "meal") drawMiniChart("mealChart", lastMealStats, PALETTE, m, "Recipes");
            else drawMiniChart("soChart", lastSoStats, SO_COLORS, m, "Coverage");
            hideTip();
            return;
          }
          var hit = ev.target.closest(".chart-hit");
          if (hit) showTip(ev, hit.getAttribute("data-lbl"), hit.getAttribute("data-detail"));
        });
        cc.addEventListener("mousemove", function (ev) {
          var hit = ev.target.closest(".chart-hit");
          if (hit) showTip(ev, hit.getAttribute("data-lbl"), hit.getAttribute("data-detail"));
          else hideTip();
        });
        cc.addEventListener("mouseleave", hideTip);
      }

      renderTable("");
    })();
  </script>
</body>
</html>
`;
}
