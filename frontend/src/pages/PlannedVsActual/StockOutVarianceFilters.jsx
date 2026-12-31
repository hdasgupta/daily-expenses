/**
 * @file frontend/src/pages/StockOutVariance/StockOutVarianceFilters.jsx
 * @description Collapsible filter controls (period, date range, location + GPS, threshold, search) for Stock-Out Variance.
 */

import React from "react";
import { ChevronRight, Filter, LocateFixed, Search } from "lucide-react";
import { formatLocationOptionLabel } from "../../lib/locationTracker";
import { DEFAULT_THRESHOLD_PCT, PERIOD_OPTIONS } from "./stockOutVarianceHelpers";

export default function StockOutVarianceFilters({
  autoLocationHint,
  detectingGps,
  effectiveLocations,
  endDate,
  filterCardRef,
  filtersCollapsed,
  globalLocation,
  handleLocationChange,
  handlePeriodChange,
  handleUseGps,
  locationId,
  period,
  search,
  setEndDate,
  setFiltersCollapsed,
  setPeriod,
  setSearch,
  setStartDate,
  setStatusFilter,
  setThresholdPct,
  startDate,
  statusFilter,
  stickySummary,
  summary,
  thresholdPct,
}) {
  return (
      <section ref={filterCardRef} className="card" style={{ marginBottom: 16 }}>
        <button
          type="button"
          className="sov-section-toggle"
          aria-expanded={!filtersCollapsed}
          onClick={() => setFiltersCollapsed((prev) => !prev)}
        >
          <span className="sov-section-toggle-title">
            <ChevronRight
              size={16}
              className={`sov-chevron${!filtersCollapsed ? " is-open" : ""}`}
            />
            <Filter size={15} />
            <span>Filters</span>
          </span>
          {filtersCollapsed ? (
            <span className="muted sov-section-summary">{stickySummary}</span>
          ) : null}
        </button>
        <div
          className={`sov-collapse${!filtersCollapsed ? " is-open" : ""}`}
          aria-hidden={filtersCollapsed}
        >
          <div className="sov-collapse-inner">
            <div
              className="sov-period-tabs"
              role="tablist"
              aria-label="Report period"
              style={{ marginTop: 10 }}
            >
              {PERIOD_OPTIONS.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  role="tab"
                  aria-selected={period === opt.key}
                  className={`sov-period-tab${period === opt.key ? " is-active" : ""}`}
                  onClick={() => handlePeriodChange(opt.key)}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="sov-filter-grid">
              <label>
                From Date
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => {
                    setPeriod("custom");
                    setStartDate(e.target.value);
                  }}
                />
              </label>
              <label>
                To Date
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => {
                    setPeriod("custom");
                    setEndDate(e.target.value);
                  }}
                />
              </label>
              <label>
                <span className="sov-loc-label-row">
                  <span>Location</span>
                  <button
                    type="button"
                    className="secondary sov-gps-btn"
                    disabled={globalLocation.isLocked || detectingGps || !effectiveLocations.length}
                    onClick={() => void handleUseGps()}
                  >
                    <LocateFixed size={12} /> {detectingGps ? "GPS…" : "GPS"}
                  </button>
                </span>
                <select disabled={globalLocation.isLocked} value={globalLocation.isLocked ? globalLocation.id : locationId} onChange={(e) => { if (globalLocation.isLocked) return; handleLocationChange(e.target.value); }}>
                  {effectiveLocations.map((loc) => (
                    <option key={loc.id} value={String(loc.id)}>
                      {formatLocationOptionLabel(loc)}
                    </option>
                  ))}
                </select>
                {autoLocationHint ? (
                  <small style={{ color: "var(--muted)", fontSize: "0.72rem" }}>
                    {autoLocationHint}
                  </small>
                ) : null}
              </label>
              <label>
                Drift Threshold (%)
                <input
                  type="number"
                  min="1"
                  max="200"
                  step="1"
                  value={thresholdPct}
                  onChange={(e) => setThresholdPct(e.target.value)}
                />
              </label>
              <label>
                View
                <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                  <option value="attention">Needs Attention</option>
                  <option value="all">All Recipes</option>
                  <option value="over">
                    Over Used (&gt; +{thresholdPct || DEFAULT_THRESHOLD_PCT}%)
                  </option>
                  <option value="under">
                    Under Used (&lt; -{thresholdPct || DEFAULT_THRESHOLD_PCT}%)
                  </option>
                  <option value="unplanned">Unplanned Items</option>
                  <option value="unused">Unused Planned Items</option>
                  <option value="ok">On Target</option>
                  <option value="not_cooked">Planned Only (Not Cooked)</option>
                  <option value="no_plan">Cooked Only (No Plan)</option>
                </select>
              </label>
              <label>
                Search Recipe / Item
                <div style={{ position: "relative" }}>
                  <Search
                    size={14}
                    style={{
                      position: "absolute",
                      left: 10,
                      top: "50%",
                      transform: "translateY(-50%)",
                      color: "var(--muted)",
                      pointerEvents: "none",
                    }}
                  />
                  <input
                    type="search"
                    placeholder="Filter recipes or items…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    style={{ paddingLeft: 30, width: "100%" }}
                  />
                </div>
              </label>
            </div>
          </div>
        </div>
      </section>
  );
}
