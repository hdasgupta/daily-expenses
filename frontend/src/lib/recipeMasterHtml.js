/**
 * @file frontend/src/lib/recipeMasterHtml.js
 * @description Generates standalone interactive HTML for Recipe Master.
 * @exports buildRecipeMasterHtml
 */

import { RECIPE_MASTER_STYLES, RECIPE_MASTER_SCRIPT } from "./htmlExports/recipeMasterAssets";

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

export function buildRecipeMasterHtml({ recipes = [], filterSummary = "" } = {}) {
  const cleanRecipes = (Array.isArray(recipes) ? recipes : []).map((r, idx) => ({
    id: r?.id != null ? String(r.id) : `r-${idx}`,
    name: String(r?.name || "Recipe").trim() || "Recipe",
    category: String(r?.category || "Uncategorized").trim() || "Uncategorized",
    region: String(r?.region || "Unspecified").trim() || "Unspecified",
    prepMinutes: Number(r?.prepMinutes || 0),
    cookMinutes: Number(r?.cookMinutes || 0),
    totalMinutes: Number(r?.prepMinutes || 0) + Number(r?.cookMinutes || 0),
    servings: Number(r?.servings || 2),
    approxRecipePrice:
      r?.approxRecipePrice != null && Number.isFinite(Number(r.approxRecipePrice))
        ? Number(r.approxRecipePrice)
        : null,
    usageCount: Number(r?.totalUsageCount ?? r?.usageCount ?? 0),
    hasStockOut: Boolean(r?.hasRecentStockOut || r?.hasStockOut),
    hasPlannedStockOut: Boolean(r?.hasPlannedStockOut),
    ingredients: Array.isArray(r?.ingredients) ? r.ingredients : [],
    steps: Array.isArray(r?.steps) ? r.steps : [],
    notes: String(r?.notes || "").trim(),
  }));

  const generatedAt = formatGeneratedKolkata();
  const payload = {
    meta: {
      total: cleanRecipes.length,
      filterSummary: String(filterSummary || "").trim(),
      generatedAt,
    },
    recipes: cleanRecipes,
  };

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Recipe Master Catalog (${cleanRecipes.length})</title>
  <style>
${RECIPE_MASTER_STYLES}
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card">
      <div class="top-bar">
        <div>
          <h1>Recipe Master</h1>
          <p class="meta">
            ${cleanRecipes.length} recipes${payload.meta.filterSummary ? ` · Filtered: ${escapeHtml(payload.meta.filterSummary)}` : ""} · Generated ${escapeHtml(generatedAt)}
          </p>
        </div>
        <div class="toolbar">
          <button id="themeBtn" class="btn" type="button">Theme</button>
          <button id="printBtn" class="btn" type="button">Print</button>
        </div>
      </div>
    </div>

    <div class="card" id="summaryCard">
      <div class="kpi-grid" id="kpiGrid"></div>
      <div class="charts-grid" id="chartsGrid">
        <div class="chart-box" data-box="cat">
          <div class="chart-head">
            <h2>Categories</h2>
            <div class="chart-toggle">
              <button type="button" data-mode="donut" class="active">Donut</button>
              <button type="button" data-mode="bar">Bar</button>
            </div>
          </div>
          <div id="catChart"></div>
        </div>
        <div class="chart-box" data-box="reg">
          <div class="chart-head">
            <h2>Regions</h2>
            <div class="chart-toggle">
              <button type="button" data-mode="bar" class="active">Bar</button>
              <button type="button" data-mode="donut">Donut</button>
            </div>
          </div>
          <div id="regChart"></div>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="filters">
        <input id="qInput" class="input" type="search" placeholder="Search recipe, ingredient, category, region, or notes…" />
        <select id="catSel" class="select"><option value="">All Categories</option></select>
        <select id="regSel" class="select"><option value="">All Regions</option></select>
        <button id="clearBtn" class="btn" type="button">Clear</button>
      </div>
      <div class="subline">
        <span id="subText"></span>
        <span>Tap any recipe row for ingredients &amp; preparation steps</span>
      </div>
      <div class="table-wrap" id="tblHost"></div>
      <div class="pager">
        <span id="pageInfo"></span>
        <div class="pager-btns">
          <button id="prevBtn" class="btn" type="button">Prev</button>
          <button id="nextBtn" class="btn" type="button">Next</button>
          <button id="showAllBtn" class="btn" type="button">Show All</button>
        </div>
      </div>
    </div>
  </div>

  <div id="modalBackdrop" class="modal-backdrop" role="dialog" aria-modal="true" aria-label="Recipe Details">
    <section class="modal">
      <div class="modal-head">
        <div>
          <h2 id="rmTitle">Recipe</h2>
          <p id="rmMeta" class="meta"></p>
        </div>
        <button id="rmClose" class="icon-btn" type="button" aria-label="Close">×</button>
      </div>
      <div id="rmBody"></div>
    </section>
  </div>

  <div id="chartTip" class="chart-tip" role="status" aria-live="polite"></div>
  <script id="rm-data" type="application/json">${safeJsonForScript(payload)}</script>
  <script>
${RECIPE_MASTER_SCRIPT}
  </script>
</body>
</html>
`;
}
