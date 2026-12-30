/**
 * @file frontend/src/pages/PeriodicalDietCost/PeriodicalDietCost.jsx
 * @description React page component for Weekly Recipe Cost.
 * @exports PeriodicalDietCost
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useGlobalLocationFilter } from "../../hooks/useGlobalLocationFilter";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ArrowLeft,
  ArrowUpRight,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Download,
  Filter,
  IndianRupee,
  LocateFixed,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import { api, showToast } from "../../lib/api";
import { saveOrOpenBlob } from "../../lib/download";
import { buildPeriodicalDietCostHtml } from "../../lib/periodicalDietCostHtml";
import { formatDateKolkata, shiftIsoDate, todayKolkata } from "../../utils/dates";
import Pagination from "../../components/Pagination/Pagination";
import { usePagination } from "../../hooks/usePagination";
import { useCollapsibleState } from "../../hooks/useCollapsiblePreference";
import { useStickyFilterBanner } from "../../hooks/useStickyFilterBanner";
import { useSwipePagination } from "../../hooks/useSwipePagination";
import {
  describeAutoMatchReason,
  fetchLocationsWithGps,
  formatLocationOptionLabel,
  getCurrentGpsPosition,
  isValidCoordinates,
  pickBestLocation,
  recordLocationSelection,
} from "../../lib/locationTracker";

import {
  PERIOD_CONFIG,
  WEEKLY_RECIPE_COST_ACTIVE_KEY,
  WEEKLY_RECIPE_COST_DRILLDOWN_KEY,
  WEEKLY_RECIPE_COST_RETURN_KEY,
  consumeWeeklyRecipeCostReturnState,
  formatChartAxisLabel,
  formatPeriodDisplay,
  getDefaultFromForPeriod,
  readCachedPrefs,
  writeCachedPrefs,
} from "./periodicalDietCostHelpers";
import PeriodicalDietCostFilters from "./PeriodicalDietCostFilters";
import PeriodicalDietCostChart from "./PeriodicalDietCostChart";
import PeriodicalDietCostTable from "./PeriodicalDietCostTable";

export default function PeriodicalDietCost({ navigate, user, period: propPeriod = "weekly" }) {
  const activePeriod = ["daily", "weekly", "monthly", "yearly"].includes(propPeriod)
    ? propPeriod
    : "weekly";
  const cfg = PERIOD_CONFIG[activePeriod];
  const [returnedState] = useState(() => {
    const rs = consumeWeeklyRecipeCostReturnState();
    return rs && (!rs.period || rs.period === activePeriod) ? rs : null;
  });
  const initialCached = useMemo(
    () => readCachedPrefs(user?.id, activePeriod),
    [user?.id, activePeriod],
  );
  const defaultTo = todayKolkata();
  const defaultFrom = getDefaultFromForPeriod(defaultTo, activePeriod);

  const [locations, setLocations] = useState([]);
  const globalLocation = useGlobalLocationFilter();
  const [locationId, setLocationId] = useState(() =>
    returnedState?.locationId != null
      ? String(returnedState.locationId)
      : initialCached?.locationId || "",
  );
  const [fromDate, setFromDate] = useState(() => returnedState?.fromDate || defaultFrom);
  const [toDate, setToDate] = useState(() => returnedState?.toDate || defaultTo);
  const lastAutoDayRef = useRef(defaultTo);
  const prevPeriodRef = useRef(activePeriod);
  const [currentCoords, setCurrentCoords] = useState(null);
  const [detectingGps, setDetectingGps] = useState(false);
  useEffect(() => {
    if (!globalLocation.isLocked) return;
    userChoseLocationRef.current = true;
    setAutoLocationHint("Locked by Settings location filter");
    setLocationId((prev) => (prev === globalLocation.id ? prev : globalLocation.id));
  }, [globalLocation.isLocked, globalLocation.id]);
  const [autoLocationHint, setAutoLocationHint] = useState("");
  const userChoseLocationRef = useRef(
    Boolean(returnedState?.userChoseLocation ?? initialCached?.userChoseLocation),
  );

  const [data, setData] = useState({ weeks: [], summary: {} });
  const [loading, setLoading] = useState(true);
  const [filtersCollapsed, setFiltersCollapsed] = useCollapsibleState("weekly-recipe-cost", false);
  const filterCardRef = useRef(null);
  const { stickyHeaderOffset, showFloatingBanner } = useStickyFilterBanner(filterCardRef, [
    filtersCollapsed,
  ]);
  const [error, setError] = useState("");

  const pagination = usePagination(`recipe-cost-${activePeriod}-v1`, "weekStart", "desc");
  const [page, setPage] = useState(() => Number(returnedState?.page || initialCached?.page) || 1);

  useEffect(() => {
    writeCachedPrefs(user?.id, activePeriod, {
      locationId,
      userChoseLocation: userChoseLocationRef.current,
      page,
    });
  }, [user?.id, activePeriod, locationId, page]);

  useEffect(() => {
    if (prevPeriodRef.current !== activePeriod) {
      prevPeriodRef.current = activePeriod;
      const nextTo = todayKolkata();
      lastAutoDayRef.current = nextTo;
      setFromDate(getDefaultFromForPeriod(nextTo, activePeriod));
      setToDate(nextTo);
      setPage(1);
    }
  }, [activePeriod]);

  useEffect(() => {
    const syncDayIfChanged = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      const currentDay = todayKolkata();
      if (currentDay !== lastAutoDayRef.current) {
        lastAutoDayRef.current = currentDay;
        setFromDate(getDefaultFromForPeriod(currentDay, activePeriod));
        setToDate(currentDay);
        setPage(1);
      }
    };
    window.addEventListener("focus", syncDayIfChanged);
    document.addEventListener("visibilitychange", syncDayIfChanged);
    return () => {
      window.removeEventListener("focus", syncDayIfChanged);
      document.removeEventListener("visibilitychange", syncDayIfChanged);
    };
  }, [activePeriod]);

  useEffect(() => {
    let active = true;
    fetchLocationsWithGps({ silent: true })
      .then((bundle) => {
        if (!active) return;
        const locs = Array.isArray(bundle?.locations) ? bundle.locations : [];
        setLocations(locs);
        if (isValidCoordinates(bundle?.coords)) {
          setCurrentCoords(bundle.coords);
        }
        if (!userChoseLocationRef.current && !locationId && bundle?.bestLocation?.id) {
          setLocationId(String(bundle.bestLocation.id));
          setAutoLocationHint(describeAutoMatchReason(bundle.bestLocation));
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const qs = new URLSearchParams();
      qs.set("period", activePeriod);
      if (locationId) qs.set("locationId", locationId);
      if (fromDate) qs.set("from", fromDate);
      if (toDate) qs.set("to", toDate);
      const res = await api(`/weekly-recipe-cost?${qs.toString()}`, {
        loadingMessage: "Calculating weekly recipe costs…",
      });
      setData({
        weeks: Array.isArray(res?.weeks) ? res.weeks : [],
        summary: res?.summary || {},
      });
    } catch (err) {
      setError(err.message || "Unable to load weekly recipe cost.");
    } finally {
      setLoading(false);
    }
  }, [activePeriod, locationId, fromDate, toDate]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const handleAutoDetectLocation = async () => {
    setDetectingGps(true);
    try {
      const coords = await getCurrentGpsPosition({ timeout: 6000 });
      if (isValidCoordinates(coords)) {
        setCurrentCoords(coords);
        const bundle = await fetchLocationsWithGps({ coords, silent: true });
        const locs = Array.isArray(bundle?.locations) ? bundle.locations : locations;
        if (locs.length) setLocations(locs);
        const best = bundle?.bestLocation || pickBestLocation(locs, coords)?.bestLocation;
        if (best?.id) {
          userChoseLocationRef.current = false;
          setLocationId(String(best.id));
          setAutoLocationHint(describeAutoMatchReason(best));
          setPage(1);
        }
      }
    } catch {
      // Ignore GPS errors
    } finally {
      setDetectingGps(false);
    }
  };

  const resetFilters = () => {
    userChoseLocationRef.current = false;
    setLocationId("");
    setAutoLocationHint("");
    setFromDate(defaultFrom);
    setToDate(defaultTo);
    setPage(1);
  };

  const filteredAndSortedWeeks = useMemo(() => {
    const search = String(pagination.search || "")
      .trim()
      .toLowerCase();
    const list = (data.weeks || []).filter((w) => {
      if (!search) return true;
      return (
        formatPeriodDisplay(w, activePeriod).toLowerCase().includes(search) ||
        String(w.weekLabel || "")
          .toLowerCase()
          .includes(search) ||
        formatDateKolkata(w.weekStart).toLowerCase().includes(search) ||
        formatDateKolkata(w.weekEnd).toLowerCase().includes(search)
      );
    });
    const col = pagination.sortColumn || "weekStart";
    const dir = pagination.sortDirection === "asc" ? 1 : -1;
    return [...list].sort((a, b) => {
      if (col === "avgDailyCost") return (a.avgDailyCost - b.avgDailyCost) * dir;
      if (col === "avgBreakfastCost")
        return ((a.avgBreakfastCost || 0) - (b.avgBreakfastCost || 0)) * dir;
      if (col === "avgLunchCost") return ((a.avgLunchCost || 0) - (b.avgLunchCost || 0)) * dir;
      if (col === "avgEveningSnacksCost")
        return ((a.avgEveningSnacksCost || 0) - (b.avgEveningSnacksCost || 0)) * dir;
      if (col === "avgDinnerCost") return ((a.avgDinnerCost || 0) - (b.avgDinnerCost || 0)) * dir;
      if (col === "totalWeekCost") return (a.totalWeekCost - b.totalWeekCost) * dir;
      if (col === "pricedDays") return (a.pricedDays - b.pricedDays) * dir;
      return String(a.weekStart || "").localeCompare(String(b.weekStart || "")) * dir;
    });
  }, [data.weeks, pagination.search, pagination.sortColumn, pagination.sortDirection]);

  const pageCount = Math.max(
    1,
    Math.ceil(filteredAndSortedWeeks.length / Math.max(1, pagination.pageSize || 10)),
  );
  const safePage = Math.min(page, pageCount);
  const visibleWeeks = useMemo(() => {
    const start = (safePage - 1) * (pagination.pageSize || 10);
    return filteredAndSortedWeeks.slice(start, start + (pagination.pageSize || 10));
  }, [filteredAndSortedWeeks, safePage, pagination.pageSize]);

  useEffect(() => {
    if (returnedState?.scrollY > 0 && typeof window !== "undefined") {
      window.requestAnimationFrame(() => {
        window.scrollTo(0, returnedState.scrollY);
      });
    }
  }, [returnedState]);

  const openWeekDrilldown = (wk, mealFilter = "") => {
    if (!wk || typeof navigate !== "function") return;
    const fullWeek =
      (data.weeks || []).find((w) => String(w?.weekStart || "") === String(wk?.weekStart || "")) ||
      wk;
    const locName =
      locations.find((l) => String(l.id) === String(locationId))?.name || "All locations";
    const drilldownPayload = JSON.stringify({
      period: activePeriod,
      week: fullWeek,
      mealFilter: mealFilter || "",
      filters: {
        locationName: locName,
        fromDate,
        toDate,
        search: pagination.search || "",
        ...(mealFilter ? { meal: mealFilter } : {}),
      },
    });
    const uiReset = JSON.stringify({
      activeTab: "recipes",
      recipesPage: 1,
      dailyPage: 1,
    });
    try {
      localStorage.setItem(
        `${WEEKLY_RECIPE_COST_DRILLDOWN_KEY}:${user?.id || "anon"}`,
        drilldownPayload,
      );
      localStorage.setItem(WEEKLY_RECIPE_COST_DRILLDOWN_KEY, drilldownPayload);
      localStorage.setItem(`weekly_recipe_cost_drilldown_ui_v1:${user?.id || "anon"}`, uiReset);
      sessionStorage.setItem(WEEKLY_RECIPE_COST_DRILLDOWN_KEY, drilldownPayload);
      sessionStorage.setItem("weekly_recipe_cost_drilldown_tab_v1", "recipes");
      sessionStorage.setItem("weekly_recipe_cost_drilldown_recipes_page_v1", "1");
      sessionStorage.setItem("weekly_recipe_cost_drilldown_daily_page_v1", "1");
      sessionStorage.setItem(
        WEEKLY_RECIPE_COST_RETURN_KEY,
        JSON.stringify({
          period: activePeriod,
          locationId,
          userChoseLocation: userChoseLocationRef.current,
          fromDate,
          toDate,
          page: safePage,
          scrollY: typeof window !== "undefined" ? window.scrollY || 0 : 0,
        }),
      );
      sessionStorage.setItem(WEEKLY_RECIPE_COST_ACTIVE_KEY, "1");
    } catch {
      // ignore storage errors
    }
    navigate("/recipe-cost/drilldown");
  };

  const swipeProps = useSwipePagination({
    page: safePage,
    total: filteredAndSortedWeeks.length,
    pageSize: pagination.pageSize,
    setPage,
  });

  const chartData = useMemo(
    () =>
      [...(data.weeks || [])]
        .sort((a, b) => String(b.weekStart || "").localeCompare(String(a.weekStart || "")))
        .map((w) => ({
          ...w,
          weekStart: w.weekStart,
          label: formatChartAxisLabel(w, activePeriod),
          weekLabel: formatPeriodDisplay(w, activePeriod),
          avgDailyCost: w.avgDailyCost,
          avgBreakfastCost: Number(w.avgBreakfastCost || 0),
          avgLunchCost: Number(w.avgLunchCost || 0),
          avgEveningSnacksCost: Number(w.avgEveningSnacksCost || 0),
          avgDinnerCost: Number(w.avgDinnerCost || 0),
          weekDayDivisor: Number(w.weekDayDivisor || 7),
          totalWeekCost: w.totalWeekCost,
          pricedDays: w.pricedDays,
          activeDays: w.activeDays,
        })),
    [data.weeks, activePeriod],
  );

  const summary = data.summary || {};

  const stickyFilterSummaryText = useMemo(() => {
    const locName =
      locations.find((l) => String(l.id) === String(locationId))?.name || "All locations";
    const fromLabel = fromDate ? formatDateKolkata(fromDate) : "Any";
    const toLabel = toDate ? formatDateKolkata(toDate) : "Any";
    const parts = [`Location: ${locName}`, `Range: ${fromLabel} – ${toLabel}`];
    if (String(pagination.search || "").trim()) {
      parts.push(`Search: "${String(pagination.search).trim()}"`);
    }
    return parts.join(" · ");
  }, [locations, locationId, fromDate, toDate, pagination.search]);

  return (
    <section
      style={swipeProps.style}
      onTouchStart={swipeProps.onTouchStart}
      onTouchEnd={swipeProps.onTouchEnd}
    >
      {showFloatingBanner ? (
        <div className="report-sticky-filter-banner" style={{ top: `${stickyHeaderOffset}px` }}>
          <Filter size={15} />
          <span>{stickyFilterSummaryText}</span>
        </div>
      ) : null}
      <div className="page-heading">
        <div>
          <button
            className="secondary dashboard-back-button"
            type="button"
            onClick={() => navigate("/recipe-cost")}
          >
            <ArrowLeft size={17} />
            Back to Diet Cost
          </button>
          <h1>{cfg.title}</h1>
          <p>{cfg.subtitle}</p>
        </div>
        <div className="form-actions">
          <button
            type="button"
            className="secondary"
            onClick={() => void loadReport()}
            disabled={loading}
          >
            <RefreshCw size={15} /> Refresh
          </button>
          <button type="button" className="secondary" onClick={resetFilters}>
            <RotateCcw size={15} /> Reset
          </button>
          <button
            type="button"
            className="secondary"
            disabled={loading || !chartData.length}
            onClick={() => {
              try {
                const html = buildPeriodicalDietCostHtml({
                  title: cfg.title || "Periodical Diet Cost",
                  subtitle: cfg.subtitle || "",
                  period: activePeriod,
                  filterSummary: stickyFilterSummaryText || "",
                  rows: chartData,
                });
                const blob = new Blob([html], { type: "text/html;charset=utf-8" });
                const stamp = new Date().toISOString().slice(0, 10);
                void saveOrOpenBlob(blob, `${activePeriod}-diet-cost-${stamp}.html`);
                showToast("success", `${cfg.title || "Diet Cost"} HTML downloaded.`);
              } catch (err) {
                showToast("error", err?.message || "Failed to export Diet Cost HTML.");
              }
            }}
            title={`Download ${cfg.title || "Periodical Diet Cost"} as offline interactive HTML`}
          >
            <Download size={15} /> Download HTML
          </button>
        </div>
      </div>

      <PeriodicalDietCostFilters
        autoLocationHint={autoLocationHint}
        cfg={cfg}
        currentCoords={currentCoords}
        detectingGps={detectingGps}
        error={error}
        filterCardRef={filterCardRef}
        filtersCollapsed={filtersCollapsed}
        fromDate={fromDate}
        globalLocation={globalLocation}
        handleAutoDetectLocation={handleAutoDetectLocation}
        locationId={locationId}
        locations={locations}
        setAutoLocationHint={setAutoLocationHint}
        setFiltersCollapsed={setFiltersCollapsed}
        setFromDate={setFromDate}
        setLocationId={setLocationId}
        setPage={setPage}
        setToDate={setToDate}
        summary={summary}
        toDate={toDate}
        userChoseLocationRef={userChoseLocationRef}
      />

      {chartData.length ? (
        <PeriodicalDietCostChart
          cfg={cfg}
          chartData={chartData}
          openWeekDrilldown={openWeekDrilldown}
        />
      ) : null}

      <PeriodicalDietCostTable
        activePeriod={activePeriod}
        cfg={cfg}
        filteredAndSortedWeeks={filteredAndSortedWeeks}
        loading={loading}
        openWeekDrilldown={openWeekDrilldown}
        pagination={pagination}
        safePage={safePage}
        setPage={setPage}
        swipeProps={swipeProps}
        visibleWeeks={visibleWeeks}
      />
    </section>
  );
}
