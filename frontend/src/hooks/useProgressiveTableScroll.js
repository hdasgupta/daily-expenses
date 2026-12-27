/**
 * @file frontend/src/hooks/useProgressiveTableScroll.js
 * @description When "Show all" (pagination disabled) is active in Settings, progressively
 *              reveals rows for every table inside <main>: initially 20 rows, then +20
 *              more automatically each time the user scrolls down near the table end.
 * @exports useProgressiveTableScroll
 */

import { useEffect } from "react";
import { PAGINATION_CHANGED_EVENT, isPaginationEnabled } from "./usePaginationPreference";

const INITIAL_ROWS = 20;
const LOAD_STEP = 20;
const HIDDEN_CLASS = "progressive-row-hidden";
const SENTINEL_CLASS = "progressive-load-sentinel";

function isEligibleTable(table) {
  if (!table || !table.isConnected) return false;
  if (table.hasAttribute("data-no-progressive")) return false;
  if (table.closest(".global-sticky-thead-overlay")) return false;
  if (table.closest(".recipe-list-floating-head")) return false;
  if (!table.tBodies || table.tBodies.length === 0) return false;
  return true;
}

function getSentinelAnchor(table) {
  const wrap = table.closest(
    ".table-scroll, .table-wrap, .inventory-table-wrap, .page-access-table-wrap, .roles-table-wrap",
  );
  return wrap || table;
}

export function useProgressiveTableScroll(mainRef, path) {
  useEffect(() => {
    const root = mainRef?.current;
    if (!root || typeof window === "undefined") return undefined;

    const revealedMap = new WeakMap();
    const lastRowCountMap = new WeakMap();
    const sentinelMap = new Map(); // table -> sentinelEl
    let observer = null;
    let rafId = null;

    const removeSentinel = (table) => {
      const el = sentinelMap.get(table);
      if (!el) return;
      if (observer) observer.unobserve(el);
      if (el.parentNode) el.parentNode.removeChild(el);
      sentinelMap.delete(table);
    };

    const revealAllForTable = (table) => {
      for (const tbody of table.tBodies || []) {
        for (const row of tbody.rows) {
          row.classList.remove(HIDDEN_CLASS);
        }
      }
      removeSentinel(table);
    };

    const clearAll = () => {
      for (const table of Array.from(sentinelMap.keys())) {
        removeSentinel(table);
      }
      root.querySelectorAll(`tr.${HIDDEN_CLASS}`).forEach((tr) => {
        tr.classList.remove(HIDDEN_CLASS);
      });
    };

    const loadMoreForTable = (table) => {
      if (!table || !table.isConnected || isPaginationEnabled()) return;
      const tbody = table.tBodies?.[0];
      if (!tbody) return;
      const total = tbody.rows.length;
      const current = revealedMap.get(table) ?? INITIAL_ROWS;
      if (current >= total) {
        removeSentinel(table);
        return;
      }
      const next = Math.min(total, current + LOAD_STEP);
      revealedMap.set(table, next);
      applyTable(table);
    };

    const ensureSentinel = (table, shown, total) => {
      let el = sentinelMap.get(table);
      const anchor = getSentinelAnchor(table);
      if (!el) {
        el = document.createElement("div");
        el.className = SENTINEL_CLASS;
        el.setAttribute("role", "status");
        el.setAttribute("aria-live", "polite");
        sentinelMap.set(table, el);
        if (observer) observer.observe(el);
      }
      if (anchor.nextSibling !== el && anchor.parentNode) {
        anchor.parentNode.insertBefore(el, anchor.nextSibling);
      }
      const remaining = Math.max(0, total - shown);
      const nextBatch = Math.min(LOAD_STEP, remaining);
      el.textContent = `Showing ${shown} of ${total} rows · Scroll down to load ${nextBatch} more`;
    };

    const applyTable = (table) => {
      if (!isEligibleTable(table)) {
        removeSentinel(table);
        return;
      }

      const rows = [];
      for (const tbody of table.tBodies) {
        for (const row of tbody.rows) {
          rows.push(row);
        }
      }
      const total = rows.length;

      if (total <= INITIAL_ROWS) {
        for (const row of rows) row.classList.remove(HIDDEN_CLASS);
        revealedMap.set(table, total);
        lastRowCountMap.set(table, total);
        removeSentinel(table);
        return;
      }

      const prevTotal = lastRowCountMap.get(table);
      let limit = revealedMap.get(table);
      if (limit === undefined || (prevTotal !== undefined && total < prevTotal)) {
        // Fresh table or narrowed by search/filter: reset to initial 20 rows
        limit = INITIAL_ROWS;
      }
      lastRowCountMap.set(table, total);
      const shown = Math.min(total, limit);
      revealedMap.set(table, shown);

      for (let i = 0; i < total; i += 1) {
        if (i < shown) {
          rows[i].classList.remove(HIDDEN_CLASS);
        } else {
          rows[i].classList.add(HIDDEN_CLASS);
        }
      }

      if (shown < total) {
        ensureSentinel(table, shown, total);
      } else {
        removeSentinel(table);
      }
    };

    const syncAll = () => {
      rafId = null;
      if (isPaginationEnabled()) {
        clearAll();
        return;
      }

      // Remove sentinels for detached tables
      for (const table of Array.from(sentinelMap.keys())) {
        if (!table.isConnected) removeSentinel(table);
      }

      const tables = root.querySelectorAll("table");
      for (const table of tables) {
        applyTable(table);
      }
    };

    const scheduleSync = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(syncAll);
    };

    const checkVisibleSentinels = () => {
      if (isPaginationEnabled()) return;
      const vh = window.innerHeight || 800;
      for (const [table, el] of sentinelMap.entries()) {
        if (!el.isConnected) continue;
        const rect = el.getBoundingClientRect();
        if (rect.top <= vh + 240 && rect.bottom >= -120) {
          loadMoreForTable(table);
        }
      }
    };

    if (typeof IntersectionObserver !== "undefined") {
      observer = new IntersectionObserver(
        (entries) => {
          if (isPaginationEnabled()) return;
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            for (const [table, el] of sentinelMap.entries()) {
              if (el === entry.target) {
                loadMoreForTable(table);
                break;
              }
            }
          }
        },
        { root: null, rootMargin: "240px 0px", threshold: 0 },
      );
    }

    const mo = new MutationObserver(() => {
      if (isPaginationEnabled()) return;
      scheduleSync();
    });
    mo.observe(root, { childList: true, subtree: true });

    const onPaginationChange = () => {
      if (isPaginationEnabled()) {
        clearAll();
      } else {
        scheduleSync();
      }
    };

    const onScroll = () => {
      checkVisibleSentinels();
    };

    window.addEventListener(PAGINATION_CHANGED_EVENT, onPaginationChange);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });

    scheduleSync();

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      mo.disconnect();
      if (observer) observer.disconnect();
      window.removeEventListener(PAGINATION_CHANGED_EVENT, onPaginationChange);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      clearAll();
      for (const table of Array.from(sentinelMap.keys())) {
        revealAllForTable(table);
      }
    };
  }, [mainRef, path]);
}
