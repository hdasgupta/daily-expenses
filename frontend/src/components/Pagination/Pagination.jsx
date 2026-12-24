/**
 * @file frontend/src/components/Pagination/Pagination.jsx
 * @description Shared React UI component for Pagination.
 * @exports Pagination
 */

import React, { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import { usePaginationEnabled } from "../../hooks/usePaginationPreference";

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
  const paginationEnabled = usePaginationEnabled();
  const pages = paginationEnabled
    ? Math.max(1, Math.ceil((Number(total) || 0) / Math.max(1, Number(pageSize) || 10)))
    : 1;
  const current = Math.min(Math.max(1, Number(page) || 1), pages);
  const [pageDraft, setPageDraft] = useState(String(current));
  const [searchDraft, setSearchDraft] = useState(search || "");
  const searchTimerRef = useRef(null);

  useEffect(() => {
    setPageDraft(String(current));
  }, [current, resetKey]);

  useEffect(() => {
    if (!paginationEnabled && (Number(page) || 1) !== 1 && typeof setPage === "function") {
      setPage(1);
    }
  }, [paginationEnabled, page, setPage]);

  useEffect(() => {
    setSearchDraft(search || "");
  }, [search]);

  useEffect(() => {
    return () => {
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    };
  }, []);

  const navigateToPage = (nextPage) => {
    const clamped = Math.min(Math.max(1, Number(nextPage) || 1), pages);
    if (clamped === current) return;
    setPage(clamped);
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
    <div className="pagination">
      {paginationEnabled ? (
        <>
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
        </>
      ) : null}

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
