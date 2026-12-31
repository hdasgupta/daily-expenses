/**
 * @file frontend/src/pages/RecipeList/RecipeListFilterCard.jsx
 * @description Collapsible date range, quick preset, and location filter card for Recipe List.
 */

import React from "react";
import { CalendarDays, ChevronDown, ChevronUp, MapPin, RefreshCw } from "lucide-react";

export default function RecipeListFilterCard({
  autoLocationHint,
  endDate,
  error,
  filterCardRef,
  filtersOpen,
  globalLocation,
  handlePreset,
  loadPreview,
  loading,
  locationId,
  locations,
  selectedLocationName,
  setAutoLocationHint,
  setEndDate,
  setFiltersOpen,
  setLocationId,
  setStartDate,
  shortEndLabel,
  shortStartLabel,
  startDate,
  userChoseLocationRef,
}) {
  return (
      <div ref={filterCardRef} className="card">
        <button
          type="button"
          className="collapsible-form-toggle"
          onClick={() => setFiltersOpen((prev) => !prev)}
          aria-expanded={filtersOpen}
          aria-label={filtersOpen ? "Collapse filters" : "Expand filters"}
          style={{ marginBottom: filtersOpen ? "14px" : 0 }}
        >
          <span className="section-label" style={{ marginBottom: 0 }}>
            Filters
          </span>
          <span className="collapsible-form-toggle-left">
            {!filtersOpen ? (
              <span className="collapsible-form-toggle-hint">
                {`${selectedLocationName ? `${selectedLocationName} · ` : ""}${shortStartLabel} – ${shortEndLabel}`}
              </span>
            ) : null}
            {filtersOpen ? <ChevronUp size={17} /> : <ChevronDown size={17} />}
          </span>
        </button>

        {filtersOpen && (
          <>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
                gap: "12px",
                alignItems: "end",
              }}
            >
              <label style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
                  <MapPin size={14} />
                  Location
                </span>
                <select
                  disabled={globalLocation.isLocked}
                  value={globalLocation.isLocked ? globalLocation.id : locationId}
                  onChange={(e) => {
                    if (globalLocation.isLocked) return;
                    userChoseLocationRef.current = true;
                    setLocationId(e.target.value);
                    setAutoLocationHint("");
                  }}
                >
                  {locations.length === 0 ? (
                    <option value="">Loading locations…</option>
                  ) : (
                    locations.map((loc) => (
                      <option key={loc.id} value={String(loc.id)}>
                        {loc.name}
                      </option>
                    ))
                  )}
                </select>
              </label>

              <label style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
                  <CalendarDays size={14} />
                  Start Date
                </span>
                <input
                  type="date"
                  value={startDate}
                  max={endDate || undefined}
                  onChange={(e) => setStartDate(e.target.value)}
                />
              </label>

              <label style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
                  <CalendarDays size={14} />
                  End Date
                </span>
                <input
                  type="date"
                  value={endDate}
                  min={startDate || undefined}
                  onChange={(e) => setEndDate(e.target.value)}
                />
              </label>

              <button
                type="button"
                className="secondary"
                disabled={loading}
                onClick={() => void loadPreview()}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "6px",
                  height: "40px",
                }}
              >
                <RefreshCw size={15} />
                {loading ? "Loading…" : "Refresh Preview"}
              </button>
            </div>

            {autoLocationHint && (
              <p className="muted" style={{ margin: "8px 0 0" }}>
                {autoLocationHint}
              </p>
            )}

            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: "8px",
                marginTop: "12px",
              }}
            >
              {[
                ["past-7", "Past 7 Days"],
                ["next-7", "Next 7 Days"],
                ["this-week", "This Week"],
                ["next-week", "Next Week"],
                ["this-month", "This Month"],
                ["last-30", "Last 30 Days"],
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className="secondary"
                  onClick={() => handlePreset(key)}
                >
                  {label}
                </button>
              ))}
            </div>

            {error && (
              <div className="notice error" style={{ marginTop: "12px" }}>
                {error}
              </div>
            )}
          </>
        )}
      </div>
  );
}
