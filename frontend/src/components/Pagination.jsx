import React, { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Search, X } from "lucide-react";

const CONTENT_SELECTOR =
  ".table-wrap, .mvr-table-wrap, .inventory-table-wrap, .table-scroll, .list-grid, .cards, .mobile-cards, .card-list, .expense-cards, .inventory-cards, .diet-list, table";
const EXCLUDED_SIBLING_SELECTOR =
  '[role="tablist"], .inventory-tabs, .inventory-stock-cat-bar, .date-nav-row, .diet-date-bar, .report-sticky-filter-banner';

function isReducedMotionPreferred() {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function findPaginationTargets(barEl) {
  if (!barEl || !barEl.parentElement) return [];
  const targets = [];
  const addIfUnique = (el) => {
    if (el && !targets.includes(el)) targets.push(el);
  };

  for (const dirProp of ["nextElementSibling", "previousElementSibling"]) {
    let cursor = barEl[dirProp];
    while (cursor) {
      if (cursor.classList?.contains("pagination")) break;
      if (cursor.matches?.(EXCLUDED_SIBLING_SELECTOR)) {
        cursor = cursor[dirProp];
        continue;
      }
      if (cursor.matches?.(CONTENT_SELECTOR)) {
        addIfUnique(cursor);
      } else if (cursor.querySelector?.(CONTENT_SELECTOR)) {
        addIfUnique(cursor.querySelector(CONTENT_SELECTOR));
      }
      cursor = cursor[dirProp];
    }
  }

  if (targets.length) return targets;

  for (const dirProp of ["nextElementSibling", "previousElementSibling"]) {
    const sib = barEl[dirProp];
    if (
      sib &&
      !sib.classList?.contains("pagination") &&
      !sib.classList?.contains("empty-card") &&
      !sib.classList?.contains("page-heading") &&
      !sib.matches?.(EXCLUDED_SIBLING_SELECTOR) &&
      !["FORM", "H1", "H2", "H3", "HEADER"].includes(sib.tagName)
    ) {
      addIfUnique(sib);
    }
  }
  return targets;
}

export default function Pagination({
  page,
  total,
  pageSize,
  setPage,
  setPageSize,
  search,
  setSearch,
  sortColumn,
  sortDirection,
  setSort,
  sortOptions = [],
  startCount = 1,
  endCount = 1,
  midCount = 3,
  resetKey,
}) {
  const pages = Math.max(1, Math.ceil((Number(total) || 0) / Math.max(1, Number(pageSize) || 10)));
  const current = Math.min(Math.max(1, Number(page) || 1), pages);
  const [pageDraft, setPageDraft] = useState(String(current));
  const [searchDraft, setSearchDraft] = useState(search || "");
  const searchTimerRef = useRef(null);
  const rootRef = useRef(null);
  const prevPageRef = useRef(current);
  const prevResetKeyRef = useRef(resetKey);
  const pendingSwipeRef = useRef(null);
  const pageTimerRef = useRef(null);

  useEffect(() => {
    setPageDraft(String(current));
  }, [current, resetKey]);

  useEffect(() => {
    setSearchDraft(search || "");
  }, [search]);

  useEffect(() => {
    return () => {
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
      if (pageTimerRef.current) clearTimeout(pageTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (prevResetKeyRef.current !== resetKey) {
      prevResetKeyRef.current = resetKey;
      prevPageRef.current = current;
      pendingSwipeRef.current = null;
      return;
    }
    const prev = prevPageRef.current;
    if (current === prev) return;
    const pending = pendingSwipeRef.current;
    const dir =
      pending && pending.page === current ? pending.dir : current > prev ? "next" : "prev";
    prevPageRef.current = current;
    pendingSwipeRef.current = null;

    if (isReducedMotionPreferred()) return;
    const targets = findPaginationTargets(rootRef.current);
    const now = Date.now();
    const inX = dir === "next" ? "32px" : "-32px";

    for (const el of targets) {
      if (typeof el.animate !== "function") continue;
      if (
        el.dataset?.lastSwipePage === String(current) &&
        now - Number(el.dataset?.lastSwipeAt || 0) < 120
      ) {
        continue;
      }
      el.dataset.lastSwipePage = String(current);
      el.dataset.lastSwipeAt = String(now);
      try {
        el._paginationSwipeAnim?.cancel?.();
      } catch {
        // ignore
      }
      el._paginationSwipeAnim = el.animate(
        [
          { transform: `translateX(${inX})`, opacity: 0 },
          { transform: "translateX(0)", opacity: 1 },
        ],
        {
          duration: 240,
          easing: "cubic-bezier(0.22, 1, 0.36, 1)",
          fill: "none",
        },
      );
    }
  }, [current]);

  const navigateToPage = (nextPage) => {
    const clamped = Math.min(Math.max(1, Number(nextPage) || 1), pages);
    if (clamped === current) return;

    if (pageTimerRef.current) {
      clearTimeout(pageTimerRef.current);
      pageTimerRef.current = null;
    }

    const dir = clamped > current ? "next" : "prev";
    pendingSwipeRef.current = { page: clamped, dir };

    if (isReducedMotionPreferred()) {
      setPage(clamped);
      return;
    }

    const targets = findPaginationTargets(rootRef.current).filter(
      (el) => typeof el.animate === "function",
    );
    if (!targets.length) {
      setPage(clamped);
      return;
    }

    const outX = dir === "next" ? "-28px" : "28px";
    for (const el of targets) {
      try {
        el._paginationSwipeAnim?.cancel?.();
      } catch {
        // ignore
      }
      el._paginationSwipeAnim = el.animate(
        [
          { transform: "translateX(0)", opacity: 1 },
          { transform: `translateX(${outX})`, opacity: 0 },
        ],
        {
          duration: 130,
          easing: "cubic-bezier(0.4, 0, 1, 1)",
          fill: "forwards",
        },
      );
    }

    pageTimerRef.current = setTimeout(() => {
      pageTimerRef.current = null;
      setPage(clamped);
    }, 130);
  };

  const commitPageDraft = () => {
    const parsed = parseInt(String(pageDraft || "").trim(), 10);
    if (!Number.isFinite(parsed)) {
      setPageDraft(String(current));
      return;
    }
    const clamped = Math.min(Math.max(1, parsed), pages);
    setPageDraft(String(clamped));
    if (clamped !== current) {
      navigateToPage(clamped);
    }
  };

  // Generates starting pages, middle pages (covering current or center), and ending pages
  const getPageItems = () => {
    const maxVisibleThreshold = startCount + midCount + endCount + 2;

    // If total pages is small enough to fit all pages without ellipsis
    if (pages <= maxVisibleThreshold) {
      return Array.from({ length: pages }, (_, i) => i + 1);
    }

    const startPages = Array.from({ length: startCount }, (_, i) => i + 1);
    const endPages = Array.from({ length: endCount }, (_, i) => pages - endCount + 1 + i);

    let midPages = [];
    // If current page is among visible starting or ending pages, middle pages sit at the natural center
    if (startPages.includes(current) || endPages.includes(current)) {
      const mid = Math.floor((1 + pages) / 2);
      const halfMid = Math.floor(midCount / 2);
      const midStart = mid - halfMid;
      midPages = Array.from({ length: midCount }, (_, i) => midStart + i);
    } else {
      // Otherwise choose middle pages so that current page is covered
      const halfMid = Math.floor(midCount / 2);
      let midStart = current - halfMid;
      midPages = Array.from({ length: midCount }, (_, i) => midStart + i);

      // Keep middle pages within bounds between startPages and endPages
      if (midPages[0] <= startPages[startPages.length - 1]) {
        const shift = startPages[startPages.length - 1] + 1 - midPages[0];
        midPages = midPages.map((p) => p + shift);
      }
      if (midPages[midPages.length - 1] >= endPages[0]) {
        const shift = midPages[midPages.length - 1] - (endPages[0] - 1);
        midPages = midPages.map((p) => p - shift);
      }
    }

    const items = [];

    // 1. Few starting pages
    items.push(...startPages);

    // 2. Gap between start pages and middle pages
    if (midPages[0] > startPages[startPages.length - 1] + 1) {
      if (midPages[0] === startPages[startPages.length - 1] + 2) {
        items.push(startPages[startPages.length - 1] + 1);
      } else {
        items.push({ type: "ellipsis", key: "start-ellipsis" });
      }
    }

    // 3. Few middle pages
    for (const p of midPages) {
      if (p > startPages[startPages.length - 1] && p < endPages[0]) {
        items.push(p);
      }
    }

    // 4. Gap between middle pages and end pages
    const lastMid = midPages[midPages.length - 1];
    if (endPages[0] > lastMid + 1) {
      if (endPages[0] === lastMid + 2) {
        items.push(lastMid + 1);
      } else {
        items.push({ type: "ellipsis", key: "end-ellipsis" });
      }
    }

    // 5. Few ending pages
    items.push(...endPages);

    return items;
  };

  const pageItems = getPageItems();

  return (
    <div className="pagination" ref={rootRef}>
      <div className="pagination-pages-row">
        <button
          type="button"
          className="page-button page-nav-icon"
          disabled={current <= 1}
          onClick={() => navigateToPage(current - 1)}
          aria-label="Previous page"
          title="Previous page"
        >
          <ChevronLeft size={16} />
        </button>
        {pageItems.map((item, index) => {
          if (typeof item === "object" && item?.type === "ellipsis") {
            return (
              <span
                key={item.key || `ellipsis-${index}`}
                className="page-ellipsis"
                aria-hidden="true"
              >
                …
              </span>
            );
          }
          return (
            <button
              type="button"
              key={item}
              className={`page-button ${item === current ? "active" : ""}`}
              onClick={() => navigateToPage(item)}
              aria-current={item === current ? "page" : undefined}
              title={`Page ${item}${item === current ? " (current)" : ""}`}
            >
              {item}
            </button>
          );
        })}
        <button
          type="button"
          className="page-button page-nav-icon"
          disabled={current >= pages}
          onClick={() => navigateToPage(current + 1)}
          aria-label="Next page"
          title="Next page"
        >
          <ChevronRight size={16} />
        </button>
      </div>

      <div className="pagination-meta-row">
        <label className="pagination-inline-field page-jump-field" aria-live="polite">
          <span>Page</span>
          {pages <= 250 ? (
            <select
              className="page-jump-select"
              aria-label="Select page"
              value={current}
              disabled={pages <= 1}
              onChange={(e) => navigateToPage(Number(e.target.value))}
            >
              {Array.from({ length: pages }, (_, i) => i + 1).map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          ) : (
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={pages}
              className="page-jump-input"
              aria-label="Enter page number"
              value={pageDraft}
              onChange={(e) => setPageDraft(e.target.value)}
              onBlur={commitPageDraft}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  commitPageDraft();
                }
              }}
            />
          )}
          <span>of {pages}</span>
        </label>
        <label className="pagination-inline-field">
          <span>Items/page</span>
          <select
            value={pageSize}
            onChange={(e) => {
              setPageSize(Number(e.target.value));
              setPage(1);
            }}
          >
            <option value="5">5</option>
            <option value="10">10</option>
            <option value="20">20</option>
            <option value="50">50</option>
          </select>
        </label>
      </div>

      {sortOptions.length ? (
        <div className="pagination-sort-row">
          <label className="pagination-inline-field pagination-sort-select">
            <span>Sort</span>
            <select
              value={sortColumn || ""}
              onChange={(e) => {
                const nextCol = e.target.value || null;
                const nextDir = nextCol === sortColumn ? sortDirection || "asc" : "asc";
                setSort(nextCol, nextDir);
                setPage(1);
              }}
            >
              <option value="">Default</option>
              {sortOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          {sortColumn ? (
            <button
              type="button"
              className="page-button sort-direction"
              onClick={() => {
                const nextDir = sortDirection === "asc" ? "desc" : "asc";
                setSort(sortColumn, nextDir);
                setPage(1);
              }}
              aria-label={sortDirection === "asc" ? "Sort ascending" : "Sort descending"}
              title={sortDirection === "asc" ? "Ascending" : "Descending"}
            >
              {sortDirection === "asc" ? "↑" : "↓"}
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="pagination-search-row">
        <label className="search-box">
          <Search size={15} />
          <input
            placeholder="Search"
            value={searchDraft}
            onChange={(e) => {
              const nextVal = e.target.value;
              setSearchDraft(nextVal);
              if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
              searchTimerRef.current = setTimeout(() => {
                setSearch(nextVal);
                setPage(1);
              }, 220);
            }}
          />
          {searchDraft ? (
            <button
              type="button"
              className="search-clear-btn"
              aria-label="Clear search"
              title="Clear search"
              onClick={(e) => {
                e.preventDefault();
                if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
                setSearchDraft("");
                setSearch("");
                setPage(1);
              }}
            >
              <X size={14} />
            </button>
          ) : null}
        </label>
      </div>
    </div>
  );
}
