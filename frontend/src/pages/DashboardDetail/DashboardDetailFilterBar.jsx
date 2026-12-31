/**
 * @file frontend/src/pages/DashboardDetail/DashboardDetailFilterBar.jsx
 * @description Collapsible preset, category, and survivor smart-filter card for Dashboard Detail.
 */

import React from "react";
import { ChevronDown, ChevronRight, Filter, MapPin, RotateCcw, Save, Tags, Trash2, Users } from "lucide-react";
import SmartMultiSelect from "../../components/SmartMultiSelect/SmartMultiSelect";

export default function DashboardDetailFilterBar({
  categoryFilters,
  categoryOptions,
  filterCardRef,
  filterPresets,
  filtersCollapsed,
  handleApplyPreset,
  handleCategoryFiltersChange,
  handleDeletePreset,
  handleLocationFiltersChange,
  handleResetFilters,
  handleSavePreset,
  handleSurvivorFiltersChange,
  locationFilters = [],
  locationLocked = false,
  locationOptions = [],
  presetName,
  report,
  savingPreset,
  selectedPresetId,
  setFiltersCollapsed,
  setPresetName,
  survivorFilters,
  survivorOptions,
}) {
  return (
      <div className="card dashboard-detail-filter-bar" ref={filterCardRef}>
        <div className="dashboard-detail-filter-head">
          <div
            className="dashboard-detail-filter-title"
            role="button"
            tabIndex={0}
            aria-expanded={!filtersCollapsed}
            onClick={() => setFiltersCollapsed((v) => !v)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                setFiltersCollapsed((v) => !v);
              }
            }}
            style={{ cursor: "pointer" }}
          >
            <span className="dashboard-detail-filter-icon">
              <Filter size={15} />
            </span>
            <div>
              <strong>Smart Instant Filters</strong>
              <small>
                Filter chart & summary table in real time across multiple categories and survivors
              </small>
            </div>
          </div>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            {categoryFilters.length > 0 || survivorFilters.length > 0 || (!locationLocked && locationFilters.length > 0) ? (
              <button
                type="button"
                className="secondary dashboard-filter-clear-btn"
                onClick={handleResetFilters}
              >
                <RotateCcw size={14} />
                Reset filters ({categoryFilters.length + survivorFilters.length + (locationLocked ? 0 : locationFilters.length)})
              </button>
            ) : null}
            <button
              type="button"
              className="secondary"
              style={{ padding: "5px 9px" }}
              onClick={() => setFiltersCollapsed((v) => !v)}
              aria-expanded={!filtersCollapsed}
              title={filtersCollapsed ? "Expand filters" : "Collapse filters"}
            >
              {filtersCollapsed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
            </button>
          </div>
        </div>

        {!filtersCollapsed ? (
          <>
            <div className="dashboard-detail-filter-grid">
              <SmartMultiSelect
                label="Categories"
                icon={Tags}
                placeholder="All categories included — click to select…"
                options={categoryOptions}
                selectedIds={categoryFilters}
                onChange={handleCategoryFiltersChange}
              />

              <SmartMultiSelect
                label="Survivors"
                icon={Users}
                placeholder="All survivors included — click to select…"
                options={survivorOptions}
                selectedIds={survivorFilters}
                onChange={handleSurvivorFiltersChange}
              />

              <SmartMultiSelect
                label="Locations"
                icon={MapPin}
                placeholder="All locations included — click to select…"
                options={locationOptions}
                selectedIds={locationFilters}
                onChange={handleLocationFiltersChange}
                disabled={locationLocked}
                disabledHint={locationLocked ? "Locked by Settings location filter" : ""}
              />
            </div>

            <div
              className="dashboard-detail-preset-bar"
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: "10px",
                alignItems: "center",
                marginTop: "12px",
                paddingTop: "12px",
                borderTop: "1px solid var(--line, #d6e4ef)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "6px", flex: "1 1 220px" }}>
                <select
                  value={selectedPresetId}
                  onChange={(e) => handleApplyPreset(e.target.value)}
                  aria-label="Restore saved filter preset"
                  style={{ flex: 1, minWidth: 0 }}
                >
                  <option value="">Restore saved filter…</option>
                  {filterPresets.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.name} ({preset.categories?.length || 0} cat,{" "}
                      {preset.survivors?.length || 0} surv)
                    </option>
                  ))}
                </select>
                {selectedPresetId ? (
                  <button
                    type="button"
                    className="secondary"
                    onClick={handleDeletePreset}
                    title="Delete selected filter preset"
                    aria-label="Delete selected filter preset"
                    style={{ padding: "8px 10px", color: "var(--danger, #dc2626)" }}
                  >
                    <Trash2 size={15} />
                  </button>
                ) : null}
              </div>

              <form
                onSubmit={handleSavePreset}
                style={{ display: "flex", alignItems: "center", gap: "6px", flex: "1 1 260px" }}
              >
                <input
                  type="text"
                  maxLength={150}
                  value={presetName}
                  onChange={(e) => setPresetName(e.target.value)}
                  placeholder="Save filter name (e.g. Food & Medicine)…"
                  aria-label="Filter preset name"
                  style={{ flex: 1, minWidth: 0 }}
                />
                <button
                  type="submit"
                  className="secondary"
                  disabled={
                    savingPreset ||
                    !String(presetName || "").trim() ||
                    (categoryFilters.length === 0 && survivorFilters.length === 0 && locationFilters.length === 0)
                  }
                >
                  <Save size={15} /> {savingPreset ? "Saving…" : "Save filter"}
                </button>
              </form>
            </div>
          </>
        ) : null}
      </div>
  );
}
