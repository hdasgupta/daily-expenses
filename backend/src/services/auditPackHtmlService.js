/**
 * @file backend/src/services/auditPackHtmlService.js
 * @description Generates a self-contained, offline interactive HTML Monthly Closing Audit Pack with KPI cards, visual spend bars, tabbed sections, live search/filters, Expense Details modal popups, light/dark toggle, and print styles.
 * @exports buildAuditPackHtml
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

export function buildAuditPackHtml(data, proofIndex = [], proofUrlByExpenseId = new Map()) {
  const s = data?.summary || {};
  const totalSpend = Number(s.totalSpend || 0);
  const generatedAt = formatGeneratedTimestampKolkata();

  const expenses = (Array.isArray(data?.expenses) ? data.expenses : []).map((e) => {
    const url =
      proofUrlByExpenseId instanceof Map
        ? proofUrlByExpenseId.get(String(e.id)) || null
        : proofUrlByExpenseId?.[String(e.id)] || null;
    return {
      id: e.id,
      expenseDate: e.expenseDate || "",
      category: e.category || "",
      item: e.item || "",
      quantity: e.quantity ?? "",
      unit: e.unit || "",
      totalCost: Number(e.totalCost || 0),
      expenseType: e.expenseType || "",
      locationName: e.locationName || "",
      comment: e.comment || "",
      createdBy: e.createdBy || "",
      proofKey: e.proofKey || "",
      proofUrl: url,
      survivorShares: Array.isArray(e.survivorShares)
        ? e.survivorShares.map((sh) => ({
            survivorName: sh.survivorName || "",
            amount: Number(sh.amount || 0),
          }))
        : [],
    };
  });

  const proofRows = (Array.isArray(proofIndex) ? proofIndex : [])
    .filter((p) => p.status !== "no_proof")
    .map((p) => {
      const expId = p.expenseId ?? p.id ?? "";
      const fallbackUrl =
        proofUrlByExpenseId instanceof Map
          ? proofUrlByExpenseId.get(String(expId)) || null
          : proofUrlByExpenseId?.[String(expId)] || null;
      return {
        expenseId: expId,
        expenseDate: p.expenseDate || p.date || "",
        item: p.item || "",
        category: p.category || "",
        totalCost: Number(p.totalCost || p.amount || 0),
        status: p.status || "linked",
        url: p.proofUrl || p.url || fallbackUrl || null,
      };
    });

  const payload = {
    meta: {
      month: data?.month || "",
      monthLabel: data?.monthLabel || data?.month || "",
      monthStart: data?.monthStart || "",
      monthEnd: data?.monthEnd || "",
      locationName: data?.locationName || "All Locations",
      storageConfigured: Boolean(data?.storageConfigured),
      generatedAt,
    },
    summary: {
      ...s,
      totalSpend,
      expenseCount: Number(s.expenseCount ?? expenses.length),
      linkedProofs: proofRows.filter((p) => p.status === "linked").length,
      attachedProofs: proofRows.length,
    },
    categoryBreakdown: (Array.isArray(data?.categoryBreakdown) ? data.categoryBreakdown : []).map(
      (c) => ({
        category: c.category || "",
        count: Number(c.count || 0),
        total: Number(c.total || 0),
      }),
    ),
    survivorBreakdown: (Array.isArray(data?.survivorBreakdown) ? data.survivorBreakdown : []).map(
      (sv) => ({
        survivorId: sv.survivorId ?? "",
        survivorName: sv.survivorName || "",
        expenseCount: Number(sv.expenseCount || 0),
        totalAmount: Number(sv.totalAmount || 0),
      }),
    ),
    expenses,
    dietEntries: (Array.isArray(data?.dietEntries) ? data.dietEntries : []).map((d) => ({
      chartDate: d.chartDate || "",
      meal: d.meal || "",
      recipeName: d.recipeName || "",
      servings: Number(d.servings || 0),
    })),
    stockOutSummary: (Array.isArray(data?.stockOutSummary) ? data.stockOutSummary : []).map(
      (st) => ({
        item: st.item || "",
        unit: st.unit || "",
        totalQty: Number(st.totalQty || 0),
        txnCount: Number(st.txnCount || 0),
      }),
    ),
    proofRows,
  };

  const title = `Audit Pack – ${payload.meta.monthLabel} (${payload.meta.locationName})`;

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
      --chip-bg: #e6f2f1;
      --chip-text: #0f5c56;
      --ok-bg: #dcfce7;
      --ok-text: #166534;
      --warn-bg: #fef3c7;
      --warn-text: #92400e;
      --err-bg: #fee2e2;
      --err-text: #991b1b;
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
      --ok-bg: rgba(34, 197, 94, 0.2);
      --ok-text: #86efac;
      --warn-bg: rgba(245, 158, 11, 0.22);
      --warn-text: #fcd34d;
      --err-bg: rgba(244, 63, 94, 0.2);
      --err-text: #fda4af;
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
    .tabs { display: flex; flex-wrap: wrap; gap: 6px; }
    .tab {
      padding: 7px 12px; border-radius: 999px; border: 1px solid var(--line);
      background: var(--card); color: var(--text); font: inherit; font-size: 0.82rem; font-weight: 600;
      cursor: pointer; display: inline-flex; align-items: center; gap: 6px;
    }
    .tab.active { background: var(--primary); border-color: var(--primary); color: #ffffff; }
    html.dark .tab.active { color: #052e2b; }
    .tab-count {
      font-size: 0.72rem; padding: 1px 6px; border-radius: 999px;
      background: rgba(0, 0, 0, 0.08);
    }
    .tab.active .tab-count { background: rgba(255, 255, 255, 0.25); }
    .kpi-grid {
      display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px;
    }
    .kpi {
      background: var(--band); border: 1px solid var(--line); border-radius: 11px; padding: 10px 12px;
    }
    .kpi-label { font-size: 0.75rem; color: var(--muted); font-weight: 600; }
    .kpi-value { font-size: 1.15rem; font-weight: 700; margin-top: 3px; }
    .filters { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 10px; }
    .input, .select {
      height: 36px; padding: 0 10px; border-radius: 9px; border: 1px solid var(--line);
      background: var(--card); color: var(--text); font: inherit; font-size: 0.86rem;
    }
    .input { flex: 1 1 210px; min-width: 170px; }
    .table-wrap { overflow-x: auto; border: 1px solid var(--line); border-radius: 10px; }
    table { width: 100%; border-collapse: collapse; min-width: 560px; }
    thead th {
      position: sticky; top: 0; background: var(--header-bg); color: var(--header-text);
      padding: 9px 10px; font-size: 0.79rem; font-weight: 600; text-align: left; white-space: nowrap;
    }
    th.num, td.num { text-align: right; font-variant-numeric: tabular-nums; }
    tbody td { padding: 8px 10px; border-top: 1px solid var(--line); font-size: 0.85rem; vertical-align: top; }
    tbody tr:nth-child(even) { background: var(--band); }
    tbody tr.clickable { cursor: pointer; }
    tbody tr.clickable:hover { background: var(--primary-soft); }
    .bar-track { height: 8px; border-radius: 999px; background: var(--line); overflow: hidden; margin-top: 4px; min-width: 90px; }
    .bar-fill { height: 100%; background: var(--primary); border-radius: 999px; }
    .pill {
      display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 0.72rem; font-weight: 700;
    }
    .pill-ok { background: var(--ok-bg); color: var(--ok-text); }
    .pill-warn { background: var(--warn-bg); color: var(--warn-text); }
    .pill-err { background: var(--err-bg); color: var(--err-text); }
    .proof-link { color: var(--primary); font-weight: 600; text-decoration: underline; }
    .two-col { display: grid; grid-template-columns: repeat(auto-fit, minmax(290px, 1fr)); gap: 14px; margin-top: 12px; }
    .bar-row { margin-bottom: 9px; }
    .bar-row-head { display: flex; justify-content: space-between; font-size: 0.83rem; gap: 8px; }
    .empty { text-align: center; padding: 24px 12px; color: var(--muted); font-size: 0.9rem; }
    .section { display: none; }
    .section.active { display: block; }
    .subtotal-line { font-size: 0.83rem; color: var(--muted); margin-bottom: 8px; }

    /* Modal */
    .modal-backdrop {
      position: fixed; inset: 0; background: var(--backdrop); display: none;
      align-items: center; justify-content: center; padding: 14px; z-index: 1000;
    }
    .modal-backdrop.open { display: flex; }
    .modal {
      width: min(540px, 100%); max-height: 88vh; overflow-y: auto;
      background: var(--card); color: var(--text); border: 1px solid var(--line);
      border-radius: 16px; padding: 16px 18px 20px; box-shadow: var(--shadow);
    }
    .modal-head {
      display: flex; align-items: flex-start; justify-content: space-between; gap: 10px;
      padding-bottom: 10px; border-bottom: 1px solid var(--line); margin-bottom: 12px;
    }
    .modal-head h2 { margin: 0; font-size: 1.06rem; }
    .icon-btn {
      width: 34px; height: 34px; border-radius: 9px; border: 1px solid var(--line);
      background: var(--card); color: var(--text); cursor: pointer; font-size: 1.05rem;
    }
    .kv-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; margin-bottom: 12px; }
    .kv { background: var(--band); border-radius: 9px; padding: 8px 10px; font-size: 0.83rem; }
    .kv span { display: block; font-size: 0.72rem; color: var(--muted); font-weight: 600; }
    .share-row {
      display: flex; justify-content: space-between; padding: 7px 10px;
      border-radius: 8px; background: var(--band); font-size: 0.85rem; margin-bottom: 5px;
    }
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
          <h1>Monthly Closing / Audit Pack</h1>
          <p class="meta">
            ${escapeHtml(payload.meta.monthLabel)} · ${escapeHtml(payload.meta.locationName)} · Generated ${escapeHtml(generatedAt)}
          </p>
        </div>
        <div class="toolbar">
          <button id="themeBtn" class="btn" type="button">Theme</button>
          <button id="printBtn" class="btn" type="button">Print</button>
        </div>
      </div>
      <div id="tabBar" class="tabs" style="margin-top:12px;"></div>
    </div>

    <div id="sec-overview" class="card section active"></div>
    <div id="sec-categories" class="card section"></div>
    <div id="sec-survivors" class="card section"></div>
    <div id="sec-ledger" class="card section"></div>
    <div id="sec-diet" class="card section"></div>
    <div id="sec-stockout" class="card section"></div>
    <div id="sec-proofs" class="card section"></div>
  </div>

  <!-- Expense Details Modal -->
  <div id="expModalBackdrop" class="modal-backdrop" role="dialog" aria-modal="true" aria-label="Expense Details">
    <section class="modal">
      <div class="modal-head">
        <div>
          <h2 id="emTitle">Expense</h2>
          <p id="emSub" class="meta"></p>
        </div>
        <button id="emCloseBtn" class="icon-btn" type="button" aria-label="Close">×</button>
      </div>
      <div id="emBody"></div>
    </section>
  </div>

  <script id="audit-data" type="application/json">${safeJsonForScript(payload)}</script>
  <script>
    (function () {
      var data = JSON.parse(document.getElementById("audit-data").textContent || "{}");
      var s = data.summary || {};
      var totalSpend = Number(s.totalSpend || 0);
      var expenses = data.expenses || [];
      var categories = data.categoryBreakdown || [];
      var survivors = data.survivorBreakdown || [];
      var dietEntries = data.dietEntries || [];
      var stockOut = data.stockOutSummary || [];
      var proofs = data.proofRows || [];

      function esc(v) {
        return String(v == null ? "" : v)
          .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
          .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
      }
      function inr(v) {
        var n = Number(v || 0);
        return "₹" + n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      }

      var tabs = [
        { id: "overview", label: "Overview", count: null },
        { id: "categories", label: "Categories", count: categories.length },
        { id: "survivors", label: "Survivors", count: survivors.length },
        { id: "ledger", label: "Expense Ledger", count: expenses.length },
        { id: "diet", label: "Diet Plan", count: dietEntries.length },
        { id: "stockout", label: "Stock-Out", count: stockOut.length },
        { id: "proofs", label: "Proof Index", count: proofs.length },
      ];

      function renderTabs(activeId) {
        var html = "";
        for (var i = 0; i < tabs.length; i++) {
          var t = tabs[i];
          html += '<button type="button" class="tab' + (t.id === activeId ? " active" : "") + '" data-tab="' + t.id + '">';
          html += esc(t.label);
          if (t.count != null) html += '<span class="tab-count">' + t.count + '</span>';
          html += "</button>";
        }
        document.getElementById("tabBar").innerHTML = html;
        for (var j = 0; j < tabs.length; j++) {
          var el = document.getElementById("sec-" + tabs[j].id);
          if (el) el.classList.toggle("active", tabs[j].id === activeId);
        }
      }

      function renderOverview() {
        var html = '<h2>Summary KPIs</h2><div class="kpi-grid">';
        var kpis = [
          ["Total Spend", inr(totalSpend)],
          ["Expenses", String(s.expenseCount || expenses.length)],
          ["Categories", String(categories.length)],
          ["Survivors", String(survivors.length)],
          ["Diet Entries", String(dietEntries.length)],
          ["Stock-Out Items", String(stockOut.length)],
          ["Linked Proofs", (s.linkedProofs || 0) + " / " + (s.attachedProofs || 0)],
        ];
        for (var i = 0; i < kpis.length; i++) {
          html += '<div class="kpi"><div class="kpi-label">' + esc(kpis[i][0]) + '</div><div class="kpi-value">' + esc(kpis[i][1]) + "</div></div>";
        }
        html += '</div><div class="two-col">';
        html += "<div><h2>Top Categories</h2>";
        if (categories.length) {
          var topCats = categories.slice(0, 8);
          for (var c = 0; c < topCats.length; c++) {
            var cat = topCats[c];
            var pct = totalSpend > 0 ? Math.min(100, (cat.total / totalSpend) * 100) : 0;
            html += '<div class="bar-row"><div class="bar-row-head"><span>' + esc(cat.category) + '</span><strong>' + inr(cat.total) + ' (' + pct.toFixed(1) + '%)</strong></div>';
            html += '<div class="bar-track"><div class="bar-fill" style="width:' + pct.toFixed(1) + '%;"></div></div></div>';
          }
        } else html += '<p class="meta">No category spend recorded.</p>';
        html += "</div><div><h2>Top Survivors</h2>";
        if (survivors.length) {
          var maxSurv = survivors[0].totalAmount || 1;
          var topSurv = survivors.slice(0, 8);
          for (var sv = 0; sv < topSurv.length; sv++) {
            var row = topSurv[sv];
            var spct = maxSurv > 0 ? Math.min(100, (row.totalAmount / maxSurv) * 100) : 0;
            html += '<div class="bar-row"><div class="bar-row-head"><span>' + esc(row.survivorName) + '</span><strong>' + inr(row.totalAmount) + '</strong></div>';
            html += '<div class="bar-track"><div class="bar-fill" style="width:' + spct.toFixed(1) + '%;"></div></div></div>';
          }
        } else html += '<p class="meta">No survivor allocations recorded.</p>';
        html += "</div></div>";
        document.getElementById("sec-overview").innerHTML = html;
      }

      function renderCategories() {
        var html = '<h2>Category Spend Breakdown</h2><div class="filters"><input id="catSearch" class="input" type="search" placeholder="Filter categories…" /></div><div id="catTable" class="table-wrap"></div>';
        document.getElementById("sec-categories").innerHTML = html;
        function draw(q) {
          var needle = String(q || "").trim().toLowerCase();
          var rows = categories.filter(function (c) { return !needle || c.category.toLowerCase().indexOf(needle) !== -1; });
          if (!rows.length) { document.getElementById("catTable").innerHTML = '<div class="empty">No matching categories.</div>'; return; }
          var t = "<table><thead><tr><th>Category</th><th class='num'>Items</th><th class='num'>Total Spend</th><th class='num'>% Share</th></tr></thead><tbody>";
          for (var i = 0; i < rows.length; i++) {
            var c = rows[i];
            var pct = totalSpend > 0 ? ((c.total / totalSpend) * 100).toFixed(1) : "0.0";
            t += "<tr><td>" + esc(c.category) + "</td><td class='num'>" + c.count + "</td><td class='num'><strong>" + inr(c.total) + "</strong></td><td class='num'>" + pct + "%</td></tr>";
          }
          t += "</tbody></table>";
          document.getElementById("catTable").innerHTML = t;
        }
        draw("");
        document.getElementById("catSearch").addEventListener("input", function () { draw(this.value); });
      }

      function renderSurvivors() {
        var html = '<h2>Survivor-Wise Breakdown</h2><div class="filters"><input id="survSearch" class="input" type="search" placeholder="Filter survivors…" /></div><div id="survTable" class="table-wrap"></div>';
        document.getElementById("sec-survivors").innerHTML = html;
        function draw(q) {
          var needle = String(q || "").trim().toLowerCase();
          var rows = survivors.filter(function (sv) { return !needle || sv.survivorName.toLowerCase().indexOf(needle) !== -1; });
          if (!rows.length) { document.getElementById("survTable").innerHTML = '<div class="empty">No matching survivors.</div>'; return; }
          var t = "<table><thead><tr><th>ID</th><th>Survivor Name</th><th class='num'>Expenses</th><th class='num'>Total Allocated</th></tr></thead><tbody>";
          for (var i = 0; i < rows.length; i++) {
            var sv = rows[i];
            t += "<tr><td>" + esc(sv.survivorId || "—") + "</td><td>" + esc(sv.survivorName) + "</td><td class='num'>" + sv.expenseCount + "</td><td class='num'><strong>" + inr(sv.totalAmount) + "</strong></td></tr>";
          }
          t += "</tbody></table>";
          document.getElementById("survTable").innerHTML = t;
        }
        draw("");
        document.getElementById("survSearch").addEventListener("input", function () { draw(this.value); });
      }

      function openExpenseModal(exp) {
        document.getElementById("emTitle").textContent = exp.item || "Expense #" + exp.id;
        document.getElementById("emSub").textContent = "#" + exp.id + " · " + exp.expenseDate + " · " + exp.category;
        var qty = exp.quantity !== "" && exp.quantity != null ? (exp.quantity + " " + (exp.unit || "")).trim() : "—";
        var html = '<div class="kv-grid">';
        html += '<div class="kv"><span>Amount</span><strong>' + inr(exp.totalCost) + "</strong></div>";
        html += '<div class="kv"><span>Qty / Unit</span><strong>' + esc(qty) + "</strong></div>";
        html += '<div class="kv"><span>Location</span><strong>' + esc(exp.locationName || "—") + "</strong></div>";
        html += '<div class="kv"><span>Type</span><strong>' + esc(exp.expenseType || "—") + "</strong></div>";
        html += '<div class="kv"><span>Created By</span><strong>' + esc(exp.createdBy || "—") + "</strong></div>";
        html += '<div class="kv"><span>Proof</span>' + (exp.proofUrl ? '<a class="proof-link" href="' + esc(exp.proofUrl) + '" target="_blank" rel="noopener noreferrer">Open Proof</a>' : '<strong>' + (exp.proofKey ? "Link unavailable" : "None") + "</strong>") + "</div>";
        html += "</div>";
        if (exp.comment) html += '<div class="kv" style="margin-bottom:12px;"><span>Comment</span>' + esc(exp.comment) + "</div>";
        html += '<h3 style="margin:8px 0 6px;font-size:0.92rem;">Survivor Shares</h3>';
        if (exp.survivorShares && exp.survivorShares.length) {
          for (var i = 0; i < exp.survivorShares.length; i++) {
            var sh = exp.survivorShares[i];
            var pct = exp.totalCost > 0 ? ((sh.amount / exp.totalCost) * 100).toFixed(1) : "0.0";
            html += '<div class="share-row"><span>' + esc(sh.survivorName) + '</span><strong>' + inr(sh.amount) + ' (' + pct + '%)</strong></div>';
          }
        } else html += '<p class="meta">No survivor shares allocated.</p>';
        document.getElementById("emBody").innerHTML = html;
        document.getElementById("expModalBackdrop").classList.add("open");
      }

      function renderLedger() {
        var catOpts = {}, typeOpts = {};
        for (var i = 0; i < expenses.length; i++) {
          if (expenses[i].category) catOpts[expenses[i].category] = 1;
          if (expenses[i].expenseType) typeOpts[expenses[i].expenseType] = 1;
        }
        var html = '<h2>Full Expense Ledger</h2><div class="filters">';
        html += '<input id="ledSearch" class="input" type="search" placeholder="Search item, ID, comment, survivor…" />';
        html += '<select id="ledCat" class="select"><option value="">All Categories</option>';
        Object.keys(catOpts).sort().forEach(function (c) { html += '<option value="' + esc(c) + '">' + esc(c) + "</option>"; });
        html += '</select><select id="ledType" class="select"><option value="">All Types</option>';
        Object.keys(typeOpts).sort().forEach(function (t) { html += '<option value="' + esc(t) + '">' + esc(t) + "</option>"; });
        html += '</select></div><div id="ledSub" class="subtotal-line"></div><div id="ledTable" class="table-wrap"></div>';
        document.getElementById("sec-ledger").innerHTML = html;

        function draw() {
          var q = document.getElementById("ledSearch").value.trim().toLowerCase();
          var cat = document.getElementById("ledCat").value;
          var tp = document.getElementById("ledType").value;
          var rows = expenses.filter(function (e) {
            if (cat && e.category !== cat) return false;
            if (tp && e.expenseType !== tp) return false;
            if (!q) return true;
            var blob = [e.id, e.expenseDate, e.category, e.item, e.comment, e.locationName, e.createdBy]
              .concat((e.survivorShares || []).map(function (sh) { return sh.survivorName; }))
              .join(" ").toLowerCase();
            return blob.indexOf(q) !== -1;
          });
          var sum = 0;
          for (var r = 0; r < rows.length; r++) sum += Number(rows[r].totalCost || 0);
          document.getElementById("ledSub").textContent = "Showing " + rows.length + " of " + expenses.length + " expenses · Filtered total: " + inr(sum) + " (tap any row for full details)";
          if (!rows.length) { document.getElementById("ledTable").innerHTML = '<div class="empty">No matching expenses.</div>'; return; }
          var t = "<table><thead><tr><th>Date</th><th>ID</th><th>Category</th><th>Item</th><th class='num'>Qty</th><th class='num'>Amount</th><th>Type</th><th>Location</th><th>Proof</th></tr></thead><tbody>";
          for (var i = 0; i < rows.length; i++) {
            var e = rows[i];
            var qty = e.quantity !== "" && e.quantity != null ? (e.quantity + " " + (e.unit || "")).trim() : "—";
            var pHtml = e.proofUrl
              ? '<a class="proof-link" href="' + esc(e.proofUrl) + '" target="_blank" rel="noopener noreferrer" data-stop="1">Open</a>'
              : (e.proofKey ? '<span class="pill pill-warn">Unavailable</span>' : "—");
            t += '<tr class="clickable" data-eid="' + esc(e.id) + '"><td>' + esc(e.expenseDate) + "</td><td>#" + esc(e.id) + "</td><td>" + esc(e.category) + "</td><td>" + esc(e.item) + "</td><td class='num'>" + esc(qty) + "</td><td class='num'><strong>" + inr(e.totalCost) + "</strong></td><td>" + esc(e.expenseType || "—") + "</td><td>" + esc(e.locationName || "—") + "</td><td>" + pHtml + "</td></tr>";
          }
          t += "</tbody></table>";
          document.getElementById("ledTable").innerHTML = t;
        }
        draw();
        document.getElementById("ledSearch").addEventListener("input", draw);
        document.getElementById("ledCat").addEventListener("change", draw);
        document.getElementById("ledType").addEventListener("change", draw);
        document.getElementById("ledTable").addEventListener("click", function (ev) {
          if (ev.target.closest("[data-stop]")) return;
          var tr = ev.target.closest("[data-eid]");
          if (!tr) return;
          var eid = tr.getAttribute("data-eid");
          var found = expenses.find(function (x) { return String(x.id) === String(eid); });
          if (found) openExpenseModal(found);
        });
      }

      function renderDiet() {
        var meals = {};
        dietEntries.forEach(function (d) { if (d.meal) meals[d.meal] = 1; });
        var html = '<h2>Diet Plan Entries</h2><div class="filters"><input id="dietSearch" class="input" type="search" placeholder="Search recipe or date…" /><select id="dietMeal" class="select"><option value="">All Meals</option>';
        Object.keys(meals).forEach(function (m) { html += '<option value="' + esc(m) + '">' + esc(m) + "</option>"; });
        html += '</select></div><div id="dietTable" class="table-wrap"></div>';
        document.getElementById("sec-diet").innerHTML = html;
        function draw() {
          var q = document.getElementById("dietSearch").value.trim().toLowerCase();
          var ml = document.getElementById("dietMeal").value;
          var rows = dietEntries.filter(function (d) {
            if (ml && d.meal !== ml) return false;
            return !q || (d.recipeName + " " + d.chartDate).toLowerCase().indexOf(q) !== -1;
          });
          if (!rows.length) { document.getElementById("dietTable").innerHTML = '<div class="empty">No matching diet entries.</div>'; return; }
          var t = "<table><thead><tr><th>Date</th><th>Meal</th><th>Recipe</th><th class='num'>Servings</th></tr></thead><tbody>";
          for (var i = 0; i < rows.length; i++) {
            var d = rows[i];
            t += "<tr><td>" + esc(d.chartDate) + "</td><td>" + esc(d.meal) + "</td><td>" + esc(d.recipeName) + "</td><td class='num'>" + d.servings + "</td></tr>";
          }
          t += "</tbody></table>";
          document.getElementById("dietTable").innerHTML = t;
        }
        draw();
        document.getElementById("dietSearch").addEventListener("input", draw);
        document.getElementById("dietMeal").addEventListener("change", draw);
      }

      function renderStockOut() {
        var html = '<h2>Stock-Out Consumption Summary</h2><div class="filters"><input id="soSearch" class="input" type="search" placeholder="Filter stock-out items…" /></div><div id="soTable" class="table-wrap"></div>';
        document.getElementById("sec-stockout").innerHTML = html;
        function draw(q) {
          var needle = String(q || "").trim().toLowerCase();
          var rows = stockOut.filter(function (st) { return !needle || st.item.toLowerCase().indexOf(needle) !== -1; });
          if (!rows.length) { document.getElementById("soTable").innerHTML = '<div class="empty">No matching stock-out items.</div>'; return; }
          var t = "<table><thead><tr><th>Item</th><th>Unit</th><th class='num'>Total Qty</th><th class='num'>Txns</th></tr></thead><tbody>";
          for (var i = 0; i < rows.length; i++) {
            var st = rows[i];
            t += "<tr><td>" + esc(st.item) + "</td><td>" + esc(st.unit || "—") + "</td><td class='num'><strong>" + esc(st.totalQty) + " " + esc(st.unit || "") + "</strong></td><td class='num'>" + st.txnCount + "</td></tr>";
          }
          t += "</tbody></table>";
          document.getElementById("soTable").innerHTML = t;
        }
        draw("");
        document.getElementById("soSearch").addEventListener("input", function () { draw(this.value); });
      }

      function renderProofs() {
        var html = '<h2>Proof Index</h2><div class="filters"><input id="pfSearch" class="input" type="search" placeholder="Search proofs by item, ID, date…" /></div><div id="pfTable" class="table-wrap"></div>';
        document.getElementById("sec-proofs").innerHTML = html;
        function draw(q) {
          var needle = String(q || "").trim().toLowerCase();
          var rows = proofs.filter(function (p) { return !needle || (p.expenseId + " " + p.expenseDate + " " + p.item + " " + p.category).toLowerCase().indexOf(needle) !== -1; });
          if (!rows.length) { document.getElementById("pfTable").innerHTML = '<div class="empty">No attached proofs for this period.</div>'; return; }
          var t = "<table><thead><tr><th>ID</th><th>Date</th><th>Item</th><th>Status</th><th>Link</th></tr></thead><tbody>";
          for (var i = 0; i < rows.length; i++) {
            var p = rows[i];
            var badge = p.status === "linked"
              ? '<span class="pill pill-ok">Linked</span>'
              : (p.status === "storage_not_configured" || p.status === "storage_unavailable")
                ? '<span class="pill pill-warn">Storage N/A</span>'
                : '<span class="pill pill-err">Failed</span>';
            var link = p.url ? '<a class="proof-link" href="' + esc(p.url) + '" target="_blank" rel="noopener noreferrer">Open Proof</a>' : "—";
            t += "<tr><td>#" + esc(p.expenseId) + "</td><td>" + esc(p.expenseDate) + "</td><td>" + esc(p.item) + "</td><td>" + badge + "</td><td>" + link + "</td></tr>";
          }
          t += "</tbody></table>";
          document.getElementById("pfTable").innerHTML = t;
        }
        draw("");
        document.getElementById("pfSearch").addEventListener("input", function () { draw(this.value); });
      }

      document.getElementById("tabBar").addEventListener("click", function (e) {
        var btn = e.target.closest("[data-tab]");
        if (btn) renderTabs(btn.getAttribute("data-tab"));
      });
      document.getElementById("emCloseBtn").addEventListener("click", function () {
        document.getElementById("expModalBackdrop").classList.remove("open");
      });
      document.getElementById("expModalBackdrop").addEventListener("mousedown", function (e) {
        if (e.target === this) this.classList.remove("open");
      });
      document.addEventListener("keydown", function (e) {
        if (e.key === "Escape") document.getElementById("expModalBackdrop").classList.remove("open");
      });
      document.getElementById("printBtn").addEventListener("click", function () { window.print(); });

      function applyTheme(mode) {
        if (mode === "dark") document.documentElement.classList.add("dark");
        else document.documentElement.classList.remove("dark");
        document.getElementById("themeBtn").textContent = mode === "dark" ? "Light" : "Dark";
      }
      var saved = "light";
      try { saved = localStorage.getItem("audit-pack-theme") || "light"; } catch (e) {}
      applyTheme(saved);
      document.getElementById("themeBtn").addEventListener("click", function () {
        var next = document.documentElement.classList.contains("dark") ? "light" : "dark";
        applyTheme(next);
        try { localStorage.setItem("audit-pack-theme", next); } catch (e) {}
      });

      renderTabs("overview");
      renderOverview();
      renderCategories();
      renderSurvivors();
      renderLedger();
      renderDiet();
      renderStockOut();
      renderProofs();
    })();
  </script>
</body>
</html>
`;
}
