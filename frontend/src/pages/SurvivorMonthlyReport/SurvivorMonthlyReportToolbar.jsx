/**
 * @file frontend/src/pages/SurvivorMonthlyReport/SurvivorMonthlyReportToolbar.jsx
 * @description Collapsible month navigation and location/GPS filter bar for Survivor Monthly Report.
 */

import React from "react";
import { ChevronDown, ChevronRight, LocateFixed } from "lucide-react";
import { formatLocationOptionLabel, recordLocationSelection } from "../../lib/locationTracker";
import { todayKolkata } from "../../utils/dates";

export default function SurvivorMonthlyReportToolbar({
  filterCardRef,
  filtersCollapsed,
  setFiltersCollapsed,
  month,
  setMonth,
  shiftMonth,
  currentMonthYm,
  triggerMonthSwipe,
  locations,
  locationId,
  setLocationId,
  globalLocation,
  userChoseLocationRef,
  currentCoords,
  setAutoLocationHint,
  handleUseGps,
  detectingGps,
  autoLocationHint,
}) {
  return (
      <div className="card smr-toolbar" ref={filterCardRef}>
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
            <label>
              <span
                style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}
              >
                <span>Location</span>
                <button
                  type="button"
                  className="secondary"
                  style={{ padding: "2px 7px", fontSize: "11px" }}
                  disabled={globalLocation.isLocked || detectingGps || !locations.length}
                  onClick={() => void handleUseGps()}
                >
                  <LocateFixed size={12} /> {detectingGps ? "…" : "GPS"}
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
                  if (val) {
                    void recordLocationSelection(val, {
                      coords: currentCoords,
                      source: "survivor_monthly_report_select",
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

            <label>
              <span>Select Month</span>
              <input
                type="month"
                value={month}
                max={todayKolkata().slice(0, 7)}
                onChange={(e) => setMonth(e.target.value || todayKolkata().slice(0, 7))}
              />
            </label>

            <div className="date-nav-row smr-toolbar-nav" style={{ marginTop: 0 }}>
              <button
                type="button"
                className="secondary date-nav-btn"
                onClick={() => triggerMonthSwipe("prev", () => setMonth((m) => shiftMonth(m, -1)))}
              >
                Previous month
              </button>
              <button
                type="button"
                className="secondary date-nav-btn"
                disabled={month === currentMonthYm}
                onClick={() => {
                  if (month !== currentMonthYm) {
                    triggerMonthSwipe(currentMonthYm > month ? "next" : "prev", () =>
                      setMonth(currentMonthYm),
                    );
                  }
                }}
              >
                This month
              </button>
            </div>
          </>
        ) : null}
      </div>
  );
}
