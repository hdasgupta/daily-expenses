/**
 * @file frontend/src/lib/periodicalDietCostHtml.js
 * @description Generates standalone interactive HTML for Periodical Diet Cost.
 * @exports buildPeriodicalDietCostHtml
 */

import { PERIODICAL_DIET_COST_STYLES, PERIODICAL_DIET_COST_SCRIPT } from "./htmlExports/periodicalDietCostAssets";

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

function formatGeneratedKolkata() {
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

export function buildPeriodicalDietCostHtml({
  title = "Periodical Diet Cost",
  subtitle = "",
  period = "weekly",
  filterSummary = "",
  rows = [],
} = {}) {
  const cleanRows = (Array.isArray(rows) ? rows : []).map((w) => ({
    weekStart: String(w?.weekStart || ""),
    label: String(w?.weekLabel || w?.label || w?.weekStart || ""),
    axisLabel: String(w?.label || w?.weekStart || ""),
    avgDailyCost: Number(w?.avgDailyCost || 0),
    avgBreakfastCost: Number(w?.avgBreakfastCost || 0),
    avgLunchCost: Number(w?.avgLunchCost || 0),
    avgEveningSnacksCost: Number(w?.avgEveningSnacksCost || 0),
    avgDinnerCost: Number(w?.avgDinnerCost || 0),
    totalWeekCost: Number(w?.totalWeekCost || 0),
    pricedDays: Number(w?.pricedDays || 0),
    activeDays: Number(w?.activeDays || 0),
    weekDayDivisor: Number(w?.weekDayDivisor || 1),
  }));

  const generatedAt = formatGeneratedKolkata();
  const payload = {
    meta: { title, subtitle, period, filterSummary, generatedAt },
    rows: cleanRows,
  };

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <style>
${PERIODICAL_DIET_COST_STYLES}
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card">
      <div class="top-bar">
        <div>
          <h1>${escapeHtml(title)}</h1>
          <p class="meta">
            ${filterSummary ? `${escapeHtml(filterSummary)} · ` : ""}${cleanRows.length} period(s) · Generated ${escapeHtml(generatedAt)}
          </p>
        </div>
        <div class="toolbar">
          <button id="themeBtn" class="btn" type="button">Theme</button>
          <button id="printBtn" class="btn" type="button">Print</button>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="kpi-grid" id="kpiGrid"></div>
      <div class="charts-grid" id="chartsGrid">
        <div class="chart-box" data-box="trend">
          <div class="chart-head">
            <h2>Cost Trend by Period</h2>
            <div class="chart-toggle">
              <button type="button" data-mode="stacked" class="active">Meals</button>
              <button type="button" data-mode="total">Total</button>
              <button type="button" data-mode="line">Line</button>
            </div>
          </div>
          <div class="chart-svg-wrap" id="trendChart"></div>
          <div class="chart-legend" id="mealLegend"></div>
        </div>
        <div class="chart-box" data-box="meal">
          <div class="chart-head">
            <h2>Meal Cost Share</h2>
            <div class="chart-toggle">
              <button type="button" data-mode="donut" class="active">Donut</button>
              <button type="button" data-mode="bar">Bar</button>
            </div>
          </div>
          <div id="mealChart"></div>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="filters">
        <input id="qInput" class="input" type="search" placeholder="Filter periods…" />
      </div>
      <div class="subline" id="subText"></div>
      <div class="table-wrap" id="tblHost"></div>
    </div>
  </div>

  <div id="modalBackdrop" class="modal-backdrop" role="dialog" aria-modal="true" aria-label="Period Cost Details">
    <section class="modal">
      <div class="modal-head">
        <div>
          <h2 id="dmTitle">Period</h2>
          <p id="dmSub" class="meta"></p>
        </div>
        <button id="dmClose" class="icon-btn" type="button" aria-label="Close">×</button>
      </div>
      <div id="dmBody" class="kv-grid"></div>
    </section>
  </div>

  <div id="chartTip" class="chart-tip" role="status" aria-live="polite"></div>
  <script id="dc-data" type="application/json">${safeJsonForScript(payload)}</script>
  <script>
${PERIODICAL_DIET_COST_SCRIPT}
  </script>
</body>
</html>
`;
}
