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

import SurvivorMonthlyReportToolbar from "./SurvivorMonthlyReportToolbar";
import SurvivorMonthlyReportTables from "./SurvivorMonthlyReportTables";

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

      <SurvivorMonthlyReportToolbar
        filterCardRef={filterCardRef}
        filtersCollapsed={filtersCollapsed}
        setFiltersCollapsed={setFiltersCollapsed}
        month={month}
        setMonth={setMonth}
        shiftMonth={shiftMonth}
        currentMonthYm={currentMonthYm}
        triggerMonthSwipe={triggerMonthSwipe}
        locations={locations}
        locationId={locationId}
        setLocationId={setLocationId}
        globalLocation={globalLocation}
        userChoseLocationRef={userChoseLocationRef}
        currentCoords={currentCoords}
        setAutoLocationHint={setAutoLocationHint}
        handleUseGps={handleUseGps}
        detectingGps={detectingGps}
        autoLocationHint={autoLocationHint}
      />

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

        <SurvivorMonthlyReportTables
          report={report}
          month={month}
          loading={loading}
          matrixCategories={matrixCategories}
          matrixColumnTotals={matrixColumnTotals}
          selectedMealFilter={selectedMealFilter}
          setSelectedMealFilter={setSelectedMealFilter}
          fallbackRecipesByMeal={fallbackRecipesByMeal}
        />
      </div>
    </section>
  );
}
