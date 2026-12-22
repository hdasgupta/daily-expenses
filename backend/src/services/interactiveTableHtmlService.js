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
    .bars-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 14px; margin-top: 12px; }
    .bar-row { margin-bottom: 8px; }
    .bar-head { display: flex; justify-content: space-between; font-size: 0.82rem; gap: 8px; }
    .bar-track { height: 8px; border-radius: 999px; background: var(--line); overflow: hidden; margin-top: 3px; }
    .bar-fill { height: 100%; background: var(--primary); border-radius: 999px; }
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
    @media print {
      body { background: #fff; padding: 0; }
      .toolbar, .tabs, .filters, .modal-backdrop { display: none !important; }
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
          kh += '<div class="bars-grid">';
          for (var b = 0; b < bars.length; b++) {
            var grp = bars[b];
            kh += "<div><h2>" + esc(grp.title) + "</h2>";
            var items = grp.items || [];
            var maxVal = 0;
            for (var m = 0; m < items.length; m++) {
              if (Number(items[m].value || 0) > maxVal) maxVal = Number(items[m].value || 0);
            }
            for (var j = 0; j < items.length; j++) {
              var it = items[j];
              var pct = maxVal > 0 ? Math.min(100, (Number(it.value || 0) / maxVal) * 100) : 0;
              kh += '<div class="bar-row"><div class="bar-head"><span>' + esc(it.label) + '</span><strong>' + esc(it.display != null ? it.display : it.value) + '</strong></div>';
              kh += '<div class="bar-track"><div class="bar-fill" style="width:' + pct.toFixed(1) + '%;"></div></div></div>';
            }
            kh += "</div>";
          }
          kh += "</div>";
        }
        var kpiCard = document.getElementById("kpiCard");
        kpiCard.innerHTML = kh;
        kpiCard.style.display = "block";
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

      function openDetail(row, cols) {
        var firstVal = cols.length ? (row[cols[0].key] ?? "Details") : "Details";
        document.getElementById("dmTitle").textContent = String(firstVal || "Details");
        document.getElementById("dmSub").textContent = data.title || "";
        var fields = Array.isArray(row._details) && row._details.length
          ? row._details
          : cols.map(function (c) { return { label: c.label, value: row[c.key] ?? "—" }; });
        var html = "";
        for (var i = 0; i < fields.length; i++) {
          html += '<div class="kv"><span>' + esc(fields[i].label) + "</span><strong>" + esc(fields[i].value == null || fields[i].value === "" ? "—" : fields[i].value) + "</strong></div>";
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
              var an = Number(String(av ?? "").replace(/[₹,\s%]/g, ""));
              var bn = Number(String(bv ?? "").replace(/[₹,\s%]/g, ""));
              if (av !== "" && bv !== "" && !isNaN(an) && !isNaN(bn)) return (an - bn) * dir;
              return String(av ?? "").localeCompare(String(bv ?? "")) * dir;
            });
          }
          var sumText = "";
          if (sec.sumKey) {
            var total = 0;
            for (var k = 0; k < filtered.length; k++) {
              var n = Number(String(filtered[k][sec.sumKey] ?? "").replace(/[₹,\s]/g, ""));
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
            t += '<th data-sort="' + esc(c.key) + '"' + (c.align === "right" ? ' class="num"' : "") + ">" + esc(c.label) + arrow + "</th>";
          });
          t += "</tr></thead><tbody>";
          filtered.forEach(function (r, idx) {
            t += '<tr class="clickable" data-idx="' + idx + '">';
            cols.forEach(function (c) {
              var val = r[c.key];
              t += '<td' + (c.align === "right" ? ' class="num"' : "") + ">" + esc(val == null || val === "" ? "—" : val) + "</td>";
            });
            t += "</tr>";
          });
          t += "</tbody></table>";
          tbl.innerHTML = t;

          tbl.onclick = function (ev) {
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
