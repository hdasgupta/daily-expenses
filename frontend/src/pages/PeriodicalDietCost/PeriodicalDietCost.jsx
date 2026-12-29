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

const WEEKLY_RECIPE_COST_DRILLDOWN_KEY = "weekly_recipe_cost_drilldown_v1";
const WEEKLY_RECIPE_COST_RETURN_KEY = "weekly_recipe_cost_return_state_v1";
const WEEKLY_RECIPE_COST_ACTIVE_KEY = "weekly_recipe_cost_drilldown_active_v1";

function consumeWeeklyRecipeCostReturnState() {
  try {
    if (sessionStorage.getItem(WEEKLY_RECIPE_COST_ACTIVE_KEY) !== "1") return null;
    sessionStorage.removeItem(WEEKLY_RECIPE_COST_ACTIVE_KEY);
    const raw = sessionStorage.getItem(WEEKLY_RECIPE_COST_RETURN_KEY);
    sessionStorage.removeItem(WEEKLY_RECIPE_COST_RETURN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

const PERIOD_CONFIG = {
  daily: {
    title: "Daily Diet Cost",
    subtitle:
      "Last 7 days analysis · Per-day recipe cost calculated from Diet Chart meal plans, recipe preparation prices, and special meal expenses.",
    chartTitle: "Daily Diet Cost per Day",
    tableTitle: "Daily Breakdown",
    periodColLabel: "Date",
    periodFilterLabel: "Date",
    latestCardLabel: "Latest Day Avg / Day",
    countCardLabel: "Days Analyzed",
    totalColLabel: "Total Day Cost",
    avgColLabel: "Day Diet Cost",
    emptyText: "No Diet Chart data for the selected range.",
  },
  weekly: {
    title: "Weekly Diet Cost",
    subtitle:
      "Current week + 4 complete past weeks analysis · Per-week average daily recipe cost calculated from Diet Chart meal plans, recipe preparation prices, and special meal expenses.",
    chartTitle: "{cfg.chartTitle}",
    tableTitle: "Weekly Breakdown",
    periodColLabel: "Week (Sun–Sat)",
    periodFilterLabel: "Week",
    latestCardLabel: "Latest Week Avg / Day",
    countCardLabel: "Weeks Analyzed",
    totalColLabel: "Total Week Cost",
    avgColLabel: "Avg Daily Diet Cost",
    emptyText: "No Diet Chart data for the selected range.",
  },
  monthly: {
    title: "Monthly Diet Cost",
    subtitle:
      "Current month + 3 complete past months analysis · Per-month average daily recipe cost calculated from Diet Chart meal plans, recipe preparation prices, and special meal expenses.",
    chartTitle: "Average Daily Diet Cost per Month",
    tableTitle: "Monthly Breakdown",
    periodColLabel: "Month",
    periodFilterLabel: "Month",
    latestCardLabel: "Latest Month Avg / Day",
    countCardLabel: "Months Analyzed",
    totalColLabel: "Total Month Cost",
    avgColLabel: "Avg Daily Diet Cost",
    emptyText: "No Diet Chart data for the selected range.",
  },
  yearly: {
    title: "Yearly Diet Cost",
    subtitle:
      "Current year + 2 complete past years analysis · Per-year average daily recipe cost calculated from Diet Chart meal plans, recipe preparation prices, and special meal expenses.",
    chartTitle: "Average Daily Diet Cost per Year",
    tableTitle: "Yearly Breakdown",
    periodColLabel: "Year",
    periodFilterLabel: "Year",
    latestCardLabel: "Latest Year Avg / Day",
    countCardLabel: "Years Analyzed",
    totalColLabel: "Total Year Cost",
    avgColLabel: "Avg Daily Diet Cost",
    emptyText: "No Diet Chart data for the selected range.",
  },
};

function getDefaultFromForPeriod(defaultTo, period) {
  if (period === "daily") return shiftIsoDate(defaultTo, -6);
  if (period === "monthly") {
    const [y, m] = String(defaultTo).split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1 - 3, 1));
    return dt.toISOString().slice(0, 10);
  }
  if (period === "yearly") {
    const y = Number(String(defaultTo).slice(0, 4)) || new Date().getUTCFullYear();
    return `${y - 2}-01-01`;
  }
  // Weekly (Sun–Sat): current broken week + 4 complete past weeks
  const [y, m, d] = String(defaultTo).split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1, 12));
  const currentWeekStart = shiftIsoDate(defaultTo, -dt.getUTCDay());
  return shiftIsoDate(currentWeekStart, -28);
}

function formatPeriodDisplay(row, period) {
  if (!row) return "";
  if (period === "daily") return formatDateKolkata(row.weekStart || row.periodStart);
  if (period === "monthly") {
    const iso = String(row.weekStart || row.periodStart || "");
    const [y, m] = iso.split("-").map(Number);
    if (!y || !m) return String(row.periodKey || iso);
    return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-IN", {
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    });
  }
  if (period === "yearly") {
    return String(row.periodKey || String(row.weekStart || "").slice(0, 4));
  }
  return `${formatDateKolkata(row.weekStart)} – ${formatDateKolkata(row.weekEnd)}`;
}

