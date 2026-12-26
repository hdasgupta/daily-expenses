/**
 * @file frontend/src/hooks/useStickyTableHeaders.js
 * @description Global hook that displays a fixed sticky table header right below the sticky
 *              top header / filter bar for whichever table's body is currently scrolled through.
 *              Automatically hides the sticky header when a table's full body is visible or
 *              when scrolling past one table into another table below it.
 * @exports useStickyTableHeaders
 */

import { useEffect } from "react";

function findHorizontalScrollWrap(table, root) {
  let el = table.parentElement;
  while (el && el !== root && el !== document.body) {
    const cs = window.getComputedStyle(el);
    if (
      cs.overflowX === "auto" ||
      cs.overflowX === "scroll" ||
      el.classList.contains("table-wrap") ||
      el.classList.contains("page-access-table-wrap") ||
      el.classList.contains("roles-table-wrap")
    ) {
      return el;
    }
    el = el.parentElement;
  }
  return table.parentElement || root;
}

function getStickyTopOffset(root) {
  let topOffset = 0;

  // 1. Account for main sticky/fixed app header
  const headers = document.querySelectorAll("header.topbar, .topbar, header");
  for (const h of headers) {
    const cs = window.getComputedStyle(h);
    if (cs.position !== "sticky" && cs.position !== "fixed") continue;
    if (cs.display === "none" || cs.visibility === "hidden") continue;
    const rect = h.getBoundingClientRect();
    if (rect.height > 0 && rect.top <= 4 && rect.bottom > topOffset) {
      topOffset = rect.bottom;
    }
  }

  // 2. Account for any visible sticky/fixed filter bar docked right below the header
  if (root) {
    const candidates = root.querySelectorAll(
      '[class*="sticky-filter"], [class*="filter-bar"], [data-sticky-filter="true"], .card',
    );
    for (const el of candidates) {
      const cs = window.getComputedStyle(el);
      if (cs.position !== "sticky" && cs.position !== "fixed") continue;
      if (cs.display === "none" || cs.visibility === "hidden") continue;
      const rect = el.getBoundingClientRect();
      if (
        rect.height >= 28 &&
        rect.height <= 260 &&
        rect.width >= window.innerWidth * 0.4 &&
        rect.top <= topOffset + 12 &&
        rect.bottom > topOffset
      ) {
        topOffset = rect.bottom;
      }
    }
  }

  return Math.max(0, Math.round(topOffset));
}

function isEligibleTable(table) {
  if (!table || !table.isConnected) return false;
  if (table.classList.contains("recipe-list-table")) return false;
  if (table.hasAttribute("data-no-sticky-head")) return false;
  if (table.closest(".global-sticky-thead-overlay")) return false;
  if (table.closest(".recipe-list-floating-head")) return false;
  if (table.closest('[role="dialog"], .modal, .modal-card')) return false;
  const thead = table.tHead;
  const tbody = table.tBodies?.[0];
  if (!thead || !tbody) return false;
  if (tbody.rows.length < 2) return false;
  const cs = window.getComputedStyle(table);
  if (cs.display === "none" || cs.visibility === "hidden") return false;
  return true;
}

