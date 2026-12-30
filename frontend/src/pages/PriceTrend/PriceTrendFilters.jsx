/**
 * @file frontend/src/pages/PriceTrend/PriceTrendFilters.jsx
 * @description Collapsible filter controls (category, item, unit, location + GPS) for Price Trend.
 */

import React from "react";
import { ChevronDown, ChevronRight, LocateFixed } from "lucide-react";
import { formatLocationOptionLabel } from "../../lib/locationTracker";

export default function PriceTrendFilters({
  filterCardRef,
  filtersCollapsed,
  setFiltersCollapsed,
  categories,
  categoryId,
  handleCategoryChange,
  items,
  itemId,
  handleItemChange,
  units,
  unitId,
  setUnitId,
  locations,
  locationId,
  setLocationId,
  globalLocation,
  userChoseLocationRef,
  setAutoLocationHint,
  handleAutoDetectLocation,
  detectingGps,
  autoLocationHint,
}) {
  return (
      <div className="card price-trend-filters" ref={filterCardRef}>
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
                className="location-label-row"
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 6,
                }}
              >
                <span>Location</span>
                <button
                  type="button"
                  className="secondary"
                  style={{ padding: "2px 7px", fontSize: 11 }}
                  onClick={handleAutoDetectLocation}
                  disabled={globalLocation.isLocked || detectingGps || !locations.length}
                  title="Auto-select nearest GPS location"
                >
                  <LocateFixed size={12} />
                  {detectingGps ? "Locating…" : "Auto GPS"}
                </button>
              </span>
              <select
                disabled={globalLocation.isLocked}
                value={globalLocation.isLocked ? globalLocation.id : locationId}
                onChange={(e) => {
                  if (globalLocation.isLocked) return;
                  userChoseLocationRef.current = Boolean(e.target.value);
                  setAutoLocationHint("");
                  setLocationId(e.target.value);
                }}
              >
                {locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {formatLocationOptionLabel(loc)}
                  </option>
                ))}
              </select>
              {autoLocationHint ? (
                <small className="field-note" style={{ color: "var(--primary)" }}>
                  {autoLocationHint}
                </small>
              ) : null}
            </label>

            <label>
              Category
              <select value={categoryId} onChange={(e) => handleCategoryChange(e.target.value)}>
                <option value="">Choose category</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </label>

            <label>
              Item
              <select
                value={itemId}
                onChange={(e) => handleItemChange(e.target.value)}
                disabled={!categoryId}
              >
                <option value="">{categoryId ? "Choose item" : "Select category first"}</option>
                {items.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>

            <label>
              Unit (1 unit price)
              <select value={unitId} onChange={(e) => setUnitId(e.target.value)}>
                <option value="">Choose unit</option>
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            </label>
          </>
        ) : null}
      </div>
  );
}
