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

import {
  DEFAULT_THRESHOLD_PCT,
  PERIOD_OPTIONS,
  STATUS_LABELS,
  formatQty,
  formatRs,
  formatSignedQty,
  formatSignedRs,
  getDateRangeForPeriod,
  toLocalIso,
} from "./stockOutVarianceHelpers";
import StockOutVarianceFilters from "./StockOutVarianceFilters";
import StockOutVarianceSummary from "./StockOutVarianceSummary";
import StockOutVarianceTable from "./StockOutVarianceTable";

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

      <StockOutVarianceFilters
        autoLocationHint={autoLocationHint}
        detectingGps={detectingGps}
        effectiveLocations={effectiveLocations}
        endDate={endDate}
        filterCardRef={filterCardRef}
        filtersCollapsed={filtersCollapsed}
        globalLocation={globalLocation}
        handleLocationChange={handleLocationChange}
        handlePeriodChange={handlePeriodChange}
        handleUseGps={handleUseGps}
        locationId={locationId}
        period={period}
        search={search}
        setEndDate={setEndDate}
        setFiltersCollapsed={setFiltersCollapsed}
        setPeriod={setPeriod}
        setSearch={setSearch}
        setStartDate={setStartDate}
        setStatusFilter={setStatusFilter}
        setThresholdPct={setThresholdPct}
        startDate={startDate}
        statusFilter={statusFilter}
        stickySummary={stickySummary}
        summary={summary}
        thresholdPct={thresholdPct}
      />

      <StockOutVarianceSummary
        activePeriodLabel={activePeriodLabel}
        kpisCollapsed={kpisCollapsed}
        setKpisCollapsed={setKpisCollapsed}
        summary={summary}
        thresholdPct={thresholdPct}
      />

      <StockOutVarianceTable
        activePeriodLabel={activePeriodLabel}
        allVisibleExpanded={allVisibleExpanded}
        breakdownCollapsed={breakdownCollapsed}
        data={data}
        error={error}
        expandedKeys={expandedKeys}
        filteredRecipes={filteredRecipes}
        loading={loading}
        setBreakdownCollapsed={setBreakdownCollapsed}
        setStatusFilter={setStatusFilter}
        statusFilter={statusFilter}
        thresholdPct={thresholdPct}
        toggleAllExpanded={toggleAllExpanded}
        toggleExpanded={toggleExpanded}
      />
    </main>
  );
}
