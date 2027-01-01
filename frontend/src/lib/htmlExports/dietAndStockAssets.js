/**
 * @file frontend/src/lib/htmlExports/dietAndStockAssets.js
 * @description Stylesheet and client script for Diet & Stock interactive HTML export.
 */

export const DIET_AND_STOCK_STYLES = `
    :root {
      --bg: #f3f7fb; --card: #ffffff; --text: #102a43; --muted: #52677b;
      --line: #d4e0ec; --primary: #0f766e; --primary-soft: rgba(15, 118, 110, 0.11);
      --header-bg: #0e4f5c; --header-text: #ffffff; --band: #f0f6fc;
      --ok: #166534; --ok-bg: #dcfce7;
      --covered: #1d4ed8; --covered-bg: #dbeafe;
      --warn: #92400e; --warn-bg: #fef3c7;
      --bad: #b91c1c; --bad-bg: #fee2e2;
      --muted-bg: #e2e8f0;
    }
    html.dark {
      --bg: #0b1c26; --card: #122836; --text: #edf4f8; --muted: #9eb4c4;
      --line: #274457; --primary: #2dd4bf; --primary-soft: rgba(45, 212, 191, 0.14);
      --header-bg: #0d3a45; --header-text: #f0f9ff; --band: #163041;
      --ok: #86efac; --ok-bg: rgba(34, 197, 94, 0.2);
      --covered: #93c5fd; --covered-bg: rgba(59, 130, 246, 0.22);
      --warn: #fcd34d; --warn-bg: rgba(245, 158, 11, 0.22);
      --bad: #fda4af; --bad-bg: rgba(244, 63, 94, 0.22);
      --muted-bg: #233f52;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0; padding: 14px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Oxygen, Ubuntu, sans-serif;
      background: var(--bg); color: var(--text); line-height: 1.45;
    }
    .wrap { max-width: 1260px; margin: 0 auto; display: flex; flex-direction: column; gap: 12px; }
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
      height: 35px; padding: 0 12px; border-radius: 9px; border: 1px solid var(--line);
      background: var(--card); color: var(--text); font: inherit; font-size: 0.82rem; font-weight: 600; cursor: pointer;
    }
    .btn:hover, .btn.active { border-color: var(--primary); color: var(--primary); background: var(--primary-soft); }
    .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(128px, 1fr)); gap: 9px; }
    .kpi { background: var(--band); border: 1px solid var(--line); border-radius: 11px; padding: 9px 11px; }
    .kpi-label { font-size: 0.72rem; color: var(--muted); font-weight: 600; }
    .kpi-value { font-size: 1.18rem; font-weight: 800; margin-top: 2px; }
    .kpi-bad .kpi-value { color: var(--bad); }
    .kpi-warn .kpi-value { color: var(--warn); }
    .kpi-covered .kpi-value { color: var(--covered); }
    .kpi-ok .kpi-value { color: var(--ok); }
    .chart-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 10px; }
    .chart-body { display: flex; flex-wrap: wrap; align-items: center; gap: 18px; position: relative; }
    .legend { display: flex; flex-direction: column; gap: 6px; min-width: 190px; }
    .legend-item {
      display: flex; align-items: center; justify-content: space-between; gap: 12px;
      padding: 6px 9px; border-radius: 8px; border: 1px solid var(--line);
      background: var(--band); cursor: pointer; font-size: 0.82rem;
    }
    .legend-item:hover, .legend-item.active { border-color: var(--primary); }
    .dot { width: 10px; height: 10px; border-radius: 50%; display: inline-block; margin-right: 6px; }
    .tabs { display: flex; flex-wrap: wrap; gap: 8px; }
    .tab-btn {
      padding: 8px 14px; border-radius: 10px; border: 1px solid var(--line);
      background: var(--band); color: var(--text); font: inherit; font-size: 0.84rem; font-weight: 700; cursor: pointer;
    }
    .tab-btn.active { background: var(--header-bg); color: var(--header-text); border-color: var(--header-bg); }
    .controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 10px; }
    .input, .select {
      height: 36px; padding: 0 11px; border-radius: 9px; border: 1px solid var(--line);
      background: var(--card); color: var(--text); font: inherit; font-size: 0.84rem;
    }
    .input { flex: 1 1 220px; max-width: 340px; }
    .table-wrap { width: 100%; overflow-x: auto; border: 1px solid var(--line); border-radius: 10px; }
    table { width: 100%; border-collapse: collapse; font-size: 0.84rem; }
    thead th {
      background: var(--header-bg); color: var(--header-text); text-align: left;
      padding: 9px 10px; font-weight: 700; white-space: nowrap; user-select: none;
    }
    thead th.sortable { cursor: pointer; }
    thead th.sortable:hover { filter: brightness(1.08); }
    tbody td { padding: 8px 10px; border-top: 1px solid var(--line); vertical-align: top; }
    tbody tr:nth-child(even) td { background: var(--band); }
    .badge {
      display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 0.74rem; font-weight: 700; white-space: nowrap;
    }
    .b-in_stock, .b-ok { background: var(--ok-bg); color: var(--ok); }
    .b-covered { background: var(--covered-bg); color: var(--covered); }
    .b-mismatch, .b-low_stock, .b-warn { background: var(--warn-bg); color: var(--warn); }
    .b-shortfall, .b-out_of_stock { background: var(--bad-bg); color: var(--bad); }
    .b-no_plan, .b-muted { background: var(--muted-bg); color: var(--text); }
    .chip {
      display: inline-block; margin: 2px 4px 2px 0; padding: 3px 8px;
      border-radius: 8px; background: var(--primary-soft); color: var(--text);
      font-size: 0.78rem; font-weight: 600;
    }
    .outside-food-badge {
      display: inline-block; margin-left: 5px; padding: 1px 6px;
      border-radius: 999px; font-size: 0.66rem; font-weight: 700;
      background: rgba(245, 158, 11, 0.18); color: #b45309;
      border: 1px solid rgba(217, 119, 6, 0.35); vertical-align: middle;
    }
    [data-theme="dark"] .outside-food-badge {
      background: rgba(245, 158, 11, 0.24); color: #fcd34d;
      border-color: rgba(251, 191, 36, 0.45);
    }
    .muted { color: var(--muted); }
    .tooltip {
      position: fixed; pointer-events: none; z-index: 999; display: none;
      background: var(--header-bg); color: var(--header-text); padding: 6px 10px;
      border-radius: 8px; font-size: 0.78rem; font-weight: 600; box-shadow: 0 8px 20px rgba(0, 0, 0, 0.25);
    }
    @media print {
      body { background: #ffffff; color: #111827; padding: 0; }
      .toolbar, .controls, .tabs, #chartModeBtns { display: none !important; }
      .card { box-shadow: none; break-inside: avoid; }
      .panel { display: block !important; margin-bottom: 14px; }
    }
`;

