/**
 * @file frontend/src/pages/SurvivorMonthlyReport/SurvivorMonthlyReport.jsx
 * @description React page component for Survivor Monthly Report.
 * @exports SurvivorMonthlyReport
 */

import { money } from "../../lib/formatters.js";
import { useGlobalLocationFilter } from "../../hooks/useGlobalLocationFilter";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useCollapsibleState } from "../../hooks/useCollapsiblePreference";
import { useSwipeTransition } from "../../hooks/useSwipeTransition";
import { useStickyFilterBanner } from "../../hooks/useStickyFilterBanner";
import {
  ChevronDown,
  ChevronRight,
  Download,
  Filter,
  LocateFixed,
  RotateCcw,
  Users,
  Utensils,
  Wallet,
} from "lucide-react";
import { api, downloadApiPostBlob, showToast } from "../../lib/api";
import { saveOrOpenBlob } from "../../lib/download";
import {
  describeAutoMatchReason,
  fetchLocationsWithGps,
  formatLocationOptionLabel,
  getCurrentGpsPosition,
  isValidCoordinates,
  pickBestLocation,
  recordLocationSelection,
} from "../../lib/locationTracker";
import { shareOnWhatsApp } from "../../lib/whatsappShare";
import WhatsAppIcon from "../../components/WhatsAppIcon/WhatsAppIcon";
import { todayKolkata } from "../../utils/dates";
import "../Inventory/inventory.css";

