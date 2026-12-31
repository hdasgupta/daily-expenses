/**
 * @file frontend/src/pages/MarketingVsRecipe/MvrFilterCard.jsx
 * @description Collapsible week navigation and location/GPS filter card for Marketing vs Recipe.
 */

import React from "react";
import {
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  LocateFixed,
  MapPin,
  RotateCcw,
} from "lucide-react";
import { formatLocationOptionLabel } from "../../lib/locationTracker";
import { formatDateKolkata, shiftIsoDate } from "../../utils/dates";

export default function MvrFilterCard({
  anchorDate,
  autoLocationHint,
  filterCardRef,
  filtersCollapsed,
  globalLocation,
  gpsDetecting,
  handleLocationChange,
  isCurrentWeek,
  jumpToThisWeek,
  locationId,
  locations,
  refreshGpsLocation,
  selectedLocationName,
  setAnchorDate,
  setFiltersCollapsed,
  triggerWeekSwipe,
  weekEnd,
  weekStart,
}) {
  return (
      <div className="card mvr-filter-card" ref={filterCardRef}>
        <div className="mvr-header-row">
          <span className="section-label" style={{ marginBottom: 0 }}>
            Filters
          </span>
          <button
            type="button"
            className="secondary"
            onClick={() => setFiltersCollapsed((prev) => !prev)}
            aria-expanded={!filtersCollapsed}
            title={filtersCollapsed ? "Show filters" : "Hide filters"}
          >
            {filtersCollapsed ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
            <span>{filtersCollapsed ? "Show Filters" : "Hide Filters"}</span>
          </button>
        </div>

        {filtersCollapsed ? (
          <div className="mvr-hint muted">
            Next 7 Days: <strong>{formatDateKolkata(weekStart)}</strong> to{" "}
            <strong>{formatDateKolkata(weekEnd)}</strong> · {selectedLocationName}
          </div>
        ) : (
          <div className="mvr-controls-grid">
            <div className="mvr-control-group">
              <label htmlFor="mvr-location-select">
                <MapPin size={14} /> Location (Auto-selected by GPS)
              </label>
              <div className="mvr-location-row">
                <select
                  id="mvr-location-select"
                  disabled={globalLocation.isLocked}
                  value={globalLocation.isLocked ? globalLocation.id : locationId}
                  onChange={(e) => {
                    if (globalLocation.isLocked) return;
                    handleLocationChange(e.target.value);
                  }}
                >
                  {locations.map((loc) => (
                    <option key={loc.id} value={String(loc.id)}>
                      {formatLocationOptionLabel(loc)}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="icon-button"
                  onClick={() => void refreshGpsLocation()}
                  disabled={globalLocation.isLocked || gpsDetecting}
                  title="Detect location via GPS"
                  aria-label="Detect location via GPS"
                >
                  <LocateFixed size={16} className={gpsDetecting ? "spin" : ""} />
                </button>
              </div>
              {autoLocationHint ? <span className="mvr-hint muted">{autoLocationHint}</span> : null}
            </div>

            <div className="mvr-control-group">
              <label>
                <Calendar size={14} /> Date Range (Next 7 Days)
              </label>
              <div
                className="mvr-hint"
                style={{
                  padding: "0.55rem 0.75rem",
                  borderRadius: "10px",
                  border: "1px solid var(--line)",
                  background: "var(--soft)",
                }}
              >
                <strong>{formatDateKolkata(weekStart)}</strong> to{" "}
                <strong>{formatDateKolkata(weekEnd)}</strong> · {selectedLocationName}
              </div>
            </div>
          </div>
        )}
      </div>
  );
}
