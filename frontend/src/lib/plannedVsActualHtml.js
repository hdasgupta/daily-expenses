/**
 * @file frontend/src/lib/plannedVsActualHtml.js
 * @description Generates standalone interactive HTML for Planned vs Actual Stock-Out.
 * @exports buildPlannedVsActualHtml
 */

import { PLANNED_VS_ACTUAL_STYLES, PLANNED_VS_ACTUAL_SCRIPT } from "./htmlExports/plannedVsActualAssets";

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

export function buildPlannedVsActualHtml({ recipes = [], summary = {}, filterSummary = "" } = {}) {
  const cleanRecipes = (Array.isArray(recipes) ? recipes : []).map((rec) => ({
    recipeKey: String(rec?.recipeKey || rec?.recipeName || ""),
    recipeName: String(rec?.recipeName || "Recipe"),
    overallStatus: String(rec?.overallStatus || "ok"),
    plannedCost:
      rec?.plannedCost != null && Number.isFinite(Number(rec.plannedCost))
        ? Number(rec.plannedCost)
        : null,
    avgActualCost:
      rec?.avgActualCost != null && Number.isFinite(Number(rec.avgActualCost))
        ? Number(rec.avgActualCost)
        : null,
    costDelta:
      rec?.costDelta != null && Number.isFinite(Number(rec.costDelta))
        ? Number(rec.costDelta)
        : null,
    costVariancePct:
      rec?.costVariancePct != null && Number.isFinite(Number(rec.costVariancePct))
        ? Number(rec.costVariancePct)
        : null,
    cookedCount: Number(rec?.cookedCount || rec?.cookCount || 0),
    needsAttention: Boolean(rec?.needsAttention),
    items: (Array.isArray(rec?.items) ? rec.items : []).map((it) => ({
      itemName: String(it?.itemName || "Item"),
      categoryName: String(it?.categoryName || ""),
      plannedQty: it?.plannedQty != null ? Number(it.plannedQty) : null,
      plannedUnit: String(it?.plannedUnit || ""),
      avgActualQty: it?.avgActualQty != null ? Number(it.avgActualQty) : null,
      avgActualUnit: String(it?.avgActualUnit || ""),
      varianceQty: it?.varianceQty != null ? Number(it.varianceQty) : null,
      varianceUnit: String(it?.varianceUnit || ""),
      variancePct: it?.variancePct != null ? Number(it.variancePct) : null,
      costDelta: it?.costDelta != null ? Number(it.costDelta) : null,
      status: String(it?.status || "ok"),
    })),
  }));

  const generatedAt = formatGeneratedKolkata();
  const payload = {
    meta: { filterSummary: String(filterSummary || "").trim(), generatedAt },
    summary: summary || {},
    recipes: cleanRecipes,
  };

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Planned vs. Actual Variance (${cleanRecipes.length})</title>
  <style>
${PLANNED_VS_ACTUAL_STYLES}
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card">
      <div class="top-bar">
        <div>
          <h1>Planned vs. Actual Variance</h1>
          <p class="meta">
            ${payload.meta.filterSummary ? `${escapeHtml(payload.meta.filterSummary)} · ` : ""}${cleanRecipes.length} recipe(s) · Generated ${escapeHtml(generatedAt)}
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
        <div class="chart-box" data-box="cmp">
          <div class="chart-head">
            <h2>Top Recipes: Planned vs. Avg Actual</h2>
          </div>
          <div class="chart-svg-wrap" id="cmpChart"></div>
          <div class="legend-row">
            <span><span class="legend-dot" style="background:#0f766e;"></span>Planned Cost</span>
            <span><span class="legend-dot" style="background:#e11d48;"></span>Avg Actual Cost</span>
          </div>
        </div>
        <div class="chart-box" data-box="st">
          <div class="chart-head">
            <h2>Status Distribution</h2>
            <div class="chart-toggle">
              <button type="button" data-mode="donut" class="active">Donut</button>
              <button type="button" data-mode="bar">Bar</button>
            </div>
          </div>
          <div id="stChart"></div>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="filters">
        <input id="qInput" class="input" type="search" placeholder="Search recipe or ingredient…" />
        <select id="stSel" class="select">
          <option value="">All Statuses</option>
          <option value="over">Over Used</option>
          <option value="under">Under Used</option>
          <option value="unplanned">Unplanned</option>
          <option value="unused">Unused</option>
          <option value="ok">On Track</option>
          <option value="not_cooked">Not Cooked</option>
          <option value="no_plan">No Plan</option>
        </select>
        <button id="clearBtn" class="btn" type="button">Clear</button>
      </div>
      <div class="subline" id="subText"></div>
      <div class="table-wrap" id="tblHost"></div>
    </div>
  </div>

  <div id="modalBackdrop" class="modal-backdrop" role="dialog" aria-modal="true" aria-label="Recipe Variance Details">
    <section class="modal">
      <div class="modal-head">
        <div>
          <h2 id="dmTitle">Recipe</h2>
          <p id="dmSub" class="meta"></p>
        </div>
        <button id="dmClose" class="icon-btn" type="button" aria-label="Close">×</button>
      </div>
      <div id="dmBody" class="table-wrap"></div>
    </section>
  </div>

  <div id="chartTip" class="chart-tip" role="status" aria-live="polite"></div>
  <script id="pva-data" type="application/json">${safeJsonForScript(payload)}</script>
  <script>
${PLANNED_VS_ACTUAL_SCRIPT}
  </script>
</body>
</html>
`;
}
