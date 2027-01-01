/**
 * @file backend/src/services/dietChartRecipeHtml/script.js
 * @description Client-side script for Diet Chart Recipe interactive HTML export.
 */

export const DIET_CHART_RECIPE_SCRIPT = `
    (function () {
      var data = JSON.parse(document.getElementById("recipe-data").textContent || "{}");
      var columns = data.columns || [];
      var dateBlocks = data.dateBlocks || [];
      var recipesById = data.recipesById || {};
      var currentRecipe = null;

      function esc(v) {
        return String(v == null ? "" : v)
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")
          .replace(/"/g, "&quot;")
          .replace(/'/g, "&#39;");
      }

      function fmtDateShort(iso) {
        var clean = String(iso || "").slice(0, 10);
        var parts = clean.split("-");
        if (parts.length !== 3) return clean;
        var dt = new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])));
        if (isNaN(dt.getTime())) return clean;
        return new Intl.DateTimeFormat("en-IN", {
          timeZone: "UTC",
          day: "2-digit",
          month: "short",
          year: "numeric",
        }).format(dt);
      }

      function matchesQuery(rec, q) {
        if (!q) return true;
        if (rec.name.toLowerCase().indexOf(q) !== -1) return true;
        if ((rec.category || "").toLowerCase().indexOf(q) !== -1) return true;
        if ((rec.region || "").toLowerCase().indexOf(q) !== -1) return true;
        for (var i = 0; i < (rec.ingredients || []).length; i++) {
          var ing = rec.ingredients[i];
          var ingName = typeof ing === "string" ? ing : (ing && ing.name) || "";
          if (ingName.toLowerCase().indexOf(q) !== -1) return true;
        }
        return false;
      }

      var PALETTE = ["#0f766e", "#2563eb", "#d97706", "#e11d48", "#7c3aed"];
      var SO_COLORS = ["#16a34a", "#d97706", "#94a3b8"];
      var chartModes = { meal: "donut", so: "bar" };
      var lastMealStats = [];
      var lastSoStats = [];
      var tipEl = document.getElementById("chartTip");
      function showTip(ev, title, detail) {
        if (!tipEl) return;
        tipEl.innerHTML = "<strong>" + esc(title) + "</strong><span>" + esc(detail) + "</span>";
        tipEl.style.display = "block";
        var x = (ev.clientX || (ev.touches && ev.touches[0] ? ev.touches[0].clientX : 100)) + 14;
        var y = (ev.clientY || (ev.touches && ev.touches[0] ? ev.touches[0].clientY : 100)) - 10;
        var w = tipEl.offsetWidth || 140, h = tipEl.offsetHeight || 42;
        if (x + w > window.innerWidth - 10) x = Math.max(10, x - w - 26);
        if (y + h > window.innerHeight - 10) y = Math.max(10, window.innerHeight - h - 10);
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
      function drawMiniChart(elId, items, colors, mode, centerLbl) {
        var el = document.getElementById(elId);
        if (!el) return;
        var total = items.reduce(function (a, b) { return a + b.value; }, 0);
        if (mode === "donut") {
          var cx = 66, cy = 66, ro = 56, ri = 32, angle = 0;
          var svg = '<div class="chart-donut-wrap"><svg width="132" height="132" viewBox="0 0 132 132" role="img" aria-label="' + esc(centerLbl) + '">';
          var pos = items.filter(function (x) { return x.value > 0; });
          if (!pos.length || total <= 0) {
            svg += '<circle cx="' + cx + '" cy="' + cy + '" r="44" fill="none" stroke="var(--line)" stroke-width="24"></circle>';
          } else {
            for (var i = 0; i < pos.length; i++) {
              var it = pos[i], sweep = (it.value / total) * 360, sh = ((it.value / total) * 100).toFixed(1);
              var cIdx = items.indexOf(it);
              svg += '<path class="chart-hit" d="' + arcPath(cx, cy, ro, ri, angle, angle + sweep) + '" fill="' + colors[cIdx % colors.length] + '" stroke="var(--card)" stroke-width="1.5" data-lbl="' + esc(it.label) + '" data-detail="' + esc(it.value + " recipe(s) · " + sh + "%") + '"></path>';
              angle += sweep;
            }
          }
          svg += '<text x="' + cx + '" y="' + (cy - 3) + '" text-anchor="middle" font-size="9" fill="var(--muted)">' + esc(centerLbl) + '</text>';
          svg += '<text x="' + cx + '" y="' + (cy + 12) + '" text-anchor="middle" font-size="14" font-weight="700" fill="var(--text)">' + total + '</text></svg><div class="chart-legend">';
          for (var j = 0; j < items.length; j++) {
            var lj = items[j], ls = total > 0 ? ((lj.value / total) * 100).toFixed(1) : "0.0";
            svg += '<div class="legend-item chart-hit" data-lbl="' + esc(lj.label) + '" data-detail="' + esc(lj.value + " recipe(s) · " + ls + "%") + '">';
            svg += '<span class="legend-left"><span class="legend-dot" style="background:' + colors[j % colors.length] + ';"></span><span>' + esc(lj.label) + '</span></span>';
            svg += '<strong>' + lj.value + ' (' + ls + '%)</strong></div>';
          }
          el.innerHTML = svg + "</div></div>";
        } else {
          var maxV = 0;
          for (var m = 0; m < items.length; m++) if (items[m].value > maxV) maxV = items[m].value;
          var rowH = 26, lblW = 112, barW = 165, valW = 86, W = lblW + barW + valW, H = 8 + items.length * rowH;
          var bsvg = '<svg class="chart-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(centerLbl) + '">';
          for (var k = 0; k < items.length; k++) {
            var bk = items[k], pct = maxV > 0 ? (bk.value / maxV) * 100 : 0, bsh = total > 0 ? ((bk.value / total) * 100).toFixed(1) : "0.0";
            var y = 4 + k * rowH, bw = (pct / 100) * barW;
            bsvg += '<g class="chart-hit" data-lbl="' + esc(bk.label) + '" data-detail="' + esc(bk.value + " recipe(s) · " + bsh + "%") + '">';
            bsvg += '<text x="' + (lblW - 8) + '" y="' + (y + 15) + '" text-anchor="end" font-size="11" fill="var(--text)">' + esc(bk.label) + '</text>';
            bsvg += '<rect x="' + lblW + '" y="' + (y + 5) + '" width="' + barW + '" height="14" rx="7" fill="var(--line)" opacity="0.55"></rect>';
            if (bw > 0) bsvg += '<rect x="' + lblW + '" y="' + (y + 5) + '" width="' + Math.max(4, bw).toFixed(1) + '" height="14" rx="7" fill="' + colors[k % colors.length] + '"></rect>';
            bsvg += '<text x="' + (lblW + barW + 8) + '" y="' + (y + 15) + '" font-size="10.5" font-weight="600" fill="var(--text)">' + bk.value + ' (' + bsh + '%)</text>';
            bsvg += '<rect x="0" y="' + y + '" width="' + W + '" height="' + rowH + '" fill="transparent"></rect></g>';
          }
          el.innerHTML = bsvg + "</svg>";
        }
      }
      function updateCharts(totals, soCounts) {
        lastMealStats = columns.map(function (c) { return { label: c, value: totals[c] || 0 }; });
        lastSoStats = [
          { label: "Actual", value: soCounts.actual || 0 },
          { label: "Planned", value: soCounts.planned || 0 },
          { label: "None", value: soCounts.none || 0 },
        ];
        drawMiniChart("mealChart", lastMealStats, PALETTE, chartModes.meal, "Recipes");
        drawMiniChart("soChart", lastSoStats, SO_COLORS, chartModes.so, "Coverage");
      }

      function renderTable(query) {
        var q = String(query || "").trim().toLowerCase();
        var container = document.getElementById("tableContainer");
        var filteredBlocks = [];
        var totals = {};
        var totalCount = 0;
        var soCounts = { actual: 0, planned: 0, none: 0 };
        for (var c = 0; c < columns.length; c++) totals[columns[c]] = 0;

        for (var b = 0; b < dateBlocks.length; b++) {
          var blk = dateBlocks[b];
          var mealBuckets = [];
          var any = false;
          for (var m = 0; m < columns.length; m++) {
            var arr = [];
            for (var r = 0; r < blk.rows.length; r++) {
              var cell = blk.rows[r][m];
              if (!cell) continue;
              var rec = recipesById[cell.recordId];
              if (rec && matchesQuery(rec, q)) {
                arr.push(cell);
                totals[columns[m]] += 1;
                totalCount += 1;
                if (cell.stockOutSource === "actual") soCounts.actual += 1;
                else if (cell.stockOutSource === "planned") soCounts.planned += 1;
                else soCounts.none += 1;
                any = true;
              }
            }
            mealBuckets.push(arr);
          }
          if (!any) continue;
          var span = 1;
          for (var k = 0; k < mealBuckets.length; k++) {
            if (mealBuckets[k].length > span) span = mealBuckets[k].length;
          }
          var rows = [];
          for (var idx = 0; idx < span; idx++) {
            var rowCells = [];
            for (var col = 0; col < mealBuckets.length; col++) {
              rowCells.push(mealBuckets[col][idx] || null);
            }
            rows.push(rowCells);
          }
          filteredBlocks.push({
            iso: blk.iso,
            dateText: blk.dateText,
            dayText: blk.dayText,
            isToday: blk.isToday,
            isSpecialRed: blk.isSpecialRed,
            holidayName: blk.holidayName,
            rowSpan: span,
            rows: rows,
          });
        }

        updateCharts(totals, soCounts);
        if (filteredBlocks.length === 0) {
          container.innerHTML = '<div class="empty-msg">No recipes match your filter.</div>';
          return;
        }

        var html = '<table><thead><tr><th class="date-col">Date</th>';
        for (var h = 0; h < columns.length; h++) {
          html += '<th>' + esc(columns[h]) + '</th>';
        }
        html += '</tr></thead><tbody>';

        for (var bi = 0; bi < filteredBlocks.length; bi++) {
          var block = filteredBlocks[bi];
          var isAlt = bi % 2 === 1;
          var rowBg = block.isToday
            ? "var(--primary-soft)"
            : block.isSpecialRed
              ? "var(--danger-soft)"
              : isAlt
                ? "var(--band-b)"
                : "var(--band-a)";
          var dateBg = block.isToday
            ? "var(--primary-date)"
            : block.isSpecialRed
              ? "var(--danger-date)"
              : isAlt
                ? "var(--band-b-date)"
                : "var(--band-a-date)";
          var dateCls = "date-cell" + (block.isToday ? " today-accent" : block.isSpecialRed ? " holiday-accent" : "");

          for (var ri = 0; ri < block.rows.length; ri++) {
            html += '<tr>';
            if (ri === 0) {
              html += '<td class="' + dateCls + '" rowspan="' + block.rowSpan + '" style="background:' + dateBg + ';">';
              html += '<div>' + esc(block.dateText) + '</div>';
              if (block.dayText) html += '<div class="day-sub">(' + esc(block.dayText) + ')</div>';
              if (block.isToday) html += '<div class="today-pill">Today</div>';
              if (block.holidayName) html += '<div class="holiday-name">' + esc(block.holidayName) + '</div>';
              html += '</td>';
            }
            for (var ci = 0; ci < block.rows[ri].length; ci++) {
              var item = block.rows[ri][ci];
              html += '<td style="background:' + rowBg + ';">';
              if (item) {
                if (item.isOutsideFood) {
                  html += '<span class="outside-food-label" style="font-weight:500;">' + esc(item.name) + '<span class="outside-food-badge">Outside Food</span></span>';
                } else {
                  html += '<button type="button" class="recipe-btn" data-rid="' + esc(item.recordId) + '">';
                  html += '<span>' + esc(item.name) + '</span>';
                  if (item.stockOutSource === "actual") {
                    html += '<span class="so-pill so-actual" data-so-rid="' + esc(item.recordId) + '">Actual</span>';
                  } else if (item.stockOutSource === "planned") {
                    html += '<span class="so-pill so-planned" data-so-rid="' + esc(item.recordId) + '">Planned</span>';
                  }
                  html += '</button>';
                }
              } else {
                html += '<span class="empty-cell">—</span>';
              }
              html += '</td>';
            }
            html += '</tr>';
          }
        }

        html += '</tbody><tfoot><tr><td class="date-col">Total (' + totalCount + ')</td>';
        for (var fi = 0; fi < columns.length; fi++) {
          html += '<td>' + (totals[columns[fi]] || 0) + '</td>';
        }
        html += '</tr></tfoot></table>';
        container.innerHTML = html;
      }

      function openRecipeModal(recordId) {
        var rec = recipesById[recordId];
        if (!rec || rec.isOutsideFood) return;
        currentRecipe = rec;
        document.getElementById("rmTitle").textContent = rec.name;

        var metaParts = [];
        if (rec.category) metaParts.push(rec.category);
        if (rec.region) metaParts.push(rec.region);
        metaParts.push("Prep " + (rec.prepMinutes || 0) + " min");
        metaParts.push("Cook " + (rec.cookMinutes || 0) + " min");
        metaParts.push("Serves " + (rec.servings || 2));
        if (rec.approxRecipePrice != null) metaParts.push("₹" + Number(rec.approxRecipePrice).toFixed(2));
        document.getElementById("rmMeta").textContent = metaParts.join(" · ");

        var soBtn = document.getElementById("rmStockOutBtn");
        if (rec.stockOut && rec.stockOut.items && rec.stockOut.items.length > 0) {
          soBtn.disabled = false;
          soBtn.textContent = rec.stockOut.source === "actual" ? "Actual Stock Out" : "Planned Stock Out";
          soBtn.title = "View " + soBtn.textContent;
        } else {
          soBtn.disabled = true;
          soBtn.textContent = "No Stock Out";
          soBtn.title = "No actual or planned stock-out available";
        }

        var body = "";
        var ings = rec.ingredients || [];
        body += "<h3>Ingredients</h3>";
        if (ings.length) {
          body += '<div class="item-list">';
          for (var i = 0; i < ings.length; i++) {
            var ing = ings[i];
            var iName = typeof ing === "string" ? ing : (ing && ing.name) || "Ingredient";
            var iQty = typeof ing === "string"
              ? "As needed"
              : ([ing.quantity, ing.unit].filter(Boolean).join(" ") || "As needed");
            body += '<div class="item-row"><span>' + esc(iName) + '</span><strong>' + esc(iQty) + '</strong></div>';
          }
          body += "</div>";
        } else {
          body += '<p class="modal-sub">No ingredient list available.</p>';
        }

        var steps = rec.steps || [];
        if (steps.length) {
          body += '<h3>Preparation</h3><ol class="steps">';
          for (var s = 0; s < steps.length; s++) {
            var st = steps[s];
            var isObj = st && typeof st === "object";
            var heading = (isObj && st.section) || ("Step " + (s + 1));
            var mins = (isObj && st.minutes) || 0;
            var txt = isObj ? (st.text || "") : String(st || "");
            body += '<li><div class="step-head"><span>' + esc(heading) + '</span><span class="step-min">' + esc(mins) + ' min</span></div><p>' + esc(txt) + '</p></li>';
          }
          body += "</ol>";
        }

        if (rec.notes) {
          body += '<h3>Notes</h3><div class="notes-box">' + esc(rec.notes) + '</div>';
        }

        document.getElementById("rmBody").innerHTML = body;
        document.getElementById("recipeModalBackdrop").classList.add("open");
      }

      function openStockModal(rec) {
        if (!rec || !rec.stockOut || !rec.stockOut.items || !rec.stockOut.items.length) return;
        var isActual = rec.stockOut.source === "actual";
        document.getElementById("smTitle").textContent = isActual ? "Actual Stock Out" : "Planned Stock Out";
        var subParts = [rec.name];
        if (isActual && rec.stockOut.date) subParts.push(fmtDateShort(rec.stockOut.date));
        if (isActual && rec.stockOut.foodTiming) subParts.push(rec.stockOut.foodTiming);
        if (!isActual) subParts.push("Saved planned template");
        document.getElementById("smSub").textContent = subParts.join(" · ");

        var html = "";
        for (var i = 0; i < rec.stockOut.items.length; i++) {
          var it = rec.stockOut.items[i];
          var qtyParts = [];
          if (it.quantity != null && it.quantity !== "") qtyParts.push(it.quantity);
          if (it.unitName || it.unit) qtyParts.push(it.unitName || it.unit);
          html += '<div class="item-row"><span>' + esc(it.itemName || "Item");
          if (it.categoryName) html += '<span class="cat-tag">' + esc(it.categoryName) + '</span>';
          html += '</span><strong>' + esc(qtyParts.join(" ") || "—") + '</strong></div>';
        }
        document.getElementById("smBody").innerHTML = html;
        document.getElementById("stockModalBackdrop").classList.add("open");
      }

      document.getElementById("tableContainer").addEventListener("click", function (e) {
        var soPill = e.target.closest("[data-so-rid]");
        if (soPill) {
          e.stopPropagation();
          var rec = recipesById[soPill.getAttribute("data-so-rid")];
          if (rec) openStockModal(rec);
          return;
        }
        var btn = e.target.closest("[data-rid]");
        if (btn) openRecipeModal(btn.getAttribute("data-rid"));
      });

      document.getElementById("rmStockOutBtn").addEventListener("click", function () {
        if (currentRecipe) openStockModal(currentRecipe);
      });
      document.getElementById("rmCloseBtn").addEventListener("click", function () {
        document.getElementById("recipeModalBackdrop").classList.remove("open");
      });
      document.getElementById("smCloseBtn").addEventListener("click", function () {
        document.getElementById("stockModalBackdrop").classList.remove("open");
      });
      document.getElementById("recipeModalBackdrop").addEventListener("mousedown", function (e) {
        if (e.target === this) this.classList.remove("open");
      });
      document.getElementById("stockModalBackdrop").addEventListener("mousedown", function (e) {
        if (e.target === this) this.classList.remove("open");
      });
      document.addEventListener("keydown", function (e) {
        if (e.key === "Escape") {
          var sm = document.getElementById("stockModalBackdrop");
          var rm = document.getElementById("recipeModalBackdrop");
          if (sm.classList.contains("open")) sm.classList.remove("open");
          else if (rm.classList.contains("open")) rm.classList.remove("open");
        }
      });

      document.getElementById("searchBox").addEventListener("input", function () {
        renderTable(this.value);
      });

      document.getElementById("printBtn").addEventListener("click", function () {
        window.print();
      });

      function applyTheme(mode) {
        if (mode === "dark") document.documentElement.classList.add("dark");
        else document.documentElement.classList.remove("dark");
        document.getElementById("themeBtn").textContent = mode === "dark" ? "Light" : "Dark";
      }
      var savedTheme = "light";
      try { savedTheme = localStorage.getItem("recipe-list-theme") || "light"; } catch (e) {}
      applyTheme(savedTheme);
      document.getElementById("themeBtn").addEventListener("click", function () {
        var next = document.documentElement.classList.contains("dark") ? "light" : "dark";
        applyTheme(next);
        try { localStorage.setItem("recipe-list-theme", next); } catch (e) {}
      });

      var cc = document.getElementById("chartCard");
      if (cc) {
        cc.addEventListener("click", function (ev) {
          var modeBtn = ev.target.closest("[data-mode]");
          if (modeBtn) {
            var box = modeBtn.closest("[data-box]");
            var m = modeBtn.getAttribute("data-mode");
            var bName = box.getAttribute("data-box");
            chartModes[bName] = m;
            var all = box.querySelectorAll("[data-mode]");
            for (var z = 0; z < all.length; z++) all[z].classList.remove("active");
            modeBtn.classList.add("active");
            if (bName === "meal") drawMiniChart("mealChart", lastMealStats, PALETTE, m, "Recipes");
            else drawMiniChart("soChart", lastSoStats, SO_COLORS, m, "Coverage");
            hideTip();
            return;
          }
          var hit = ev.target.closest(".chart-hit");
          if (hit) showTip(ev, hit.getAttribute("data-lbl"), hit.getAttribute("data-detail"));
        });
        cc.addEventListener("mousemove", function (ev) {
          var hit = ev.target.closest(".chart-hit");
          if (hit) showTip(ev, hit.getAttribute("data-lbl"), hit.getAttribute("data-detail"));
          else hideTip();
        });
        cc.addEventListener("mouseleave", hideTip);
      }

      renderTable("");
    })();
`;
