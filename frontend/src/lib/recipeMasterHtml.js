/**
 * @file frontend/src/lib/recipeMasterHtml.js
 * @description Generates a self-contained, offline interactive HTML catalog for Recipe Master with KPI cards, interactive SVG Category/Region charts, live search/filters, sorting, pagination, Light/Dark toggle, and Recipe Details popup modal.
 * @exports buildRecipeMasterHtml
 */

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
    :root {
      --bg: #f3f7fb;
      --card: #ffffff;
      --text: #102a43;
      --muted: #52677b;
      --line: #d4e0ec;
      --primary: #0f766e;
      --primary-soft: rgba(15, 118, 110, 0.11);
      --header-bg: #0e4f5c;
      --header-text: #ffffff;
      --band: #f0f6fc;
      --chip-bg: #e6f2f1;
      --chip-text: #0f5c56;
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
      --header-bg: #0d3a45;
      --header-text: #f0f9ff;
      --band: #163041;
      --chip-bg: #1b3d4f;
      --chip-text: #a7f3d0;
      --backdrop: rgba(2, 8, 14, 0.72);
      --shadow: 0 22px 48px rgba(0, 0, 0, 0.45);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0; padding: 14px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Oxygen, Ubuntu, sans-serif;
      background: var(--bg); color: var(--text); line-height: 1.45;
    }
    .wrap { max-width: 1240px; margin: 0 auto; display: flex; flex-direction: column; gap: 12px; }
    .card {
      background: var(--card); border: 1px solid var(--line); border-radius: 14px;
      padding: 14px 16px; box-shadow: 0 4px 16px rgba(10, 32, 50, 0.06);
    }
    .top-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; }
    h1 { margin: 0; font-size: 1.25rem; letter-spacing: -0.01em; }
    h2 { margin: 0; font-size: 0.96rem; }
    .meta { margin: 3px 0 0; font-size: 0.84rem; color: var(--muted); }
    .toolbar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
    .btn {
      height: 36px; padding: 0 12px; border-radius: 9px; border: 1px solid var(--line);
      background: var(--card); color: var(--text); font: inherit; font-size: 0.83rem; font-weight: 600;
      cursor: pointer; display: inline-flex; align-items: center; gap: 6px; white-space: nowrap;
    }
    .btn:hover:not(:disabled) { border-color: var(--primary); color: var(--primary); }
    .btn:disabled { opacity: 0.45; cursor: not-allowed; }
    .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(145px, 1fr)); gap: 10px; margin-bottom: 12px; }
    .kpi { background: var(--band); border: 1px solid var(--line); border-radius: 11px; padding: 10px 12px; }
    .kpi-label { font-size: 0.74rem; color: var(--muted); font-weight: 600; }
    .kpi-value { font-size: 1.12rem; font-weight: 700; margin-top: 2px; }
    .charts-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(290px, 1fr)); gap: 12px; }
    .chart-box { background: var(--band); border: 1px solid var(--line); border-radius: 12px; padding: 11px 13px; display: flex; flex-direction: column; gap: 8px; }
    .chart-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
    .chart-toggle { display: inline-flex; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; background: var(--card); }
    .chart-toggle button { border: 0; background: transparent; color: var(--muted); font: inherit; font-size: 0.72rem; font-weight: 600; padding: 3px 8px; cursor: pointer; }
    .chart-toggle button.active { background: var(--primary); color: #fff; }
    html.dark .chart-toggle button.active { color: #052e2b; }
    .chart-donut-wrap { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 12px; }
    .chart-legend { display: flex; flex-direction: column; gap: 4px; flex: 1 1 140px; max-height: 190px; overflow-y: auto; }
    .legend-item { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 0.78rem; padding: 2px 5px; border-radius: 6px; cursor: pointer; }
    .legend-item:hover { background: var(--primary-soft); }
    .legend-left { display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
    .legend-dot { width: 9px; height: 9px; border-radius: 3px; flex-shrink: 0; }
    .legend-lbl { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 135px; }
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
    .filters { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 8px; }
    .input, .select {
      height: 36px; padding: 0 10px; border-radius: 9px; border: 1px solid var(--line);
      background: var(--card); color: var(--text); font: inherit; font-size: 0.86rem;
    }
    .input { flex: 1 1 220px; min-width: 170px; }
    .subline { font-size: 0.81rem; color: var(--muted); margin-bottom: 8px; display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px; }
    .table-wrap { overflow-x: auto; border: 1px solid var(--line); border-radius: 10px; }
    table { width: 100%; border-collapse: collapse; min-width: 580px; }
    thead th {
      position: sticky; top: 0; background: var(--header-bg); color: var(--header-text);
      padding: 9px 10px; font-size: 0.79rem; font-weight: 600; text-align: left;
      white-space: nowrap; cursor: pointer; user-select: none;
    }
    th.num, td.num { text-align: right; font-variant-numeric: tabular-nums; }
    tbody td { padding: 8px 10px; border-top: 1px solid var(--line); font-size: 0.85rem; vertical-align: middle; }
    tbody tr:nth-child(even) { background: var(--band); }
    tbody tr.clickable { cursor: pointer; }
    tbody tr.clickable:hover { background: var(--primary-soft); }
    .chip { display: inline-block; padding: 1px 7px; border-radius: 999px; font-size: 0.72rem; font-weight: 600; background: var(--chip-bg); color: var(--chip-text); }
    .pager { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; margin-top: 10px; font-size: 0.82rem; color: var(--muted); }
    .pager-btns { display: flex; gap: 6px; align-items: center; }
    .empty { text-align: center; padding: 24px 12px; color: var(--muted); }
    .modal-backdrop {
      position: fixed; inset: 0; background: var(--backdrop); display: none;
      align-items: center; justify-content: center; padding: 14px; z-index: 1000;
    }
    .modal-backdrop.open { display: flex; }
    .modal {
      width: min(560px, 100%); max-height: 88vh; overflow-y: auto;
      background: var(--card); color: var(--text); border: 1px solid var(--line);
      border-radius: 16px; padding: 16px 18px 20px; box-shadow: var(--shadow);
    }
    .modal-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; padding-bottom: 10px; border-bottom: 1px solid var(--line); margin-bottom: 10px; }
    .modal-head h2 { margin: 0; font-size: 1.08rem; }
    .icon-btn { width: 34px; height: 34px; border-radius: 9px; border: 1px solid var(--line); background: var(--card); color: var(--text); cursor: pointer; font-size: 1.05rem; }
    .modal h3 { margin: 14px 0 8px; font-size: 0.94rem; }
    .item-list { display: flex; flex-direction: column; gap: 6px; }
    .item-row { display: flex; justify-content: space-between; gap: 10px; padding: 7px 10px; border-radius: 8px; background: var(--band); font-size: 0.86rem; }
    .steps { margin: 0; padding-left: 20px; display: flex; flex-direction: column; gap: 9px; }
    .steps li { font-size: 0.86rem; }
    .step-head { display: flex; justify-content: space-between; font-weight: 600; gap: 8px; }
    .step-min { font-size: 0.78rem; color: var(--muted); white-space: nowrap; }
    .steps p { margin: 3px 0 0; }
    .notes-box { padding: 9px 11px; border-radius: 8px; background: var(--primary-soft); font-size: 0.85rem; }
    @media print {
      body { background: #fff; padding: 0; }
      .toolbar, .filters, .pager, .chart-toggle, .chart-tip, .modal-backdrop { display: none !important; }
      .card { box-shadow: none; border: none; padding: 6px 0; }
      .table-wrap { border: none; overflow: visible; }
    }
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
    (function () {
      var data = JSON.parse(document.getElementById("rm-data").textContent || "{}");
      var all = data.recipes || [];
      var PAGE_SIZE = 60;
      var state = { q: "", cat: "", reg: "", sortKey: "name", sortDir: "asc", page: 1, showAll: false };
      var chartModes = { cat: "donut", reg: "bar" };
      var PALETTE = ["#0f766e", "#2563eb", "#d97706", "#e11d48", "#7c3aed", "#059669", "#0284c7", "#ea580c", "#db2777", "#4f46e5"];
      var tipEl = document.getElementById("chartTip");

      function esc(v) {
        return String(v == null ? "" : v)
          .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
          .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
      }
      function showTip(ev, title, detail) {
        tipEl.innerHTML = "<strong>" + esc(title) + "</strong><span>" + esc(detail) + "</span>";
        tipEl.style.display = "block";
        var x = (ev.clientX || 100) + 14, y = (ev.clientY || 100) - 10;
        var w = tipEl.offsetWidth || 140, h = tipEl.offsetHeight || 42;
        if (x + w > window.innerWidth - 10) x = Math.max(10, x - w - 26);
        if (y + h > window.innerHeight - 10) y = Math.max(10, window.innerHeight - h - 10);
        tipEl.style.left = x + "px"; tipEl.style.top = y + "px";
      }
      function hideTip() { tipEl.style.display = "none"; }
      function polar(cx, cy, r, deg) {
        var rad = (deg - 90) * Math.PI / 180;
        return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
      }
      function arc(cx, cy, ro, ri, sDeg, eDeg) {
        if (eDeg - sDeg >= 359.9) eDeg = sDeg + 359.9;
        var p1 = polar(cx, cy, ro, sDeg), p2 = polar(cx, cy, ro, eDeg);
        var p3 = polar(cx, cy, ri, eDeg), p4 = polar(cx, cy, ri, sDeg);
        var lg = (eDeg - sDeg) > 180 ? 1 : 0;
        return "M" + p1[0].toFixed(2) + " " + p1[1].toFixed(2) + " A" + ro + " " + ro + " 0 " + lg + " 1 " + p2[0].toFixed(2) + " " + p2[1].toFixed(2) +
          " L" + p3[0].toFixed(2) + " " + p3[1].toFixed(2) + " A" + ri + " " + ri + " 0 " + lg + " 0 " + p4[0].toFixed(2) + " " + p4[1].toFixed(2) + " Z";
      }
      function countBy(rows, key) {
        var m = {};
        for (var i = 0; i < rows.length; i++) {
          var v = rows[i][key] || "Other";
          m[v] = (m[v] || 0) + 1;
        }
        return Object.keys(m).map(function (k) { return { label: k, value: m[k] }; })
          .sort(function (a, b) { return b.value - a.value; });
      }
      function renderChart(elId, items, mode, kind, centerLbl) {
        var top = items.slice(0, 8);
        var total = items.reduce(function (a, b) { return a + b.value; }, 0);
        var el = document.getElementById(elId);
        if (!top.length) { el.innerHTML = '<div class="empty">No data.</div>'; return; }
        if (mode === "donut") {
          var cx = 74, cy = 74, ro = 64, ri = 36, ang = 0;
          var svg = '<div class="chart-donut-wrap"><svg width="148" height="148" viewBox="0 0 148 148">';
          var topSum = top.reduce(function (a, b) { return a + b.value; }, 0) || 1;
          for (var i = 0; i < top.length; i++) {
            var it = top[i], sw = (it.value / topSum) * 360, sh = total > 0 ? ((it.value / total) * 100).toFixed(1) : "0.0";
            svg += '<path class="chart-hit" d="' + arc(cx, cy, ro, ri, ang, ang + sw) + '" fill="' + PALETTE[i % PALETTE.length] + '" stroke="var(--card)" stroke-width="1.5" data-kind="' + kind + '" data-lbl="' + esc(it.label) + '" data-detail="' + esc(it.value + " recipe(s) · " + sh + "%") + '"></path>';
            ang += sw;
          }
          svg += '<text x="' + cx + '" y="' + (cy - 3) + '" text-anchor="middle" font-size="9.5" fill="var(--muted)">' + esc(centerLbl) + '</text>';
          svg += '<text x="' + cx + '" y="' + (cy + 12) + '" text-anchor="middle" font-size="14" font-weight="700" fill="var(--text)">' + items.length + '</text></svg><div class="chart-legend">';
          for (var j = 0; j < top.length; j++) {
            var lj = top[j], ls = total > 0 ? ((lj.value / total) * 100).toFixed(1) : "0.0";
            svg += '<div class="legend-item chart-hit" data-kind="' + kind + '" data-lbl="' + esc(lj.label) + '" data-detail="' + esc(lj.value + " recipe(s) · " + ls + "%") + '">';
            svg += '<span class="legend-left"><span class="legend-dot" style="background:' + PALETTE[j % PALETTE.length] + ';"></span><span class="legend-lbl">' + esc(lj.label) + '</span></span><strong>' + lj.value + '</strong></div>';
          }
          el.innerHTML = svg + "</div></div>";
        } else {
          var maxV = top[0].value || 1;
          var rowH = 24, lblW = 122, barW = 175, valW = 78, W = lblW + barW + valW, H = 8 + top.length * rowH;
          var b = '<svg class="chart-svg" viewBox="0 0 ' + W + ' ' + H + '">';
          for (var k = 0; k < top.length; k++) {
            var bk = top[k], bw = (bk.value / maxV) * barW, bsh = total > 0 ? ((bk.value / total) * 100).toFixed(1) : "0.0";
            var y = 4 + k * rowH, sl = bk.label.length > 17 ? bk.label.slice(0, 15) + "…" : bk.label;
            b += '<g class="chart-hit" data-kind="' + kind + '" data-lbl="' + esc(bk.label) + '" data-detail="' + esc(bk.value + " recipe(s) · " + bsh + "%") + '">';
            b += '<text x="' + (lblW - 8) + '" y="' + (y + 14) + '" text-anchor="end" font-size="11" fill="var(--text)">' + esc(sl) + '</text>';
            b += '<rect x="' + lblW + '" y="' + (y + 4) + '" width="' + barW + '" height="13" rx="6.5" fill="var(--line)" opacity="0.55"></rect>';
            b += '<rect x="' + lblW + '" y="' + (y + 4) + '" width="' + Math.max(4, bw).toFixed(1) + '" height="13" rx="6.5" fill="' + PALETTE[k % PALETTE.length] + '"></rect>';
            b += '<text x="' + (lblW + barW + 8) + '" y="' + (y + 14) + '" font-size="10.5" font-weight="600" fill="var(--text)">' + bk.value + ' (' + bsh + '%)</text>';
            b += '<rect x="0" y="' + y + '" width="' + W + '" height="' + rowH + '" fill="transparent"></rect></g>';
          }
          el.innerHTML = b + "</svg>";
        }
      }

      // Populate filter dropdowns
      var catList = countBy(all, "category");
      var regList = countBy(all, "region");
      var catSel = document.getElementById("catSel");
      var regSel = document.getElementById("regSel");
      catList.forEach(function (c) { var o = document.createElement("option"); o.value = c.label; o.textContent = c.label + " (" + c.value + ")"; catSel.appendChild(o); });
      regList.forEach(function (r) { var o = document.createElement("option"); o.value = r.label; o.textContent = r.label + " (" + r.value + ")"; regSel.appendChild(o); });

      function getFiltered() {
        var q = state.q.trim().toLowerCase();
        var rows = all.filter(function (r) {
          if (state.cat && r.category !== state.cat) return false;
          if (state.reg && r.region !== state.reg) return false;
          if (!q) return true;
          if (r.name.toLowerCase().indexOf(q) !== -1) return true;
          if (r.category.toLowerCase().indexOf(q) !== -1) return true;
          if (r.region.toLowerCase().indexOf(q) !== -1) return true;
          if (r.notes && r.notes.toLowerCase().indexOf(q) !== -1) return true;
          for (var i = 0; i < r.ingredients.length; i++) {
            var ig = r.ingredients[i];
            var nm = typeof ig === "string" ? ig : (ig && ig.name) || "";
            if (nm.toLowerCase().indexOf(q) !== -1) return true;
          }
          return false;
        });
        var sk = state.sortKey, dir = state.sortDir === "desc" ? -1 : 1;
        rows.sort(function (a, b) {
          var av = a[sk], bv = b[sk];
          if (sk === "totalMinutes" || sk === "servings" || sk === "approxRecipePrice") {
            var an = av == null ? -1 : Number(av), bn = bv == null ? -1 : Number(bv);
            return (an - bn) * dir;
          }
          return String(av || "").localeCompare(String(bv || "")) * dir;
        });
        return rows;
      }

      function drawKpisAndCharts(rows) {
        var cats = countBy(rows, "category");
        var regs = countBy(rows, "region");
        var priced = rows.filter(function (r) { return r.approxRecipePrice != null; });
        var avgPrice = priced.length ? priced.reduce(function (a, r) { return a + r.approxRecipePrice; }, 0) / priced.length : null;
        var withPlanned = rows.filter(function (r) { return r.hasPlannedStockOut || r.hasStockOut; }).length;
        var kpis = [
          ["Recipes", String(rows.length)],
          ["Categories", String(cats.length)],
          ["Regions", String(regs.length)],
          ["Avg Price", avgPrice != null ? "₹" + avgPrice.toFixed(0) : "—"],
          ["Stock-Out Ready", String(withPlanned)],
        ];
        document.getElementById("kpiGrid").innerHTML = kpis.map(function (k) {
          return '<div class="kpi"><div class="kpi-label">' + esc(k[0]) + '</div><div class="kpi-value">' + esc(k[1]) + '</div></div>';
        }).join("");
        renderChart("catChart", cats, chartModes.cat, "cat", "Categories");
        renderChart("regChart", regs, chartModes.reg, "reg", "Regions");
      }

      function openModal(rec) {
        document.getElementById("rmTitle").textContent = rec.name;
        var meta = [rec.category, rec.region, "Prep " + rec.prepMinutes + "m", "Cook " + rec.cookMinutes + "m", "Serves " + rec.servings];
        if (rec.approxRecipePrice != null) meta.push("₹" + rec.approxRecipePrice.toFixed(2));
        document.getElementById("rmMeta").textContent = meta.join(" · ");
        var body = "<h3>Ingredients (" + rec.ingredients.length + ")</h3>";
        if (rec.ingredients.length) {
          body += '<div class="item-list">';
          for (var i = 0; i < rec.ingredients.length; i++) {
            var ig = rec.ingredients[i];
            var nm = typeof ig === "string" ? ig : (ig && ig.name) || "Ingredient";
            var qt = typeof ig === "string" ? "As needed" : ([ig.quantity, ig.unit].filter(Boolean).join(" ") || "As needed");
            body += '<div class="item-row"><span>' + esc(nm) + '</span><strong>' + esc(qt) + '</strong></div>';
          }
          body += "</div>";
        } else body += '<p class="meta">No ingredients listed.</p>';
        if (rec.steps.length) {
          body += '<h3>Preparation</h3><ol class="steps">';
          for (var s = 0; s < rec.steps.length; s++) {
            var st = rec.steps[s], isObj = st && typeof st === "object";
            var hd = (isObj && st.section) || ("Step " + (s + 1));
            var mn = (isObj && st.minutes) || 0;
            var tx = isObj ? (st.text || "") : String(st || "");
            body += '<li><div class="step-head"><span>' + esc(hd) + '</span><span class="step-min">' + esc(mn) + ' min</span></div><p>' + esc(tx) + '</p></li>';
          }
          body += "</ol>";
        }
        if (rec.notes) body += '<h3>Notes</h3><div class="notes-box">' + esc(rec.notes) + '</div>';
        document.getElementById("rmBody").innerHTML = body;
        document.getElementById("modalBackdrop").classList.add("open");
      }

      function render() {
        var rows = getFiltered();
        drawKpisAndCharts(rows);
        var totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
        if (state.page > totalPages) state.page = totalPages;
        var slice = state.showAll ? rows : rows.slice((state.page - 1) * PAGE_SIZE, state.page * PAGE_SIZE);
        document.getElementById("subText").textContent = "Showing " + slice.length + " of " + rows.length + " matching recipes (" + all.length + " total)";
        var host = document.getElementById("tblHost");
        if (!slice.length) {
          host.innerHTML = '<div class="empty">No recipes match your search.</div>';
        } else {
          var cols = [
            ["name", "Recipe Name", ""],
            ["category", "Category", ""],
            ["region", "Region", ""],
            ["totalMinutes", "Time", "num"],
            ["servings", "Serves", "num"],
            ["approxRecipePrice", "Approx Price", "num"],
          ];
          var h = "<table><thead><tr>";
          cols.forEach(function (c) {
            var arr = state.sortKey === c[0] ? (state.sortDir === "asc" ? " ▲" : " ▼") : "";
            h += '<th data-sort="' + c[0] + '"' + (c[2] ? ' class="' + c[2] + '"' : "") + ">" + c[1] + arr + "</th>";
          });
          h += "</tr></thead><tbody>";
          for (var i = 0; i < slice.length; i++) {
            var r = slice[i];
            h += '<tr class="clickable" data-idx="' + i + '">';
            h += "<td><strong>" + esc(r.name) + "</strong></td>";
            h += '<td><span class="chip">' + esc(r.category) + "</span></td>";
            h += "<td>" + esc(r.region) + "</td>";
            h += '<td class="num">' + r.totalMinutes + " min</td>";
            h += '<td class="num">' + r.servings + "</td>";
            h += '<td class="num">' + (r.approxRecipePrice != null ? "₹" + r.approxRecipePrice.toFixed(2) : "—") + "</td></tr>";
          }
          h += "</tbody></table>";
          host.innerHTML = h;
          host.onclick = function (ev) {
            var th = ev.target.closest("[data-sort]");
            if (th) {
              var k = th.getAttribute("data-sort");
              if (state.sortKey === k) state.sortDir = state.sortDir === "asc" ? "desc" : "asc";
              else { state.sortKey = k; state.sortDir = "asc"; }
              render(); return;
            }
            var tr = ev.target.closest("[data-idx]");
            if (tr) {
              var rec = slice[Number(tr.getAttribute("data-idx"))];
              if (rec) openModal(rec);
            }
          };
        }
        document.getElementById("pageInfo").textContent = state.showAll
          ? "Showing all " + rows.length + " recipes"
          : "Page " + state.page + " of " + totalPages;
        document.getElementById("prevBtn").disabled = state.showAll || state.page <= 1;
        document.getElementById("nextBtn").disabled = state.showAll || state.page >= totalPages;
        document.getElementById("showAllBtn").textContent = state.showAll ? "Paginate" : "Show All";
      }

      document.getElementById("qInput").addEventListener("input", function () { state.q = this.value; state.page = 1; render(); });
      catSel.addEventListener("change", function () { state.cat = this.value; state.page = 1; render(); });
      regSel.addEventListener("change", function () { state.reg = this.value; state.page = 1; render(); });
      document.getElementById("clearBtn").addEventListener("click", function () {
        state.q = ""; state.cat = ""; state.reg = ""; state.page = 1;
        document.getElementById("qInput").value = ""; catSel.value = ""; regSel.value = "";
        render();
      });
      document.getElementById("prevBtn").addEventListener("click", function () { if (state.page > 1) { state.page -= 1; render(); } });
      document.getElementById("nextBtn").addEventListener("click", function () { state.page += 1; render(); });
      document.getElementById("showAllBtn").addEventListener("click", function () { state.showAll = !state.showAll; state.page = 1; render(); });

      var cg = document.getElementById("chartsGrid");
      cg.addEventListener("click", function (ev) {
        var mb = ev.target.closest("[data-mode]");
        if (mb) {
          var box = mb.closest("[data-box]"), bn = box.getAttribute("data-box"), md = mb.getAttribute("data-mode");
          chartModes[bn] = md;
          box.querySelectorAll("[data-mode]").forEach(function (b) { b.classList.remove("active"); });
          mb.classList.add("active");
          drawKpisAndCharts(getFiltered());
          hideTip(); return;
        }
        var hit = ev.target.closest(".chart-hit");
        if (hit) {
          var kind = hit.getAttribute("data-kind"), lbl = hit.getAttribute("data-lbl");
          hideTip();
          if (kind === "cat") { state.cat = state.cat === lbl ? "" : lbl; catSel.value = state.cat; }
          if (kind === "reg") { state.reg = state.reg === lbl ? "" : lbl; regSel.value = state.reg; }
          state.page = 1; render();
        }
      });
      cg.addEventListener("mousemove", function (ev) {
        var hit = ev.target.closest(".chart-hit");
        if (hit) showTip(ev, hit.getAttribute("data-lbl"), hit.getAttribute("data-detail"));
        else hideTip();
      });
      cg.addEventListener("mouseleave", hideTip);

      document.getElementById("rmClose").addEventListener("click", function () { document.getElementById("modalBackdrop").classList.remove("open"); });
      document.getElementById("modalBackdrop").addEventListener("mousedown", function (e) { if (e.target === this) this.classList.remove("open"); });
      document.addEventListener("keydown", function (e) { if (e.key === "Escape") document.getElementById("modalBackdrop").classList.remove("open"); });
      document.getElementById("printBtn").addEventListener("click", function () { window.print(); });

      function applyTheme(mode) {
        if (mode === "dark") document.documentElement.classList.add("dark");
        else document.documentElement.classList.remove("dark");
        document.getElementById("themeBtn").textContent = mode === "dark" ? "Light" : "Dark";
      }
      var saved = "light";
      try { saved = localStorage.getItem("recipe-master-html-theme") || "light"; } catch (e) {}
      applyTheme(saved);
      document.getElementById("themeBtn").addEventListener("click", function () {
        var next = document.documentElement.classList.contains("dark") ? "light" : "dark";
        applyTheme(next);
        try { localStorage.setItem("recipe-master-html-theme", next); } catch (e) {}
      });

      render();
    })();
  </script>
</body>
</html>
`;
}
