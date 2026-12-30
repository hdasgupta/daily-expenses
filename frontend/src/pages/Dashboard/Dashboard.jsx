/**
 * @file frontend/src/pages/Dashboard/Dashboard.jsx
 * @description React page component for Dashboard.
 * @exports getDashboardReports, Dashboard
 */

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  BarChart3,
  Calendar,
  CalendarDays,
  CalendarRange,
  ChartNoAxesColumn,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Filter,
  Layers3,
  MapPin,
  RefreshCw,
  RotateCcw,
  Save,
  Tags,
  Trash2,
  Users,
} from "lucide-react";
import { api } from "../../lib/api";
import SmartMultiSelect from "../../components/SmartMultiSelect/SmartMultiSelect";
import {
  findMatchingPresetId,
  readCachedDashboardFilters,
  readCachedDashboardPresets,
  writeCachedDashboardFilters,
  writeCachedDashboardPresets,
} from "../../lib/dashboardFilters";
import { useCollapsibleState } from "../../hooks/useCollapsiblePreference";
import { useStickyFilterBanner } from "../../hooks/useStickyFilterBanner";

const reports = [
  { key: "daily", label: "Daily report", icon: Calendar, help: "7 days · grouped by date" },
  { key: "weekly", label: "Weekly Report", icon: CalendarRange, help: "4 weeks · grouped by week" },
  {
    key: "monthly",
    label: "Monthly Report",
    icon: CalendarDays,
    help: "3 months · grouped by month",
  },
  {
    key: "yearly",
    label: "Yearly Report",
    icon: ChartNoAxesColumn,
    help: "2 years · grouped by year",
  },
  {
    key: "daily-category",
    label: "Daily report by Category",
    icon: Layers3,
    help: "7 days · date + category",
  },
  {
    key: "weekly-category",
    label: "Weekly report by Category",
    icon: Layers3,
    help: "4 weeks · week + category",
  },
  {
    key: "monthly-category",
    label: "Monthly report by Category",
    icon: Layers3,
    help: "3 months · month + category",
  },
  {
    key: "yearly-category",
    label: "Yearly report by Category",
    icon: Layers3,
    help: "2 years · year + category",
  },
  {
    key: "daily-survivor",
    label: "Daily report by Survivor",
    icon: Users,
    help: "7 days · date + survivor",
  },
  {
    key: "weekly-survivor",
    label: "Weekly report by Survivor",
    icon: Users,
    help: "4 weeks · week + survivor",
  },
  {
    key: "monthly-survivor",
    label: "Monthly report by Survivor",
    icon: Users,
    help: "3 months · month + survivor",
  },
  {
    key: "yearly-survivor",
    label: "Yearly report by Survivor",
    icon: Users,
    help: "2 years · year + survivor",
  },
  {
    key: "daily-survivor-category",
    label: "Daily report Survivor vs Category",
    icon: BarChart3,
    help: "7 days · date + survivor + category",
  },
  {
    key: "weekly-survivor-category",
    label: "Weekly report Survivor vs Category",
    icon: BarChart3,
    help: "4 weeks · week + survivor + category",
  },
  {
    key: "monthly-survivor-category",
    label: "Monthly report Survivor vs Category",
    icon: BarChart3,
    help: "3 months · month + survivor + category",
  },
  {
    key: "yearly-survivor-category",
    label: "Yearly report Survivor vs Category",
    icon: BarChart3,
    help: "2 years · year + survivor + category",
  },
];

const MATRIX_ROWS = [
  { id: "general", label: "General", suffix: "", icon: Calendar },
  { id: "category", label: "by Category", suffix: "-category", icon: Layers3 },
  { id: "survivor", label: "by Survivor", suffix: "-survivor", icon: Users },
  {
    id: "survivor-category",
    label: "Survivor vs Category",
    suffix: "-survivor-category",
    icon: BarChart3,
  },
];

const MATRIX_COLS = [
  { id: "daily", label: "Daily", sub: "7 days" },
  { id: "weekly", label: "Weekly", sub: "4 weeks" },
  { id: "monthly", label: "Monthly", sub: "3 months" },
  { id: "yearly", label: "Yearly", sub: "2 years" },
];

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

export function getDashboardReports() {
  return reports;
}

