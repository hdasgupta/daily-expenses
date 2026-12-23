/**
 * @file backend/src/services/interactiveTableHtmlService.js
 * @description Shared generator for self-contained, offline interactive HTML reports with KPI cards, visual bar charts, tabbed tables, live search, sortable columns, row-click detail popups, light/dark toggle, and print styles.
 * @exports buildInteractiveHtmlReport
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

export function buildInteractiveHtmlReport({
  title = "Interactive Report",
  subtitle = "",
  storageKey = "interactive-report-theme",
  kpis = [],
  bars = [],
  sections = [],
} = {}) {
  const generatedAt = formatGeneratedTimestampKolkata();
  const payload = {
    title,
    subtitle,
    generatedAt,
    kpis: Array.isArray(kpis) ? kpis : [],
    bars: Array.isArray(bars) ? bars : [],
    sections: Array.isArray(sections) ? sections : [],
  };

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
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
    .wrap { max-width: 1240px; margin: 0 auto; display: flex; flex-direction: column; gap: 12px; }
    .card {
      background: var(--card);
      border: 1px solid var(--line);
      border-radius: 14px;
      padding: 14px 16px;
      box-shadow: 0 4px 16px rgba(10, 32, 50, 0.06);
    }
    .top-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; }
    h1 { margin: 0; font-size: 1.25rem; letter-spacing: -0.01em; }
    h2 { margin: 0 0 10px; font-size: 1.02rem; }
    .meta { margin: 3px 0 0; font-size: 0.84rem; color: var(--muted); }
    .toolbar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
    .btn {
      height: 36px; padding: 0 12px; border-radius: 9px; border: 1px solid var(--line);
      background: var(--card); color: var(--text); font: inherit; font-size: 0.83rem; font-weight: 600;
      cursor: pointer; display: inline-flex; align-items: center; gap: 6px; white-space: nowrap;
    }
    .btn:hover { border-color: var(--primary); color: var(--primary); }
    .tabs { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 12px; }
    .tab {
      padding: 7px 12px; border-radius: 999px; border: 1px solid var(--line);
      background: var(--card); color: var(--text); font: inherit; font-size: 0.82rem; font-weight: 600;
      cursor: pointer; display: inline-flex; align-items: center; gap: 6px;
    }
    .tab.active { background: var(--primary); border-color: var(--primary); color: #ffffff; }
    html.dark .tab.active { color: #052e2b; }
    .tab-count {
      font-size: 0.72rem; padding: 1px 6px; border-radius: 999px; background: rgba(0, 0, 0, 0.08);
    }
    .tab.active .tab-count { background: rgba(255, 255, 255, 0.25); }
    .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; }
    .kpi { background: var(--band); border: 1px solid var(--line); border-radius: 11px; padding: 10px 12px; }
    .kpi-label { font-size: 0.75rem; color: var(--muted); font-weight: 600; }
    .kpi-value { font-size: 1.12rem; font-weight: 700; margin-top: 3px; }
    .charts-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(310px, 1fr)); gap: 14px; margin-top: 12px; }
    .chart-box {
      background: var(--band); border: 1px solid var(--line); border-radius: 12px; padding: 12px 14px;
      display: flex; flex-direction: column; gap: 10px;
    }
    .chart-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
    .chart-head h2 { margin: 0; font-size: 0.96rem; }
    .chart-toggle { display: inline-flex; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; background: var(--card); }
    .chart-toggle button {
      border: 0; background: transparent; color: var(--muted); font: inherit; font-size: 0.74rem;
      font-weight: 600; padding: 4px 9px; cursor: pointer;
    }
    .chart-toggle button.active { background: var(--primary); color: #fff; }
    html.dark .chart-toggle button.active { color: #052e2b; }
    .chart-svg-wrap { position: relative; width: 100%; overflow-x: auto; }
    .chart-svg { display: block; width: 100%; height: auto; }
    .chart-donut-wrap { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 14px; }
    .chart-legend { display: flex; flex-direction: column; gap: 5px; flex: 1 1 160px; max-height: 210px; overflow-y: auto; }
    .legend-item {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      font-size: 0.79rem; padding: 3px 6px; border-radius: 6px; cursor: pointer;
    }
    .legend-item:hover, .legend-item.selected { background: var(--primary-soft); }
    .legend-left { display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
    .legend-dot { width: 10px; height: 10px; border-radius: 3px; flex-shrink: 0; }
    .legend-lbl { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 145px; }
    .chart-hit { cursor: pointer; transition: opacity 0.14s ease, transform 0.14s ease; }
    .chart-hit:hover { opacity: 0.86; }
    .chart-note { font-size: 0.75rem; color: var(--muted); }
    .chart-tip {
      position: fixed; pointer-events: none; z-index: 2000; display: none;
      background: var(--card); color: var(--text); border: 1px solid var(--line);
      border-radius: 9px; padding: 7px 10px; font-size: 0.79rem;
      box-shadow: 0 10px 26px rgba(10, 32, 50, 0.22); max-width: 240px;
    }
    .chart-tip strong { display: block; font-size: 0.82rem; margin-bottom: 1px; }
    .chart-tip span { color: var(--muted); font-variant-numeric: tabular-nums; }
    .filters { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 8px; }
    .input, .select {
      height: 36px; padding: 0 10px; border-radius: 9px; border: 1px solid var(--line);
      background: var(--card); color: var(--text); font: inherit; font-size: 0.86rem;
    }
    .input { flex: 1 1 220px; min-width: 170px; }
    .subline { font-size: 0.82rem; color: var(--muted); margin-bottom: 8px; }
    .table-wrap { overflow-x: auto; border: 1px solid var(--line); border-radius: 10px; }
    table { width: 100%; border-collapse: collapse; min-width: 520px; }
    thead th {
      position: sticky; top: 0; background: var(--header-bg); color: var(--header-text);
      padding: 9px 10px; font-size: 0.79rem; font-weight: 600; text-align: left;
      white-space: nowrap; cursor: pointer; user-select: none;
    }
    thead th:hover { filter: brightness(1.08); }
    th.num, td.num { text-align: right; font-variant-numeric: tabular-nums; }
    tbody td { padding: 8px 10px; border-top: 1px solid var(--line); font-size: 0.85rem; vertical-align: top; }
    tbody tr:nth-child(even) { background: var(--band); }
    tbody tr.clickable { cursor: pointer; }
    tbody tr.clickable:hover { background: var(--primary-soft); }
    .empty { text-align: center; padding: 22px 12px; color: var(--muted); font-size: 0.9rem; }
    .section { display: none; }
    .section.active { display: block; }
    .modal-backdrop {
      position: fixed; inset: 0; background: var(--backdrop); display: none;
      align-items: center; justify-content: center; padding: 14px; z-index: 1000;
    }
    .modal-backdrop.open { display: flex; }
    .modal {
      width: min(520px, 100%); max-height: 88vh; overflow-y: auto;
      background: var(--card); color: var(--text); border: 1px solid var(--line);
      border-radius: 16px; padding: 16px 18px 20px; box-shadow: var(--shadow);
    }
    .modal-head {
      display: flex; align-items: flex-start; justify-content: space-between; gap: 10px;
      padding-bottom: 10px; border-bottom: 1px solid var(--line); margin-bottom: 12px;
    }
    .modal-head h2 { margin: 0; font-size: 1.05rem; }
    .icon-btn {
      width: 34px; height: 34px; border-radius: 9px; border: 1px solid var(--line);
      background: var(--card); color: var(--text); cursor: pointer; font-size: 1.05rem;
    }
    .kv-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 8px; }
    .kv { background: var(--band); border-radius: 9px; padding: 8px 10px; font-size: 0.84rem; }
    .kv span { display: block; font-size: 0.72rem; color: var(--muted); font-weight: 600; }
    .proof-link { color: var(--primary); font-weight: 600; text-decoration: underline; }
    th.col-icon, td.col-icon { width: 1%; white-space: nowrap; text-align: center; }
    .mkt-btn {
      position: relative; display: inline-flex; align-items: center; justify-content: center;
      width: 32px; height: 32px; border: 0; border-radius: 8px;
      background: rgba(23, 105, 170, 0.12); color: var(--primary); cursor: pointer;
    }
    html.dark .mkt-btn { background: rgba(96, 165, 250, 0.18); color: #93c5fd; }
    .mkt-badge {
      position: absolute; top: -4px; right: -4px; min-width: 16px; height: 16px; padding: 0 4px;
      border-radius: 999px; font-size: 10px; font-weight: 700; line-height: 16px; text-align: center;
      background: var(--primary); color: #fff;
    }
    .mkt-summary {
      display: flex; flex-wrap: wrap; gap: 6px 12px; font-size: 0.85rem;
      padding: 10px 12px; border-radius: 10px; margin-bottom: 12px;
      background: rgba(23, 105, 170, 0.08); border: 1px solid var(--line);
    }
    .mkt-empty {
      padding: 18px 12px; text-align: center; font-size: 0.9rem; color: var(--muted);
      border: 1px dashed var(--line); border-radius: 10px;
    }
    .mkt-list { display: grid; gap: 8px; }
    .mkt-card { padding: 10px 12px; border-radius: 10px; border: 1px solid var(--line); display: grid; gap: 4px; }
    .mkt-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .mkt-meta { display: flex; flex-wrap: wrap; gap: 4px 12px; font-size: 0.82rem; color: var(--muted); }
    .mkt-status {
      font-size: 0.72rem; font-weight: 700; text-transform: capitalize;
      padding: 2px 8px; border-radius: 999px; white-space: nowrap;
      background: rgba(245, 158, 11, 0.16); color: #b45309;
    }
    .mkt-status.purchased { background: rgba(22, 163, 74, 0.14); color: #15803d; }
    @media print {
      body { background: #fff; padding: 0; }
      .toolbar, .tabs, .filters, .modal-backdrop, .chart-toggle, .chart-tip { display: none !important; }
      .section { display: block !important; page-break-inside: avoid; }
      .card { box-shadow: none; border: none; padding: 8px 0; }
      .table-wrap { border: none; overflow: visible; }
      thead th { position: static; }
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
            ${subtitle ? `${escapeHtml(subtitle)} · ` : ""}Generated ${escapeHtml(generatedAt)}
          </p>
        </div>
        <div class="toolbar">
          <button id="themeBtn" class="btn" type="button">Theme</button>
          <button id="printBtn" class="btn" type="button">Print</button>
        </div>
      </div>
      <div id="tabBar" class="tabs" style="display:none;"></div>
    </div>

    <div id="kpiCard" class="card" style="display:none;"></div>
    <div id="sectionsHost"></div>
  </div>

  <div id="detailBackdrop" class="modal-backdrop" role="dialog" aria-modal="true" aria-label="Row Details">
    <section class="modal">
      <div class="modal-head">
        <div>
          <h2 id="dmTitle">Details</h2>
          <p id="dmSub" class="meta"></p>
        </div>
        <button id="dmCloseBtn" class="icon-btn" type="button" aria-label="Close">×</button>
      </div>
      <div id="dmBody" class="kv-grid"></div>
    </section>
  </div>

  <div id="chartTip" class="chart-tip" role="status" aria-live="polite"></div>
  <script id="report-data" type="application/json">${safeJsonForScript(payload)}</script>
  <script>
    (function () {
      var data = JSON.parse(document.getElementById("report-data").textContent || "{}");
      var kpis = data.kpis || [];
      var bars = data.bars || [];
      var sections = data.sections || [];
      var activeId = sections.length ? sections[0].id : "";

      function esc(v) {
        return String(v == null ? "" : v)
          .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
          .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
      }
      function isProofCol(c) {
        var key = String((c && c.key) || "").toLowerCase();
        var lbl = String((c && c.label) || "").toLowerCase();
        return /proof[_\\s-]*url|^proof$/.test(key) || /proof[_\\s-]*url|^proof$/.test(lbl);
      }
      function isMarketingCol(c) {
        var key = String((c && c.key) || "").toLowerCase();
        return /^marketing[_\\s-]*items$/.test(key);
      }
      function isCommentCol(c) {
        var key = String((c && c.key) || "").toLowerCase();
        return /^comments?$/.test(key);
      }
      function isShareCol(c) {
        var key = String((c && c.key) || "").toLowerCase();
        return /^shares?$/.test(key);
      }
      var USERS_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>';
      function parseShareEntries(row, colKey) {
        var rowTotal = Number(row && (row.total_cost != null ? row.total_cost : row.expense_amount)) || 0;
        if (row && row.share_price != null && !isNaN(Number(row.share_price))) {
          var amt = Number(row.share_price);
          return [{ name: row.survivor || "Survivor", amount: amt, pct: rowTotal > 0 ? (amt / rowTotal) * 100 : null }];
        }
        var raw = String((row && (row[colKey || "share"] != null ? row[colKey || "share"] : row.share)) || "").trim();
        if (!raw) return [];
        var lines = raw.replace(/,\\s*(?=[^,\\n]+:\\s*₹)/g, "\\n").split(/\\r?\\n/).map(function (l) { return l.trim(); }).filter(Boolean);
        return lines.map(function (line) {
          var m = line.match(/^(.+?):\\s*₹?\\s*([\\d.,]+)(?:\\s*\\(([\\d.,]+)\\s*%\\))?\\s*$/);
          if (m) {
            var amount = Number(m[2].replace(/,/g, ""));
            var pct = m[3] != null && m[3] !== "" ? Number(m[3].replace(/,/g, "")) : (isFinite(amount) && rowTotal > 0 ? (amount / rowTotal) * 100 : null);
            return { name: m[1].trim(), amount: amount, pct: pct };
          }
          return { name: line, amount: null, pct: null };
        });
      }
      var COMMENT_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M8 9h8"/><path d="M8 13h6"/></svg>';
      function colDisplayLabel(c) {
        if (isProofCol(c)) return "Proof";
        if (isMarketingCol(c)) return "Marketing";
        return String((c && c.label) || (c && c.key) || "");
      }
      function isHttpUrl(v) {
        var s = String(v || "").trim().toLowerCase(); return s.indexOf("https://") === 0 || s.indexOf("http://") === 0;
      }
      var CART_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="21" r="1"/><circle cx="19" cy="21" r="1"/><path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"/></svg>';
      function renderMarketingBtn(val, rowIdx) {
        var items = Array.isArray(val) ? val : [];
        var count = items.length;
        var title = count > 0
          ? "View related marketing list items (" + count + ")"
          : "View related marketing list items";
        var badge = count > 0 ? '<span class="mkt-badge">' + count + "</span>" : "";
        return '<button type="button" class="mkt-btn" data-mkt-idx="' + rowIdx + '" data-stop="1" title="' + esc(title) + '" aria-label="View related marketing list items">' + CART_SVG + badge + "</button>";
      }
      function renderCellValue(val, c, rowIdx) {
        if (isShareCol(c)) {
          var rawSh = val == null ? "" : String(val).trim();
          if (!rawSh) return "—";
          if (rowIdx != null) {
            var shCount = rawSh.replace(/,\\s*(?=[^,\\n]+:\\s*₹)/g, "\\n").split(/\\r?\\n/).filter(function (l) { return l.trim(); }).length;
            var badge = shCount > 0 ? '<span class="mkt-badge">' + shCount + "</span>" : "";
            return '<button type="button" class="mkt-btn" data-shr-idx="' + rowIdx + '" data-shr-key="' + esc(c.key) + '" data-stop="1" title="View shares (' + shCount + ')" aria-label="View shares">' + USERS_SVG + badge + "</button>";
          }
          return esc(rawSh);
        }
        if (isCommentCol(c)) {
          var cmt = val == null ? "" : String(val).trim();
          if (!cmt) return "—";
          if (rowIdx != null) {
            return '<button type="button" class="mkt-btn" data-cmt-idx="' + rowIdx + '" data-cmt-key="' + esc(c.key) + '" data-stop="1" title="View comment" aria-label="View comment">' + COMMENT_SVG + "</button>";
          }
          return '<span style="white-space:pre-wrap">' + esc(cmt) + "</span>";
        }
        if (isMarketingCol(c)) {
          if (rowIdx != null) return renderMarketingBtn(val, rowIdx);
          var count = Array.isArray(val) ? val.length : 0;
          return count > 0 ? esc(count + " linked item" + (count === 1 ? "" : "s")) : "No linked items";
        }
        if (val == null || val === "") return "—";
        var s = String(val).trim();
        if (isProofCol(c) && isHttpUrl(s)) {
          return '<a class="proof-link" href="' + esc(s) + '" target="_blank" rel="noopener noreferrer" data-stop="1">Open Link</a>';
        }
        if (isHttpUrl(s)) {
          return '<a class="proof-link" href="' + esc(s) + '" target="_blank" rel="noopener noreferrer" data-stop="1">Open Link</a>';
        }
        return esc(val);
      }

      var PALETTE = ["#0f766e", "#2563eb", "#d97706", "#e11d48", "#7c3aed", "#059669", "#0284c7", "#ea580c", "#db2777", "#4f46e5", "#0d9488", "#65a30d"];
      var tipEl = document.getElementById("chartTip");
      function showTip(ev, title, detail) {
        if (!tipEl) return;
        tipEl.innerHTML = "<strong>" + esc(title) + "</strong><span>" + esc(detail) + "</span>";
        tipEl.style.display = "block";
        var x = (ev.clientX || (ev.touches && ev.touches[0] ? ev.touches[0].clientX : 100)) + 14;
        var y = (ev.clientY || (ev.touches && ev.touches[0] ? ev.touches[0].clientY : 100)) - 12;
        var w = tipEl.offsetWidth || 160;
        var h = tipEl.offsetHeight || 48;
        if (x + w > window.innerWidth - 10) x = Math.max(10, x - w - 26);
        if (y + h > window.innerHeight - 10) y = Math.max(10, window.innerHeight - h - 10);
        if (y < 10) y = 10;
        tipEl.style.left = x + "px";
        tipEl.style.top = y + "px";
      }
      function hideTip() {
        if (tipEl) tipEl.style.display = "none";
      }
      function polarToXY(cx, cy, r, deg) {
        var rad = (deg - 90) * Math.PI / 180;
        return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
      }
      function arcPath(cx, cy, ro, ri, startDeg, endDeg) {
        var span = endDeg - startDeg;
        if (span >= 359.9) endDeg = startDeg + 359.9;
        var p1 = polarToXY(cx, cy, ro, startDeg);
        var p2 = polarToXY(cx, cy, ro, endDeg);
        var p3 = polarToXY(cx, cy, ri, endDeg);
        var p4 = polarToXY(cx, cy, ri, startDeg);
        var large = (endDeg - startDeg) > 180 ? 1 : 0;
        return "M" + p1[0].toFixed(2) + " " + p1[1].toFixed(2) +
          " A" + ro + " " + ro + " 0 " + large + " 1 " + p2[0].toFixed(2) + " " + p2[1].toFixed(2) +
          " L" + p3[0].toFixed(2) + " " + p3[1].toFixed(2) +
          " A" + ri + " " + ri + " 0 " + large + " 0 " + p4[0].toFixed(2) + " " + p4[1].toFixed(2) + " Z";
      }
      function fmtVal(it) {
        return it.display != null ? String(it.display) : Number(it.value || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });
      }
      function applyChartFilter(label) {
        var activeCard = document.querySelector(".section.active");
        if (!activeCard) return;
        var sel = activeCard.querySelector("[data-f]");
        var qEl = activeCard.querySelector("[data-q]");
        if (sel) {
          var matched = false;
          for (var i = 0; i < sel.options.length; i++) {
            if (sel.options[i].value.toLowerCase() === String(label || "").toLowerCase()) {
              sel.value = sel.value === sel.options[i].value ? "" : sel.options[i].value;
              sel.dispatchEvent(new Event("change"));
              matched = true;
              break;
            }
          }
          if (matched) return;
        }
        if (qEl) {
          qEl.value = qEl.value.trim().toLowerCase() === String(label || "").trim().toLowerCase() ? "" : String(label || "");
          qEl.dispatchEvent(new Event("input"));
        }
      }
      function renderBarSvg(items, totalVal) {
        var maxVal = 0;
        for (var m = 0; m < items.length; m++) {
          if (Number(items[m].value || 0) > maxVal) maxVal = Number(items[m].value || 0);
        }
        var rowH = 26, padTop = 8, padBot = 8, lblW = 148, barMaxW = 240, valW = 104;
        var W = lblW + barMaxW + valW, H = padTop + items.length * rowH + padBot;
        var svg = '<svg class="chart-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Interactive Bar Chart">';
        for (var i = 0; i < items.length; i++) {
          var it = items[i];
          var val = Number(it.value || 0);
          var pct = maxVal > 0 ? Math.max(0, Math.min(100, (val / maxVal) * 100)) : 0;
          var share = totalVal > 0 ? ((val / totalVal) * 100).toFixed(1) : "0.0";
          var y = padTop + i * rowH;
          var bw = (pct / 100) * barMaxW;
          var col = PALETTE[i % PALETTE.length];
          var shortLbl = String(it.label || "").length > 22 ? String(it.label).slice(0, 20) + "…" : String(it.label || "");
          svg += '<g class="chart-hit" data-lbl="' + esc(it.label) + '" data-val="' + esc(fmtVal(it)) + '" data-share="' + share + '">';
          svg += '<text x="' + (lblW - 8) + '" y="' + (y + 15) + '" text-anchor="end" font-size="11" fill="var(--text)">' + esc(shortLbl) + '</text>';
          svg += '<rect x="' + lblW + '" y="' + (y + 5) + '" width="' + barMaxW + '" height="14" rx="7" fill="var(--line)" opacity="0.55"></rect>';
          if (bw > 0) svg += '<rect x="' + lblW + '" y="' + (y + 5) + '" width="' + Math.max(4, bw).toFixed(1) + '" height="14" rx="7" fill="' + col + '"></rect>';
          svg += '<text x="' + (lblW + barMaxW + 8) + '" y="' + (y + 15) + '" font-size="10.5" font-weight="600" fill="var(--text)">' + esc(share) + '%</text>';
          svg += '<rect x="0" y="' + y + '" width="' + W + '" height="' + rowH + '" fill="transparent"></rect></g>';
        }
        svg += "</svg>";
        return svg;
      }
      function renderDonutSvg(items, totalVal) {
        var cx = 92, cy = 92, ro = 78, ri = 44;
        var svg = '<div class="chart-donut-wrap"><svg width="184" height="184" viewBox="0 0 184 184" role="img" aria-label="Interactive Donut Chart">';
        var angle = 0;
        var posItems = items.filter(function (x) { return Number(x.value || 0) > 0; });
        if (!posItems.length || totalVal <= 0) {
          svg += '<circle cx="' + cx + '" cy="' + cy + '" r="' + ((ro + ri) / 2) + '" fill="none" stroke="var(--line)" stroke-width="' + (ro - ri) + '"></circle>';
        } else {
          for (var i = 0; i < posItems.length; i++) {
            var it = posItems[i];
            var val = Number(it.value || 0);
            var sweep = (val / totalVal) * 360;
            var share = ((val / totalVal) * 100).toFixed(1);
            var col = PALETTE[i % PALETTE.length];
            svg += '<path class="chart-hit" d="' + arcPath(cx, cy, ro, ri, angle, angle + sweep) + '" fill="' + col + '" stroke="var(--card)" stroke-width="1.5" data-lbl="' + esc(it.label) + '" data-val="' + esc(fmtVal(it)) + '" data-share="' + share + '"></path>';
            angle += sweep;
          }
        }
        svg += '<text x="' + cx + '" y="' + (cy - 4) + '" text-anchor="middle" font-size="10.5" fill="var(--muted)">Total Items</text>';
        svg += '<text x="' + cx + '" y="' + (cy + 13) + '" text-anchor="middle" font-size="15" font-weight="700" fill="var(--text)">' + items.length + '</text>';
        svg += '</svg><div class="chart-legend">';
        for (var j = 0; j < items.length; j++) {
          var lIt = items[j];
          var lShare = totalVal > 0 ? ((Number(lIt.value || 0) / totalVal) * 100).toFixed(1) : "0.0";
          svg += '<div class="legend-item chart-hit" data-lbl="' + esc(lIt.label) + '" data-val="' + esc(fmtVal(lIt)) + '" data-share="' + lShare + '">';
          svg += '<span class="legend-left"><span class="legend-dot" style="background:' + PALETTE[j % PALETTE.length] + ';"></span><span class="legend-lbl">' + esc(lIt.label) + '</span></span>';
          svg += '<strong>' + esc(lShare) + '%</strong></div>';
        }
        svg += "</div></div>";
        return svg;
      }
      function renderLineSvg(items, totalVal) {
        var W = 480, H = 200, padL = 44, padR = 16, padT = 16, padB = 46;
        var pw = W - padL - padR, ph = H - padT - padB;
        var maxVal = 0;
        for (var m = 0; m < items.length; m++) {
          if (Number(items[m].value || 0) > maxVal) maxVal = Number(items[m].value || 0);
        }
        if (maxVal <= 0) maxVal = 1;
        var svg = '<svg class="chart-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Interactive Line Chart">';
        for (var g = 0; g <= 3; g++) {
          var gy = padT + (ph * g) / 3;
          var gv = maxVal * (1 - g / 3);
          svg += '<line x1="' + padL + '" y1="' + gy.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + gy.toFixed(1) + '" stroke="var(--line)" stroke-dasharray="3 3"></line>';
          svg += '<text x="' + (padL - 6) + '" y="' + (gy + 3.5).toFixed(1) + '" text-anchor="end" font-size="9.5" fill="var(--muted)">' + esc(gv >= 1000 ? (gv / 1000).toFixed(1) + "k" : gv.toFixed(0)) + '</text>';
        }
        var pts = [];
        for (var i = 0; i < items.length; i++) {
          var x = items.length === 1 ? padL + pw / 2 : padL + (pw * i) / (items.length - 1);
          var y = padT + ph - (Number(items[i].value || 0) / maxVal) * ph;
          pts.push([x, y]);
        }
        if (pts.length > 1) {
          var dLine = pts.map(function (p, idx) { return (idx === 0 ? "M" : "L") + p[0].toFixed(1) + " " + p[1].toFixed(1); }).join(" ");
          var dArea = dLine + " L" + pts[pts.length - 1][0].toFixed(1) + " " + (padT + ph) + " L" + pts[0][0].toFixed(1) + " " + (padT + ph) + " Z";
          svg += '<path d="' + dArea + '" fill="var(--primary)" opacity="0.14"></path>';
          svg += '<path d="' + dLine + '" fill="none" stroke="var(--primary)" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"></path>';
        }
        var step = items.length > 7 ? Math.ceil(items.length / 6) : 1;
        for (var k = 0; k < items.length; k++) {
          var it = items[k];
          var share = totalVal > 0 ? ((Number(it.value || 0) / totalVal) * 100).toFixed(1) : "0.0";
          var px = pts[k][0], py = pts[k][1];
          svg += '<circle class="chart-hit" cx="' + px.toFixed(1) + '" cy="' + py.toFixed(1) + '" r="5.5" fill="var(--primary)" stroke="var(--card)" stroke-width="1.8" data-lbl="' + esc(it.label) + '" data-val="' + esc(fmtVal(it)) + '" data-share="' + share + '"></circle>';
          if (k % step === 0 || k === items.length - 1) {
            var sl = String(it.label || "").length > 10 ? String(it.label).slice(0, 9) + "…" : String(it.label || "");
            svg += '<text x="' + px.toFixed(1) + '" y="' + (padT + ph + 16) + '" text-anchor="middle" font-size="9.5" fill="var(--muted)">' + esc(sl) + '</text>';
          }
        }
        svg += "</svg>";
        return svg;
      }

      if (kpis.length || bars.length) {
        var kh = "";
        if (kpis.length) {
          kh += '<div class="kpi-grid">';
          for (var i = 0; i < kpis.length; i++) {
            kh += '<div class="kpi"><div class="kpi-label">' + esc(kpis[i].label) + '</div><div class="kpi-value">' + esc(kpis[i].value) + "</div></div>";
          }
          kh += "</div>";
        }
        if (bars.length) {
          kh += '<div class="charts-grid" id="chartsGrid">';
          for (var b = 0; b < bars.length; b++) {
            var grp = bars[b];
            var defType = b === 1 ? "donut" : "bar";
            kh += '<div class="chart-box" data-cidx="' + b + '">';
            kh += '<div class="chart-head"><h2>' + esc(grp.title) + '</h2>';
            kh += '<div class="chart-toggle">';
            kh += '<button type="button" data-ctype="bar" class="' + (defType === "bar" ? "active" : "") + '">Bar</button>';
            kh += '<button type="button" data-ctype="donut" class="' + (defType === "donut" ? "active" : "") + '">Donut</button>';
            kh += '<button type="button" data-ctype="line">Line</button>';
            kh += '</div></div>';
            kh += '<div class="chart-svg-wrap" data-cbody></div>';
            kh += '<div class="chart-note">Hover or tap any point for exact value · Click to filter table</div>';
            kh += "</div>";
          }
          kh += "</div>";
        }
        var kpiCard = document.getElementById("kpiCard");
        kpiCard.innerHTML = kh;
        kpiCard.style.display = "block";

        function drawChart(box, ctype) {
          var idx = Number(box.getAttribute("data-cidx"));
          var grp = bars[idx] || {};
          var items = grp.items || [];
          var totalVal = 0;
          for (var t = 0; t < items.length; t++) totalVal += Math.max(0, Number(items[t].value || 0));
          var body = box.querySelector("[data-cbody]");
          if (!items.length) { body.innerHTML = '<div class="empty">No chart data.</div>'; return; }
          if (ctype === "donut") body.innerHTML = renderDonutSvg(items, totalVal);
          else if (ctype === "line") body.innerHTML = renderLineSvg(items, totalVal);
          else body.innerHTML = renderBarSvg(items, totalVal);
        }

        var cBoxes = document.querySelectorAll(".chart-box");
        for (var cb = 0; cb < cBoxes.length; cb++) {
          var box = cBoxes[cb];
          drawChart(box, cb === 1 ? "donut" : "bar");
          box.addEventListener("click", function (ev) {
            var tBtn = ev.target.closest("[data-ctype]");
            if (tBtn) {
              var btns = this.querySelectorAll("[data-ctype]");
              for (var z = 0; z < btns.length; z++) btns[z].classList.remove("active");
              tBtn.classList.add("active");
              drawChart(this, tBtn.getAttribute("data-ctype"));
              hideTip();
              return;
            }
            var hit = ev.target.closest(".chart-hit");
            if (hit) {
              showTip(ev, hit.getAttribute("data-lbl"), hit.getAttribute("data-val") + " (" + hit.getAttribute("data-share") + "%)");
              applyChartFilter(hit.getAttribute("data-lbl"));
            }
          });
          box.addEventListener("mousemove", function (ev) {
            var hit = ev.target.closest(".chart-hit");
            if (hit) showTip(ev, hit.getAttribute("data-lbl"), hit.getAttribute("data-val") + " (" + hit.getAttribute("data-share") + "%)");
            else hideTip();
          });
          box.addEventListener("mouseleave", hideTip);
        }
      }

      function renderTabs() {
        var bar = document.getElementById("tabBar");
        if (sections.length <= 1) { bar.style.display = "none"; return; }
        bar.style.display = "flex";
        var html = "";
        for (var i = 0; i < sections.length; i++) {
          var s = sections[i];
          html += '<button type="button" class="tab' + (s.id === activeId ? " active" : "") + '" data-tab="' + esc(s.id) + '">' + esc(s.label);
          html += '<span class="tab-count">' + ((s.rows || []).length) + "</span></button>";
        }
        bar.innerHTML = html;
        var cards = document.querySelectorAll(".section");
        for (var c = 0; c < cards.length; c++) {
          cards[c].classList.toggle("active", cards[c].getAttribute("data-sec") === activeId);
        }
      }

      function openShareModal(row, colKey) {
        var entries = parseShareEntries(row, colKey);
        if (!entries.length) return;
        var label = (row && (row.item || row.category || ("Expense #" + (row.expense_id || row.id || "")))) || "Expense";
        document.getElementById("dmTitle").textContent = "Expense Shares";
        document.getElementById("dmSub").textContent = label + (row && row.expense_date ? " · " + row.expense_date : "");
        var total = 0;
        var totalPct = 0;
        var allNum = true;
        var allPct = true;
        var rowsHtml = "";
        for (var i = 0; i < entries.length; i++) {
          var e = entries[i];
          var isNum = e.amount != null && isFinite(e.amount);
          var hasPct = e.pct != null && isFinite(e.pct);
          if (isNum) total += e.amount;
          else allNum = false;
          if (hasPct) totalPct += e.pct;
          else allPct = false;
          rowsHtml += "<tr><td>" + esc(e.name) + '</td><td class="num">' + (isNum ? "&#8377;" + e.amount.toFixed(2) : "—") + '</td><td class="num">' + (hasPct ? e.pct.toFixed(2) + "%" : "—") + "</td></tr>";
        }
        var footHtml = entries.length > 1 && allNum
          ? '<tfoot><tr><th>Total</th><th class="num">&#8377;' + total.toFixed(2) + '</th><th class="num">' + (allPct ? totalPct.toFixed(2) + "%" : "—") + "</th></tr></tfoot>"
          : "";
        document.getElementById("dmBody").innerHTML =
          '<div class="table-wrap"><table><thead><tr><th>Survivor</th><th class="num">Amount</th><th class="num">%</th></tr></thead><tbody>' +
          rowsHtml + "</tbody>" + footHtml + "</table></div>";
        document.getElementById("detailBackdrop").classList.add("open");
      }

      function openCommentModal(row, colKey) {
        var text = String((row && (row[colKey || "comment"] ?? row.comment)) || "").trim();
        if (!text) return;
        var label = (row && (row.item || row.category || ("Expense #" + (row.expense_id || row.id || "")))) || "Expense";
        document.getElementById("dmTitle").textContent = "Comment";
        document.getElementById("dmSub").textContent = label + (row && row.expense_date ? " · " + row.expense_date : "");
        document.getElementById("dmBody").innerHTML =
          '<div style="padding:12px 14px;border-radius:10px;background:rgba(23,105,170,0.08);border:1px solid var(--line);white-space:pre-wrap;line-height:1.55;font-size:0.93rem;overflow-wrap:anywhere;">' +
          esc(text) +
          "</div>";
        document.getElementById("detailBackdrop").classList.add("open");
      }

      function openMarketingModal(row) {
        var items = Array.isArray(row && row.marketing_items) ? row.marketing_items : [];
        var label = (row && (row.item || row.category || ("Expense #" + (row.expense_id || row.id || "")))) || "Expense";
        document.getElementById("dmTitle").textContent = "Related Marketing List Items";
        document.getElementById("dmSub").textContent = data.title || "";
        var amt = row && row.expense_amount != null ? row.expense_amount : (row && row.total_cost != null ? row.total_cost : null);
        var html = '<div class="mkt-summary"><strong>' + esc(label) + "</strong>";
        if (row && row.expense_date) html += '<span style="opacity:0.8">' + esc(row.expense_date) + "</span>";
        if (row && row.location_name) html += '<span style="opacity:0.8">' + esc(row.location_name) + "</span>";
        if (amt != null && !isNaN(Number(amt))) html += '<strong style="margin-left:auto">&#8377;' + Number(amt).toFixed(2) + "</strong>";
        html += "</div>";

        if (items.length === 0) {
          html += '<div class="mkt-empty">No marketing list items are linked to this expense.</div>';
        } else {
          html += '<div class="mkt-list">';
          for (var i = 0; i < items.length; i++) {
            var it = items[i] || {};
            var qty = it.quantity != null && it.quantity !== "" ? Number(it.quantity) + (it.unitName ? " " + it.unitName : "") : "";
            var pQty = it.purchasedQuantity != null && it.purchasedQuantity !== "" ? Number(it.purchasedQuantity) + (it.purchasedUnitName ? " " + it.purchasedUnitName : "") : "";
            html += '<div class="mkt-card"><div class="mkt-head"><strong>' + esc(it.itemName || "Unnamed item") + "</strong>";
            if (it.status) {
              var stCls = String(it.status).toLowerCase() === "purchased" ? " purchased" : "";
              html += '<span class="mkt-status' + stCls + '">' + esc(it.status) + "</span>";
            }
            html += '</div><div class="mkt-meta">';
            if (it.categoryName) html += "<span>" + esc(it.categoryName) + "</span>";
            if (qty) html += "<span>Planned: " + esc(qty) + "</span>";
            if (pQty) html += "<span>Purchased: " + esc(pQty) + "</span>";
            if (it.approximateCost != null && it.approximateCost !== "") html += "<span>Est: &#8377;" + Number(it.approximateCost).toFixed(2) + "</span>";
            if (items.length === 1 && it.expensePrice != null && it.expensePrice !== "") html += "<span>Actual: &#8377;" + Number(it.expensePrice).toFixed(2) + "</span>";
            if (it.purchaseDate) html += "<span>Date: " + esc(it.purchaseDate) + "</span>";
            if (it.locationName) html += "<span>" + esc(it.locationName) + "</span>";
            html += "</div></div>";
          }
          html += "</div>";
        }
        document.getElementById("dmBody").innerHTML = html;
        document.getElementById("detailBackdrop").classList.add("open");
      }

      function openDetail(row, cols) {
        var firstVal = cols.length ? (row[cols[0].key] ?? "Details") : "Details";
        document.getElementById("dmTitle").textContent = String(firstVal || "Details");
        document.getElementById("dmSub").textContent = data.title || "";
        var fields = Array.isArray(row._details) && row._details.length
          ? row._details
          : cols.map(function (c) { return { label: colDisplayLabel(c), value: row[c.key] ?? "—", _col: c }; });
        var html = "";
        for (var i = 0; i < fields.length; i++) {
          var fVal = fields[i].value == null || fields[i].value === "" ? "—" : fields[i].value;
          var rendered = fields[i]._col
            ? renderCellValue(fVal, fields[i]._col)
            : (isHttpUrl(fVal)
              ? '<a class="proof-link" href="' + esc(String(fVal).trim()) + '" target="_blank" rel="noopener noreferrer">Open Link</a>'
              : esc(fVal));
          html += '<div class="kv"><span>' + esc(fields[i].label) + "</span><strong>" + rendered + "</strong></div>";
        }
        document.getElementById("dmBody").innerHTML = html;
        document.getElementById("detailBackdrop").classList.add("open");
      }

      var host = document.getElementById("sectionsHost");
      sections.forEach(function (sec) {
        var card = document.createElement("div");
        card.className = "card section" + (sec.id === activeId ? " active" : "");
        card.setAttribute("data-sec", sec.id);

        var cols = sec.columns || [];
        var allRows = sec.rows || [];
        var state = { query: "", filterVal: "", sortKey: "", sortDir: "asc" };

        var filterOptions = [];
        if (sec.filterKey) {
          var seen = {};
          allRows.forEach(function (r) {
            var v = String(r[sec.filterKey] ?? "").trim();
            if (v && !seen[v]) { seen[v] = 1; filterOptions.push(v); }
          });
          filterOptions.sort();
        }

        var headHtml = "<h2>" + esc(sec.label) + '</h2><div class="filters">';
        headHtml += '<input type="search" class="input" data-q placeholder="Search ' + esc(sec.label.toLowerCase()) + '…" />';
        if (filterOptions.length) {
          headHtml += '<select class="select" data-f><option value="">All ' + esc(sec.filterLabel || "Items") + "</option>";
          filterOptions.forEach(function (opt) { headHtml += '<option value="' + esc(opt) + '">' + esc(opt) + "</option>"; });
          headHtml += "</select>";
        }
        headHtml += '</div><div class="subline" data-sub></div><div class="table-wrap" data-tbl></div>';
        card.innerHTML = headHtml;
        host.appendChild(card);

        function draw() {
          var q = state.query.trim().toLowerCase();
          var fv = state.filterVal;
          var filtered = allRows.filter(function (r) {
            if (fv && String(r[sec.filterKey] ?? "").trim() !== fv) return false;
            if (!q) return true;
            for (var i = 0; i < cols.length; i++) {
              if (String(r[cols[i].key] ?? "").toLowerCase().indexOf(q) !== -1) return true;
            }
            return false;
          });
          if (state.sortKey) {
            var sk = state.sortKey;
            var dir = state.sortDir === "desc" ? -1 : 1;
            filtered = filtered.slice().sort(function (a, b) {
              var av = a[sk], bv = b[sk];
              var an = Number(String(av ?? "").replace(/[₹,\\s%]/g, ""));
              var bn = Number(String(bv ?? "").replace(/[₹,\\s%]/g, ""));
              if (av !== "" && bv !== "" && !isNaN(an) && !isNaN(bn)) return (an - bn) * dir;
              return String(av ?? "").localeCompare(String(bv ?? "")) * dir;
            });
          }
          var sumText = "";
          if (sec.sumKey) {
            var total = 0;
            for (var k = 0; k < filtered.length; k++) {
              var n = Number(String(filtered[k][sec.sumKey] ?? "").replace(/[₹,\\s]/g, ""));
              if (!isNaN(n)) total += n;
            }
            sumText = " · Total: ₹" + total.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
          }
          card.querySelector("[data-sub]").textContent = "Showing " + filtered.length + " of " + allRows.length + " rows" + sumText + " (tap any row for details, column header to sort)";
          var tbl = card.querySelector("[data-tbl]");
          if (!filtered.length) {
            tbl.innerHTML = '<div class="empty">' + esc(sec.emptyText || "No matching records.") + "</div>";
            return;
          }
          var t = "<table><thead><tr>";
          cols.forEach(function (c) {
            var arrow = state.sortKey === c.key ? (state.sortDir === "asc" ? " ▲" : " ▼") : "";
            var thCls = (isCommentCol(c) || isMarketingCol(c) || isShareCol(c)) ? ' class="col-icon"' : (c.align === "right" ? ' class="num"' : "");
            t += '<th data-sort="' + esc(c.key) + '"' + thCls + ">" + esc(colDisplayLabel(c)) + arrow + "</th>";
          });
          t += "</tr></thead><tbody>";
          filtered.forEach(function (r, idx) {
            t += '<tr class="clickable" data-idx="' + idx + '">';
            cols.forEach(function (c) {
              var val = r[c.key];
              var tdCls = (isCommentCol(c) || isMarketingCol(c) || isShareCol(c)) ? ' class="col-icon"' : (c.align === "right" ? ' class="num"' : "");
              t += '<td' + tdCls + ">" + renderCellValue(val, c, idx) + "</td>";
            });
            t += "</tr>";
          });
          t += "</tbody></table>";
          tbl.innerHTML = t;

          tbl.onclick = function (ev) {
            var shrBtn = ev.target.closest("[data-shr-idx]");
            if (shrBtn) {
              var sRow = filtered[Number(shrBtn.getAttribute("data-shr-idx"))];
              if (sRow) openShareModal(sRow, shrBtn.getAttribute("data-shr-key"));
              return;
            }
            var cmtBtn = ev.target.closest("[data-cmt-idx]");
            if (cmtBtn) {
              var cRow = filtered[Number(cmtBtn.getAttribute("data-cmt-idx"))];
              if (cRow) openCommentModal(cRow, cmtBtn.getAttribute("data-cmt-key"));
              return;
            }
            var mktBtn = ev.target.closest("[data-mkt-idx]");
            if (mktBtn) {
              var mRow = filtered[Number(mktBtn.getAttribute("data-mkt-idx"))];
              if (mRow) openMarketingModal(mRow);
              return;
            }
            if (ev.target.closest("[data-stop]")) return;
            var th = ev.target.closest("[data-sort]");
            if (th) {
              var k = th.getAttribute("data-sort");
              if (state.sortKey === k) state.sortDir = state.sortDir === "asc" ? "desc" : "asc";
              else { state.sortKey = k; state.sortDir = "asc"; }
              draw();
              return;
            }
            var tr = ev.target.closest("[data-idx]");
            if (tr) {
              var row = filtered[Number(tr.getAttribute("data-idx"))];
              if (row) openDetail(row, cols);
            }
          };
        }

        draw();
        card.querySelector("[data-q]").addEventListener("input", function () { state.query = this.value; draw(); });
        var fEl = card.querySelector("[data-f]");
        if (fEl) fEl.addEventListener("change", function () { state.filterVal = this.value; draw(); });
      });

      document.getElementById("tabBar").addEventListener("click", function (e) {
        var btn = e.target.closest("[data-tab]");
        if (!btn) return;
        activeId = btn.getAttribute("data-tab");
        renderTabs();
      });
      document.getElementById("dmCloseBtn").addEventListener("click", function () {
        document.getElementById("detailBackdrop").classList.remove("open");
      });
      document.getElementById("detailBackdrop").addEventListener("mousedown", function (e) {
        if (e.target === this) this.classList.remove("open");
      });
      document.addEventListener("keydown", function (e) {
        if (e.key === "Escape") document.getElementById("detailBackdrop").classList.remove("open");
      });
      document.getElementById("printBtn").addEventListener("click", function () { window.print(); });

      function applyTheme(mode) {
        if (mode === "dark") document.documentElement.classList.add("dark");
        else document.documentElement.classList.remove("dark");
        document.getElementById("themeBtn").textContent = mode === "dark" ? "Light" : "Dark";
      }
      var saved = "light";
      try { saved = localStorage.getItem(${safeJsonForScript(storageKey)}) || "light"; } catch (e) {}
      applyTheme(saved);
      document.getElementById("themeBtn").addEventListener("click", function () {
        var next = document.documentElement.classList.contains("dark") ? "light" : "dark";
        applyTheme(next);
        try { localStorage.setItem(${safeJsonForScript(storageKey)}, next); } catch (e) {}
      });

      renderTabs();
    })();
  </script>
</body>
</html>
`;
}
