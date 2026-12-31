/**
 * @file frontend/src/pages/Events/EventsHeader.jsx
 * @description Sticky filter banner and page header for the Activities page.
 */

import React from "react";
import { Activity, Filter, RefreshCw } from "lucide-react";

export default function EventsHeader({
  showStickyFilters,
  stickyTopOffset,
  scrollToFilters,
  stickyFilterSummaryText,
  loading,
  loadEvents,
}) {
  return (
    <>
      {showStickyFilters ? (
        <div
          className="report-sticky-filter-banner"
          style={{ top: `${stickyTopOffset}px`, cursor: "pointer" }}
          role="button"
          tabIndex={0}
          onClick={scrollToFilters}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              scrollToFilters();
            }
          }}
          title="Tap to jump back to filters"
        >
          <Filter size={15} />
          <span
            style={{
              whiteSpace: "normal",
              overflow: "visible",
              textOverflow: "clip",
              wordBreak: "break-word",
              lineHeight: 1.35,
            }}
          >
            {stickyFilterSummaryText}
          </span>
        </div>
      ) : null}
      <div
        className="page-header"
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <div>
          <h1 style={{ display: "inline-flex", alignItems: "center", gap: 8, margin: 0 }}>
            <Activity size={20} /> Activities
          </h1>
          <p className="muted" style={{ margin: "4px 0 0" }}>
            Live scan of Marketing List, Expenses, Inventory, and Diet Chart tables (latest on top).
          </p>
        </div>
        <button
          type="button"
          className="secondary"
          disabled={loading}
          onClick={() => void loadEvents()}
          style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
        >
          <RefreshCw size={15} className={loading ? "spin" : ""} />
          {loading ? "Loading…" : "Refresh"}
        </button>
      </div>
    </>
  );
}
