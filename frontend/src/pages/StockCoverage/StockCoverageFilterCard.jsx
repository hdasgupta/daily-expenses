/**
 * @file frontend/src/pages/StockCoverage/StockCoverageFilterCard.jsx
 * @description Collapsible location/GPS filter bar, status tabs, and KPI summary for Stock Coverage.
 */

import React from "react";
import { ChevronRight, Filter, LocateFixed, RefreshCw } from "lucide-react";
import { formatLocationOptionLabel, recordLocationSelection } from "../../lib/locationTracker";
import { fmtShortDate } from "./stockCoverageHelpers";

export default function StockCoverageFilterCard({
  activeTab,
  autoLocationHint,
  data,
  filterCardRef,
  filterTabs,
  filtersCollapsed,
  globalLocation,
  gpsDetecting,
  handleUseGpsLocation,
  loadCoverage,
  loading,
  locationId,
  locations,
  rows,
  selectedLocationName,
  setActiveTab,
  setAutoLocationHint,
  setFiltersCollapsed,
  setLocationId,
  startDate,
  userChoseLocationRef,
}) {
  return (
      <section ref={filterCardRef} className="card" style={{ padding: "14px 16px" }}>
        <button
          type="button"
          className="sec-section-toggle"
          aria-expanded={!filtersCollapsed}
          onClick={() => setFiltersCollapsed((prev) => !prev)}
          style={{ marginBottom: filtersCollapsed ? 0 : "10px" }}
        >
          <span className="sec-section-toggle-title">
            <ChevronRight
              size={16}
              className={`sec-chevron${!filtersCollapsed ? " is-open" : ""}`}
            />
            <span>Filters &amp; Status Tabs</span>
          </span>
          {filtersCollapsed ? (
            <span className="diet-muted sec-section-summary">
              {selectedLocationName} · {rows.length} items
            </span>
          ) : null}
        </button>
        <div
          className={`sec-collapse${!filtersCollapsed ? " is-open" : ""}`}
          aria-hidden={filtersCollapsed}
        >
          <div className="sec-collapse-inner">
            <div
              style={{
                display: "flex",
                alignItems: "flex-start",
                justifyContent: "space-between",
                gap: "12px",
                flexWrap: "wrap",
              }}
            >
              {data?.summary ? (
                <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", fontSize: "0.78rem" }}>
                  <span
                    className="cov-pill-shortfall"
                    style={{ padding: "3px 10px", borderRadius: "999px", fontWeight: 600 }}
                  >
                    Shortfall: {data.summary.shortfallItems}
                  </span>
                  <span
                    className="cov-pill-covered"
                    style={{ padding: "3px 10px", borderRadius: "999px", fontWeight: 600 }}
                  >
                    w/ Purchase: {data.summary.coveredItems}
                  </span>
                  <span
                    className="cov-pill-in-stock"
                    style={{ padding: "3px 10px", borderRadius: "999px", fontWeight: 600 }}
                  >
                    In Stock: {data.summary.inStockItems}
                  </span>
                </div>
              ) : null}
            </div>

            <div
              style={{
                display: "flex",
                alignItems: "flex-end",
                gap: "10px",
                flexWrap: "wrap",
                marginTop: "14px",
              }}
            >
              <label style={{ display: "grid", gap: "4px", fontSize: "0.8rem", minWidth: "170px" }}>
                <span className="diet-muted">Location</span>
                <select
                  disabled={globalLocation.isLocked}
                  value={globalLocation.isLocked ? globalLocation.id : locationId}
                  onChange={(e) => {
                    if (globalLocation.isLocked) return;
                    const next = e.target.value;
                    userChoseLocationRef.current = true;
                    setAutoLocationHint("");
                    setLocationId(next);
                    if (next) recordLocationSelection(next);
                  }}
                >
                  {locations.map((loc) => (
                    <option key={loc.id} value={String(loc.id)}>
                      {formatLocationOptionLabel(loc)}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="cov-refresh-btn"
                onClick={() => void handleUseGpsLocation()}
                disabled={globalLocation.isLocked || gpsDetecting}
                title="Select nearest location using GPS"
              >
                <LocateFixed
                  size={15}
                  className={gpsDetecting ? "cov-refresh-icon-spin" : undefined}
                />
                {gpsDetecting ? "Locating…" : "GPS"}
              </button>
              <button
                type="button"
                className="cov-refresh-btn"
                onClick={() => void loadCoverage(startDate, locationId)}
                disabled={loading}
              >
                <RefreshCw size={15} className={loading ? "cov-refresh-icon-spin" : undefined} />
                {loading ? "Refreshing…" : "Refresh"}
              </button>
              {data?.startDate && data?.endDate ? (
                <span className="diet-muted" style={{ fontSize: "0.78rem", alignSelf: "center" }}>
                  Window: {data.startDate} to {data.endDate}
                </span>
              ) : null}
              {autoLocationHint ? (
                <span className="diet-muted" style={{ fontSize: "0.76rem", alignSelf: "center" }}>
                  {autoLocationHint}
                </span>
              ) : null}
            </div>

            <div className="cov-tabs" role="tablist" aria-label="Filter items by stock status">
              {filterTabs.map((tab) => {
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    className={`cov-tab${tab.cls}${isActive ? " is-active" : ""}`}
                    onClick={() => setActiveTab(tab.id)}
                  >
                    <span>{tab.label}</span>
                    <span className="cov-tab-count">{tab.count}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>
  );
}
