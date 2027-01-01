/**
 * @file frontend/src/lib/dietAndStockHtml.js
 * @description Generates standalone interactive HTML for Diet & Stock report.
 * @exports buildDietAndStockHtml
 */

import { DIET_AND_STOCK_STYLES, DIET_AND_STOCK_SCRIPT } from "./htmlExports/dietAndStockAssets";

const MEALS = ["Breakfast", "Lunch", "Evening Snacks", "Dinner"];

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

function formatDateLabel(isoDate) {
  if (!isoDate) return "";
  const parts = String(isoDate).slice(0, 10).split("-");
  if (parts.length !== 3) return String(isoDate);
  const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (Number.isNaN(d.getTime())) return String(isoDate);
  return new Intl.DateTimeFormat("en-IN", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(d);
}

function formatQtyUnit(qty, unit) {
  const n = Number(qty);
  if (!Number.isFinite(n)) return "—";
  const rounded = Math.abs(n) >= 10 ? n.toFixed(2) : n.toFixed(3);
  const clean = rounded.replace(/\.?0+$/, "");
  return unit ? `${clean} ${unit}` : clean;
}

function summarizeRawList(list) {
  if (!Array.isArray(list) || list.length === 0) return "";
  const totals = new Map();
  for (const item of list) {
    const u = String(item?.unit || "").trim() || "unit";
    const q = Number(item?.qty || 0);
    if (!Number.isFinite(q) || q <= 0) continue;
    totals.set(u, (totals.get(u) || 0) + q);
  }
  return Array.from(totals.entries())
    .map(([u, q]) => formatQtyUnit(q, u))
    .join(" + ");
}

export function buildDietAndStockHtml({
  weekStart = "",
  weekEnd = "",
  locationName = "",
  days = [],
  dietByDate = {},
  marketingItems = [],
  stockRows = [],
  stockSummary = {},
} = {}) {
  const cleanDays = (Array.isArray(days) ? days : []).map((day) => {
    const dayMeals = dietByDate?.[day] || {};
    const meals = {};
    for (const meal of MEALS) {
      const entries = Array.isArray(dayMeals[meal]) ? dayMeals[meal] : [];
      meals[meal] = entries.map((entry) => ({
        name: String(entry?.recipe?.name || entry?.recipe_name || "Untitled Recipe"),
        isOutsideFood: Boolean(entry?.isOutsideFood || entry?.recipe?.isOutsideFood),
      }));
    }
    return {
      date: String(day),
      label: formatDateLabel(day),
      meals,
    };
  });

  const dietRecipeCount = cleanDays.reduce(
    (sum, d) =>
      sum + MEALS.reduce((ms, m) => ms + (Array.isArray(d.meals[m]) ? d.meals[m].length : 0), 0),
    0,
  );

  const cleanMarketing = (Array.isArray(marketingItems) ? marketingItems : []).map((row) => {
    const hasStock = Boolean(row?.stock);
    const stockQty = hasStock ? Number(row.stock.qty || 0) : null;
    const stockUnit = hasStock ? String(row.stock.unitName || "").trim() : "";
    const stockText = hasStock ? formatQtyUnit(stockQty, stockUnit) : "—";
    let stockStatus = row?.stock?.status || "";
    if (!stockStatus) {
      if (!hasStock || stockQty <= 0) {
        stockStatus = "out_of_stock";
      } else if (
        Number(row.stock.reorderLevel || 0) > 0 &&
        stockQty <= Number(row.stock.reorderLevel || 0)
      ) {
        stockStatus = "low_stock";
      } else {
        stockStatus = "in_stock";
      }
    }
    return {
      itemName: String(row?.itemName || "Item"),
      stockQty: stockQty != null && Number.isFinite(stockQty) ? stockQty : -1,
      stockText,
      stockStatus,
      typeLabel:
        !row?.hasPurchased && row?.hasPlanned
          ? "Planned"
          : row?.hasPurchased
            ? "Purchased"
            : "Listed",
    };
  });

  const cleanStockRows = (Array.isArray(stockRows) ? stockRows : []).map((row) => {
    const activeUnit = String(row?.activeFamily || "").trim();
    const plannedText = row?.hasMismatch
      ? summarizeRawList(row?.plannedRawList) || "—"
      : Number(row?.plannedBaseQty || 0) > 0
        ? formatQtyUnit(row.plannedBaseQty, activeUnit)
        : "—";
    const stockText = row?.hasMismatch
      ? row?.stockRawQty > 0
        ? formatQtyUnit(row.stockRawQty, row.stockUnitName || "")
        : "0"
      : formatQtyUnit(row?.stockBaseQty || 0, activeUnit);
    const toPurchaseText = row?.hasMismatch
      ? summarizeRawList(row?.toPurchaseRawList) || "—"
      : Number(row?.toPurchaseBaseQty || 0) > 0
        ? formatQtyUnit(row.toPurchaseBaseQty, activeUnit)
        : "—";
    const gapVal = Number(row?.gap);
    const gapText = row?.hasMismatch
      ? "Unit Mismatch"
      : Number(row?.plannedBaseQty || 0) <= 0
        ? "—"
        : Number.isFinite(gapVal)
          ? (gapVal >= 0 ? "+" : "") + formatQtyUnit(gapVal, activeUnit)
          : "—";
    return {
      itemName: String(row?.itemName || "Item"),
      plannedQty: Number(row?.plannedBaseQty || 0),
      plannedText,
      stockQty: Number(row?.stockBaseQty || 0),
      stockText,
      toPurchaseQty: Number(row?.toPurchaseBaseQty || 0),
      toPurchaseText,
      gapQty: Number.isFinite(gapVal) ? gapVal : 0,
      gapText,
      status: String(row?.status || "in_stock"),
      statusLabel: String(row?.statusLabel || "In Stock"),
    };
  });

  const summary = {
    dietRecipes: dietRecipeCount,
    marketingItems: cleanMarketing.length,
    stockTotal: Number(stockSummary?.total ?? cleanStockRows.length),
    shortfall: Number(
      stockSummary?.shortfall ?? cleanStockRows.filter((r) => r.status === "shortfall").length,
    ),
    mismatch: Number(
      stockSummary?.mismatch ?? cleanStockRows.filter((r) => r.status === "mismatch").length,
    ),
    covered: Number(
      stockSummary?.covered ?? cleanStockRows.filter((r) => r.status === "covered").length,
    ),
    inStock: Number(
      stockSummary?.inStock ?? cleanStockRows.filter((r) => r.status === "in_stock").length,
    ),
  };

  const rangeLabel =
    weekStart && weekEnd
      ? `${formatDateLabel(weekStart)} to ${formatDateLabel(weekEnd)}`
      : weekStart || weekEnd || "Next 7 Days";

  const payload = {
    meta: {
      locationName: String(locationName || "All Locations"),
      rangeLabel,
      generatedAt: formatGeneratedKolkata(),
    },
    summary,
    days: cleanDays,
    marketingItems: cleanMarketing,
    stockRows: cleanStockRows,
  };

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Diet &amp; Stock (${rangeLabel.replace(/</g, "&lt;")})</title>
  <style>
${DIET_AND_STOCK_STYLES}
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card">
      <div class="top-bar">
        <div>
          <h1>Diet &amp; Stock Report</h1>
          <p class="meta" id="metaLine"></p>
        </div>
        <div class="toolbar">
          <button type="button" class="btn" id="themeBtn">Dark Mode</button>
          <button type="button" class="btn" id="printBtn">Print</button>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="kpi-grid" id="kpiGrid"></div>
    </div>

    <div class="card">
      <div class="chart-head">
        <h2>Stock Coverage Status (click segment to filter Stock vs. Planned)</h2>
        <div id="chartModeBtns" style="display:flex;gap:6px;">
          <button type="button" class="btn active" id="modeDonutBtn">Donut</button>
          <button type="button" class="btn" id="modeBarBtn">Bar</button>
        </div>
      </div>
      <div class="chart-body">
        <div id="chartSvgWrap"></div>
        <div class="legend" id="chartLegend"></div>
      </div>
    </div>

    <div class="card">
      <div class="tabs" style="margin-bottom:12px;">
        <button type="button" class="tab-btn active" data-tab="stock">Stock vs. Planned</button>
        <button type="button" class="tab-btn" data-tab="diet">Diet Chart (7 Days)</button>
        <button type="button" class="tab-btn" data-tab="marketing">Marketing List</button>
      </div>

      <div class="panel" id="panel-stock">
        <div class="controls">
          <input type="search" class="input" id="stockSearch" placeholder="Search stock or planned items..." />
          <select class="select" id="stockStatusFilter">
            <option value="">All Statuses</option>
            <option value="shortfall">Shortfall</option>
            <option value="mismatch">Unit Mismatch</option>
            <option value="covered">Covered w/ Purchase</option>
            <option value="in_stock">Enough in Stock</option>
            <option value="no_plan">No Plan</option>
          </select>
          <span class="muted" id="stockCount" style="font-size:0.82rem;"></span>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th class="sortable" data-stock-sort="itemName">Item</th>
                <th class="sortable" data-stock-sort="plannedQty">Planned Need</th>
                <th class="sortable" data-stock-sort="stockQty">In Stock</th>
                <th class="sortable" data-stock-sort="toPurchaseQty">To Purchase</th>
                <th class="sortable" data-stock-sort="gapQty">Balance / Gap</th>
                <th class="sortable" data-stock-sort="status">Status</th>
              </tr>
            </thead>
            <tbody id="stockTbody"></tbody>
          </table>
        </div>
      </div>

      <div class="panel" id="panel-diet" style="display:none;">
        <div class="controls">
          <input type="search" class="input" id="dietSearch" placeholder="Search recipes or dates..." />
          <span class="muted" id="dietCount" style="font-size:0.82rem;"></span>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Breakfast</th>
                <th>Lunch</th>
                <th>Evening Snacks</th>
                <th>Dinner</th>
              </tr>
            </thead>
            <tbody id="dietTbody"></tbody>
          </table>
        </div>
      </div>

      <div class="panel" id="panel-marketing" style="display:none;">
        <div class="controls">
          <input type="search" class="input" id="mktSearch" placeholder="Search marketing items..." />
          <select class="select" id="mktStatusFilter">
            <option value="">All Stock States</option>
            <option value="out_of_stock">Out of Stock</option>
            <option value="low_stock">Low Stock</option>
            <option value="in_stock">In Stock</option>
          </select>
          <span class="muted" id="mktCount" style="font-size:0.82rem;"></span>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th class="sortable" data-mkt-sort="itemName">Marketing Item</th>
                <th class="sortable" data-mkt-sort="typeLabel">List Status</th>
                <th class="sortable" data-mkt-sort="stockQty">Currently In Stock</th>
                <th class="sortable" data-mkt-sort="stockStatus">Stock Health</th>
              </tr>
            </thead>
            <tbody id="mktTbody"></tbody>
          </table>
        </div>
      </div>
    </div>
  </div>
  <div class="tooltip" id="tooltip"></div>

  <script>
    const DATA = ${safeJsonForScript(payload)};
${DIET_AND_STOCK_SCRIPT}
  </script>
</body>
</html>`;
}