export default function Dashboard({ navigate, user }) {
  const reportByKey = new Map(reports.map((r) => [r.key, r]));

  const [categories, setCategories] = useState([]);
  const [survivors, setSurvivors] = useState([]);
  const [locations, setLocations] = useState([]);
  const [categoryFilters, setCategoryFilters] = useState(
    () => readCachedDashboardFilters(user?.id, "__home__").categories,
  );
  const [survivorFilters, setSurvivorFilters] = useState(
    () => readCachedDashboardFilters(user?.id, "__home__").survivors,
  );
  const [locationFilters, setLocationFilters] = useState(
    () => readCachedDashboardFilters(user?.id, "__home__").locations,
  );
  const [filterPresets, setFilterPresets] = useState(() => readCachedDashboardPresets(user?.id));
  const [selectedPresetId, setSelectedPresetId] = useState("");
  const [presetName, setPresetName] = useState("");
  const [savingPreset, setSavingPreset] = useState(false);
  const [applyingAll, setApplyingAll] = useState(false);

  const [filtersCollapsed, setFiltersCollapsed] = useCollapsibleState("dashboard-home", false);
  const filterCardRef = useRef(null);
  const { stickyHeaderOffset, showFloatingBanner } = useStickyFilterBanner(filterCardRef, [
    filtersCollapsed,
  ]);

  useEffect(() => {
    let cancelled = false;
    const cached = readCachedDashboardFilters(user?.id, "__home__");
    setCategoryFilters(cached.categories);
    setSurvivorFilters(cached.survivors);
    setLocationFilters(cached.locations);

    Promise.all([
      api("/meta/categories", { silent: true }).catch(() => []),
      api("/meta/survivors", { silent: true }).catch(() => []),
      api("/marketing-locations", { silent: true }).catch(() => []),
      api("/dashboard/filter-presets", { silent: true }).catch(() => []),
      api("/dashboard/filters-all", { silent: true }).catch(() => null),
    ]).then(([catData, survData, locData, presetList, allSaved]) => {
      if (cancelled) return;
      setCategories(asArray(catData));
      setSurvivors(asArray(survData));
      setLocations(asArray(locData));
      if (Array.isArray(presetList)) {
        setFilterPresets(presetList);
        writeCachedDashboardPresets(user?.id, presetList);
      }
      const byReport =
        allSaved && typeof allSaved.filtersByReport === "object" && allSaved.filtersByReport
          ? allSaved.filtersByReport
          : {};
      Object.entries(byReport).forEach(([rk, val]) => {
        writeCachedDashboardFilters(user?.id, rk, val);
      });
      if (allSaved?.latest) {
        const nextCat = Array.isArray(allSaved.latest.categories)
          ? allSaved.latest.categories.map(String).filter(Boolean)
          : [];
        const nextSurv = Array.isArray(allSaved.latest.survivors)
          ? allSaved.latest.survivors.map(String).filter(Boolean)
          : [];
        const nextLoc = Array.isArray(allSaved.latest.locations)
          ? allSaved.latest.locations.map(String).filter(Boolean)
          : [];
        setCategoryFilters(nextCat);
        setSurvivorFilters(nextSurv);
        setLocationFilters(nextLoc);
        writeCachedDashboardFilters(user?.id, "__home__", {
          categories: nextCat,
          survivors: nextSurv,
          locations: nextLoc,
        });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  useEffect(() => {
    const matchedId = findMatchingPresetId(
      filterPresets,
      categoryFilters,
      survivorFilters,
      locationFilters,
    );
    setSelectedPresetId(matchedId);
  }, [filterPresets, categoryFilters, survivorFilters, locationFilters]);

  const categoryOptions = useMemo(
    () => categories.map((c) => ({ id: String(c.id), label: c.name })),
    [categories],
  );

  const survivorOptions = useMemo(
    () => survivors.map((s) => ({ id: String(s.id), label: s.full_name })),
    [survivors],
  );

  const locationOptions = useMemo(
    () => locations.map((l) => ({ id: String(l.id), label: l.name })),
    [locations],
  );

  const updateHomeCache = (nextCategories, nextSurvivors, nextLocations = locationFilters) => {
    writeCachedDashboardFilters(user?.id, "__home__", {
      categories: nextCategories,
      survivors: nextSurvivors,
      locations: nextLocations,
    });
  };

  const handleCategoryFiltersChange = (nextCategories) => {
    setCategoryFilters(nextCategories);
    updateHomeCache(nextCategories, survivorFilters, locationFilters);
  };

  const handleSurvivorFiltersChange = (nextSurvivors) => {
    setSurvivorFilters(nextSurvivors);
    updateHomeCache(categoryFilters, nextSurvivors, locationFilters);
  };

  const handleLocationFiltersChange = (nextLocations) => {
    setLocationFilters(nextLocations);
    updateHomeCache(categoryFilters, survivorFilters, nextLocations);
  };

  const handleResetFilters = () => {
    setCategoryFilters([]);
    setSurvivorFilters([]);
    setLocationFilters([]);
    setSelectedPresetId("");
    updateHomeCache([], [], []);
  };

  const handleApplyPreset = (presetId) => {
    setSelectedPresetId(presetId);
    const chosen = filterPresets.find((p) => String(p.id) === String(presetId));
    if (!chosen) return;
    const nextCategories = Array.isArray(chosen.categories) ? chosen.categories.map(String) : [];
    const nextSurvivors = Array.isArray(chosen.survivors) ? chosen.survivors.map(String) : [];
    const nextLocations = Array.isArray(chosen.locations) ? chosen.locations.map(String) : [];
    setCategoryFilters(nextCategories);
    setSurvivorFilters(nextSurvivors);
    setLocationFilters(nextLocations);
    setPresetName(chosen.name || "");
    updateHomeCache(nextCategories, nextSurvivors, nextLocations);
  };

  const handleSavePreset = async (event) => {
    event.preventDefault();
    const cleanName = String(presetName || "").trim();
    if (!cleanName || savingPreset) return;
    setSavingPreset(true);
    try {
      const saved = await api("/dashboard/filter-presets", {
        method: "POST",
        body: JSON.stringify({
          name: cleanName,
          categories: categoryFilters,
          survivors: survivorFilters,
          locations: locationFilters,
        }),
        toast: { type: "success", message: `Saved filter "${cleanName}".` },
      });
      if (saved && saved.id) {
        setFilterPresets((prev) => {
          const filtered = prev.filter(
            (p) => String(p.id) !== String(saved.id) && p.name !== saved.name,
          );
          const next = [...filtered, saved].sort((a, b) => a.name.localeCompare(b.name));
          writeCachedDashboardPresets(user?.id, next);
          return next;
        });
        setSelectedPresetId(String(saved.id));
      }
    } finally {
      setSavingPreset(false);
    }
  };

  const handleDeletePreset = async () => {
    if (!selectedPresetId) return;
    const target = filterPresets.find((p) => String(p.id) === String(selectedPresetId));
    await api(`/dashboard/filter-presets/${encodeURIComponent(selectedPresetId)}`, {
      method: "DELETE",
      toast: { type: "success", message: `Removed filter "${target?.name || "preset"}".` },
    });
    setFilterPresets((prev) => {
      const next = prev.filter((p) => String(p.id) !== String(selectedPresetId));
      writeCachedDashboardPresets(user?.id, next);
      return next;
    });
    setSelectedPresetId("");
  };

  const handleApplyToAll = async () => {
    if (applyingAll) return;
    const payload = {
      categories: Array.isArray(categoryFilters) ? categoryFilters.map(String).filter(Boolean) : [],
      survivors: Array.isArray(survivorFilters) ? survivorFilters.map(String).filter(Boolean) : [],
      locations: Array.isArray(locationFilters) ? locationFilters.map(String).filter(Boolean) : [],
    };
    const hasAny =
      payload.categories.length > 0 ||
      payload.survivors.length > 0 ||
      payload.locations.length > 0;
    setApplyingAll(true);
    try {
      await api("/dashboard/filters-all", {
        method: "PUT",
        body: JSON.stringify({
          reportKeys: reports.map((r) => r.key),
          ...payload,
        }),
        toast: {
          type: "success",
          message: hasAny
            ? `Applied selected filters to all ${reports.length} dashboard reports.`
            : `Cleared filters across all ${reports.length} dashboard reports.`,
        },
      });
      reports.forEach((r) => writeCachedDashboardFilters(user?.id, r.key, payload));
      updateHomeCache(payload.categories, payload.survivors, payload.locations);
    } finally {
      setApplyingAll(false);
    }
  };

  return (
    <section className="dashboard-home-section">
      {showFloatingBanner && (categoryFilters.length > 0 || survivorFilters.length > 0 || locationFilters.length > 0) ? (
        <div
          className="report-sticky-filter-banner"
          style={{ top: `${stickyHeaderOffset + 6}px` }}
          role="status"
          aria-live="polite"
        >
          <span className="report-sticky-filter-summary">
            <span>
              <strong>Filters:</strong>{" "}
              {categoryFilters.length
                ? `${categoryFilters.length} ${categoryFilters.length === 1 ? "category" : "categories"}`
                : "All categories"}{" "}
              ·{" "}
              {survivorFilters.length
                ? `${survivorFilters.length} ${survivorFilters.length === 1 ? "survivor" : "survivors"}`
                : "All survivors"}{" "}
              ·{" "}
              {locationFilters.length
                ? `${locationFilters.length} ${locationFilters.length === 1 ? "location" : "locations"}`
                : "All locations"}
            </span>
          </span>
          <button
            type="button"
            className="report-sticky-clear-btn"
            onClick={(e) => {
              e.stopPropagation();
              handleResetFilters();
            }}
          >
            Clear
          </button>
        </div>
      ) : null}

      <div className="page-heading">
        <div>
          <h1>Dashboard</h1>
          <p>Select a predefined report to open its detailed dashboard.</p>
        </div>
        <button className="secondary" type="button" onClick={() => window.location.reload()}>
          <RefreshCw size={17} /> Refresh
        </button>
      </div>

      <div className="card dashboard-detail-filter-card" ref={filterCardRef}>
        <div className="dashboard-detail-filter-header">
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
                Select categories and survivors and click Apply to all to update every dashboard
                detail report
              </small>
            </div>
          </div>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <button
              type="button"
              className="primary"
              onClick={handleApplyToAll}
              disabled={applyingAll}
              title="Apply selected filters to all dashboard detail pages"
            >
              <CheckCheck size={15} />
              {applyingAll ? "Applying…" : "Apply to all"}
            </button>
            {categoryFilters.length > 0 || survivorFilters.length > 0 || locationFilters.length > 0 ? (
              <button
                type="button"
                className="secondary dashboard-filter-clear-btn"
                onClick={handleResetFilters}
              >
                <RotateCcw size={14} />
                Reset filters ({categoryFilters.length + survivorFilters.length + locationFilters.length})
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
                    (categoryFilters.length === 0 && survivorFilters.length === 0)
                  }
                >
                  <Save size={15} /> {savingPreset ? "Saving…" : "Save filter"}
                </button>
              </form>
            </div>
          </>
        ) : null}
      </div>

      <div className="card dashboard-home-card">
        <div className="table-scroll">
          <table className="data-table dashboard-matrix-table">
            <thead>
              <tr>
                <th>Report Type</th>
                {MATRIX_COLS.map((col) => (
                  <th key={col.id} style={{ textAlign: "center" }}>
                    <div>{col.label}</div>
                    <small style={{ fontWeight: 500, color: "var(--muted)" }}>{col.sub}</small>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {MATRIX_ROWS.map((row) => {
                const RowIcon = row.icon;
                return (
                  <tr key={row.id}>
                    <td className="dashboard-matrix-type-col">
                      <span className="dashboard-matrix-type-inner">
                        <RowIcon size={15} style={{ color: "var(--primary)", flexShrink: 0 }} />
                        <strong>{row.label}</strong>
                      </span>
                    </td>
                    {MATRIX_COLS.map((col) => {
                      const key = `${col.id}${row.suffix}`;
                      const report = reportByKey.get(key);
                      if (!report) return <td key={col.id} />;
                      return (
                        <td key={col.id} style={{ textAlign: "center" }}>
                          <button
                            type="button"
                            className="icon-button soft dashboard-matrix-link-btn"
                            title={report.label}
                            aria-label={`Open ${report.label}`}
                            onClick={() => navigate(`/dashboard/report/${report.key}`)}
                          >
                            <ExternalLink size={16} />
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
