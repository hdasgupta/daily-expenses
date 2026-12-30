/**
 * @file frontend/src/pages/PeriodicalDietCost/PeriodicalDietCostFilters.jsx
 * @description Collapsible date range and location/GPS filter card for Periodical Diet Cost.
 */

import React from "react";
import { ChevronDown, ChevronRight, LocateFixed } from "lucide-react";
import { formatLocationOptionLabel, recordLocationSelection } from "../../lib/locationTracker";

export default function PeriodicalDietCostFilters({
  autoLocationHint,
  cfg,
  currentCoords,
  detectingGps,
  error,
  filterCardRef,
  filtersCollapsed,
  fromDate,
  globalLocation,
  handleAutoDetectLocation,
  locationId,
  locations,
  setAutoLocationHint,
  setFiltersCollapsed,
  setFromDate,
  setLocationId,
  setPage,
  setToDate,
  summary,
  toDate,
  userChoseLocationRef,
}) {
  return (
    <>
      <div className="card form-stack" ref={filterCardRef} style={{ marginBottom: 14 }}>
        <button
          type="button"
          className="collapsible-form-toggle"
          aria-expanded={!filtersCollapsed}
          onClick={() => setFiltersCollapsed((v) => !v)}
          style={
            !filtersCollapsed
              ? { marginBottom: 10, gridColumn: "1 / -1" }
              : { gridColumn: "1 / -1" }
          }
        >
          <span className="collapsible-form-toggle-left">
            <span>Filters</span>
          </span>
          {filtersCollapsed ? <ChevronRight size={17} /> : <ChevronDown size={17} />}
        </button>
        {!filtersCollapsed ? (
          <>
            <div className="two-col">
              <label>
                <span
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                  }}
                >
                  <span>Location</span>
                  <button
                    type="button"
                    className="secondary"
                    style={{ padding: "2px 8px", fontSize: 11.5 }}
                    onClick={handleAutoDetectLocation}
                    disabled={globalLocation.isLocked || detectingGps || !locations.length}
                  >
                    <LocateFixed size={13} />
                    {detectingGps ? "Locating…" : "Auto GPS"}
                  </button>
                </span>
                <select
                  disabled={globalLocation.isLocked}
                  value={globalLocation.isLocked ? globalLocation.id : locationId}
                  onChange={(e) => {
                    if (globalLocation.isLocked) return;
                    const val = e.target.value;
                    userChoseLocationRef.current = Boolean(val);
                    setAutoLocationHint("");
                    setLocationId(val);
                    setPage(1);
                    if (val) {
                      void recordLocationSelection(val, {
                        coords: currentCoords,
                        source: "weekly_recipe_cost_select",
                      });
                    }
                  }}
                >
                  {locations.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {formatLocationOptionLabel(loc)}
                    </option>
                  ))}
                </select>
                {autoLocationHint ? (
                  <small style={{ color: "var(--muted)" }}>{autoLocationHint}</small>
                ) : null}
              </label>
              <div className="two-col">
                <label>
                  From date
                  <input
                    type="date"
                    value={fromDate}
                    onChange={(e) => {
                      setFromDate(e.target.value);
                      setPage(1);
                    }}
                  />
                </label>
                <label>
                  To date
                  <input
                    type="date"
                    value={toDate}
                    onChange={(e) => {
                      setToDate(e.target.value);
                      setPage(1);
                    }}
                  />
                </label>
              </div>
            </div>
          </>
        ) : null}
      </div>

      {error ? (
        <div className="error-notice" style={{ marginBottom: 14 }}>
          {error}
        </div>
      ) : null}

      <div className="summary-card" style={{ marginBottom: 14 }}>
        <div>
          <span>Overall Avg / Day</span>
          <strong>₹{Number(summary.overallAvgDailyCost || 0).toFixed(2)}</strong>
        </div>
        <div>
          <span>{cfg.latestCardLabel}</span>
          <strong>₹{Number(summary.latestWeekAvgDailyCost || 0).toFixed(2)}</strong>
        </div>
        <div>
          <span>Total Diet Cost</span>
          <strong>₹{Number(summary.totalCost || 0).toFixed(2)}</strong>
        </div>
        <div>
          <span>{cfg.countCardLabel}</span>
          <strong>{Number(summary.totalWeeks || 0)}</strong>
        </div>
      </div>
    </>
  );
}
