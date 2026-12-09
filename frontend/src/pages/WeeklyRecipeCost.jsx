import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import { CalendarDays, ChevronDown, ChevronRight, ExternalLink, Filter, IndianRupee, LocateFixed, RefreshCw, RotateCcw } from "lucide-react";
import { api } from "../lib/api";
import { formatDateKolkata, shiftIsoDate, todayKolkata } from "../utils/dates";
import Pagination from "../components/Pagination";
import Modal from "../components/Modal";
import { usePagination } from "../hooks/usePagination";
import { useCollapsibleState } from "../hooks/useCollapsiblePreference";
import { useStickyFilterBanner } from "../hooks/useStickyFilterBanner";
import { useSwipePagination } from "../hooks/useSwipePagination";
import {
  describeAutoMatchReason,
  fetchLocationsWithGps,
  formatLocationOptionLabel,
  getCurrentGpsPosition,
  isValidCoordinates,
  pickBestLocation,
  recordLocationSelection,
} from "../lib/locationTracker";

export default function WeeklyRecipeCost() {
  const defaultTo = todayKolkata();
  const defaultFrom = shiftIsoDate(defaultTo, -83); // 12 weeks (Sun-Sat)

  const [locations, setLocations] = useState([]);
  const [locationId, setLocationId] = useState("");
  const [fromDate, setFromDate] = useState(defaultFrom);
  const [toDate, setToDate] = useState(defaultTo);
  const [currentCoords, setCurrentCoords] = useState(null);
  const [detectingGps, setDetectingGps] = useState(false);
  const [autoLocationHint, setAutoLocationHint] = useState("");
  const userChoseLocationRef = useRef(false);

  const [data, setData] = useState({ weeks: [], summary: {} });
  const [loading, setLoading] = useState(true);
  const [filtersCollapsed, setFiltersCollapsed] = useCollapsibleState("weekly-recipe-cost", false);
  const filterCardRef = useRef(null);
  const { stickyHeaderOffset, showFloatingBanner } = useStickyFilterBanner(filterCardRef, [filtersCollapsed]);
  const [error, setError] = useState("");
  const [selectedWeek, setSelectedWeek] = useState(null);
  const [drilldownTab, setDrilldownTab] = useState("recipes");

  const pagination = usePagination("weekly-recipe-cost-v2", "weekStart", "desc");
  const [page, setPage] = useState(1);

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
        if (!userChoseLocationRef.current && bundle?.bestLocation?.id) {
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
  }, [locationId, fromDate, toDate]);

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
    const search = String(pagination.search || "").trim().toLowerCase();
    const list = (data.weeks || []).filter((w) => {
      if (!search) return true;
      return (
        String(w.weekLabel || "").toLowerCase().includes(search) ||
        formatDateKolkata(w.weekStart).toLowerCase().includes(search) ||
        formatDateKolkata(w.weekEnd).toLowerCase().includes(search)
      );
    });
    const col = pagination.sortColumn || "weekStart";
    const dir = pagination.sortDirection === "asc" ? 1 : -1;
    return [...list].sort((a, b) => {
      if (col === "avgDailyCost") return (a.avgDailyCost - b.avgDailyCost) * dir;
      if (col === "avgBreakfastCost") return ((a.avgBreakfastCost || 0) - (b.avgBreakfastCost || 0)) * dir;
      if (col === "avgLunchCost") return ((a.avgLunchCost || 0) - (b.avgLunchCost || 0)) * dir;
      if (col === "avgEveningSnacksCost") return ((a.avgEveningSnacksCost || 0) - (b.avgEveningSnacksCost || 0)) * dir;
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

  const swipeProps = useSwipePagination({
    page: safePage,
    total: filteredAndSortedWeeks.length,
    pageSize: pagination.pageSize,
    setPage,
    disabled: Boolean(selectedWeek),
  });

  const chartData = useMemo(
    () =>
      [...(data.weeks || [])]
        .sort((a, b) => String(b.weekStart || "").localeCompare(String(a.weekStart || "")))
        .map((w) => ({
        weekStart: w.weekStart,
        label: formatDateKolkata(w.weekStart),
        weekLabel: `${formatDateKolkata(w.weekStart)} – ${formatDateKolkata(w.weekEnd)}`,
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
    [data.weeks],
  );

  const summary = data.summary || {};

  const stickyFilterSummaryText = useMemo(() => {
    const locName = locations.find((l) => String(l.id) === String(locationId))?.name || "All locations";
    const fromLabel = fromDate ? formatDateKolkata(fromDate) : "Any";
    const toLabel = toDate ? formatDateKolkata(toDate) : "Any";
    const parts = [`Location: ${locName}`, `Range: ${fromLabel} – ${toLabel}`];
    if (String(pagination.search || "").trim()) {
      parts.push(`Search: "${String(pagination.search).trim()}"`);
    }
    return parts.join(" · ");
  }, [locations, locationId, fromDate, toDate, pagination.search]);

  return (
    <section {...swipeProps}>
      {showFloatingBanner ? (
        <div className="report-sticky-filter-banner" style={{ top: `${stickyHeaderOffset}px` }}>
          <Filter size={15} />
          <span>{stickyFilterSummaryText}</span>
        </div>
      ) : null}
      <div className="page-heading">
        <div>
          <h1>Weekly Recipe Cost</h1>
          <p>
            Per-week average daily recipe cost calculated from Food Chart meal plans and recipe
            preparation prices.
          </p>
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
        </div>
      </div>

      <div className="card form-stack" ref={filterCardRef} style={{ marginBottom: 14 }}>
        <button
          type="button"
          className="collapsible-form-toggle"
          aria-expanded={!filtersCollapsed}
          onClick={() => setFiltersCollapsed((v) => !v)}
          style={!filtersCollapsed ? { marginBottom: 10, gridColumn: "1 / -1" } : { gridColumn: "1 / -1" }}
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
                disabled={detectingGps || !locations.length}
              >
                <LocateFixed size={13} />
                {detectingGps ? "Locating…" : "Auto GPS"}
              </button>
            </span>
            <select
              value={locationId}
              onChange={(e) => {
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
              <option value="">All locations</option>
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

      {error ? <div className="error-notice" style={{ marginBottom: 14 }}>{error}</div> : null}

      <div className="summary-card" style={{ marginBottom: 14 }}>
        <div>
          <span>Overall Avg / Day</span>
          <strong>₹{Number(summary.overallAvgDailyCost || 0).toFixed(2)}</strong>
        </div>
        <div>
          <span>Latest Week Avg / Day</span>
          <strong>₹{Number(summary.latestWeekAvgDailyCost || 0).toFixed(2)}</strong>
        </div>
        <div>
          <span>Total Recipe Cost</span>
          <strong>₹{Number(summary.totalCost || 0).toFixed(2)}</strong>
        </div>
        <div>
          <span>Weeks Analyzed</span>
          <strong>{Number(summary.totalWeeks || 0)}</strong>
        </div>
      </div>

      {chartData.length ? (
        <div className="card" style={{ marginBottom: 14 }}>
          <div className="section-title">
            <IndianRupee size={17} />
            Average Daily Recipe Cost per Week (Sun–Sat)
          </div>
          <div style={{ width: "100%", height: 280 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 10, right: 16, left: 4, bottom: 16 }}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => `₹${v}`} />
                <Tooltip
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
                          minWidth: "190px",
                        }}
                      >
                        <div
                          style={{
                            fontWeight: 700,
                            marginBottom: "6px",
                            paddingBottom: "4px",
                            borderBottom: "1px solid var(--line)",
                          }}
                        >
                          Week: {wk.weekLabel || wk.label}
                        </div>
                        <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                          {payload.map((entry) => (
                            <div
                              key={entry.dataKey}
                              style={{
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "space-between",
                                gap: "12px",
                              }}
                            >
                              <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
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
                              <strong>₹{Number(entry.value || 0).toFixed(2)}</strong>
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
                            <span>Stacked Total (÷ {wk.weekDayDivisor || 7} {(wk.weekDayDivisor || 7) === 1 ? "day" : "days"})</span>
                            <strong>
                              ₹{(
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
                <Bar dataKey="avgBreakfastCost" name="Breakfast" stackId="dietTiming" fill="var(--dashboard-series-1, #2563eb)" />
                <Bar dataKey="avgLunchCost" name="Lunch" stackId="dietTiming" fill="var(--dashboard-series-2, #16a34a)" />
                <Bar dataKey="avgEveningSnacksCost" name="Evening Snacks" stackId="dietTiming" fill="var(--dashboard-series-3, #d97706)" />
                <Bar dataKey="avgDinnerCost" name="Dinner" stackId="dietTiming" fill="var(--dashboard-series-4, #9333ea)" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      ) : null}

      <div className="card">
        <div className="section-title">
          <CalendarDays size={17} />
          Weekly Breakdown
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
          <div className="table-scroll" style={{ overflowX: "auto", WebkitOverflowScrolling: "touch" }}>
            <table className="data-table weekly-recipe-cost-table">
              <thead>
                <tr>
                  <th>Week (Sun–Sat)</th>
                  <th>Priced / Planned Days</th>
                  <th>Priced / Planned Recipes</th>
                  <th>Avg Breakfast</th>
                  <th>Avg Lunch</th>
                  <th>Avg Evening Snacks</th>
                  <th>Avg Dinner</th>
                  <th>Total Week Cost</th>
                  <th>Avg Daily Recipe Cost</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {visibleWeeks.map((wk) => (
                  <tr
                    key={wk.weekStart}
                    onClick={() => {
                      setDrilldownTab("recipes");
                      setSelectedWeek(wk);
                    }}
                    style={{ cursor: "pointer" }}
                    title="Click to drill down into recipe costs per diet timing"
                  >
                    <td>
                      <strong>
                        {formatDateKolkata(wk.weekStart)} – {formatDateKolkata(wk.weekEnd)}
                      </strong>
                    </td>
                    <td>
                      {wk.pricedDays} / {wk.activeDays}
                    </td>
                    <td>
                      {wk.pricedRecipes} / {wk.totalRecipes}
                    </td>
                    <td>
                      <strong style={{ color: "var(--dashboard-series-1, #2563eb)" }}>
                        ₹{Number(wk.avgBreakfastCost || 0).toFixed(2)}
                      </strong>
                    </td>
                    <td>
                      <strong style={{ color: "var(--dashboard-series-2, #16a34a)" }}>
                        ₹{Number(wk.avgLunchCost || 0).toFixed(2)}
                      </strong>
                    </td>
                    <td>
                      <strong style={{ color: "var(--dashboard-series-3, #d97706)" }}>
                        ₹{Number(wk.avgEveningSnacksCost || 0).toFixed(2)}
                      </strong>
                    </td>
                    <td>
                      <strong style={{ color: "var(--dashboard-series-4, #9333ea)" }}>
                        ₹{Number(wk.avgDinnerCost || 0).toFixed(2)}
                      </strong>
                    </td>
                    <td>
                      <strong style={{ color: "var(--dashboard-series-5, #0891b2)" }}>
                        ₹{Number(wk.totalWeekCost || 0).toFixed(2)}
                      </strong>
                    </td>
                    <td>
                      <strong style={{ color: "var(--primary, #1769aa)" }}>
                        ₹{Number(wk.avgDailyCost || 0).toFixed(2)}
                      </strong>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="icon-button soft"
                        title="Drill down: cost per recipe per diet timing"
                        aria-label="Drill down into week"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDrilldownTab("recipes");
                          setSelectedWeek(wk);
                        }}
                      >
                        <ExternalLink size={15} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-card">
            {loading ? "Loading weekly recipe costs…" : "No Food Chart data for the selected range."}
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

      <Modal
        open={Boolean(selectedWeek)}
        cardClassName="modal-card--wide"
        title={
          selectedWeek
            ? `Week Drilldown (${formatDateKolkata(selectedWeek.weekStart)} – ${formatDateKolkata(selectedWeek.weekEnd)})`
            : "Week Drilldown"
        }
        onClose={() => setSelectedWeek(null)}
      >
        {selectedWeek ? (
          <div style={{ display: "flex", flexDirection: "column", gap: "12px", overflowY: "auto" }}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center", justifyContent: "space-between" }}>
              <div className="inventory-tab-bar" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={drilldownTab === "recipes"}
                  className={`inventory-tab-btn${drilldownTab === "recipes" ? " is-active" : ""}`}
                  onClick={() => setDrilldownTab("recipes")}
                >
                  Cost per Recipe &amp; Diet Timing
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={drilldownTab === "daily"}
                  className={`inventory-tab-btn${drilldownTab === "daily" ? " is-active" : ""}`}
                  onClick={() => setDrilldownTab("daily")}
                >
                  Daily Breakdown
                </button>
              </div>
              <span style={{ fontSize: "12px", color: "var(--muted)" }}>
                Week Total: <strong>₹{Number(selectedWeek.totalWeekCost || 0).toFixed(2)}</strong> ·{" "}
                {selectedWeek.weekDayDivisor || 7}{" "}
                {(selectedWeek.weekDayDivisor || 7) === 1 ? "day" : "days"}
              </span>
            </div>

            {drilldownTab === "recipes" ? (
              (selectedWeek.recipeTimings || []).length ? (
                <div className="table-scroll">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Diet Timing</th>
                        <th>Recipe</th>
                        <th className="number-cell">Planned</th>
                        <th className="number-cell">Cost / Meal</th>
                        <th className="number-cell">Week Total</th>
                        <th className="number-cell">Avg / Day</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(selectedWeek.recipeTimings || []).map((item, idx) => (
                        <tr key={`${item.meal}-${item.recipeName}-${idx}`}>
                          <td>
                            <span className="chip">{item.meal}</span>
                          </td>
                          <td>
                            <strong>{item.recipeName}</strong>
                          </td>
                          <td className="number-cell">{item.occurrences}×</td>
                          <td className="number-cell">
                            {item.priced && item.unitCost != null
                              ? `₹${Number(item.unitCost).toFixed(2)}`
                              : "Unpriced"}
                          </td>
                          <td className="number-cell">
                            <strong>₹{Number(item.totalCost || 0).toFixed(2)}</strong>
                          </td>
                          <td className="number-cell">
                            ₹{Number(item.avgCost || 0).toFixed(2)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="empty-card">No recipes planned for this week.</div>
              )
            ) : (
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th className="number-cell">Breakfast</th>
                      <th className="number-cell">Lunch</th>
                      <th className="number-cell">Evening Snacks</th>
                      <th className="number-cell">Dinner</th>
                      <th className="number-cell">Priced / Planned</th>
                      <th className="number-cell">Day Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(selectedWeek.days || []).map((d) => (
                      <tr key={d.date}>
                        <td>{formatDateKolkata(d.date)}</td>
                        <td className="number-cell">₹{Number(d.breakfastCost || 0).toFixed(2)}</td>
                        <td className="number-cell">₹{Number(d.lunchCost || 0).toFixed(2)}</td>
                        <td className="number-cell">₹{Number(d.eveningSnacksCost || 0).toFixed(2)}</td>
                        <td className="number-cell">₹{Number(d.dinnerCost || 0).toFixed(2)}</td>
                        <td className="number-cell">
                          {d.pricedRecipes} / {d.totalRecipes}
                        </td>
                        <td className="number-cell">
                          <strong>₹{Number(d.totalCost || 0).toFixed(2)}</strong>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : null}
      </Modal>
    </section>
  );
}
