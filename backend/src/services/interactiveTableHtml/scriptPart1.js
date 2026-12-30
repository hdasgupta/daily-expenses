/**
 * @file backend/src/services/interactiveTableHtml/scriptPart1.js
 * @description Client-side script (part 1) for generic interactive table HTML reports.
 */

export const INTERACTIVE_TABLE_SCRIPT_PART_1 = `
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
`;