export const DIET_AND_STOCK_SCRIPT = `
    const MEALS = ["Breakfast", "Lunch", "Evening Snacks", "Dinner"];
    const STATUS_COLORS = {
      shortfall: "#dc2626",
      mismatch: "#d97706",
      covered: "#2563eb",
      in_stock: "#16a34a",
      no_plan: "#64748b"
    };
    const STATUS_LABELS = {
      shortfall: "Shortfall",
      mismatch: "Unit Mismatch",
      covered: "Covered w/ Purchase",
      in_stock: "Enough in Stock",
      no_plan: "No Plan"
    };

    let activeTab = "stock";
    let chartMode = "donut";
    let stockSort = { key: "status", dir: "asc" };
    let mktSort = { key: "itemName", dir: "asc" };

    function esc(v) {
      return String(v == null ? "" : v)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
    }

    function showTip(evt, text) {
      const tip = document.getElementById("tooltip");
      tip.textContent = text;
      tip.style.display = "block";
      tip.style.left = (evt.clientX + 12) + "px";
      tip.style.top = (evt.clientY + 12) + "px";
    }
    function hideTip() {
      document.getElementById("tooltip").style.display = "none";
    }

    document.getElementById("metaLine").textContent =
      DATA.meta.rangeLabel + " · " + DATA.meta.locationName + " · Generated " + DATA.meta.generatedAt + " IST";

    document.getElementById("themeBtn").addEventListener("click", function () {
      const isDark = document.documentElement.classList.toggle("dark");
      this.textContent = isDark ? "Light Mode" : "Dark Mode";
    });
    document.getElementById("printBtn").addEventListener("click", function () { window.print(); });

    function renderKpis() {
      const s = DATA.summary;
      const cards = [
        { label: "Diet Recipes", value: s.dietRecipes, cls: "" },
        { label: "Marketing Items", value: s.marketingItems, cls: "" },
        { label: "Stock Items", value: s.stockTotal, cls: "" },
        { label: "Shortfall", value: s.shortfall, cls: "kpi-bad" },
        { label: "Unit Mismatch", value: s.mismatch, cls: "kpi-warn" },
        { label: "Covered w/ Purchase", value: s.covered, cls: "kpi-covered" },
        { label: "Enough in Stock", value: s.inStock, cls: "kpi-ok" }
      ];
      document.getElementById("kpiGrid").innerHTML = cards.map(function (c) {
        return '<div class="kpi ' + c.cls + '"><div class="kpi-label">' + esc(c.label) +
          '</div><div class="kpi-value">' + esc(c.value) + '</div></div>';
      }).join("");
    }

    function getStatusSeries() {
      const counts = { shortfall: 0, mismatch: 0, covered: 0, in_stock: 0, no_plan: 0 };
      DATA.stockRows.forEach(function (r) {
        if (Object.prototype.hasOwnProperty.call(counts, r.status)) counts[r.status] += 1;
        else counts.in_stock += 1;
      });
      return ["shortfall", "mismatch", "covered", "in_stock", "no_plan"]
        .map(function (k) {
          return { key: k, label: STATUS_LABELS[k], count: counts[k], color: STATUS_COLORS[k] };
        })
        .filter(function (x) { return x.count > 0; });
    }

    function setTab(tabName) {
      activeTab = tabName;
      document.querySelectorAll(".tab-btn").forEach(function (btn) {
        btn.classList.toggle("active", btn.getAttribute("data-tab") === tabName);
      });
      ["stock", "diet", "marketing"].forEach(function (t) {
        document.getElementById("panel-" + t).style.display = t === tabName ? "" : "none";
      });
    }

    function toggleStatusFilter(statusKey) {
      const sel = document.getElementById("stockStatusFilter");
      sel.value = sel.value === statusKey ? "" : statusKey;
      setTab("stock");
      renderChart();
      renderStockTable();
    }

    function renderChart() {
      const series = getStatusSeries();
      const total = series.reduce(function (s, x) { return s + x.count; }, 0);
      const wrap = document.getElementById("chartSvgWrap");
      const legend = document.getElementById("chartLegend");
      const currentFilter = document.getElementById("stockStatusFilter").value;

      if (total === 0) {
        wrap.innerHTML = '<p class="muted" style="font-size:0.86rem;">No stock comparison data available.</p>';
        legend.innerHTML = "";
        return;
      }

      if (chartMode === "donut") {
        const size = 190;
        const cx = size / 2;
        const cy = size / 2;
        const r = 68;
        const sw = 28;
        const circ = 2 * Math.PI * r;
        let offset = 0;
        let paths = "";
        series.forEach(function (item) {
          const frac = item.count / total;
          const dash = frac * circ;
          const dim = currentFilter && currentFilter !== item.key ? ' opacity="0.35"' : "";
          paths += '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="' +
            item.color + '" stroke-width="' + sw + '" stroke-dasharray="' + dash.toFixed(2) + ' ' +
            circ.toFixed(2) + '" stroke-dashoffset="' + (-offset).toFixed(2) + '" transform="rotate(-90 ' +
            cx + ' ' + cy + ')" style="cursor:pointer;" data-status="' + item.key + '" data-label="' +
            esc(item.label + ": " + item.count + " (" + Math.round(frac * 100) + "%)") + '"' + dim + ' />';
          offset += dash;
        });
        wrap.innerHTML = '<svg width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '">' +
          paths +
          '<text x="' + cx + '" y="' + (cy - 4) + '" text-anchor="middle" fill="currentColor" font-size="22" font-weight="800">' + total + '</text>' +
          '<text x="' + cx + '" y="' + (cy + 14) + '" text-anchor="middle" fill="currentColor" opacity="0.68" font-size="11">items</text>' +
          '</svg>';
      } else {
        const maxVal = Math.max.apply(null, series.map(function (x) { return x.count; }));
        const w = 360;
        const rowH = 30;
        const h = series.length * rowH + 14;
        let bars = "";
        series.forEach(function (item, idx) {
          const y = idx * rowH + 6;
          const bw = Math.max(8, Math.round((item.count / Math.max(1, maxVal)) * 200));
          const dim = currentFilter && currentFilter !== item.key ? ' opacity="0.35"' : "";
          bars += '<text x="4" y="' + (y + 15) + '" fill="currentColor" font-size="11.5" font-weight="600">' + esc(item.label) + '</text>' +
            '<rect x="132" y="' + y + '" width="' + bw + '" height="20" rx="5" fill="' + item.color +
            '" style="cursor:pointer;" data-status="' + item.key + '" data-label="' +
            esc(item.label + ": " + item.count) + '"' + dim + ' />' +
            '<text x="' + (138 + bw) + '" y="' + (y + 15) + '" fill="currentColor" font-size="11.5" font-weight="700">' + item.count + '</text>';
        });
        wrap.innerHTML = '<svg width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" style="max-width:100%;height:auto;">' + bars + '</svg>';
      }

      wrap.querySelectorAll("[data-status]").forEach(function (el) {
        el.addEventListener("mousemove", function (e) { showTip(e, el.getAttribute("data-label")); });
        el.addEventListener("mouseleave", hideTip);
        el.addEventListener("click", function () { toggleStatusFilter(el.getAttribute("data-status")); });
      });

      legend.innerHTML = series.map(function (item) {
        const pct = Math.round((item.count / total) * 100);
        const cls = currentFilter === item.key ? "legend-item active" : "legend-item";
        return '<div class="' + cls + '" data-legend="' + item.key + '">' +
          '<span><span class="dot" style="background:' + item.color + ';"></span>' + esc(item.label) + '</span>' +
          '<strong>' + item.count + ' (' + pct + '%)</strong></div>';
      }).join("");
      legend.querySelectorAll("[data-legend]").forEach(function (el) {
        el.addEventListener("click", function () { toggleStatusFilter(el.getAttribute("data-legend")); });
      });
    }

    function renderStockTable() {
      const q = document.getElementById("stockSearch").value.trim().toLowerCase();
      const statusFilter = document.getElementById("stockStatusFilter").value;
      const rank = { shortfall: 0, mismatch: 1, covered: 2, in_stock: 3, no_plan: 4 };
      const rows = DATA.stockRows.filter(function (r) {
        if (statusFilter && r.status !== statusFilter) return false;
        if (q && r.itemName.toLowerCase().indexOf(q) === -1 && r.statusLabel.toLowerCase().indexOf(q) === -1) return false;
        return true;
      });
      rows.sort(function (a, b) {
        const dir = stockSort.dir === "desc" ? -1 : 1;
        if (stockSort.key === "status") {
          const d = (rank[a.status] == null ? 9 : rank[a.status]) - (rank[b.status] == null ? 9 : rank[b.status]);
          return d !== 0 ? d * dir : a.itemName.localeCompare(b.itemName);
        }
        const av = a[stockSort.key];
        const bv = b[stockSort.key];
        if (typeof av === "number" && typeof bv === "number") return (av - bv) * dir;
        return String(av || "").localeCompare(String(bv || "")) * dir;
      });
      document.getElementById("stockCount").textContent = rows.length + " of " + DATA.stockRows.length + " items";
      if (!rows.length) {
        document.getElementById("stockTbody").innerHTML = '<tr><td colspan="6" class="muted">No matching items.</td></tr>';
        return;
      }
      document.getElementById("stockTbody").innerHTML = rows.map(function (r) {
        return '<tr>' +
          '<td><strong>' + esc(r.itemName) + '</strong></td>' +
          '<td>' + esc(r.plannedText) + '</td>' +
          '<td>' + esc(r.stockText) + '</td>' +
          '<td>' + esc(r.toPurchaseText) + '</td>' +
          '<td>' + esc(r.gapText) + '</td>' +
          '<td><span class="badge b-' + esc(r.status) + '">' + esc(r.statusLabel) + '</span></td>' +
          '</tr>';
      }).join("");
    }

    function renderDietTable() {
      const q = document.getElementById("dietSearch").value.trim().toLowerCase();
      const filteredDays = DATA.days.filter(function (d) {
        if (!q) return true;
        if (d.label.toLowerCase().indexOf(q) !== -1 || d.date.indexOf(q) !== -1) return true;
        return MEALS.some(function (m) {
          return (d.meals[m] || []).some(function (e) { return e.name.toLowerCase().indexOf(q) !== -1; });
        });
      });
      document.getElementById("dietCount").textContent = filteredDays.length + " of " + DATA.days.length + " days";
      if (!filteredDays.length) {
        document.getElementById("dietTbody").innerHTML = '<tr><td colspan="5" class="muted">No matching diet days.</td></tr>';
        return;
      }
      document.getElementById("dietTbody").innerHTML = filteredDays.map(function (d) {
        const mealCells = MEALS.map(function (m) {
          const list = d.meals[m] || [];
          if (!list.length) return '<td class="muted">—</td>';
          return '<td>' + list.map(function (e) { return '<span class="chip">' + esc(e.name) + (e.isOutsideFood ? '<span class="outside-food-badge">Outside Food</span>' : '') + '</span>'; }).join("") + '</td>';
        }).join("");
        return '<tr><td><strong>' + esc(d.label) + '</strong></td>' + mealCells + '</tr>';
      }).join("");
    }

    function renderMarketingTable() {
      const q = document.getElementById("mktSearch").value.trim().toLowerCase();
      const sf = document.getElementById("mktStatusFilter").value;
      const statusTextMap = { in_stock: "In Stock", low_stock: "Low Stock", out_of_stock: "Out of Stock" };
      const rows = DATA.marketingItems.filter(function (r) {
        if (sf && r.stockStatus !== sf) return false;
        if (q && r.itemName.toLowerCase().indexOf(q) === -1 && r.typeLabel.toLowerCase().indexOf(q) === -1) return false;
        return true;
      });
      rows.sort(function (a, b) {
        const dir = mktSort.dir === "desc" ? -1 : 1;
        const av = a[mktSort.key];
        const bv = b[mktSort.key];
        if (typeof av === "number" && typeof bv === "number") return (av - bv) * dir;
        return String(av || "").localeCompare(String(bv || "")) * dir;
      });
      document.getElementById("mktCount").textContent = rows.length + " of " + DATA.marketingItems.length + " items";
      if (!rows.length) {
        document.getElementById("mktTbody").innerHTML = '<tr><td colspan="4" class="muted">No matching marketing items.</td></tr>';
        return;
      }
      document.getElementById("mktTbody").innerHTML = rows.map(function (r) {
        const sl = statusTextMap[r.stockStatus] || r.stockStatus;
        return '<tr>' +
          '<td><strong>' + esc(r.itemName) + '</strong></td>' +
          '<td><span class="badge b-muted">' + esc(r.typeLabel) + '</span></td>' +
          '<td>' + esc(r.stockText) + '</td>' +
          '<td><span class="badge b-' + esc(r.stockStatus) + '">' + esc(sl) + '</span></td>' +
          '</tr>';
      }).join("");
    }

    document.querySelectorAll(".tab-btn").forEach(function (btn) {
      btn.addEventListener("click", function () { setTab(btn.getAttribute("data-tab")); });
    });
    document.getElementById("modeDonutBtn").addEventListener("click", function () {
      chartMode = "donut";
      this.classList.add("active");
      document.getElementById("modeBarBtn").classList.remove("active");
      renderChart();
    });
    document.getElementById("modeBarBtn").addEventListener("click", function () {
      chartMode = "bar";
      this.classList.add("active");
      document.getElementById("modeDonutBtn").classList.remove("active");
      renderChart();
    });
    document.getElementById("stockSearch").addEventListener("input", renderStockTable);
    document.getElementById("stockStatusFilter").addEventListener("change", function () {
      renderChart();
      renderStockTable();
    });
    document.getElementById("dietSearch").addEventListener("input", renderDietTable);
    document.getElementById("mktSearch").addEventListener("input", renderMarketingTable);
    document.getElementById("mktStatusFilter").addEventListener("change", renderMarketingTable);

    document.querySelectorAll("[data-stock-sort]").forEach(function (th) {
      th.addEventListener("click", function () {
        const key = th.getAttribute("data-stock-sort");
        stockSort = { key: key, dir: stockSort.key === key && stockSort.dir === "asc" ? "desc" : "asc" };
        renderStockTable();
      });
    });
    document.querySelectorAll("[data-mkt-sort]").forEach(function (th) {
      th.addEventListener("click", function () {
        const key = th.getAttribute("data-mkt-sort");
        mktSort = { key: key, dir: mktSort.key === key && mktSort.dir === "asc" ? "desc" : "asc" };
        renderMarketingTable();
      });
    });

    renderKpis();
    renderChart();
    renderStockTable();
    renderDietTable();
    renderMarketingTable();
`;