export function useStickyTableHeaders(mainRef, path) {
  useEffect(() => {
    const root = mainRef?.current;
    if (!root || typeof window === "undefined") return undefined;

    const overlay = document.createElement("div");
    overlay.className = "global-sticky-thead-overlay";
    overlay.setAttribute("aria-hidden", "true");
    overlay.style.display = "none";
    document.body.appendChild(overlay);

    let activeTable = null;
    let activeWrap = null;
    let activeWrapScrollListener = null;
    let activeHeaderSignature = "";
    let syncingScroll = false;
    let rafId = null;

    const onOverlayScroll = () => {
      if (syncingScroll || !activeWrap) return;
      syncingScroll = true;
      activeWrap.scrollLeft = overlay.scrollLeft;
      syncingScroll = false;
    };
    overlay.addEventListener("scroll", onOverlayScroll, { passive: true });

    const detachActiveWrap = () => {
      if (activeWrap && activeWrapScrollListener) {
        activeWrap.removeEventListener("scroll", activeWrapScrollListener);
      }
      activeWrap = null;
      activeWrapScrollListener = null;
    };

    const hideOverlay = () => {
      overlay.style.display = "none";
      activeTable = null;
      activeHeaderSignature = "";
      detachActiveWrap();
    };

    const syncCloneWidths = (sourceTable, clonedTable) => {
      const srcRows = sourceTable.tHead?.rows;
      const dstRows = clonedTable.tHead?.rows;
      if (!srcRows || !dstRows || srcRows.length === 0 || dstRows.length === 0) return;

      const totalWidth = Math.ceil(sourceTable.getBoundingClientRect().width);
      if (totalWidth > 0) {
        clonedTable.style.width = `${totalWidth}px`;
        clonedTable.style.minWidth = `${totalWidth}px`;
      }

      for (let r = 0; r < srcRows.length; r++) {
        const srcCells = srcRows[r]?.cells;
        const dstCells = dstRows[r]?.cells;
        if (!srcCells || !dstCells) continue;
        const len = Math.min(srcCells.length, dstCells.length);
        for (let c = 0; c < len; c++) {
          const w = srcCells[c].getBoundingClientRect().width;
          if (w > 0) {
            const px = `${w}px`;
            dstCells[c].style.width = px;
            dstCells[c].style.minWidth = px;
            dstCells[c].style.maxWidth = px;
            dstCells[c].style.boxSizing = "border-box";
          }
        }
      }
    };

    const update = () => {
      rafId = null;
      const stickyTop = getStickyTopOffset(root);
      const tables = Array.from(root.querySelectorAll("table")).filter(isEligibleTable);

      let chosen = null;
      let chosenWrap = null;
      let chosenWrapRect = null;
      let chosenHeadHeight = 0;

      for (const table of tables) {
        const wrap = findHorizontalScrollWrap(table, root);
        const wrapRect = wrap.getBoundingClientRect();
        const theadRect = table.tHead.getBoundingClientRect();
        const tbodyRect = table.tBodies[0].getBoundingClientRect();
        const headHeight = theadRect.height;

        if (headHeight <= 0 || wrapRect.width <= 0) continue;

        // If the entire table (header + body) fits on screen below stickyTop, never show a floating header
        const isFullyVisible =
          theadRect.top >= stickyTop && tbodyRect.bottom <= window.innerHeight;
        if (isFullyVisible) continue;

        // Show only while real header is scrolled above stickyTop AND body extends below the floating header
        const isPastHeader = theadRect.top < stickyTop;
        const isBodyRemaining = tbodyRect.bottom > stickyTop + headHeight + 2;

        if (isPastHeader && isBodyRemaining) {
          chosen = table;
          chosenWrap = wrap;
          chosenWrapRect = wrapRect;
          chosenHeadHeight = headHeight;
          break;
        }
      }

      if (!chosen || !chosenWrap || !chosenWrapRect) {
        hideOverlay();
        return;
      }

      // Compute signature to detect header cell text/count changes (e.g., sorting arrows, column filters)
      const sig = `${chosen.className}|${chosen.tHead.innerHTML.length}|${chosen.tHead.textContent}`;
      let clonedTable = overlay.querySelector("table");

      if (activeTable !== chosen || activeHeaderSignature !== sig || !clonedTable) {
        overlay.innerHTML = "";
        clonedTable = document.createElement("table");
        clonedTable.className = chosen.className;
        clonedTable.style.margin = "0";
        clonedTable.style.borderCollapse = window.getComputedStyle(chosen).borderCollapse || "collapse";
        clonedTable.style.tableLayout = "fixed";

        const clonedHead = chosen.tHead.cloneNode(true);
        // Strip duplicate IDs and remove interactive focus from hidden clone
        clonedHead.querySelectorAll("[id]").forEach((el) => el.removeAttribute("id"));
        clonedHead.querySelectorAll("button, a, input, select").forEach((el) => {
          el.setAttribute("tabindex", "-1");
        });
        clonedTable.appendChild(clonedHead);
        overlay.appendChild(clonedTable);

        activeTable = chosen;
        activeHeaderSignature = sig;

        if (activeWrap !== chosenWrap) {
          detachActiveWrap();
          activeWrap = chosenWrap;
          activeWrapScrollListener = () => {
            if (syncingScroll) return;
            syncingScroll = true;
            overlay.scrollLeft = chosenWrap.scrollLeft;
            syncingScroll = false;
          };
          activeWrap.addEventListener("scroll", activeWrapScrollListener, { passive: true });
        }
      }

      syncCloneWidths(chosen, clonedTable);

      overlay.style.top = `${stickyTop}px`;
      overlay.style.left = `${chosenWrapRect.left}px`;
      overlay.style.width = `${chosenWrapRect.width}px`;
      overlay.style.height = `${Math.ceil(chosenHeadHeight)}px`;
      overlay.style.display = "block";
      overlay.scrollLeft = chosenWrap.scrollLeft;
    };

    const scheduleUpdate = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(update);
    };

    window.addEventListener("scroll", scheduleUpdate, { passive: true });
    window.addEventListener("resize", scheduleUpdate, { passive: true });

    const observer = new MutationObserver(() => {
      scheduleUpdate();
    });
    observer.observe(root, { childList: true, subtree: true });

    scheduleUpdate();

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", scheduleUpdate);
      window.removeEventListener("resize", scheduleUpdate);
      observer.disconnect();
      overlay.removeEventListener("scroll", onOverlayScroll);
      detachActiveWrap();
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
    };
  }, [mainRef, path]);
}
