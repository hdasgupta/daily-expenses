/**
 * @file frontend/src/lib/periodicalDietCostHtml.js
 * @description Generates a self-contained, offline interactive HTML export for Periodical Diet Cost (daily/weekly/monthly/yearly) with KPI cards, interactive stacked meal bar/line/donut SVG charts, live search, sorting, row-click detail modal, Light/Dark toggle, and print styles.
 * @exports buildPeriodicalDietCostHtml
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
    :root {
      --bg: #f3f7fb; --card: #ffffff; --text: #102a43; --muted: #52677b;
      --line: #d4e0ec; --primary: #0f766e; --primary-soft: rgba(15, 118, 110, 0.11);
      --header-bg: #0e4f5c; --header-text: #ffffff; --band: #f0f6fc;
      --backdrop: rgba(8, 22, 33, 0.58); --shadow: 0 18px 42px rgba(10, 32, 50, 0.22);
    }
    html.dark {
      --bg: #0b1c26; --card: #122836; --text: #edf4f8; --muted: #9eb4c4;
      --line: #274457; --primary: #2dd4bf; --primary-soft: rgba(45, 212, 191, 0.14);
      --header-bg: #0d3a45; --header-text: #f0f9ff; --band: #163041;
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
    .charts-grid { display: grid; grid-template-columns: minmax(0, 1.7fr) minmax(260px, 1fr); gap: 12px; }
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
    .chart-legend { display: flex; flex-wrap: wrap; gap: 10px; font-size: 0.76rem; color: var(--muted); }
    .legend-col { display: flex; flex-direction: column; gap: 5px; flex: 1 1 130px; }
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
    .input {
      flex: 1 1 220px; height: 36px; padding: 0 10px; border-radius: 9px;
      border: 1px solid var(--line); background: var(--card); color: var(--text); font: inherit; font-size: 0.86rem;
    }
    .subline { font-size: 0.81rem; color: var(--muted); margin-bottom: 8px; }
    .table-wrap { overflow-x: auto; border: 1px solid var(--line); border-radius: 10px; }
    table { width: 100%; border-collapse: collapse; min-width: 680px; }
    thead th {
      position: sticky; top: 0; background: var(--header-bg); color: var(--header-text);
      padding: 9px 10px; font-size: 0.78rem; font-weight: 600; text-align: left;
      white-space: nowrap; cursor: pointer; user-select: none;
    }
    th.num, td.num { text-align: right; font-variant-numeric: tabular-nums; }
    tbody td { padding: 8px 10px; border-top: 1px solid var(--line); font-size: 0.84rem; }
    tbody tr:nth-child(even) { background: var(--band); }
    tbody tr.clickable { cursor: pointer; }
    tbody tr.clickable:hover { background: var(--primary-soft); }
    .empty { text-align: center; padding: 24px 12px; color: var(--muted); }
    .modal-backdrop {
      position: fixed; inset: 0; background: var(--backdrop); display: none;
      align-items: center; justify-content: center; padding: 14px; z-index: 1000;
    }
    .modal-backdrop.open { display: flex; }
    .modal {
      width: min(480px, 100%); max-height: 88vh; overflow-y: auto;
      background: var(--card); color: var(--text); border: 1px solid var(--line);
      border-radius: 16px; padding: 16px 18px 20px; box-shadow: var(--shadow);
    }
    .modal-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; padding-bottom: 10px; border-bottom: 1px solid var(--line); margin-bottom: 12px; }
    .modal-head h2 { margin: 0; font-size: 1.04rem; }
    .icon-btn { width: 34px; height: 34px; border-radius: 9px; border: 1px solid var(--line); background: var(--card); color: var(--text); cursor: pointer; font-size: 1.05rem; }
    .kv-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
    .kv { background: var(--band); border-radius: 9px; padding: 8px 10px; font-size: 0.83rem; }
    .kv span { display: block; font-size: 0.72rem; color: var(--muted); font-weight: 600; }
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
    (function () {
      var data = JSON.parse(document.getElementById("dc-data").textContent || "{}");
      var all = data.rows || [];
      var MEALS = [
        { key: "avgBreakfastCost", label: "Breakfast", color: "#0f766e" },
        { key: "avgLunchCost", label: "Lunch", color: "#2563eb" },
        { key: "avgEveningSnacksCost", label: "Evening Snacks", color: "#d97706" },
        { key: "avgDinnerCost", label: "Dinner", color: "#e11d48" },
      ];
      var state = { q: "", sortKey: "weekStart", sortDir: "desc", trendMode: "stacked", mealMode: "donut" };
      var tipEl = document.getElementById("chartTip");

      function esc(v) {
        return String(v == null ? "" : v)
          .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
          .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
      }
      function inr(v) {
        var n = Number(v || 0);
        return "₹" + n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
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

      document.getElementById("mealLegend").innerHTML = MEALS.map(function (m) {
        return '<span><span class="legend-dot" style="background:' + m.color + ';"></span>' + esc(m.label) + "</span>";
      }).join("");

      function getFiltered() {
        var q = state.q.trim().toLowerCase();
        var rows = all.filter(function (r) {
          return !q || r.label.toLowerCase().indexOf(q) !== -1 || r.weekStart.indexOf(q) !== -1;
        });
        var sk = state.sortKey, dir = state.sortDir === "desc" ? -1 : 1;
        rows.sort(function (a, b) {
          if (sk === "weekStart" || sk === "label") return String(a[sk] || "").localeCompare(String(b[sk] || "")) * dir;
          return (Number(a[sk] || 0) - Number(b[sk] || 0)) * dir;
        });
        return rows;
      }

      function drawKpis(rows) {
        var n = rows.length || 1;
        var sumTotal = rows.reduce(function (a, r) { return a + r.totalWeekCost; }, 0);
        var avgDaily = rows.length ? rows.reduce(function (a, r) { return a + r.avgDailyCost; }, 0) / n : 0;
        var avgB = rows.length ? rows.reduce(function (a, r) { return a + r.avgBreakfastCost; }, 0) / n : 0;
        var avgL = rows.length ? rows.reduce(function (a, r) { return a + r.avgLunchCost; }, 0) / n : 0;
        var avgE = rows.length ? rows.reduce(function (a, r) { return a + r.avgEveningSnacksCost; }, 0) / n : 0;
        var avgD = rows.length ? rows.reduce(function (a, r) { return a + r.avgDinnerCost; }, 0) / n : 0;
        var kpis = [
          ["Periods", String(rows.length)],
          ["Avg Daily Cost", inr(avgDaily)],
          ["Total Cost", inr(sumTotal)],
          ["Avg Breakfast", inr(avgB)],
          ["Avg Lunch", inr(avgL)],
          ["Avg Snacks", inr(avgE)],
          ["Avg Dinner", inr(avgD)],
        ];
        document.getElementById("kpiGrid").innerHTML = kpis.map(function (k) {
          return '<div class="kpi"><div class="kpi-label">' + esc(k[0]) + '</div><div class="kpi-value">' + esc(k[1]) + "</div></div>";
        }).join("");
        return [
          { label: "Breakfast", value: avgB, color: MEALS[0].color },
          { label: "Lunch", value: avgL, color: MEALS[1].color },
          { label: "Evening Snacks", value: avgE, color: MEALS[2].color },
          { label: "Dinner", value: avgD, color: MEALS[3].color },
        ];
      }

      function drawTrend(rows) {
        var el = document.getElementById("trendChart");
        var asc = rows.slice().sort(function (a, b) { return a.weekStart.localeCompare(b.weekStart); });
        if (!asc.length) { el.innerHTML = '<div class="empty">No period data.</div>'; return; }
        var W = 620, H = 215, padL = 54, padR = 14, padT = 14, padB = 34, pw = W - padL - padR, ph = H - padT - padB;
        var maxV = 0;
        asc.forEach(function (r) {
          var v = state.trendMode === "total" ? r.totalWeekCost : r.avgDailyCost;
          var sumM = r.avgBreakfastCost + r.avgLunchCost + r.avgEveningSnacksCost + r.avgDinnerCost;
          if (state.trendMode === "stacked" && sumM > v) v = sumM;
          if (v > maxV) maxV = v;
        });
        if (maxV <= 0) maxV = 1;
        var svg = '<svg class="chart-svg" viewBox="0 0 ' + W + ' ' + H + '">';
        for (var g = 0; g <= 3; g++) {
          var gy = padT + (ph * g) / 3, gv = maxV * (1 - g / 3);
          svg += '<line x1="' + padL + '" y1="' + gy.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + gy.toFixed(1) + '" stroke="var(--line)" stroke-dasharray="3 3"></line>';
          svg += '<text x="' + (padL - 7) + '" y="' + (gy + 3.5).toFixed(1) + '" text-anchor="end" font-size="9.5" fill="var(--muted)">' + esc(gv >= 1000 ? "₹" + (gv / 1000).toFixed(1) + "k" : "₹" + gv.toFixed(0)) + "</text>";
        }
        var step = asc.length > 9 ? Math.ceil(asc.length / 7) : 1;
        if (state.trendMode === "line") {
          var pts = asc.map(function (r, i) {
            var x = asc.length === 1 ? padL + pw / 2 : padL + (pw * i) / (asc.length - 1);
            var y = padT + ph - (r.avgDailyCost / maxV) * ph;
            return [x, y, r];
          });
          if (pts.length > 1) {
            var dl = pts.map(function (p, idx) { return (idx === 0 ? "M" : "L") + p[0].toFixed(1) + " " + p[1].toFixed(1); }).join(" ");
            svg += '<path d="' + dl + " L" + pts[pts.length - 1][0].toFixed(1) + " " + (padT + ph) + " L" + pts[0][0].toFixed(1) + " " + (padT + ph) + ' Z" fill="var(--primary)" opacity="0.14"></path>';
            svg += '<path d="' + dl + '" fill="none" stroke="var(--primary)" stroke-width="2.4"></path>';
          }
          pts.forEach(function (p, i) {
            var r = p[2];
            svg += '<circle class="chart-hit" cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="5" fill="var(--primary)" stroke="var(--card)" stroke-width="1.6" data-lbl="' + esc(r.label) + '" data-detail="' + esc("Avg/day " + inr(r.avgDailyCost) + " · Total " + inr(r.totalWeekCost)) + '"></circle>';
            if (i % step === 0 || i === asc.length - 1) svg += '<text x="' + p[0].toFixed(1) + '" y="' + (padT + ph + 16) + '" text-anchor="middle" font-size="9.5" fill="var(--muted)">' + esc(r.axisLabel.slice(0, 10)) + "</text>";
          });
        } else {
          var slot = pw / asc.length, bw = Math.max(6, Math.min(34, slot * 0.68));
          asc.forEach(function (r, i) {
            var bx = padL + slot * i + (slot - bw) / 2;
            if (state.trendMode === "total") {
              var bh = (r.totalWeekCost / maxV) * ph, by = padT + ph - bh;
              svg += '<rect class="chart-hit" x="' + bx.toFixed(1) + '" y="' + by.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(2, bh).toFixed(1) + '" rx="4" fill="var(--primary)" data-lbl="' + esc(r.label) + '" data-detail="' + esc("Total " + inr(r.totalWeekCost) + " · Avg/day " + inr(r.avgDailyCost)) + '"></rect>';
            } else {
              var curY = padT + ph;
              MEALS.forEach(function (m) {
                var val = r[m.key] || 0;
                if (val <= 0) return;
                var segH = (val / maxV) * ph;
                curY -= segH;
                svg += '<rect class="chart-hit" x="' + bx.toFixed(1) + '" y="' + curY.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(1.5, segH).toFixed(1) + '" fill="' + m.color + '" data-lbl="' + esc(r.label + " · " + m.label) + '" data-detail="' + esc(inr(val) + " / day (Avg total " + inr(r.avgDailyCost) + ")") + '"></rect>';
              });
            }
            if (i % step === 0 || i === asc.length - 1) svg += '<text x="' + (bx + bw / 2).toFixed(1) + '" y="' + (padT + ph + 16) + '" text-anchor="middle" font-size="9.5" fill="var(--muted)">' + esc(r.axisLabel.slice(0, 10)) + "</text>";
          });
        }
        el.innerHTML = svg + "</svg>";
      }

      function drawMealShare(items) {
        var el = document.getElementById("mealChart");
        var total = items.reduce(function (a, b) { return a + b.value; }, 0);
        if (state.mealMode === "donut") {
          var cx = 72, cy = 72, ro = 62, ri = 34, ang = 0;
          var svg = '<div class="chart-donut-wrap"><svg width="144" height="144" viewBox="0 0 144 144">';
          if (total <= 0) {
            svg += '<circle cx="' + cx + '" cy="' + cy + '" r="48" fill="none" stroke="var(--line)" stroke-width="28"></circle>';
          } else {
            items.forEach(function (it) {
              if (it.value <= 0) return;
              var sw = (it.value / total) * 360, sh = ((it.value / total) * 100).toFixed(1);
              svg += '<path class="chart-hit" d="' + arc(cx, cy, ro, ri, ang, ang + sw) + '" fill="' + it.color + '" stroke="var(--card)" stroke-width="1.5" data-lbl="' + esc(it.label) + '" data-detail="' + esc(inr(it.value) + " / day · " + sh + "%") + '"></path>';
              ang += sw;
            });
          }
          svg += '<text x="' + cx + '" y="' + (cy - 3) + '" text-anchor="middle" font-size="9" fill="var(--muted)">Avg/Day</text>';
          svg += '<text x="' + cx + '" y="' + (cy + 12) + '" text-anchor="middle" font-size="12" font-weight="700" fill="var(--text)">' + esc("₹" + total.toFixed(0)) + '</text></svg><div class="legend-col">';
          items.forEach(function (it) {
            var sh = total > 0 ? ((it.value / total) * 100).toFixed(1) : "0.0";
            svg += '<div class="legend-item chart-hit" data-lbl="' + esc(it.label) + '" data-detail="' + esc(inr(it.value) + " / day · " + sh + "%") + '">';
            svg += '<span><span class="legend-dot" style="background:' + it.color + ';"></span>' + esc(it.label) + '</span><strong>' + sh + '%</strong></div>';
          });
          el.innerHTML = svg + "</div></div>";
        } else {
          var maxV = Math.max.apply(null, items.map(function (i) { return i.value; }).concat([1]));
          var rowH = 28, lblW = 108, barW = 140, valW = 86, W = lblW + barW + valW, H = 8 + items.length * rowH;
          var b = '<svg class="chart-svg" viewBox="0 0 ' + W + ' ' + H + '">';
          items.forEach(function (it, i) {
            var bw = (it.value / maxV) * barW, sh = total > 0 ? ((it.value / total) * 100).toFixed(1) : "0.0", y = 4 + i * rowH;
            b += '<g class="chart-hit" data-lbl="' + esc(it.label) + '" data-detail="' + esc(inr(it.value) + " / day · " + sh + "%") + '">';
            b += '<text x="' + (lblW - 8) + '" y="' + (y + 16) + '" text-anchor="end" font-size="11" fill="var(--text)">' + esc(it.label) + "</text>";
            b += '<rect x="' + lblW + '" y="' + (y + 6) + '" width="' + barW + '" height="14" rx="7" fill="var(--line)" opacity="0.55"></rect>';
            if (it.value > 0) b += '<rect x="' + lblW + '" y="' + (y + 6) + '" width="' + Math.max(4, bw).toFixed(1) + '" height="14" rx="7" fill="' + it.color + '"></rect>';
            b += '<text x="' + (lblW + barW + 7) + '" y="' + (y + 16) + '" font-size="10" font-weight="600" fill="var(--text)">' + esc("₹" + it.value.toFixed(0)) + " (" + sh + "%)</text></g>";
          });
          el.innerHTML = b + "</svg>";
        }
      }

      function openModal(r) {
        document.getElementById("dmTitle").textContent = r.label;
        document.getElementById("dmSub").textContent = "Priced days: " + r.pricedDays + " / " + r.activeDays + " active";
        var kv = [
          ["Avg Daily Cost", inr(r.avgDailyCost)],
          ["Total Period Cost", inr(r.totalWeekCost)],
          ["Avg Breakfast", inr(r.avgBreakfastCost)],
          ["Avg Lunch", inr(r.avgLunchCost)],
          ["Avg Evening Snacks", inr(r.avgEveningSnacksCost)],
          ["Avg Dinner", inr(r.avgDinnerCost)],
        ];
        document.getElementById("dmBody").innerHTML = kv.map(function (k) {
          return '<div class="kv"><span>' + esc(k[0]) + "</span><strong>" + esc(k[1]) + "</strong></div>";
        }).join("");
        document.getElementById("modalBackdrop").classList.add("open");
      }

      function render() {
        var rows = getFiltered();
        var mealItems = drawKpis(rows);
        drawTrend(rows);
        drawMealShare(mealItems);
        document.getElementById("subText").textContent = "Showing " + rows.length + " of " + all.length + " period(s) (tap any row for meal breakdown, header to sort)";
        var host = document.getElementById("tblHost");
        if (!rows.length) { host.innerHTML = '<div class="empty">No matching periods.</div>'; return; }
        var cols = [
          ["weekStart", "Period", ""],
          ["avgDailyCost", "Avg / Day", "num"],
          ["avgBreakfastCost", "Breakfast", "num"],
          ["avgLunchCost", "Lunch", "num"],
          ["avgEveningSnacksCost", "Snacks", "num"],
          ["avgDinnerCost", "Dinner", "num"],
          ["totalWeekCost", "Total Cost", "num"],
          ["pricedDays", "Priced Days", "num"],
        ];
        var h = "<table><thead><tr>";
        cols.forEach(function (c) {
          var arr = state.sortKey === c[0] ? (state.sortDir === "asc" ? " ▲" : " ▼") : "";
          h += '<th data-sort="' + c[0] + '"' + (c[2] ? ' class="' + c[2] + '"' : "") + ">" + c[1] + arr + "</th>";
        });
        h += "</tr></thead><tbody>";
        rows.forEach(function (r, i) {
          h += '<tr class="clickable" data-idx="' + i + '"><td><strong>' + esc(r.label) + "</strong></td>";
          h += '<td class="num"><strong>' + inr(r.avgDailyCost) + "</strong></td>";
          h += '<td class="num">' + inr(r.avgBreakfastCost) + "</td>";
          h += '<td class="num">' + inr(r.avgLunchCost) + "</td>";
          h += '<td class="num">' + inr(r.avgEveningSnacksCost) + "</td>";
          h += '<td class="num">' + inr(r.avgDinnerCost) + "</td>";
          h += '<td class="num"><strong>' + inr(r.totalWeekCost) + "</strong></td>";
          h += '<td class="num">' + r.pricedDays + " / " + r.activeDays + "</td></tr>";
        });
        host.innerHTML = h + "</tbody></table>";
        host.onclick = function (ev) {
          var th = ev.target.closest("[data-sort]");
          if (th) {
            var k = th.getAttribute("data-sort");
            if (state.sortKey === k) state.sortDir = state.sortDir === "asc" ? "desc" : "asc";
            else { state.sortKey = k; state.sortDir = k === "weekStart" ? "desc" : "desc"; }
            render(); return;
          }
          var tr = ev.target.closest("[data-idx]");
          if (tr) openModal(rows[Number(tr.getAttribute("data-idx"))]);
        };
      }

      document.getElementById("qInput").addEventListener("input", function () { state.q = this.value; render(); });
      var cg = document.getElementById("chartsGrid");
      cg.addEventListener("click", function (ev) {
        var mb = ev.target.closest("[data-mode]");
        if (mb) {
          var box = mb.closest("[data-box]"), bn = box.getAttribute("data-box"), md = mb.getAttribute("data-mode");
          if (bn === "trend") state.trendMode = md;
          if (bn === "meal") state.mealMode = md;
          box.querySelectorAll("[data-mode]").forEach(function (b) { b.classList.remove("active"); });
          mb.classList.add("active");
          var rows = getFiltered();
          var mi = drawKpis(rows);
          if (bn === "trend") drawTrend(rows); else drawMealShare(mi);
          hideTip(); return;
        }
        var hit = ev.target.closest(".chart-hit");
        if (hit) showTip(ev, hit.getAttribute("data-lbl"), hit.getAttribute("data-detail"));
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
      try { saved = localStorage.getItem("periodical-diet-cost-theme") || "light"; } catch (e) {}
      applyTheme(saved);
      document.getElementById("themeBtn").addEventListener("click", function () {
        var next = document.documentElement.classList.contains("dark") ? "light" : "dark";
        applyTheme(next);
        try { localStorage.setItem("periodical-diet-cost-theme", next); } catch (e) {}
      });

      render();
    })();
  </script>
</body>
</html>
`;
}
