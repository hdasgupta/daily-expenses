/**
 * @file backend/src/services/auditPackHtml/script.js
 * @description Client-side script for Monthly Audit Pack interactive HTML export.
 */

export const AUDIT_PACK_SCRIPT = `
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

      var PALETTE = ["#0f766e", "#2563eb", "#d97706", "#e11d48", "#7c3aed", "#059669", "#0284c7", "#ea580c", "#db2777", "#4f46e5"];
      var tipEl = document.getElementById("chartTip");
      function showTip(ev, title, detail) {
        if (!tipEl) return;
        tipEl.innerHTML = "<strong>" + esc(title) + "</strong><span>" + esc(detail) + "</span>";
        tipEl.style.display = "block";
        var x = (ev.clientX || (ev.touches && ev.touches[0] ? ev.touches[0].clientX : 100)) + 14;
        var y = (ev.clientY || (ev.touches && ev.touches[0] ? ev.touches[0].clientY : 100)) - 12;
        var w = tipEl.offsetWidth || 160, h = tipEl.offsetHeight || 48;
        if (x + w > window.innerWidth - 10) x = Math.max(10, x - w - 26);
        if (y + h > window.innerHeight - 10) y = Math.max(10, window.innerHeight - h - 10);
        if (y < 10) y = 10;
        tipEl.style.left = x + "px"; tipEl.style.top = y + "px";
      }
      function hideTip() { if (tipEl) tipEl.style.display = "none"; }
      function polarToXY(cx, cy, r, deg) {
        var rad = (deg - 90) * Math.PI / 180;
        return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
      }
      function arcPath(cx, cy, ro, ri, startDeg, endDeg) {
        if (endDeg - startDeg >= 359.9) endDeg = startDeg + 359.9;
        var p1 = polarToXY(cx, cy, ro, startDeg), p2 = polarToXY(cx, cy, ro, endDeg);
        var p3 = polarToXY(cx, cy, ri, endDeg), p4 = polarToXY(cx, cy, ri, startDeg);
        var lg = (endDeg - startDeg) > 180 ? 1 : 0;
        return "M" + p1[0].toFixed(2) + " " + p1[1].toFixed(2) + " A" + ro + " " + ro + " 0 " + lg + " 1 " + p2[0].toFixed(2) + " " + p2[1].toFixed(2) +
          " L" + p3[0].toFixed(2) + " " + p3[1].toFixed(2) + " A" + ri + " " + ri + " 0 " + lg + " 0 " + p4[0].toFixed(2) + " " + p4[1].toFixed(2) + " Z";
      }
      function jumpToLedger(opts) {
        renderTabs("ledger");
        var q = document.getElementById("ledSearch");
        var c = document.getElementById("ledCat");
        if (q) q.value = opts.search || "";
        if (c) c.value = opts.category || "";
        if (q) q.dispatchEvent(new Event("input"));
      }
      function renderDonut(items, totalVal, centerLbl, kind) {
        var cx = 90, cy = 90, ro = 76, ri = 42;
        var svg = '<div class="chart-donut-wrap"><svg width="180" height="180" viewBox="0 0 180 180" role="img" aria-label="Interactive Donut Chart">';
        var angle = 0;
        var pos = items.filter(function (x) { return x.value > 0; });
        if (!pos.length || totalVal <= 0) {
          svg += '<circle cx="' + cx + '" cy="' + cy + '" r="' + ((ro + ri) / 2) + '" fill="none" stroke="var(--line)" stroke-width="' + (ro - ri) + '"></circle>';
        } else {
          for (var i = 0; i < pos.length; i++) {
            var it = pos[i], sweep = (it.value / totalVal) * 360, share = ((it.value / totalVal) * 100).toFixed(1);
            svg += '<path class="chart-hit" d="' + arcPath(cx, cy, ro, ri, angle, angle + sweep) + '" fill="' + PALETTE[i % PALETTE.length] + '" stroke="var(--card)" stroke-width="1.5" data-kind="' + kind + '" data-lbl="' + esc(it.label) + '" data-detail="' + esc(inr(it.value) + " · " + share + "%" + (it.sub ? " · " + it.sub : "")) + '"></path>';
            angle += sweep;
          }
        }
        svg += '<text x="' + cx + '" y="' + (cy - 4) + '" text-anchor="middle" font-size="10" fill="var(--muted)">' + esc(centerLbl) + '</text>';
        svg += '<text x="' + cx + '" y="' + (cy + 13) + '" text-anchor="middle" font-size="14" font-weight="700" fill="var(--text)">' + items.length + '</text></svg><div class="chart-legend">';
        for (var j = 0; j < items.length; j++) {
          var lj = items[j], ls = totalVal > 0 ? ((lj.value / totalVal) * 100).toFixed(1) : "0.0";
          svg += '<div class="legend-item chart-hit" data-kind="' + kind + '" data-lbl="' + esc(lj.label) + '" data-detail="' + esc(inr(lj.value) + " · " + ls + "%" + (lj.sub ? " · " + lj.sub : "")) + '">';
          svg += '<span class="legend-left"><span class="legend-dot" style="background:' + PALETTE[j % PALETTE.length] + ';"></span><span class="legend-lbl">' + esc(lj.label) + '</span></span><strong>' + ls + '%</strong></div>';
        }
        return svg + "</div></div>";
      }
      function renderHBar(items, totalVal, kind) {
        var maxV = 0;
        for (var m = 0; m < items.length; m++) if (items[m].value > maxV) maxV = items[m].value;
        var rowH = 26, lblW = 138, barW = 220, valW = 86, W = lblW + barW + valW, H = 12 + items.length * rowH;
        var svg = '<svg class="chart-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Interactive Bar Chart">';
        for (var i = 0; i < items.length; i++) {
          var it = items[i], pct = maxV > 0 ? Math.max(0, Math.min(100, (it.value / maxV) * 100)) : 0;
          var share = totalVal > 0 ? ((it.value / totalVal) * 100).toFixed(1) : "0.0";
          var y = 6 + i * rowH, bw = (pct / 100) * barW;
          var sl = it.label.length > 20 ? it.label.slice(0, 18) + "…" : it.label;
          svg += '<g class="chart-hit" data-kind="' + kind + '" data-lbl="' + esc(it.label) + '" data-detail="' + esc(inr(it.value) + " · " + share + "%" + (it.sub ? " · " + it.sub : "")) + '">';
          svg += '<text x="' + (lblW - 8) + '" y="' + (y + 15) + '" text-anchor="end" font-size="11" fill="var(--text)">' + esc(sl) + '</text>';
          svg += '<rect x="' + lblW + '" y="' + (y + 5) + '" width="' + barW + '" height="14" rx="7" fill="var(--line)" opacity="0.55"></rect>';
          if (bw > 0) svg += '<rect x="' + lblW + '" y="' + (y + 5) + '" width="' + Math.max(4, bw).toFixed(1) + '" height="14" rx="7" fill="' + PALETTE[i % PALETTE.length] + '"></rect>';
          svg += '<text x="' + (lblW + barW + 8) + '" y="' + (y + 15) + '" font-size="10.5" font-weight="600" fill="var(--text)">' + esc(share) + '%</text>';
          svg += '<rect x="0" y="' + y + '" width="' + W + '" height="' + rowH + '" fill="transparent"></rect></g>';
        }
        return svg + "</svg>";
      }
      function renderDailyChart(daily, mode) {
        if (!daily.length) return '<p class="meta">No dated expenses recorded.</p>';
        var W = 720, H = 195, padL = 52, padR = 16, padT = 14, padB = 34, pw = W - padL - padR, ph = H - padT - padB;
        var maxV = 0;
        for (var m = 0; m < daily.length; m++) if (daily[m].total > maxV) maxV = daily[m].total;
        if (maxV <= 0) maxV = 1;
        var svg = '<svg class="chart-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Daily Spend Trend">';
        for (var g = 0; g <= 3; g++) {
          var gy = padT + (ph * g) / 3, gv = maxV * (1 - g / 3);
          svg += '<line x1="' + padL + '" y1="' + gy.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + gy.toFixed(1) + '" stroke="var(--line)" stroke-dasharray="3 3"></line>';
          svg += '<text x="' + (padL - 7) + '" y="' + (gy + 3.5).toFixed(1) + '" text-anchor="end" font-size="9.5" fill="var(--muted)">' + esc(gv >= 1000 ? "₹" + (gv / 1000).toFixed(1) + "k" : "₹" + gv.toFixed(0)) + '</text>';
        }
        var stepLbl = daily.length > 10 ? Math.ceil(daily.length / 8) : 1;
        if (mode === "line") {
          var pts = daily.map(function (d, i) {
            var x = daily.length === 1 ? padL + pw / 2 : padL + (pw * i) / (daily.length - 1);
            var y = padT + ph - (d.total / maxV) * ph;
            return [x, y];
          });
          if (pts.length > 1) {
            var dl = pts.map(function (p, idx) { return (idx === 0 ? "M" : "L") + p[0].toFixed(1) + " " + p[1].toFixed(1); }).join(" ");
            svg += '<path d="' + dl + " L" + pts[pts.length - 1][0].toFixed(1) + " " + (padT + ph) + " L" + pts[0][0].toFixed(1) + " " + (padT + ph) + ' Z" fill="var(--primary)" opacity="0.14"></path>';
            svg += '<path d="' + dl + '" fill="none" stroke="var(--primary)" stroke-width="2.3" stroke-linejoin="round"></path>';
          }
          for (var i = 0; i < daily.length; i++) {
            var d = daily[i], px = pts[i][0], py = pts[i][1];
            svg += '<circle class="chart-hit" cx="' + px.toFixed(1) + '" cy="' + py.toFixed(1) + '" r="4.8" fill="var(--primary)" stroke="var(--card)" stroke-width="1.5" data-kind="date" data-lbl="' + esc(d.date) + '" data-detail="' + esc(inr(d.total) + " · " + d.count + " expense(s)") + '"></circle>';
            if (i % stepLbl === 0 || i === daily.length - 1) svg += '<text x="' + px.toFixed(1) + '" y="' + (padT + ph + 16) + '" text-anchor="middle" font-size="9.5" fill="var(--muted)">' + esc(d.date.slice(5)) + '</text>';
          }
        } else {
          var slot = pw / daily.length, bw = Math.max(4, Math.min(26, slot * 0.68));
          for (var j = 0; j < daily.length; j++) {
            var dj = daily[j], bx = padL + slot * j + (slot - bw) / 2, bh = (dj.total / maxV) * ph, by = padT + ph - bh;
            svg += '<rect class="chart-hit" x="' + bx.toFixed(1) + '" y="' + by.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(2, bh).toFixed(1) + '" rx="4" fill="var(--primary)" data-kind="date" data-lbl="' + esc(dj.date) + '" data-detail="' + esc(inr(dj.total) + " · " + dj.count + " expense(s)") + '"></rect>';
            if (j % stepLbl === 0 || j === daily.length - 1) svg += '<text x="' + (bx + bw / 2).toFixed(1) + '" y="' + (padT + ph + 16) + '" text-anchor="middle" font-size="9.5" fill="var(--muted)">' + esc(dj.date.slice(5)) + '</text>';
          }
        }
        return svg + "</svg>";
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
        html += '</div>';

        var dailyMap = {};
        for (var e = 0; e < expenses.length; e++) {
          var dt = String(expenses[e].expenseDate || "").slice(0, 10);
          if (!dt) continue;
          if (!dailyMap[dt]) dailyMap[dt] = { date: dt, total: 0, count: 0 };
          dailyMap[dt].total += Number(expenses[e].totalCost || 0);
          dailyMap[dt].count += 1;
        }
        var daily = Object.keys(dailyMap).sort().map(function (k) { return dailyMap[k]; });

        html += '<div class="chart-box" data-box="daily"><div class="chart-head"><h2>Daily Spend Trend</h2>';
        html += '<div class="chart-toggle"><button type="button" data-mode="bar" class="active">Bar</button><button type="button" data-mode="line">Line</button></div></div>';
        html += '<div class="chart-svg-wrap" id="chDaily"></div><div class="chart-note">Hover/tap for exact spend · Click a date to filter Expense Ledger</div></div>';

        html += '<div class="two-col">';
        html += '<div class="chart-box" data-box="cat"><div class="chart-head"><h2>Top Categories</h2>';
        html += '<div class="chart-toggle"><button type="button" data-mode="donut" class="active">Donut</button><button type="button" data-mode="bar">Bar</button></div></div>';
        html += '<div class="chart-svg-wrap" id="chCat"></div><div class="chart-note">Click any category to filter Expense Ledger</div></div>';

        html += '<div class="chart-box" data-box="surv"><div class="chart-head"><h2>Top Survivors</h2>';
        html += '<div class="chart-toggle"><button type="button" data-mode="bar" class="active">Bar</button><button type="button" data-mode="donut">Donut</button></div></div>';
        html += '<div class="chart-svg-wrap" id="chSurv"></div><div class="chart-note">Click any survivor to search Expense Ledger</div></div></div>';

        var ov = document.getElementById("sec-overview");
        ov.innerHTML = html;

        var catItems = categories.slice(0, 8).map(function (c) { return { label: c.category, value: Number(c.total || 0), sub: c.count + " item(s)" }; });
        var survItems = survivors.slice(0, 8).map(function (sv) { return { label: sv.survivorName, value: Number(sv.totalAmount || 0), sub: sv.expenseCount + " expense(s)" }; });
        var survSum = survItems.reduce(function (a, b) { return a + b.value; }, 0);

        document.getElementById("chDaily").innerHTML = renderDailyChart(daily, "bar");
        document.getElementById("chCat").innerHTML = catItems.length ? renderDonut(catItems, totalSpend, "Categories", "cat") : '<p class="meta">No category spend recorded.</p>';
        document.getElementById("chSurv").innerHTML = survItems.length ? renderHBar(survItems, survSum, "surv") : '<p class="meta">No survivor allocations recorded.</p>';

        ov.addEventListener("click", function (ev) {
          var modeBtn = ev.target.closest("[data-mode]");
          if (modeBtn) {
            var box = modeBtn.closest("[data-box]");
            var m = modeBtn.getAttribute("data-mode");
            var all = box.querySelectorAll("[data-mode]");
            for (var z = 0; z < all.length; z++) all[z].classList.remove("active");
            modeBtn.classList.add("active");
            var bName = box.getAttribute("data-box");
            if (bName === "daily") document.getElementById("chDaily").innerHTML = renderDailyChart(daily, m);
            if (bName === "cat" && catItems.length) document.getElementById("chCat").innerHTML = m === "donut" ? renderDonut(catItems, totalSpend, "Categories", "cat") : renderHBar(catItems, totalSpend, "cat");
            if (bName === "surv" && survItems.length) document.getElementById("chSurv").innerHTML = m === "donut" ? renderDonut(survItems, survSum, "Survivors", "surv") : renderHBar(survItems, survSum, "surv");
            hideTip();
            return;
          }
          var hit = ev.target.closest(".chart-hit");
          if (!hit) return;
          var kind = hit.getAttribute("data-kind");
          var lbl = hit.getAttribute("data-lbl");
          hideTip();
          if (kind === "cat") jumpToLedger({ category: lbl });
          else if (kind === "date") jumpToLedger({ search: lbl });
          else if (kind === "surv") jumpToLedger({ search: lbl });
        });
        ov.addEventListener("mousemove", function (ev) {
          var hit = ev.target.closest(".chart-hit");
          if (hit) showTip(ev, hit.getAttribute("data-lbl"), hit.getAttribute("data-detail"));
          else hideTip();
        });
        ov.addEventListener("mouseleave", hideTip);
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
`;