function formatChartAxisLabel(row, period) {
  if (!row) return "";
  if (period === "monthly" || period === "yearly") return formatPeriodDisplay(row, period);
  return formatDateKolkata(row.weekStart);
}

function prefStorageKey(userId, period) {
  return `recipe_cost_prefs:${period}:${userId || "anon"}`;
}

function readCachedPrefs(userId, period) {
  try {
    const raw = localStorage.getItem(prefStorageKey(userId, period));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    return {
      locationId: String(parsed.locationId || ""),
      userChoseLocation: Boolean(parsed.userChoseLocation),
      page: Number(parsed.page) || 1,
    };
  } catch {
    return null;
  }
}

function writeCachedPrefs(userId, period, prefs) {
  try {
    localStorage.setItem(prefStorageKey(userId, period), JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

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

      {chartData.length ? (
        <div className="card" style={{ marginBottom: 14 }}>
          <div className="section-title">
            <IndianRupee size={17} />
            Average Daily Diet Cost per Week (Sun–Sat)
          </div>
          <div style={{ width: "100%", height: 280 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 10, right: 16, left: 4, bottom: 16 }}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => `₹${v}`} />
                <Tooltip
                  wrapperStyle={{ pointerEvents: "auto", zIndex: 30 }}
                  content={({ active, payload }) => {
                    if (!active || !Array.isArray(payload) || !payload.length) return null;
                    const wk = payload[0]?.payload || {};
                    return (
                      <div
                        style={{
                          background: "var(--card)",
                          color: "var(--text)",
                          border: "1px solid var(--line)",
                          borderRadius: "10px",
                          padding: "10px 12px",
                          boxShadow: "var(--shadow, 0 8px 24px rgba(0, 0, 0, 0.2))",
                          fontSize: "12px",
                          minWidth: "220px",
                          pointerEvents: "auto",
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: "8px",
                            fontWeight: 700,
                            marginBottom: "6px",
                            paddingBottom: "4px",
                            borderBottom: "1px solid var(--line)",
                          }}
                        >
                          <span>
                            {cfg.periodFilterLabel}: {wk.weekLabel || wk.label}
                          </span>
                          <button
                            type="button"
                            className="icon-button"
                            title="Open full drilldown"
                            aria-label="Open full drilldown"
                            onMouseDown={(e) => e.stopPropagation()}
                            onTouchStart={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              openWeekDrilldown(wk, "");
                            }}
                            style={{
                              width: "26px",
                              height: "26px",
                              minWidth: "26px",
                              minHeight: "26px",
                              padding: 0,
                            }}
                          >
                            <ArrowUpRight size={14} />
                          </button>
                        </div>
                        <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                          {payload.map((entry) => (
                            <div
                              key={entry.dataKey}
                              style={{
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "space-between",
                                gap: "8px",
                              }}
                            >
                              <span
                                style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
                              >
                                <span
                                  style={{
                                    width: "8px",
                                    height: "8px",
                                    borderRadius: "50%",
                                    background: entry.color || "var(--primary)",
                                  }}
                                />
                                <span>{entry.name}</span>
                              </span>
                              <span
                                style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
                              >
                                <strong>₹{Number(entry.value || 0).toFixed(2)}</strong>
                                <button
                                  type="button"
                                  className="icon-button"
                                  title={`Open ${entry.name} drilldown`}
                                  aria-label={`Open ${entry.name} drilldown`}
                                  onMouseDown={(e) => e.stopPropagation()}
                                  onTouchStart={(e) => e.stopPropagation()}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openWeekDrilldown(wk, entry.name);
                                  }}
                                  style={{
                                    width: "24px",
                                    height: "24px",
                                    minWidth: "24px",
                                    minHeight: "24px",
                                    padding: 0,
                                  }}
                                >
                                  <ArrowUpRight size={13} />
                                </button>
                              </span>
                            </div>
                          ))}
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: "12px",
                              marginTop: "4px",
                              paddingTop: "4px",
                              borderTop: "1px solid var(--line)",
                            }}
                          >
                            <span>
                              Stacked Total (÷ {wk.weekDayDivisor || 7}{" "}
                              {(wk.weekDayDivisor || 7) === 1 ? "day" : "days"})
                            </span>
                            <strong>
                              ₹
                              {(
                                Number(wk.avgBreakfastCost || 0) +
                                Number(wk.avgLunchCost || 0) +
                                Number(wk.avgEveningSnacksCost || 0) +
                                Number(wk.avgDinnerCost || 0)
                              ).toFixed(2)}
                            </strong>
                          </div>
                        </div>
                      </div>
                    );
                  }}
                />
                <Legend />
                <Bar
                  dataKey="avgBreakfastCost"
                  name="Breakfast"
                  stackId="dietTiming"
                  fill="var(--dashboard-series-1, #2563eb)"
                />
                <Bar
                  dataKey="avgLunchCost"
                  name="Lunch"
                  stackId="dietTiming"
                  fill="var(--dashboard-series-2, #16a34a)"
                />
                <Bar
                  dataKey="avgEveningSnacksCost"
                  name="Evening Snacks"
                  stackId="dietTiming"
                  fill="var(--dashboard-series-3, #d97706)"
                />
                <Bar
                  dataKey="avgDinnerCost"
                  name="Dinner"
                  stackId="dietTiming"
                  fill="var(--dashboard-series-4, #9333ea)"
                  radius={[6, 6, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      ) : null}

      <div className="card">
        <div className="section-title">
          <CalendarDays size={17} />
          {cfg.tableTitle}
        </div>
        <Pagination
          page={safePage}
          setPage={setPage}
          total={filteredAndSortedWeeks.length}
          {...pagination}
          sortOptions={[
            { value: "weekStart", label: "Week" },
            { value: "avgDailyCost", label: "Avg Daily Cost" },
            { value: "avgBreakfastCost", label: "Avg Breakfast" },
            { value: "avgLunchCost", label: "Avg Lunch" },
            { value: "avgEveningSnacksCost", label: "Avg Evening Snacks" },
            { value: "avgDinnerCost", label: "Avg Dinner" },
            { value: "totalWeekCost", label: "Total Week Cost" },
            { value: "pricedDays", label: "Priced Days" },
          ]}
        />
        {visibleWeeks.length ? (
          <div
            className="table-scroll"
            style={{ overflowX: "auto", WebkitOverflowScrolling: "touch" }}
          >
            <table className="data-table weekly-recipe-cost-table">
              <thead>
                <tr>
                  <th>{cfg.periodColLabel}</th>
                  <th>Priced / Planned Days</th>
                  <th>Priced / Planned Recipes</th>
                  <th>Avg Breakfast</th>
                  <th>Avg Lunch</th>
                  <th>Avg Evening Snacks</th>
                  <th>Avg Dinner</th>
                  <th>{cfg.totalColLabel}</th>
                  <th>{cfg.avgColLabel}</th>
                </tr>
              </thead>
              <tbody ref={swipeProps.rowsRef}>
                {visibleWeeks.map((wk) => (
                  <tr key={wk.weekStart}>
                    <td>
                      <strong>{formatPeriodDisplay(wk, activePeriod)}</strong>
                    </td>
                    <td>
                      {wk.pricedDays} / {wk.activeDays}
                    </td>
                    <td>
                      {wk.pricedRecipes} / {wk.totalRecipes}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="table-link-button"
                        style={{ color: "var(--dashboard-series-1, #2563eb)", cursor: "pointer" }}
                        title="Drill down into Breakfast recipe costs"
                        onClick={() => openWeekDrilldown(wk, "Breakfast")}
                      >
                        ₹{Number(wk.avgBreakfastCost || 0).toFixed(2)}
                      </button>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="table-link-button"
                        style={{ color: "var(--dashboard-series-2, #16a34a)", cursor: "pointer" }}
                        title="Drill down into Lunch recipe costs"
                        onClick={() => openWeekDrilldown(wk, "Lunch")}
                      >
                        ₹{Number(wk.avgLunchCost || 0).toFixed(2)}
                      </button>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="table-link-button"
                        style={{ color: "var(--dashboard-series-3, #d97706)", cursor: "pointer" }}
                        title="Drill down into Evening Snacks recipe costs"
                        onClick={() => openWeekDrilldown(wk, "Evening Snacks")}
                      >
                        ₹{Number(wk.avgEveningSnacksCost || 0).toFixed(2)}
                      </button>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="table-link-button"
                        style={{ color: "var(--dashboard-series-4, #9333ea)", cursor: "pointer" }}
                        title="Drill down into Dinner recipe costs"
                        onClick={() => openWeekDrilldown(wk, "Dinner")}
                      >
                        ₹{Number(wk.avgDinnerCost || 0).toFixed(2)}
                      </button>
                    </td>
                    <td>
                      <strong style={{ color: "var(--dashboard-series-5, #0891b2)" }}>
                        ₹{Number(wk.totalWeekCost || 0).toFixed(2)}
                      </strong>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="table-link-button"
                        style={{ color: "var(--primary, #1769aa)", cursor: "pointer" }}
                        title="Drill down into all diet timing recipe costs"
                        onClick={() => openWeekDrilldown(wk, "")}
                      >
                        ₹{Number(wk.avgDailyCost || 0).toFixed(2)}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-card">
            {loading
              ? "Loading weekly recipe costs…"
              : "No Diet Chart data for the selected range."}
          </div>
        )}
        <Pagination
          page={safePage}
          setPage={setPage}
          total={filteredAndSortedWeeks.length}
          {...pagination}
          sortOptions={[
            { value: "weekStart", label: "Week" },
            { value: "avgDailyCost", label: "Avg Daily Cost" },
            { value: "avgBreakfastCost", label: "Avg Breakfast" },
            { value: "avgLunchCost", label: "Avg Lunch" },
            { value: "avgEveningSnacksCost", label: "Avg Evening Snacks" },
            { value: "avgDinnerCost", label: "Avg Dinner" },
            { value: "totalWeekCost", label: "Total Week Cost" },
            { value: "pricedDays", label: "Priced Days" },
          ]}
        />
      </div>
    </section>
  );
}
