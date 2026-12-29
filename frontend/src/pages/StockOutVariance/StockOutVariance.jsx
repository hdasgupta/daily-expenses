/**
 * @file frontend/src/pages/StockOutVariance/StockOutVariance.jsx
 * @description React page component for Stock Out Variance.
 * @exports StockOutVariance
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useGlobalLocationFilter } from "../../hooks/useGlobalLocationFilter";
import {
  AlertTriangle,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Download,
  Filter,
  GitCompareArrows,
  LocateFixed,
  RefreshCw,
  Search,
} from "lucide-react";
import { api, showToast } from "../../lib/api";
import { saveOrOpenBlob } from "../../lib/download";
import { buildPlannedVsActualHtml } from "../../lib/plannedVsActualHtml";
import {
  describeAutoMatchReason,
  fetchLocationsWithGps,
  formatLocationOptionLabel,
  getCurrentGpsPosition,
  isValidCoordinates,
  recordLocationSelection,
} from "../../lib/locationTracker";
import "./stockOutVariance.css";

const PERIOD_OPTIONS = [
  { key: "daily", label: "Daily (7 days)", unit: "day", count: 7 },
  { key: "weekly", label: "Weekly (4 weeks)", unit: "week", count: 4 },
  { key: "monthly", label: "Monthly (3 months)", unit: "month", count: 3 },
  { key: "yearly", label: "Yearly (2 years)", unit: "year", count: 2 },
];

const DEFAULT_THRESHOLD_PCT = 20;

function toLocalIso(dt) {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, "0");
  const d = String(dt.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function getDateRangeForPeriod(periodKey) {
  const end = new Date();
  const start = new Date(end);
  if (periodKey === "daily") {
    start.setDate(end.getDate() - 6);
  } else if (periodKey === "weekly") {
    start.setDate(end.getDate() - 27);
  } else if (periodKey === "monthly") {
    start.setMonth(end.getMonth() - 3);
    start.setDate(start.getDate() + 1);
  } else if (periodKey === "yearly") {
    start.setFullYear(end.getFullYear() - 2);
    start.setDate(start.getDate() + 1);
  } else {
    start.setDate(end.getDate() - 6);
  }
  return {
    startDate: toLocalIso(start),
    endDate: toLocalIso(end),
  };
}

function formatRs(val) {
  if (val == null || !Number.isFinite(Number(val))) return "—";
  const num = Number(val);
  const sign = num < 0 ? "-" : "";
  return `${sign}₹${Math.abs(num).toFixed(2)}`;
}

function formatSignedRs(val) {
  if (val == null || !Number.isFinite(Number(val))) return "—";
  const num = Number(val);
  const sign = num > 0 ? "+" : num < 0 ? "-" : "";
  return `${sign}₹${Math.abs(num).toFixed(2)}`;
}

function formatQty(val, unit) {
  if (val == null || !Number.isFinite(Number(val))) return "—";
  const num = Number(val);
  return `${num}${unit ? ` ${unit}` : ""}`;
}

function formatSignedQty(val, unit) {
  if (val == null || !Number.isFinite(Number(val))) return "—";
  const num = Number(val);
  const sign = num > 0 ? "+" : "";
  return `${sign}${num}${unit ? ` ${unit}` : ""}`;
}

const STATUS_LABELS = {
  over: "Over Used",
  under: "Under Used",
  unplanned: "Unplanned",
  unused: "Unused Planned",
  unit_mismatch: "Unit Mismatch",
  ok: "On Target",
  not_cooked: "Not Cooked",
  no_plan: "No Plan",
};

export default function StockOutVariance() {
  const initialRange = useMemo(() => getDateRangeForPeriod("daily"), []);
  const [period, setPeriod] = useState("daily");
  const [startDate, setStartDate] = useState(initialRange.startDate);
  const [endDate, setEndDate] = useState(initialRange.endDate);
  const [locations, setLocations] = useState([]);
  const globalLocation = useGlobalLocationFilter();
  const [locationId, setLocationId] = useState(() =>
    globalLocation.isLocked ? globalLocation.id : "",
  );
  useEffect(() => {
    if (!globalLocation.isLocked) return;
    setAutoLocationHint("Locked by Settings location filter");
    setLocationId((prev) => (prev === globalLocation.id ? prev : globalLocation.id));
  }, [globalLocation.isLocked, globalLocation.id]);
  const [currentCoords, setCurrentCoords] = useState(null);
  const [autoLocationHint, setAutoLocationHint] = useState("");
  const [detectingGps, setDetectingGps] = useState(false);
  const userChoseLocationRef = useRef(false);
  const [locationReady, setLocationReady] = useState(false);

  const [thresholdPct, setThresholdPct] = useState(String(DEFAULT_THRESHOLD_PCT));
  const [statusFilter, setStatusFilter] = useState("attention");
  const [search, setSearch] = useState("");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [expandedKeys, setExpandedKeys] = useState(() => new Set());
  const [filtersCollapsed, setFiltersCollapsed] = useState(false);
  const [kpisCollapsed, setKpisCollapsed] = useState(false);
  const [breakdownCollapsed, setBreakdownCollapsed] = useState(false);

  const handlePeriodChange = (nextPeriod) => {
    const nextRange = getDateRangeForPeriod(nextPeriod);
    setPeriod(nextPeriod);
    setStartDate(nextRange.startDate);
    setEndDate(nextRange.endDate);
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const gpsBundle = await fetchLocationsWithGps({ silent: true, fastInitial: true }).catch(
          () => null,
        );
        if (cancelled) return;
        const locs = Array.isArray(gpsBundle?.locations) ? gpsBundle.locations : [];
        if (locs.length) setLocations(locs);
        if (isValidCoordinates(gpsBundle?.coords)) setCurrentCoords(gpsBundle.coords);
        if (!userChoseLocationRef.current && gpsBundle?.bestLocation?.id != null) {
          setLocationId(String(gpsBundle.bestLocation.id));
          setAutoLocationHint(describeAutoMatchReason(gpsBundle.bestLocation));
        }
      } finally {
        if (!cancelled) setLocationReady(true);
      }

      if (!cancelled && !userChoseLocationRef.current) {
        getCurrentGpsPosition({ timeout: 6000 })
          .then(async (liveCoords) => {
            if (cancelled || !isValidCoordinates(liveCoords) || userChoseLocationRef.current)
              return;
            setCurrentCoords(liveCoords);
            const refreshed = await fetchLocationsWithGps({
              coords: liveCoords,
              silent: true,
            }).catch(() => null);
            if (cancelled || userChoseLocationRef.current) return;
            if (Array.isArray(refreshed?.locations) && refreshed.locations.length) {
              setLocations(refreshed.locations);
            }
            if (refreshed?.bestLocation?.id != null) {
              setLocationId(String(refreshed.bestLocation.id));
              setAutoLocationHint(describeAutoMatchReason(refreshed.bestLocation));
            }
          })
          .catch(() => {});
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleUseGps = async () => {
    setDetectingGps(true);
    try {
      const coords = await getCurrentGpsPosition({ timeout: 8000 });
      if (!isValidCoordinates(coords)) {
        showToast("error", "Could not get GPS coordinates.");
        return;
      }
      setCurrentCoords(coords);
      const refreshed = await fetchLocationsWithGps({ coords, silent: true });
      const locs = Array.isArray(refreshed?.locations) ? refreshed.locations : [];
      if (locs.length) setLocations(locs);
      if (refreshed?.bestLocation?.id != null) {
        userChoseLocationRef.current = false;
        setLocationId(String(refreshed.bestLocation.id));
        setAutoLocationHint(describeAutoMatchReason(refreshed.bestLocation));
        showToast("success", `Nearest location selected: ${refreshed.bestLocation.name}`);
      }
    } catch (err) {
      showToast("error", err?.message || "GPS location detection failed");
    } finally {
      setDetectingGps(false);
    }
  };

  const handleLocationChange = (val) => {
    userChoseLocationRef.current = true;
    setAutoLocationHint("");
    setLocationId(val);
    if (val) {
      void recordLocationSelection(val, {
        coords: currentCoords,
        source: "stock_out_variance",
      });
    }
  };

  const loadVariance = useCallback(async () => {
    if (!locationReady) return;
    setLoading(true);
    setError("");
    try {
      const qs = new URLSearchParams({
        mode: "stock-out-variance",
        startDate,
        endDate,
        thresholdPct: String(
          Number(thresholdPct) > 0 ? Number(thresholdPct) : DEFAULT_THRESHOLD_PCT,
        ),
      });
      if (locationId) qs.set("locationId", locationId);
      const res = await api(`/inventory?${qs.toString()}`, {
        silent: false,
        loadingMessage: "Calculating cooked vs. planned variance…",
      });
      setData(res || null);
      if (!locations.length && Array.isArray(res?.locations) && res.locations.length) {
        setLocations(res.locations);
      }
      setExpandedKeys(new Set());
    } catch (err) {
      const msg = err?.message || "Failed to load variance insights.";
      setError(msg);
      showToast("error", msg);
    } finally {
      setLoading(false);
    }
  }, [locationReady, startDate, endDate, locationId, thresholdPct, locations.length]);

  useEffect(() => {
    void loadVariance();
  }, [loadVariance]);

  const toggleExpanded = (key) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const filteredRecipes = useMemo(() => {
    const list = Array.isArray(data?.recipes) ? data.recipes : [];
    const q = search.trim().toLowerCase();
    return list.filter((rec) => {
      if (statusFilter === "attention" && !rec.needsAttention) return false;
      if (
        ["over", "under", "unplanned", "unused", "ok", "not_cooked", "no_plan"].includes(
          statusFilter,
        )
      ) {
        if (statusFilter === "over" && rec.overallStatus !== "over" && !rec.counts?.over) {
          return false;
        } else if (
          statusFilter === "under" &&
          rec.overallStatus !== "under" &&
          !rec.counts?.under
        ) {
          return false;
        } else if (
          statusFilter === "unplanned" &&
          rec.overallStatus !== "unplanned" &&
          !rec.counts?.unplanned
        ) {
          return false;
        } else if (
          statusFilter === "unused" &&
          rec.overallStatus !== "unused" &&
          !rec.counts?.unused
        ) {
          return false;
        } else if (["ok", "not_cooked", "no_plan"].includes(statusFilter)) {
          if (rec.overallStatus !== statusFilter) return false;
        }
      }
      if (!q) return true;
      if (
        String(rec.recipeName || "")
          .toLowerCase()
          .includes(q)
      )
        return true;
      return (rec.items || []).some((it) =>
        String(it.itemName || "")
          .toLowerCase()
          .includes(q),
      );
    });
  }, [data, statusFilter, search]);

  const allVisibleExpanded =
    filteredRecipes.length > 0 && filteredRecipes.every((r) => expandedKeys.has(r.recipeKey));

  const toggleAllExpanded = () => {
    if (allVisibleExpanded) {
      setExpandedKeys(new Set());
    } else {
      setExpandedKeys(new Set(filteredRecipes.map((r) => r.recipeKey)));
    }
  };

  const filterCardRef = useRef(null);
  const [showStickyFilters, setShowStickyFilters] = useState(false);
  const [stickyTopOffset, setStickyTopOffset] = useState(64);

  useEffect(() => {
    const headerEl = document.querySelector(".site-header");
    const updateSticky = () => {
      const h = headerEl ? Math.round(headerEl.getBoundingClientRect().height || 0) : 64;
      const topOffset = h > 0 ? h : 64;
      setStickyTopOffset(topOffset);
      const cardEl = filterCardRef.current;
      if (!cardEl) {
        setShowStickyFilters(false);
        return;
      }
      const rect = cardEl.getBoundingClientRect();
      setShowStickyFilters(rect.bottom <= topOffset + 2);
    };
    updateSticky();
    let ro = null;
    if (headerEl && typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(updateSticky);
      ro.observe(headerEl);
    }
    window.addEventListener("scroll", updateSticky, { passive: true });
    window.addEventListener("resize", updateSticky, { passive: true });
    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener("scroll", updateSticky);
      window.removeEventListener("resize", updateSticky);
    };
  }, []);

  const scrollToFilters = () => {
    filterCardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const summary = data?.summary || {};
  const activePeriodLabel = PERIOD_OPTIONS.find((p) => p.key === period)?.label || "Custom Range";
  const effectiveLocations = locations.length
    ? locations
    : Array.isArray(data?.locations)
      ? data.locations
      : [];
  const selectedLocationName = locationId
    ? effectiveLocations.find((l) => String(l.id) === String(locationId))?.name ||
      "Selected Location"
    : "All Locations";
  const stickySummary = `${activePeriodLabel} · ${selectedLocationName}${thresholdPct !== undefined && thresholdPct !== "" ? ` · Drift ≥${thresholdPct}%` : ""}`;

  return (
    <main className="page-container">
      {showStickyFilters ? (
        <div
          className="report-sticky-filter-banner"
          style={{ top: `${stickyTopOffset}px` }}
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
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {stickySummary}
          </span>
        </div>
      ) : null}
      <div className="page-heading">
        <div>
          <h1>Cooked vs. Planned Variance</h1>
          <p className="muted">
            Compare Recipe Master planned stock-out quantities against actual cooked stock-outs to
            spot under-budgeting, ingredient waste, and recipes needing recalibration.
          </p>
        </div>
        <div className="form-actions">
          <button
            type="button"
            className="secondary"
            disabled={loading}
            onClick={() => void loadVariance()}
          >
            <RefreshCw size={15} /> {loading ? "Refreshing…" : "Refresh"}
          </button>
          <button
            type="button"
            className="secondary"
            disabled={loading || !filteredRecipes.length}
            onClick={() => {
              try {
                const html = buildPlannedVsActualHtml({
                  recipes: filteredRecipes,
                  summary: data?.summary || {},
                  filterSummary: stickySummary || "",
                });
                const blob = new Blob([html], { type: "text/html;charset=utf-8" });
                const stamp = new Date().toISOString().slice(0, 10);
                void saveOrOpenBlob(blob, `planned-vs-actual-${stamp}.html`);
                showToast(
                  "success",
                  `Exported ${filteredRecipes.length} recipe(s) to interactive HTML.`,
                );
              } catch (err) {
                showToast("error", err?.message || "Failed to export Planned vs. Actual HTML.");
              }
            }}
            title={`Download ${filteredRecipes.length} recipe(s) as offline interactive HTML`}
          >
            <Download size={15} /> Download HTML
          </button>
        </div>
      </div>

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

      <section className="card" style={{ marginBottom: 16 }}>
        <button
          type="button"
          className="sov-section-toggle"
          aria-expanded={!kpisCollapsed}
          onClick={() => setKpisCollapsed((prev) => !prev)}
        >
          <span className="sov-section-toggle-title">
            <ChevronRight size={16} className={`sov-chevron${!kpisCollapsed ? " is-open" : ""}`} />
            <span>Summary KPIs</span>
          </span>
          {kpisCollapsed ? (
            <span className="muted sov-section-summary">
              {summary.comparedRecipes || 0} compared · {summary.flaggedRecipes || 0} flagged
            </span>
          ) : null}
        </button>
        <div
          className={`sov-collapse${!kpisCollapsed ? " is-open" : ""}`}
          aria-hidden={kpisCollapsed}
        >
          <div className="sov-collapse-inner">
            <div className="sov-kpi-grid" style={{ marginTop: 10, marginBottom: 0 }}>
              <div className="card sov-kpi-card">
                <span className="sov-kpi-label">Recipes Compared</span>
                <span className="sov-kpi-value">{summary.comparedRecipes || 0}</span>
                <span className="sov-kpi-sub">
                  {activePeriodLabel} · {summary.totalRecipes || 0} total tracked
                </span>
              </div>
              <div className="card sov-kpi-card">
                <span className="sov-kpi-label">Needs Recalibration</span>
                <span className={`sov-kpi-value ${summary.flaggedRecipes ? "is-over" : "is-ok"}`}>
                  {summary.flaggedRecipes || 0}
                </span>
                <span className="sov-kpi-sub">
                  {summary.overItems || 0} over · {summary.underItems || 0} under ·{" "}
                  {summary.unplannedItems || 0} unplanned
                </span>
              </div>
              <div className="card sov-kpi-card">
                <span className="sov-kpi-label">Avg Cost Variance</span>
                <span
                  className={`sov-kpi-value ${
                    Number(summary.avgCostVariancePct || 0) >
                    Number(thresholdPct || DEFAULT_THRESHOLD_PCT)
                      ? "is-over"
                      : Number(summary.avgCostVariancePct || 0) <
                          -Number(thresholdPct || DEFAULT_THRESHOLD_PCT)
                        ? "is-under"
                        : "is-ok"
                  }`}
                >
                  {Number(summary.avgCostVariancePct || 0) > 0 ? "+" : ""}
                  {Number(summary.avgCostVariancePct || 0).toFixed(1)}%
                </span>
                <span className="sov-kpi-sub">Actual vs. planned cost</span>
              </div>
              <div className="card sov-kpi-card">
                <span className="sov-kpi-label">Est. Over-Usage Cost</span>
                <span className="sov-kpi-value is-over">
                  {formatRs(summary.totalOverCost || 0)}
                </span>
                <span className="sov-kpi-sub">Across cooked batches in range</span>
              </div>
              <div className="card sov-kpi-card">
                <span className="sov-kpi-label">Est. Under-Usage Cost</span>
                <span className="sov-kpi-value is-under">
                  {formatRs(summary.totalUnderCost || 0)}
                </span>
                <span className="sov-kpi-sub">Potential over-budgeted amount</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="card">
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            flexWrap: "wrap",
          }}
        >
          <button
            type="button"
            className="sov-section-toggle"
            style={{ width: "auto", flex: 1 }}
            aria-expanded={!breakdownCollapsed}
            onClick={() => setBreakdownCollapsed((prev) => !prev)}
          >
            <span className="sov-section-toggle-title">
              <ChevronRight
                size={16}
                className={`sov-chevron${!breakdownCollapsed ? " is-open" : ""}`}
              />
              <GitCompareArrows size={18} />
              <span>Recipe Variance Breakdown ({filteredRecipes.length})</span>
            </span>
          </button>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            {filteredRecipes.length > 0 ? (
              <button
                type="button"
                className="icon-button collapse-all-btn"
                title={allVisibleExpanded ? "Collapse all recipes" : "Expand all recipes"}
                aria-label={allVisibleExpanded ? "Collapse all recipes" : "Expand all recipes"}
                onClick={toggleAllExpanded}
              >
                {allVisibleExpanded ? <ChevronsDownUp size={16} /> : <ChevronsUpDown size={16} />}
              </button>
            ) : null}
            {statusFilter === "attention" &&
            !loading &&
            !filteredRecipes.length &&
            (data?.recipes || []).length > 0 ? (
              <button type="button" className="secondary" onClick={() => setStatusFilter("all")}>
                Show All Recipes ({data.recipes.length})
              </button>
            ) : null}
          </div>
        </div>

        <div
          className={`sov-collapse${!breakdownCollapsed ? " is-open" : ""}`}
          aria-hidden={breakdownCollapsed}
        >
          <div className="sov-collapse-inner" style={{ paddingTop: breakdownCollapsed ? 0 : 12 }}>
            {error ? <div className="error-banner">{error}</div> : null}

            {loading && !data ? (
              <p className="muted" style={{ margin: 0 }}>
                Loading variance insights…
              </p>
            ) : !filteredRecipes.length ? (
              <p className="muted" style={{ margin: 0 }}>
                {statusFilter === "attention"
                  ? `No recipes crossed the ±${thresholdPct || DEFAULT_THRESHOLD_PCT}% drift threshold in ${activePeriodLabel.toLowerCase()}.`
                  : "No matching planned or cooked recipes found for the selected filters."}
              </p>
            ) : (
              <div className="sov-recipe-list">
                {filteredRecipes.map((rec) => {
                  const isOpen = expandedKeys.has(rec.recipeKey);
                  return (
                    <div className={`sov-recipe-card is-${rec.overallStatus}`} key={rec.recipeKey}>
                      <button
                        type="button"
                        className="sov-recipe-head"
                        aria-expanded={isOpen}
                        onClick={() => toggleExpanded(rec.recipeKey)}
                      >
                        <div className="sov-recipe-title-group">
                          <ChevronRight
                            size={16}
                            className={`sov-chevron${isOpen ? " is-open" : ""}`}
                          />
                          <div>
                            <div className="sov-recipe-name">{rec.recipeName}</div>
                            <div className="sov-recipe-meta">
                              <span>
                                {rec.batchCount > 0
                                  ? `${rec.batchCount} cooked batch${rec.batchCount === 1 ? "" : "es"}`
                                  : "0 cooked batches"}
                              </span>
                              {rec.lastActualDate ? (
                                <span>Last cooked: {rec.lastActualDate}</span>
                              ) : null}
                              <span>{rec.counts?.totalItems || 0} ingredients</span>
                              {rec.counts?.over > 0 ? <span>{rec.counts.over} over</span> : null}
                              {rec.counts?.under > 0 ? <span>{rec.counts.under} under</span> : null}
                              {rec.counts?.unplanned > 0 ? (
                                <span>{rec.counts.unplanned} unplanned</span>
                              ) : null}
                              {rec.counts?.unused > 0 ? (
                                <span>{rec.counts.unused} unused</span>
                              ) : null}
                            </div>
                          </div>
                        </div>

                        <div className="sov-recipe-metrics">
                          {rec.plannedCost != null ? (
                            <div className="sov-metric-pill">
                              <small>Planned</small>
                              <strong>{formatRs(rec.plannedCost)}</strong>
                            </div>
                          ) : null}
                          {rec.avgActualCost != null ? (
                            <div className="sov-metric-pill">
                              <small>Avg Actual</small>
                              <strong>{formatRs(rec.avgActualCost)}</strong>
                            </div>
                          ) : null}
                          {rec.costDelta != null ? (
                            <div className="sov-metric-pill">
                              <small>Delta</small>
                              <strong
                                className={
                                  rec.costDelta > 0
                                    ? "sov-delta-pos"
                                    : rec.costDelta < 0
                                      ? "sov-delta-neg"
                                      : ""
                                }
                              >
                                {formatSignedRs(rec.costDelta)}
                                {rec.costVariancePct != null
                                  ? ` (${rec.costVariancePct > 0 ? "+" : ""}${rec.costVariancePct.toFixed(1)}%)`
                                  : ""}
                              </strong>
                            </div>
                          ) : null}
                          <span className={`sov-badge is-${rec.overallStatus}`}>
                            {rec.overallStatus === "over" ? <AlertTriangle size={12} /> : null}
                            {STATUS_LABELS[rec.overallStatus] || rec.overallStatus}
                          </span>
                        </div>
                      </button>

                      <div
                        className={`sov-collapse${isOpen ? " is-open" : ""}`}
                        aria-hidden={!isOpen}
                      >
                        <div className="sov-collapse-inner">
                          <div className="sov-recipe-body">
                            <div className="table-scroll" style={{ marginTop: 10 }}>
                              <table className="data-table sov-sticky-table">
                                <thead>
                                  <tr>
                                    <th className="sov-sticky-col">Ingredient</th>
                                    <th>Planned</th>
                                    <th>Avg Actual</th>
                                    <th>Variance</th>
                                    <th>Cost Delta</th>
                                    <th>Status</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {(rec.items || []).map((it) => (
                                    <tr key={`${rec.recipeKey}-${it.itemId}`}>
                                      <td className="sov-sticky-col">
                                        <strong>{it.itemName}</strong>
                                        {it.categoryName ? (
                                          <div className="muted" style={{ fontSize: "0.74rem" }}>
                                            {it.categoryName}
                                          </div>
                                        ) : null}
                                      </td>
                                      <td>
                                        {it.plannedQty != null
                                          ? formatQty(it.plannedQty, it.plannedUnit)
                                          : "—"}
                                      </td>
                                      <td>
                                        {it.avgActualQty != null
                                          ? formatQty(it.avgActualQty, it.avgActualUnit)
                                          : "—"}
                                      </td>
                                      <td
                                        className={
                                          it.status === "over" || it.status === "unplanned"
                                            ? "sov-delta-pos"
                                            : it.status === "under" || it.status === "unused"
                                              ? "sov-delta-neg"
                                              : ""
                                        }
                                      >
                                        {it.varianceQty != null
                                          ? formatSignedQty(it.varianceQty, it.varianceUnit)
                                          : it.status === "unplanned"
                                            ? `+${formatQty(it.avgActualQty, it.avgActualUnit)}`
                                            : "—"}
                                        {it.variancePct != null
                                          ? ` (${it.variancePct > 0 ? "+" : ""}${it.variancePct.toFixed(1)}%)`
                                          : ""}
                                      </td>
                                      <td
                                        className={
                                          Number(it.costDelta || 0) > 0
                                            ? "sov-delta-pos"
                                            : Number(it.costDelta || 0) < 0
                                              ? "sov-delta-neg"
                                              : ""
                                        }
                                      >
                                        {formatSignedRs(it.costDelta)}
                                      </td>
                                      <td>
                                        <span className={`sov-badge is-${it.status}`}>
                                          {STATUS_LABELS[it.status] || it.status}
                                        </span>
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </section>
    </main>
  );
}