function shiftMonth(ym, delta) {
  const [y, m] = String(ym || todayKolkata().slice(0, 7))
    .split("-")
    .map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`;
}

export default function SurvivorMonthlyReport() {
  const smrContentRef = useRef(null);
  const initialLoadedRef = useRef(false);
  const [month, setMonth] = useState(() => todayKolkata().slice(0, 7));
  const triggerMonthSwipe = useSwipeTransition(month, smrContentRef);
  const [locations, setLocations] = useState([]);
  const globalLocation = useGlobalLocationFilter();
  const [locationId, setLocationId] = useState(() =>
    globalLocation.isLocked ? globalLocation.id : "",
  );
  useEffect(() => {
    if (!globalLocation.isLocked) return;
    userChoseLocationRef.current = true;
    setAutoLocationHint("Locked by Settings location filter");
    setLocationId((prev) => (prev === globalLocation.id ? prev : globalLocation.id));
  }, [globalLocation.isLocked, globalLocation.id]);
  const [detectingGps, setDetectingGps] = useState(false);
  const [currentCoords, setCurrentCoords] = useState(null);
  const [autoLocationHint, setAutoLocationHint] = useState("");
  const userChoseLocationRef = useRef(false);

  const [report, setReport] = useState(null);
  const [selectedMealFilter, setSelectedMealFilter] = useState("");
  const [fallbackRecipesByMeal, setFallbackRecipesByMeal] = useState(null);
  const [loading, setLoading] = useState(false);
  const [filtersCollapsed, setFiltersCollapsed] = useCollapsibleState(
    "survivor-monthly-report",
    false,
  );
  const filterCardRef = useRef(null);
  const { stickyHeaderOffset, showFloatingBanner } = useStickyFilterBanner(filterCardRef, [
    filtersCollapsed,
  ]);

  useEffect(() => {
    let cancelled = false;
    fetchLocationsWithGps({ silent: true, fastInitial: true })
      .then((locBundle) => {
        if (cancelled) return;
        const locs = Array.isArray(locBundle?.locations) ? locBundle.locations : [];
        setLocations(locs);
        if (isValidCoordinates(locBundle?.coords)) {
          setCurrentCoords(locBundle.coords);
        }
        if (!userChoseLocationRef.current && locBundle?.bestLocation) {
          setLocationId(String(locBundle.bestLocation.id));
          setAutoLocationHint(describeAutoMatchReason(locBundle.bestLocation));
        }
        if (!userChoseLocationRef.current) {
          getCurrentGpsPosition({ timeout: 6000 })
            .then(async (liveCoords) => {
              if (cancelled || !isValidCoordinates(liveCoords)) return;
              setCurrentCoords(liveCoords);
              const refreshed = await fetchLocationsWithGps({
                coords: liveCoords,
                silent: true,
              }).catch(() => null);
              if (!cancelled && Array.isArray(refreshed?.locations) && refreshed.locations.length) {
                setLocations(refreshed.locations);
                if (!userChoseLocationRef.current && refreshed.bestLocation) {
                  setLocationId(String(refreshed.bestLocation.id));
                  setAutoLocationHint(describeAutoMatchReason(refreshed.bestLocation));
                }
              }
            })
            .catch(() => {});
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ month });
      if (locationId) qs.set("locationId", locationId);
      const data = await api(`/survivor-monthly-report?${qs.toString()}`, {
        silent: initialLoadedRef.current,
      });
      initialLoadedRef.current = true;
      setReport(data);
    } catch (e) {
      showToast("error", e.message || "Unable to load survivor monthly report.");
    } finally {
      setLoading(false);
    }
  }, [month, locationId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!report || report?.meals?.topRecipesByMeal || !report.monthStart || !report.monthEnd) {
      setFallbackRecipesByMeal(null);
      return;
    }
    let cancelled = false;
    const qs = new URLSearchParams({
      startDate: report.monthStart,
      endDate: report.monthEnd,
    });
    if (locationId) qs.set("locationId", locationId);
    api(`/diet-chart?${qs.toString()}`, { silent: true })
      .then((entries) => {
        if (cancelled || !Array.isArray(entries)) return;
        const grouped = {};
        const todayStr = todayKolkata();
        entries.forEach((entry) => {
          const entryDate = String(entry?.date || entry?.chart_date || "").slice(0, 10);
          const isPast = Boolean(entryDate && entryDate < todayStr);
          const hasStockOut = Boolean(entry?.hasStockOut || entry?.alreadyDeducted);
          if (!isPast && !hasStockOut) return;
          const mealKey = String(entry?.meal || "").trim();
          const recipeName = String(
            entry?.recipe?.name || entry?.recipe_name || entry?.recipeName || "Recipe",
          ).trim();
          if (!mealKey || !recipeName) return;
          if (!grouped[mealKey]) grouped[mealKey] = new Map();
          grouped[mealKey].set(recipeName, (grouped[mealKey].get(recipeName) || 0) + 1);
        });
        const formatted = Object.fromEntries(
          Object.entries(grouped).map(([k, map]) => [
            k,
            [...map.entries()]
              .map(([name, count]) => ({ name, count }))
              .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
              .slice(0, 15),
          ]),
        );
        setFallbackRecipesByMeal(formatted);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [report, locationId]);

  const handleUseGps = async () => {
    setDetectingGps(true);
    try {
      const coords = await getCurrentGpsPosition({ timeout: 6000 });
      if (isValidCoordinates(coords)) {
        setCurrentCoords(coords);
        const bundle = await fetchLocationsWithGps({ coords, silent: true });
        const locs = Array.isArray(bundle?.locations) ? bundle.locations : [];
        if (locs.length) {
          setLocations(locs);
          const best = pickBestLocation(locs);
          if (best) {
            userChoseLocationRef.current = false;
            setLocationId(String(best.id));
            setAutoLocationHint(describeAutoMatchReason(best));
          }
        }
      }
    } finally {
      setDetectingGps(false);
    }
  };

  const handleShareWhatsApp = () => {
    if (!report) return;
    const lines = [
      `*Per-Survivor Monthly Cost & Meal Report — ${report.monthLabel}*`,
      `Period: ${report.monthStart} to ${report.monthEnd}`,
      `Location: ${report.locationName || "All locations"}`,
      "",
      `*Total Monthly Spend:* ${money(report.totalSpend)}`,
      `*Active Survivors:* ${report.survivorCount}`,
      `*Planned Meal Days:* ${report.meals?.plannedDays || 0} (${report.meals?.totalEntries || 0} recipes)`,
    ];

    if ((report.survivors || []).length) {
      lines.push("", "*Per-Survivor Cost:*");
      report.survivors.forEach((s, idx) => {
        lines.push(
          `${idx + 1}. ${s.survivorName}: ${money(s.totalAmount)} (${s.sharePct}% · Top: ${s.topCategory})`,
        );
      });
    }

    const mealEntries = Object.entries(report.meals?.byMeal || {});
    if (mealEntries.length) {
      lines.push("", "*Monthly Meal Counts:*");
      mealEntries.forEach(([m, cnt]) => {
        lines.push(`• ${m}: ${cnt} recipes`);
      });
    }

    void shareOnWhatsApp(lines.join("\n"));
  };

  const stickyFilterSummaryText = useMemo(() => {
    const locName =
      locations.find((l) => String(l.id) === String(locationId))?.name || "All locations";
    const monthLabel = report?.monthLabel || month;
    return `Location: ${locName} · Month: ${monthLabel}`;
  }, [locations, locationId, report?.monthLabel, month]);

  const matrixCategories = report?.matrix?.categories || [];
  const matrixColumnTotals = report?.matrix?.columnTotals || {};
  const currentMonthYm = todayKolkata().slice(0, 7);
  const touchSwipeRef = useRef({
    x: 0,
    y: 0,
    t: 0,
    tableEl: null,
    startScrollLeft: 0,
    ignore: true,
  });
  const lastTapRef = useRef({ t: 0, x: 0, y: 0 });

  const jumpToCurrentMonth = () => {
    if (month !== currentMonthYm) {
      triggerMonthSwipe(currentMonthYm > month ? "next" : "prev", () => setMonth(currentMonthYm));
    }
  };

  const handleDoubleClick = (e) => {
    const target = e.target;
    if (
      target &&
      typeof target.closest === "function" &&
      target.closest("button, a, input, select, textarea, label, .modal-backdrop")
    ) {
      return;
    }
    jumpToCurrentMonth();
  };

  const handleTouchStart = (e) => {
    if (e.touches.length !== 1) {
      touchSwipeRef.current = { x: 0, y: 0, t: 0, tableEl: null, startScrollLeft: 0, ignore: true };
      return;
    }
    const target = e.target;
    if (
      target &&
      typeof target.closest === "function" &&
      target.closest("input, select, textarea, button, a, .modal-backdrop")
    ) {
      touchSwipeRef.current = { x: 0, y: 0, t: 0, tableEl: null, startScrollLeft: 0, ignore: true };
      return;
    }
    const tableEl =
      target && typeof target.closest === "function"
        ? target.closest(".inventory-table-wrap")
        : null;
    const touch = e.touches[0];
    touchSwipeRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      t: Date.now(),
      tableEl,
      startScrollLeft: tableEl ? tableEl.scrollLeft : 0,
      ignore: false,
    };
  };

  const handleTouchEnd = (e) => {
    const start = touchSwipeRef.current;
    if (!start || start.ignore || !e.changedTouches || !e.changedTouches.length) return;
    touchSwipeRef.current.ignore = true;
    const touch = e.changedTouches[0];
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    const dt = Date.now() - start.t;
    if (dt < 300 && Math.abs(dx) < 12 && Math.abs(dy) < 12) {
      const target = e.target;
      if (!(
        target &&
        typeof target.closest === "function" &&
        target.closest("button, a, input, select, textarea, label, .modal-backdrop")
      )) {
        const now = Date.now();
        const prev = lastTapRef.current;
        if (now - prev.t < 320 && Math.hypot(touch.clientX - prev.x, touch.clientY - prev.y) < 40) {
          lastTapRef.current = { t: 0, x: 0, y: 0 };
          jumpToCurrentMonth();
          return;
        }
        lastTapRef.current = { t: now, x: touch.clientX, y: touch.clientY };
      }
      return;
    }
    if (dt > 750 || Math.abs(dx) < 64 || Math.abs(dx) <= Math.abs(dy) * 1.5) {
      return;
    }
    const tableEl = start.tableEl;
    if (tableEl && tableEl.scrollWidth > tableEl.clientWidth + 4) {
      const atLeftEdge = start.startScrollLeft <= 2 && tableEl.scrollLeft <= 2;
      const maxScroll = tableEl.scrollWidth - tableEl.clientWidth;
      const atRightEdge =
        start.startScrollLeft >= maxScroll - 2 && tableEl.scrollLeft >= maxScroll - 2;
      if (dx > 0 && !atLeftEdge) return;
      if (dx < 0 && !atRightEdge) return;
      if (Math.abs(dx) < 88) return;
    }
    if (dx > 0) {
      triggerMonthSwipe("prev", () => setMonth((m) => shiftMonth(m, -1)));
    } else if (month < currentMonthYm) {
      triggerMonthSwipe("next", () =>
        setMonth((m) => {
          const next = shiftMonth(m, 1);
          return next > currentMonthYm ? currentMonthYm : next;
        }),
      );
    }
  };

  return (
    <section
      className="inventory-page"
      style={{ touchAction: "pan-y" }}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      onDoubleClick={handleDoubleClick}
    >
      {showFloatingBanner ? (
        <div className="report-sticky-filter-banner" style={{ top: `${stickyHeaderOffset}px` }}>
          <Filter size={15} />
          <span>{stickyFilterSummaryText}</span>
        </div>
      ) : null}
      <div className="page-heading">
        <div>
          <h1>Per-Survivor Monthly Cost &amp; Meal Report</h1>
          <p>
            Monthly expense share breakdown per survivor combined with Diet Chart meal activity.
          </p>
        </div>
        <div className="form-actions">
          <button
            type="button"
            className="secondary whatsapp-share-btn"
            disabled={loading || !report}
            onClick={handleShareWhatsApp}
          >
            <WhatsAppIcon size={15} />
            Share WhatsApp
          </button>
          <button
            type="button"
            className="primary"
            disabled={loading || !report}
            onClick={async () => {
              try {
                const rawBlob = await downloadApiPostBlob("/survivor-monthly-report/html", {
                  month,
                  locationId,
                });
                const blob = String(rawBlob.type || "").startsWith("text/html")
                  ? rawBlob
                  : new Blob([rawBlob], { type: "text/html;charset=utf-8" });
                await saveOrOpenBlob(blob, `survivor-monthly-report-${month || "report"}.html`);
                showToast("success", "Interactive HTML report ready.");
              } catch (err) {
                showToast("error", err?.message || "Failed to export HTML report.");
              }
            }}
          >
            <Download size={15} />
            Export HTML
          </button>
        </div>
      </div>

      <div className="card smr-toolbar" ref={filterCardRef}>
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
                style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}
              >
                <span>Location</span>
                <button
                  type="button"
                  className="secondary"
                  style={{ padding: "2px 7px", fontSize: "11px" }}
                  disabled={globalLocation.isLocked || detectingGps || !locations.length}
                  onClick={() => void handleUseGps()}
                >
                  <LocateFixed size={12} /> {detectingGps ? "…" : "GPS"}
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
                  if (val) {
                    void recordLocationSelection(val, {
                      coords: currentCoords,
                      source: "survivor_monthly_report_select",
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

            <label>
              <span>Select Month</span>
              <input
                type="month"
                value={month}
                max={todayKolkata().slice(0, 7)}
                onChange={(e) => setMonth(e.target.value || todayKolkata().slice(0, 7))}
              />
            </label>

            <div className="date-nav-row smr-toolbar-nav" style={{ marginTop: 0 }}>
              <button
                type="button"
                className="secondary date-nav-btn"
                onClick={() => triggerMonthSwipe("prev", () => setMonth((m) => shiftMonth(m, -1)))}
              >
                Previous month
              </button>
              <button
                type="button"
                className="secondary date-nav-btn"
                disabled={month === currentMonthYm}
                onClick={() => {
                  if (month !== currentMonthYm) {
                    triggerMonthSwipe(currentMonthYm > month ? "next" : "prev", () =>
                      setMonth(currentMonthYm),
                    );
                  }
                }}
              >
                This month
              </button>
            </div>
          </>
        ) : null}
      </div>

      <div className="smr-month-content" ref={smrContentRef}>
        <div className="inventory-kpis">
          <div className="inventory-kpi-card">
            <Wallet size={22} />
            <div>
              <strong>{money(report?.totalSpend || 0)}</strong>
              <span>Total monthly spend</span>
            </div>
          </div>
          <div className="inventory-kpi-card">
            <Users size={22} />
            <div>
              <strong>{report?.survivorCount || 0}</strong>
              <span>Survivors with expenses</span>
            </div>
          </div>
          <div className="inventory-kpi-card">
            <Utensils size={22} />
            <div>
              <strong>{report?.meals?.plannedDays || 0} days</strong>
              <span>{report?.meals?.totalEntries || 0} planned recipes</span>
            </div>
          </div>
        </div>

        <section className="card">
          <h2 style={{ marginTop: 0 }}>
            Survivor vs Category Total Cost ({report?.monthLabel || month})
          </h2>
          {report?.survivors?.length && matrixCategories.length ? (
            <div className="inventory-table-wrap">
              <table className="inventory-table smr-matrix-table">
                <thead>
                  <tr>
                    <th>Survivor</th>
                    {matrixCategories.map((cat) => (
                      <th key={cat} className="num">
                        {cat}
                      </th>
                    ))}
                    <th className="num">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {report.survivors.map((s) => (
                    <tr key={s.survivorId}>
                      <td>
                        <strong>{s.survivorName}</strong>
                      </td>
                      {matrixCategories.map((cat) => {
                        const val = Number(s.categoryMap?.[cat] || 0);
                        return (
                          <td
                            key={cat}
                            className="num"
                            style={{ color: val > 0 ? "inherit" : "var(--muted)" }}
                          >
                            {val > 0 ? money(val) : "—"}
                          </td>
                        );
                      })}
                      <td className="num">
                        <strong>{money(s.totalAmount)}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <th>Total</th>
                    {matrixCategories.map((cat) => (
                      <th key={cat} className="num">
                        {money(matrixColumnTotals[cat] || 0)}
                      </th>
                    ))}
                    <th className="num">{money(report?.totalSpend || 0)}</th>
                  </tr>
                </tfoot>
              </table>
            </div>
          ) : (
            <p style={{ color: "var(--muted)", margin: 0 }}>
              {loading
                ? "Loading…"
                : "No survivor vs category expenses recorded for this selection."}
            </p>
          )}
        </section>

        <section className="card">
          <h2 style={{ marginTop: 0 }}>
            Per-Survivor Cost Breakdown ({report?.monthLabel || month})
          </h2>
          {report?.survivors?.length ? (
            <div className="inventory-table-wrap">
              <table className="inventory-table smr-matrix-table smr-breakdown-table">
                <thead>
                  <tr>
                    <th>Survivor</th>
                    <th className="num">Total Share</th>
                    <th className="num">% Share</th>
                    <th className="num">Expenses</th>
                    <th>Top Category</th>
                    <th>Category Breakdown</th>
                  </tr>
                </thead>
                <tbody>
                  {report.survivors.map((s) => (
                    <tr key={s.survivorId}>
                      <td>
                        <strong>{s.survivorName}</strong>
                      </td>
                      <td className="num">
                        <strong>{money(s.totalAmount)}</strong>
                      </td>
                      <td className="num">{s.sharePct}%</td>
                      <td className="num">{s.expenseCount}</td>
                      <td>{s.topCategory}</td>
                      <td>
                        <div className="smr-cat-chips">
                          {s.categories.map((c) => (
                            <span className="smr-cat-chip" key={c.categoryName}>
                              <span>{c.categoryName}:</span>
                              <strong>{money(c.amount)}</strong>
                            </span>
                          ))}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p style={{ color: "var(--muted)", margin: 0 }}>
              {loading ? "Loading…" : "No survivor expenses recorded for this month."}
            </p>
          )}
        </section>

        <section className="card">
          <div className="smr-meal-header">
            <h2 style={{ margin: 0 }}>
              Monthly Meal Summary{selectedMealFilter ? ` · ${selectedMealFilter}` : ""}
            </h2>
            {selectedMealFilter ? (
              <button
                type="button"
                className="secondary smr-meal-reset-btn"
                onClick={() => setSelectedMealFilter("")}
              >
                <RotateCcw size={14} />
                Reset
              </button>
            ) : null}
          </div>
          <div className="smr-meal-grid">
            {Object.entries(report?.meals?.byMeal || {}).map(([meal, cnt]) => {
              const isActive = selectedMealFilter === meal;
              return (
                <button
                  type="button"
                  key={meal}
                  className={`smr-meal-stat is-clickable${isActive ? " is-active" : ""}`}
                  aria-pressed={isActive}
                  onClick={() => setSelectedMealFilter((prev) => (prev === meal ? "" : meal))}
                  title={isActive ? `Clear ${meal} filter` : `Filter recipes by ${meal}`}
                >
                  <span>{meal}</span>
                  <strong>{cnt} recipes</strong>
                </button>
              );
            })}
          </div>
          {(() => {
            const byMealMap = report?.meals?.topRecipesByMeal || fallbackRecipesByMeal || {};
            const displayedRecipes = selectedMealFilter
              ? byMealMap[selectedMealFilter] || []
              : report?.meals?.topRecipes || [];
            if (displayedRecipes.length) {
              return (
                <div className="smr-recipe-pills">
                  {displayedRecipes.map((r) => (
                    <span className="smr-recipe-pill" key={r.name}>
                      {r.name} ({r.count}x)
                    </span>
                  ))}
                </div>
              );
            }
            return (
              <p style={{ color: "var(--muted)", margin: 0 }}>
                {selectedMealFilter
                  ? `No ${selectedMealFilter} recipes planned in Diet Chart for this month.`
                  : "No meals planned in Diet Chart for this month."}
              </p>
            );
          })()}
        </section>
      </div>
    </section>
  );
}
