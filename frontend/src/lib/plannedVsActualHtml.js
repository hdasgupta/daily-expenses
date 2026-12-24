/**
 * @file frontend/src/lib/plannedVsActualHtml.js
 * @description Generates a self-contained, offline interactive HTML report for Planned vs. Actual (Cooked vs. Planned Stock-Out Variance) with KPI cards, interactive SVG charts, live search/status filters, sorting, ingredient-level detail modal, Light/Dark toggle, and print styles.
 * @exports buildPlannedVsActualHtml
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
    :root {
      --bg: #f3f7fb; --card: #ffffff; --text: #102a43; --muted: #52677b;
      --line: #d4e0ec; --primary: #0f766e; --primary-soft: rgba(15, 118, 110, 0.11);
      --header-bg: #0e4f5c; --header-text: #ffffff; --band: #f0f6fc;
      --pos: #b91c1c; --pos-bg: #fee2e2; --neg: #1d4ed8; --neg-bg: #dbeafe;
      --ok: #166534; --ok-bg: #dcfce7; --warn: #92400e; --warn-bg: #fef3c7;
      --backdrop: rgba(8, 22, 33, 0.58); --shadow: 0 18px 42px rgba(10, 32, 50, 0.22);
    }
    html.dark {
      --bg: #0b1c26; --card: #122836; --text: #edf4f8; --muted: #9eb4c4;
      --line: #274457; --primary: #2dd4bf; --primary-soft: rgba(45, 212, 191, 0.14);
      --header-bg: #0d3a45; --header-text: #f0f9ff; --band: #163041;
      --pos: #fda4af; --pos-bg: rgba(244, 63, 94, 0.2); --neg: #93c5fd; --neg-bg: rgba(59, 130, 246, 0.22);
      --ok: #86efac; --ok-bg: rgba(34, 197, 94, 0.2); --warn: #fcd34d; --warn-bg: rgba(245, 158, 11, 0.22);
      --backdrop: rgba(2, 8, 14, 0.72); --shadow: 0 22px 48px rgba(0, 0, 0, 0.45);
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
    h1 { margin: 0; font-size: 1.25rem; }
    h2 { margin: 0; font-size: 0.96rem; }
    .meta { margin: 3px 0 0; font-size: 0.84rem; color: var(--muted); }
    .toolbar { display: flex; flex-wrap: wrap; gap: 8px; }
    .btn {
      height: 36px; padding: 0 12px; border-radius: 9px; border: 1px solid var(--line);
      background: var(--card); color: var(--text); font: inherit; font-size: 0.83rem; font-weight: 600; cursor: pointer;
    }
    .btn:hover { border-color: var(--primary); color: var(--primary); }
    .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 10px; margin-bottom: 12px; }
    .kpi { background: var(--band); border: 1px solid var(--line); border-radius: 11px; padding: 10px 12px; }
    .kpi-label { font-size: 0.73rem; color: var(--muted); font-weight: 600; }
    .kpi-value { font-size: 1.1rem; font-weight: 700; margin-top: 2px; font-variant-numeric: tabular-nums; }
    .charts-grid { display: grid; grid-template-columns: minmax(0, 1.55fr) minmax(260px, 1fr); gap: 12px; }
    @media (max-width: 820px) { .charts-grid { grid-template-columns: 1fr; } }
    .chart-box { background: var(--band); border: 1px solid var(--line); border-radius: 12px; padding: 11px 13px; display: flex; flex-direction: column; gap: 8px; }
    .chart-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
    .chart-toggle { display: inline-flex; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; background: var(--card); }
    .chart-toggle button { border: 0; background: transparent; color: var(--muted); font: inherit; font-size: 0.72rem; font-weight: 600; padding: 3px 8px; cursor: pointer; }
    .chart-toggle button.active { background: var(--primary); color: #fff; }
    html.dark .chart-toggle button.active { color: #052e2b; }
    .chart-svg-wrap { width: 100%; overflow-x: auto; }
    .chart-svg { display: block; width: 100%; height: auto; }
    .chart-donut-wrap { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 12px; }
    .legend-row { display: flex; flex-wrap: wrap; gap: 12px; font-size: 0.76rem; color: var(--muted); }
    .legend-col { display: flex; flex-direction: column; gap: 4px; flex: 1 1 130px; }
    .legend-item { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 0.78rem; padding: 2px 5px; border-radius: 6px; cursor: pointer; }
    .legend-item:hover { background: var(--primary-soft); }
    .legend-dot { width: 9px; height: 9px; border-radius: 3px; display: inline-block; margin-right: 5px; }
    .chart-hit { cursor: pointer; transition: opacity 0.14s ease; }
    .chart-hit:hover { opacity: 0.85; }
    .chart-tip {
      position: fixed; pointer-events: none; z-index: 2000; display: none;
      background: var(--card); color: var(--text); border: 1px solid var(--line);
      border-radius: 9px; padding: 7px 10px; font-size: 0.78rem;
      box-shadow: 0 10px 26px rgba(10, 32, 50, 0.22); max-width: 240px;
    }
    .chart-tip strong { display: block; margin-bottom: 1px; }
    .filters { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 8px; }
    .input, .select {
      height: 36px; padding: 0 10px; border-radius: 9px; border: 1px solid var(--line);
      background: var(--card); color: var(--text); font: inherit; font-size: 0.86rem;
    }
    .input { flex: 1 1 220px; }
    .subline { font-size: 0.81rem; color: var(--muted); margin-bottom: 8px; }
    .table-wrap { overflow-x: auto; border: 1px solid var(--line); border-radius: 10px; }
    table { width: 100%; border-collapse: collapse; min-width: 620px; }
    thead th {
      position: sticky; top: 0; background: var(--header-bg); color: var(--header-text);
      padding: 9px 10px; font-size: 0.78rem; font-weight: 600; text-align: left;
      white-space: nowrap; cursor: pointer; user-select: none;
    }
    th.num, td.num { text-align: right; font-variant-numeric: tabular-nums; }
    tbody td { padding: 8px 10px; border-top: 1px solid var(--line); font-size: 0.84rem; vertical-align: middle; }
    tbody tr:nth-child(even) { background: var(--band); }
    tbody tr.clickable { cursor: pointer; }
    tbody tr.clickable:hover { background: var(--primary-soft); }
    .pill { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 0.72rem; font-weight: 700; white-space: nowrap; }
    .st-over, .st-unplanned { background: var(--pos-bg); color: var(--pos); }
    .st-under, .st-unused { background: var(--neg-bg); color: var(--neg); }
    .st-ok { background: var(--ok-bg); color: var(--ok); }
    .st-not_cooked, .st-no_plan { background: var(--warn-bg); color: var(--warn); }
    .pos { color: var(--pos); font-weight: 700; }
    .neg { color: var(--neg); font-weight: 700; }
    .empty { text-align: center; padding: 24px 12px; color: var(--muted); }
    .modal-backdrop {
      position: fixed; inset: 0; background: var(--backdrop); display: none;
      align-items: center; justify-content: center; padding: 14px; z-index: 1000;
    }
    .modal-backdrop.open { display: flex; }
    .modal {
      width: min(700px, 100%); max-height: 88vh; overflow-y: auto;
      background: var(--card); color: var(--text); border: 1px solid var(--line);
      border-radius: 16px; padding: 16px 18px 20px; box-shadow: var(--shadow);
    }
    .modal-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; padding-bottom: 10px; border-bottom: 1px solid var(--line); margin-bottom: 12px; }
    .modal-head h2 { margin: 0; font-size: 1.06rem; }
    .icon-btn { width: 34px; height: 34px; border-radius: 9px; border: 1px solid var(--line); background: var(--card); color: var(--text); cursor: pointer; font-size: 1.05rem; }
    @media print {
      body { background: #fff; padding: 0; }
      .toolbar, .filters, .chart-toggle, .chart-tip, .modal-backdrop { display: none !important; }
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
    (function () {
      var data = JSON.parse(document.getElementById("pva-data").textContent || "{}");
      var all = data.recipes || [];
      var ST_LABEL = {
        over: "Over Used", under: "Under Used", unplanned: "Unplanned",
        unused: "Unused", ok: "On Track", not_cooked: "Not Cooked", no_plan: "No Plan",
      };
      var ST_COLOR = {
        over: "#e11d48", under: "#2563eb", unplanned: "#d97706",
        unused: "#7c3aed", ok: "#16a34a", not_cooked: "#64748b", no_plan: "#94a3b8",
      };
      var state = { q: "", st: "", sortKey: "costDelta", sortDir: "desc", stMode: "donut" };
      var tipEl = document.getElementById("chartTip");

      function esc(v) {
        return String(v == null ? "" : v)
          .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
          .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
      }
      function inr(v) {
        if (v == null || isNaN(Number(v))) return "—";
        return "₹" + Number(v).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      }
      function signedInr(v) {
        if (v == null || isNaN(Number(v))) return "—";
        var n = Number(v);
        return (n > 0 ? "+" : n < 0 ? "-" : "") + inr(Math.abs(n));
      }
      function showTip(ev, title, detail) {
        tipEl.innerHTML = "<strong>" + esc(title) + "</strong><span>" + esc(detail) + "</span>";
        tipEl.style.display = "block";
        var x = (ev.clientX || 100) + 14, y = (ev.clientY || 100) - 10;
        var w = tipEl.offsetWidth || 160, h = tipEl.offsetHeight || 48;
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

      function getFiltered() {
        var q = state.q.trim().toLowerCase();
        var rows = all.filter(function (r) {
          if (state.st && r.overallStatus !== state.st) return false;
          if (!q) return true;
          if (r.recipeName.toLowerCase().indexOf(q) !== -1) return true;
          return r.items.some(function (it) { return it.itemName.toLowerCase().indexOf(q) !== -1; });
        });
        var sk = state.sortKey, dir = state.sortDir === "desc" ? -1 : 1;
        rows.sort(function (a, b) {
          if (sk === "recipeName" || sk === "overallStatus") return String(a[sk] || "").localeCompare(String(b[sk] || "")) * dir;
          var av = a[sk] == null ? -1e9 : Number(a[sk]);
          var bv = b[sk] == null ? -1e9 : Number(b[sk]);
          return (av - bv) * dir;
        });
        return rows;
      }

      function drawKpis(rows) {
        var plannedSum = rows.reduce(function (a, r) { return a + (r.plannedCost || 0); }, 0);
        var actualSum = rows.reduce(function (a, r) { return a + (r.avgActualCost || 0); }, 0);
        var deltaSum = rows.reduce(function (a, r) { return a + (r.costDelta || 0); }, 0);
        var overCount = rows.filter(function (r) { return r.overallStatus === "over"; }).length;
        var underCount = rows.filter(function (r) { return r.overallStatus === "under"; }).length;
        var okCount = rows.filter(function (r) { return r.overallStatus === "ok"; }).length;
        var kpis = [
          ["Recipes", String(rows.length)],
          ["Planned Total", inr(plannedSum)],
          ["Avg Actual Total", inr(actualSum)],
          ["Net Delta", signedInr(deltaSum)],
          ["Over Used", String(overCount)],
          ["Under Used", String(underCount)],
          ["On Track", String(okCount)],
        ];
        document.getElementById("kpiGrid").innerHTML = kpis.map(function (k) {
          return '<div class="kpi"><div class="kpi-label">' + esc(k[0]) + '</div><div class="kpi-value">' + esc(k[1]) + "</div></div>";
        }).join("");
      }

      function drawCmp(rows) {
        var el = document.getElementById("cmpChart");
        var top = rows.filter(function (r) { return (r.plannedCost || 0) > 0 || (r.avgActualCost || 0) > 0; })
          .slice().sort(function (a, b) { return Math.abs(b.costDelta || 0) - Math.abs(a.costDelta || 0); })
          .slice(0, 8);
        if (!top.length) { el.innerHTML = '<div class="empty">No cost comparison data.</div>'; return; }
        var maxV = 0;
        top.forEach(function (r) { if ((r.plannedCost || 0) > maxV) maxV = r.plannedCost; if ((r.avgActualCost || 0) > maxV) maxV = r.avgActualCost; });
        if (maxV <= 0) maxV = 1;
        var W = 560, H = 205, padL = 52, padR = 12, padT = 14, padB = 42, pw = W - padL - padR, ph = H - padT - padB;
        var svg = '<svg class="chart-svg" viewBox="0 0 ' + W + ' ' + H + '">';
        for (var g = 0; g <= 3; g++) {
          var gy = padT + (ph * g) / 3, gv = maxV * (1 - g / 3);
          svg += '<line x1="' + padL + '" y1="' + gy.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + gy.toFixed(1) + '" stroke="var(--line)" stroke-dasharray="3 3"></line>';
          svg += '<text x="' + (padL - 6) + '" y="' + (gy + 3.5).toFixed(1) + '" text-anchor="end" font-size="9.5" fill="var(--muted)">' + esc(gv >= 1000 ? "₹" + (gv / 1000).toFixed(1) + "k" : "₹" + gv.toFixed(0)) + "</text>";
        }
        var slot = pw / top.length, bw = Math.max(6, Math.min(20, slot * 0.34));
        top.forEach(function (r, i) {
          var cx = padL + slot * i + slot / 2;
          var pH = ((r.plannedCost || 0) / maxV) * ph, aH = ((r.avgActualCost || 0) / maxV) * ph;
          var detail = "Planned " + inr(r.plannedCost) + " vs Actual " + inr(r.avgActualCost) + " (" + signedInr(r.costDelta) + ")";
          svg += '<g class="chart-hit" data-rkey="' + esc(r.recipeKey) + '" data-lbl="' + esc(r.recipeName) + '" data-detail="' + esc(detail) + '">';
          svg += '<rect x="' + (cx - bw - 1).toFixed(1) + '" y="' + (padT + ph - pH).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(2, pH).toFixed(1) + '" rx="3" fill="#0f766e"></rect>';
          svg += '<rect x="' + (cx + 1).toFixed(1) + '" y="' + (padT + ph - aH).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(2, aH).toFixed(1) + '" rx="3" fill="#e11d48"></rect>';
          var sl = r.recipeName.length > 10 ? r.recipeName.slice(0, 9) + "…" : r.recipeName;
          svg += '<text x="' + cx.toFixed(1) + '" y="' + (padT + ph + 15) + '" text-anchor="middle" font-size="9" fill="var(--muted)">' + esc(sl) + "</text></g>";
        });
        el.innerHTML = svg + "</svg>";
      }

      function drawStatusChart(rows) {
        var counts = {};
        rows.forEach(function (r) { counts[r.overallStatus] = (counts[r.overallStatus] || 0) + 1; });
        var items = Object.keys(counts).map(function (k) {
          return { key: k, label: ST_LABEL[k] || k, value: counts[k], color: ST_COLOR[k] || "#64748b" };
        }).sort(function (a, b) { return b.value - a.value; });
        var el = document.getElementById("stChart");
        var total = rows.length || 1;
        if (!items.length) { el.innerHTML = '<div class="empty">No data.</div>'; return; }
        if (state.stMode === "donut") {
          var cx = 72, cy = 72, ro = 62, ri = 34, ang = 0;
          var svg = '<div class="chart-donut-wrap"><svg width="144" height="144" viewBox="0 0 144 144">';
          items.forEach(function (it) {
            var sw = (it.value / total) * 360, sh = ((it.value / total) * 100).toFixed(1);
            svg += '<path class="chart-hit" d="' + arc(cx, cy, ro, ri, ang, ang + sw) + '" fill="' + it.color + '" stroke="var(--card)" stroke-width="1.5" data-st="' + esc(it.key) + '" data-lbl="' + esc(it.label) + '" data-detail="' + esc(it.value + " recipe(s) · " + sh + "%") + '"></path>';
            ang += sw;
          });
          svg += '<text x="' + cx + '" y="' + (cy - 3) + '" text-anchor="middle" font-size="9" fill="var(--muted)">Recipes</text>';
          svg += '<text x="' + cx + '" y="' + (cy + 12) + '" text-anchor="middle" font-size="14" font-weight="700" fill="var(--text)">' + rows.length + '</text></svg><div class="legend-col">';
          items.forEach(function (it) {
            var sh = ((it.value / total) * 100).toFixed(1);
            svg += '<div class="legend-item chart-hit" data-st="' + esc(it.key) + '" data-lbl="' + esc(it.label) + '" data-detail="' + esc(it.value + " recipe(s) · " + sh + "%") + '">';
            svg += '<span><span class="legend-dot" style="background:' + it.color + ';"></span>' + esc(it.label) + '</span><strong>' + it.value + '</strong></div>';
          });
          el.innerHTML = svg + "</div></div>";
        } else {
          var maxV = items[0].value || 1;
          var rowH = 25, lblW = 92, barW = 150, valW = 72, W = lblW + barW + valW, H = 8 + items.length * rowH;
          var b = '<svg class="chart-svg" viewBox="0 0 ' + W + ' ' + H + '">';
          items.forEach(function (it, i) {
            var bw = (it.value / maxV) * barW, sh = ((it.value / total) * 100).toFixed(1), y = 4 + i * rowH;
            b += '<g class="chart-hit" data-st="' + esc(it.key) + '" data-lbl="' + esc(it.label) + '" data-detail="' + esc(it.value + " recipe(s) · " + sh + "%") + '">';
            b += '<text x="' + (lblW - 8) + '" y="' + (y + 15) + '" text-anchor="end" font-size="10.5" fill="var(--text)">' + esc(it.label) + "</text>";
            b += '<rect x="' + lblW + '" y="' + (y + 5) + '" width="' + barW + '" height="13" rx="6.5" fill="var(--line)" opacity="0.55"></rect>';
            b += '<rect x="' + lblW + '" y="' + (y + 5) + '" width="' + Math.max(4, bw).toFixed(1) + '" height="13" rx="6.5" fill="' + it.color + '"></rect>';
            b += '<text x="' + (lblW + barW + 7) + '" y="' + (y + 15) + '" font-size="10" font-weight="600" fill="var(--text)">' + it.value + " (" + sh + "%)</text></g>";
          });
          el.innerHTML = b + "</svg>";
        }
      }

      function openModal(rec) {
        document.getElementById("dmTitle").textContent = rec.recipeName;
        document.getElementById("dmSub").textContent = "Planned " + inr(rec.plannedCost) + " · Avg Actual " + inr(rec.avgActualCost) + " · Delta " + signedInr(rec.costDelta);
        if (!rec.items.length) {
          document.getElementById("dmBody").innerHTML = '<div class="empty">No ingredient variance items.</div>';
        } else {
          var t = "<table><thead><tr><th>Ingredient</th><th class='num'>Planned</th><th class='num'>Avg Actual</th><th class='num'>Variance</th><th class='num'>Cost Delta</th><th>Status</th></tr></thead><tbody>";
          rec.items.forEach(function (it) {
            var pq = it.plannedQty != null ? it.plannedQty + " " + it.plannedUnit : "—";
            var aq = it.avgActualQty != null ? it.avgActualQty + " " + it.avgActualUnit : "—";
            var vq = it.varianceQty != null ? (it.varianceQty > 0 ? "+" : "") + it.varianceQty + " " + it.varianceUnit : "—";
            var dCls = Number(it.costDelta || 0) > 0 ? "pos" : Number(it.costDelta || 0) < 0 ? "neg" : "";
            t += "<tr><td><strong>" + esc(it.itemName) + "</strong>" + (it.categoryName ? '<div class="meta">' + esc(it.categoryName) + "</div>" : "") + "</td>";
            t += "<td class='num'>" + esc(pq) + "</td><td class='num'>" + esc(aq) + "</td><td class='num'>" + esc(vq) + "</td>";
            t += "<td class='num " + dCls + "'>" + signedInr(it.costDelta) + "</td>";
            t += '<td><span class="pill st-' + esc(it.status) + '">' + esc(ST_LABEL[it.status] || it.status) + "</span></td></tr>";
          });
          document.getElementById("dmBody").innerHTML = t + "</tbody></table>";
        }
        document.getElementById("modalBackdrop").classList.add("open");
      }

      function render() {
        var rows = getFiltered();
        drawKpis(rows);
        drawCmp(rows);
        drawStatusChart(rows);
        document.getElementById("subText").textContent = "Showing " + rows.length + " of " + all.length + " recipe(s) (tap any row for ingredient variance)";
        var host = document.getElementById("tblHost");
        if (!rows.length) { host.innerHTML = '<div class="empty">No matching recipes.</div>'; return; }
        var cols = [
          ["recipeName", "Recipe", ""],
          ["plannedCost", "Planned Cost", "num"],
          ["avgActualCost", "Avg Actual Cost", "num"],
          ["costDelta", "Cost Delta", "num"],
          ["costVariancePct", "Var %", "num"],
          ["overallStatus", "Status", ""],
        ];
        var h = "<table><thead><tr>";
        cols.forEach(function (c) {
          var arr = state.sortKey === c[0] ? (state.sortDir === "asc" ? " ▲" : " ▼") : "";
          h += '<th data-sort="' + c[0] + '"' + (c[2] ? ' class="' + c[2] + '"' : "") + ">" + c[1] + arr + "</th>";
        });
        h += "</tr></thead><tbody>";
        rows.forEach(function (r, i) {
          var dCls = Number(r.costDelta || 0) > 0 ? "pos" : Number(r.costDelta || 0) < 0 ? "neg" : "";
          h += '<tr class="clickable" data-idx="' + i + '"><td><strong>' + esc(r.recipeName) + "</strong></td>";
          h += '<td class="num">' + inr(r.plannedCost) + "</td>";
          h += '<td class="num">' + inr(r.avgActualCost) + "</td>";
          h += '<td class="num ' + dCls + '">' + signedInr(r.costDelta) + "</td>";
          h += '<td class="num ' + dCls + '">' + (r.costVariancePct != null ? (r.costVariancePct > 0 ? "+" : "") + r.costVariancePct.toFixed(1) + "%" : "—") + "</td>";
          h += '<td><span class="pill st-' + esc(r.overallStatus) + '">' + esc(ST_LABEL[r.overallStatus] || r.overallStatus) + "</span></td></tr>";
        });
        host.innerHTML = h + "</tbody></table>";
        host.onclick = function (ev) {
          var th = ev.target.closest("[data-sort]");
          if (th) {
            var k = th.getAttribute("data-sort");
            if (state.sortKey === k) state.sortDir = state.sortDir === "asc" ? "desc" : "asc";
            else { state.sortKey = k; state.sortDir = "desc"; }
            render(); return;
          }
          var tr = ev.target.closest("[data-idx]");
          if (tr) openModal(rows[Number(tr.getAttribute("data-idx"))]);
        };
      }

      document.getElementById("qInput").addEventListener("input", function () { state.q = this.value; render(); });
      document.getElementById("stSel").addEventListener("change", function () { state.st = this.value; render(); });
      document.getElementById("clearBtn").addEventListener("click", function () {
        state.q = ""; state.st = ""; document.getElementById("qInput").value = ""; document.getElementById("stSel").value = ""; render();
      });

      var cg = document.getElementById("chartsGrid");
      cg.addEventListener("click", function (ev) {
        var mb = ev.target.closest("[data-mode]");
        if (mb) {
          var box = mb.closest("[data-box]"), md = mb.getAttribute("data-mode");
          state.stMode = md;
          box.querySelectorAll("[data-mode]").forEach(function (b) { b.classList.remove("active"); });
          mb.classList.add("active");
          drawStatusChart(getFiltered());
          hideTip(); return;
        }
        var hit = ev.target.closest(".chart-hit");
        if (!hit) return;
        hideTip();
        var st = hit.getAttribute("data-st");
        if (st) { state.st = state.st === st ? "" : st; document.getElementById("stSel").value = state.st; render(); return; }
        var rk = hit.getAttribute("data-rkey");
        if (rk) { var found = all.find(function (x) { return x.recipeKey === rk; }); if (found) openModal(found); }
      });
      cg.addEventListener("mousemove", function (ev) {
        var hit = ev.target.closest(".chart-hit");
        if (hit) showTip(ev, hit.getAttribute("data-lbl"), hit.getAttribute("data-detail"));
        else hideTip();
      });
      cg.addEventListener("mouseleave", hideTip);

      document.getElementById("dmClose").addEventListener("click", function () { document.getElementById("modalBackdrop").classList.remove("open"); });
      document.getElementById("modalBackdrop").addEventListener("mousedown", function (e) { if (e.target === this) this.classList.remove("open"); });
      document.addEventListener("keydown", function (e) { if (e.key === "Escape") document.getElementById("modalBackdrop").classList.remove("open"); });
      document.getElementById("printBtn").addEventListener("click", function () { window.print(); });

      function applyTheme(mode) {
        if (mode === "dark") document.documentElement.classList.add("dark");
        else document.documentElement.classList.remove("dark");
        document.getElementById("themeBtn").textContent = mode === "dark" ? "Light" : "Dark";
      }
      var saved = "light";
      try { saved = localStorage.getItem("planned-vs-actual-theme") || "light"; } catch (e) {}
      applyTheme(saved);
      document.getElementById("themeBtn").addEventListener("click", function () {
        var next = document.documentElement.classList.contains("dark") ? "light" : "dark";
        applyTheme(next);
        try { localStorage.setItem("planned-vs-actual-theme", next); } catch (e) {}
      });

      render();
    })();
  </script>
</body>
</html>
`;
}
