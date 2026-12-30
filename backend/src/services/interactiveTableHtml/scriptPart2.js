/**
 * @file backend/src/services/interactiveTableHtml/scriptPart2.js
 * @description Client-side script (part 2) for generic interactive table HTML reports.
 */

export function buildInteractiveTableScriptPart2(storageKeyJson) {
  return `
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
      try { saved = localStorage.getItem(${storageKeyJson}) || "light"; } catch (e) {}
      applyTheme(saved);
      document.getElementById("themeBtn").addEventListener("click", function () {
        var next = document.documentElement.classList.contains("dark") ? "light" : "dark";
        applyTheme(next);
        try { localStorage.setItem(${storageKeyJson}, next); } catch (e) {}
      });

      renderTabs();
    })();
`;
}
