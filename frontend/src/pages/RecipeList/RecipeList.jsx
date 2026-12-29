/**
 * @file frontend/src/pages/RecipeList/RecipeList.jsx
 * @description Page under Diet Chart to preview and download a period's recipe list as an Excel workbook (dates as merged rows, diet timings as columns).
 * @exports RecipeList
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useGlobalLocationFilter } from "../../hooks/useGlobalLocationFilter";
import {
  CalendarDays,
  ChevronDown,
  ChevronUp,
  Download,
  FileSpreadsheet,
  Filter,
  MapPin,
  PackageMinus,
  RefreshCw,
  X,
} from "lucide-react";
import { api, downloadApiPostBlob } from "../../lib/api";
import { saveOrOpenBlob } from "../../lib/download";
import {
  describeAutoMatchReason,
  fetchLocationsWithGps,
  isValidCoordinates,
  pickBestLocation,
} from "../../lib/locationTracker";
import RecipeYouTubeVideo from "../../components/RecipeYouTubeVideo/RecipeYouTubeVideo";
import { resolveIngredientStockStatus } from "../../lib/recipeStockStatus";
import { useAnimatedPresence } from "../../hooks/useAnimatedPresence";
import { useStickyFilterBanner } from "../../hooks/useStickyFilterBanner";
import "../DietChart/dietChart.css";

const MEAL_TIMINGS = ["Breakfast", "Lunch", "Evening Snacks", "Dinner"];

function todayKolkataIso() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const map = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${map.year}-${map.month}-${map.day}`;
}

function addDaysIso(iso, deltaDays) {
  const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function getWeekBounds(iso) {
  const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = dt.getUTCDay(); // 0 = Sun
  const start = addDaysIso(iso, -dow);
  const end = addDaysIso(start, 6);
  return { start, end };
}

function getMonthBounds(iso) {
  const [y, m] = String(iso).slice(0, 10).split("-").map(Number);
  const start = `${y}-${String(m).padStart(2, "0")}-01`;
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const end = `${y}-${String(m).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
  return { start, end };
}

function enumerateDates(startDate, endDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) return [];
  if (startDate > endDate) return [];
  const dates = [];
  let cursor = startDate;
  while (cursor <= endDate && dates.length <= 366) {
    dates.push(cursor);
    cursor = addDaysIso(cursor, 1);
  }
  return dates;
}

function formatDateLabel(iso) {
  const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (Number.isNaN(dt.getTime())) return { dateText: iso, dayText: "" };
  const dateText = new Intl.DateTimeFormat("en-IN", {
    timeZone: "UTC",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(dt);
  const dayText = new Intl.DateTimeFormat("en-IN", {
    timeZone: "UTC",
    weekday: "short",
  }).format(dt);
  return { dateText, dayText };
}

function showToast(type, message) {
  window.dispatchEvent(new CustomEvent("app:toast", { detail: { type, message } }));
}

export default function RecipeList() {
  const today = useMemo(() => todayKolkataIso(), []);
  const initialWeek = useMemo(() => getWeekBounds(today), [today]);

  const [startDate, setStartDate] = useState(initialWeek.start);
  const [endDate, setEndDate] = useState(initialWeek.end);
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
  const [autoLocationHint, setAutoLocationHint] = useState("");
  const userChoseLocationRef = useRef(false);

  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");
  const [holidays, setHolidays] = useState([]);
  const [filtersOpen, setFiltersOpen] = useState(true);
  const [previewOpen, setPreviewOpen] = useState(true);
  const filterCardRef = useRef(null);
  const { stickyHeaderOffset, showFloatingBanner } = useStickyFilterBanner(filterCardRef, [
    locationId,
    startDate,
    endDate,
    filtersOpen,
  ]);
  const filterBannerRef = useRef(null);
  const [filterBannerHeight, setFilterBannerHeight] = useState(0);
  useEffect(() => {
    const el = filterBannerRef.current;
    if (!showFloatingBanner || !el) {
      setFilterBannerHeight(0);
      return undefined;
    }
    const update = () => setFilterBannerHeight(Math.ceil(el.getBoundingClientRect().height));
    update();
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(update);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [showFloatingBanner]);
  const tableWrapRef = useRef(null);
  const tableRef = useRef(null);
  const theadRef = useRef(null);
  const floatingHeadScrollRef = useRef(null);
  const [floatingHead, setFloatingHead] = useState({
    visible: false,
    left: 0,
    width: 0,
    top: 0,
    colWidths: [],
  });

  useEffect(() => {
    const updateFloatingHead = () => {
      const wrap = tableWrapRef.current;
      const thead = theadRef.current;
      const table = tableRef.current;
      if (!wrap || !thead || !table) {
        setFloatingHead((prev) => (prev.visible ? { ...prev, visible: false } : prev));
        return;
      }
      const stickyTop = stickyHeaderOffset + (showFloatingBanner ? filterBannerHeight : 0);
      const wrapRect = wrap.getBoundingClientRect();
      const theadRect = thead.getBoundingClientRect();
      const shouldShow =
        theadRect.top < stickyTop &&
        wrapRect.bottom > stickyTop + theadRect.height + 12;

      if (!shouldShow) {
        setFloatingHead((prev) => (prev.visible ? { ...prev, visible: false } : prev));
        return;
      }

      const ths = Array.from(thead.querySelectorAll("th"));
      const colWidths = ths.map((th) => th.getBoundingClientRect().width);
      setFloatingHead({
        visible: true,
        left: wrapRect.left,
        width: wrapRect.width,
        top: stickyTop,
        colWidths,
      });

      if (floatingHeadScrollRef.current) {
        floatingHeadScrollRef.current.scrollLeft = wrap.scrollLeft;
      }
    };

    updateFloatingHead();
    window.addEventListener("scroll", updateFloatingHead, { passive: true });
    window.addEventListener("resize", updateFloatingHead);
    const wrap = tableWrapRef.current;
    const onWrapScroll = () => {
      if (floatingHeadScrollRef.current && wrap) {
        floatingHeadScrollRef.current.scrollLeft = wrap.scrollLeft;
      }
    };
    if (wrap) wrap.addEventListener("scroll", onWrapScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", updateFloatingHead);
      window.removeEventListener("resize", updateFloatingHead);
      if (wrap) wrap.removeEventListener("scroll", onWrapScroll);
    };
  }, [stickyHeaderOffset, showFloatingBanner, filterBannerHeight, previewOpen, loading, entries]);
  const scrollToFilters = useCallback(() => {
    setFiltersOpen(true);
    requestAnimationFrame(() => {
      if (filterCardRef.current) {
        const y =
          filterCardRef.current.getBoundingClientRect().top +
          window.scrollY -
          (stickyHeaderOffset || 0) -
          8;
        window.scrollTo({ top: Math.max(0, y), behavior: "smooth" });
      }
    });
  }, [stickyHeaderOffset]);
  const [recipeDetailModal, setRecipeDetailModal] = useState(null);
  const recipesCacheRef = useRef(null);
  const ingredientMetaCacheRef = useRef(null);
  const stockOutCacheRef = useRef(new Map());
  const dateActualStockOutsCacheRef = useRef(new Map());
  const [stockOutState, setStockOutState] = useState({
    loading: false,
    data: null,
  });
  const [showStockOutModal, setShowStockOutModal] = useState(false);

  const loadRecipeStockOut = useCallback(
    async (recipeName, entryDate = "", entryMeal = "") => {
      const cleanName = String(recipeName || "").trim();
      const cleanDate = String(entryDate || "").slice(0, 10);
      const cleanMeal = String(entryMeal || "").trim();
      if (!cleanName) {
        setStockOutState({ loading: false, data: null });
        return;
      }
      const cacheKey = `${cleanDate}|${cleanMeal.toLowerCase()}|${cleanName.toLowerCase()}|${locationId || ""}`;
      if (stockOutCacheRef.current.has(cacheKey)) {
        setStockOutState({ loading: false, data: stockOutCacheRef.current.get(cacheKey) });
        return;
      }
      setStockOutState({ loading: true, data: null });
      try {
        // 1. Check ONLY actual stock-out entered from Diet Chart for this exact date + meal + recipe
        let actualItems = [];
        if (/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
          const dayKey = `${cleanDate}|${locationId || ""}`;
          let dayRows;
          if (dateActualStockOutsCacheRef.current.has(dayKey)) {
            dayRows = dateActualStockOutsCacheRef.current.get(dayKey);
          } else {
            const qs = new URLSearchParams({
              mode: "diet-chart-stock-outs",
              date: cleanDate,
              ...(locationId ? { locationId } : {}),
            });
            const res = await api(`/inventory?${qs.toString()}`, { silent: true }).catch(() => []);
            dayRows = Array.isArray(res) ? res : [];
            dateActualStockOutsCacheRef.current.set(dayKey, dayRows);
          }
          const lowerName = cleanName.toLowerCase();
          const lowerMeal = cleanMeal.toLowerCase();
          actualItems = dayRows.filter((row) => {
            const rName = String(row?.recipeName || "")
              .trim()
              .toLowerCase();
            if (rName !== lowerName) return false;
            const rMeal = String(row?.foodTiming || "")
              .trim()
              .toLowerCase();
            return !lowerMeal || !rMeal || rMeal === lowerMeal;
          });
        }

        let resolved = null;
        if (actualItems.length > 0) {
          resolved = {
            source: "actual",
            date: cleanDate,
            foodTiming: cleanMeal || actualItems[0]?.foodTiming || "",
            items: actualItems,
          };
        } else {
          // 2. Fallback to planned stock-out template for this recipe
          const plannedRes = await api(
            `/inventory?mode=recipe-planned-stock-out&recipeName=${encodeURIComponent(cleanName)}`,
            { silent: true },
          ).catch(() => null);
          const plannedItems = Array.isArray(plannedRes?.items) ? plannedRes.items : [];
          if (plannedItems.length > 0) {
            resolved = {
              source: "planned",
              date: "",
              foodTiming: "",
              items: plannedItems,
            };
          }
        }
        stockOutCacheRef.current.set(cacheKey, resolved);
        setStockOutState({ loading: false, data: resolved });
      } catch {
        setStockOutState({ loading: false, data: null });
      }
    },
    [locationId],
  );
  const [ingredientMeta, setIngredientMeta] = useState({
    mappedItems: {},
    inStockItemIdSet: new Set(),
    inStockItemNameSet: new Set(),
    stockStatusByItemId: {},
    stockStatusByItemName: {},
  });
  const {
    mounted: recipeModalMounted,
    closing: recipeModalClosing,
    value: activeRecipeModal,
  } = useAnimatedPresence(recipeDetailModal, 190);

  const openRecipeDetail = useCallback(
    async (item) => {
      const targetName = String(item?.name || "").trim();
      const targetId = item?.recipe?.id ?? item?.id ?? null;
      if (!targetName) return;
      setShowStockOutModal(false);
      void loadRecipeStockOut(targetName, item?.date || "", item?.meal || "");

      const hasFullDetails = (r) =>
        Boolean(
          r && Array.isArray(r.ingredients) && r.ingredients.length > 0 && Array.isArray(r.steps),
        );

      const findMatch = (list) => {
        if (targetId != null) {
          const byId = list.find((r) => String(r?.id) === String(targetId));
          if (byId) return byId;
        }
        const needle = targetName.toLowerCase();
        const exact = list.find(
          (r) =>
            String(r?.name || "")
              .trim()
              .toLowerCase() === needle,
        );
        if (exact) return exact;
        const baseNeedle = needle.split("(")[0].trim();
        return (
          list.find((r) => {
            const rName = String(r?.name || "")
              .trim()
              .toLowerCase();
            return (
              rName.split("(")[0].trim() === baseNeedle ||
              rName.includes(needle) ||
              needle.includes(rName)
            );
          }) || null
        );
      };

      const applyMeta = (metaRes) => {
        if (!metaRes || typeof metaRes !== "object") return;
        ingredientMetaCacheRef.current = metaRes;
        setIngredientMeta({
          mappedItems:
            metaRes.mappedItems && typeof metaRes.mappedItems === "object"
              ? metaRes.mappedItems
              : {},
          inStockItemIdSet: new Set(
            Array.isArray(metaRes.inStockItemIds)
              ? metaRes.inStockItemIds.map((id) => Number(id))
              : [],
          ),
          inStockItemNameSet: new Set(
            Array.isArray(metaRes.inStockItemNames)
              ? metaRes.inStockItemNames.map((n) =>
                  String(n || "")
                    .trim()
                    .toLowerCase(),
                )
              : [],
          ),
          stockStatusByItemId:
            metaRes.stockStatusByItemId && typeof metaRes.stockStatusByItemId === "object"
              ? metaRes.stockStatusByItemId
              : {},
          stockStatusByItemName:
            metaRes.stockStatusByItemName && typeof metaRes.stockStatusByItemName === "object"
              ? metaRes.stockStatusByItemName
              : {},
        });
      };

      const inlineRecipe = hasFullDetails(item?.recipe) ? item.recipe : null;
      if (inlineRecipe && ingredientMetaCacheRef.current) {
        setRecipeDetailModal({
          recipeName: targetName,
          loading: false,
          recipe: inlineRecipe,
          error: "",
        });
        return;
      }

      if (
        !inlineRecipe &&
        Array.isArray(recipesCacheRef.current) &&
        ingredientMetaCacheRef.current
      ) {
        const matched = findMatch(recipesCacheRef.current);
        setRecipeDetailModal({
          recipeName: targetName,
          loading: false,
          recipe: matched,
          error: matched ? "" : "Full recipe details were not found in Recipe Master.",
        });
        return;
      }

      setRecipeDetailModal({
        recipeName: targetName,
        loading: true,
        recipe: inlineRecipe,
        error: "",
      });
      try {
        const [res, metaRes] = await Promise.all([
          inlineRecipe
            ? Promise.resolve(null)
            : Array.isArray(recipesCacheRef.current)
              ? Promise.resolve(recipesCacheRef.current)
              : api("/recipes", { silent: true }),
          ingredientMetaCacheRef.current
            ? Promise.resolve(ingredientMetaCacheRef.current)
            : api("/ingredient-mappings/skipped", { silent: true }).catch(() => null),
        ]);
        if (metaRes) applyMeta(metaRes);
        if (inlineRecipe) {
          setRecipeDetailModal({
            recipeName: targetName,
            loading: false,
            recipe: inlineRecipe,
            error: "",
          });
          return;
        }
        const list = Array.isArray(res) ? res : [];
        recipesCacheRef.current = list;
        const matched = findMatch(list);
        setRecipeDetailModal({
          recipeName: targetName,
          loading: false,
          recipe: matched,
          error: matched ? "" : "Full recipe details were not found in Recipe Master.",
        });
      } catch (err) {
        setRecipeDetailModal({
          recipeName: targetName,
          loading: false,
          recipe: null,
          error: err?.message || "Failed to load recipe details.",
        });
      }
    },
    [loadRecipeStockOut],
  );

  useEffect(() => {
    let active = true;
    fetchLocationsWithGps()
      .then((bundle) => {
        if (!active) return;
        const list = Array.isArray(bundle?.locations) ? bundle.locations : [];
        setLocations(list);
        if (!userChoseLocationRef.current && list.length) {
          const picked =
            bundle?.bestLocation ||
            (isValidCoordinates(bundle?.coords) ? pickBestLocation(list, bundle.coords) : null) ||
            list[0];
          if (picked?.id != null) {
            setLocationId(String(picked.id));
            setAutoLocationHint(describeAutoMatchReason(picked) || "");
          }
        }
      })
      .catch(() => {
        // Non-fatal: user can retry or still load entries
      });
    api("/meta/holidays")
      .then((rows) => {
        if (!active) return;
        setHolidays(Array.isArray(rows) ? rows : []);
      })
      .catch(() => {
        // Non-fatal: Sundays are still highlighted
      });
    return () => {
      active = false;
    };
  }, []);

  const loadPreview = useCallback(async () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
      setError("Please select valid start and end dates.");
      return;
    }
    if (startDate > endDate) {
      setError("Start date cannot be after end date.");
      return;
    }
    const dayCount = enumerateDates(startDate, endDate).length;
    if (dayCount > 366) {
      setError("Please choose a date range of 366 days or less.");
      return;
    }

    setError("");
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        startDate,
        endDate,
        ...(locationId ? { locationId, strictLocation: "true" } : {}),
      });
      const data = await api(`/diet-chart?${qs.toString()}`);
      setEntries(Array.isArray(data) ? data : []);
    } catch (err) {
      setError(err?.message || "Unable to load diet chart entries.");
      setEntries([]);
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate, locationId]);

  useEffect(() => {
    if (locations.length > 0 && !locationId) return;
    void loadPreview();
  }, [loadPreview, locations.length, locationId]);

  const handlePreset = (preset) => {
    if (preset === "this-week") {
      const b = getWeekBounds(today);
      setStartDate(b.start);
      setEndDate(b.end);
    } else if (preset === "next-week") {
      const b = getWeekBounds(addDaysIso(today, 7));
      setStartDate(b.start);
      setEndDate(b.end);
    } else if (preset === "this-month") {
      const b = getMonthBounds(today);
      setStartDate(b.start);
      setEndDate(b.end);
    } else if (preset === "past-7") {
      setStartDate(addDaysIso(today, -6));
      setEndDate(today);
    } else if (preset === "next-7") {
      setStartDate(today);
      setEndDate(addDaysIso(today, 6));
    } else if (preset === "last-30") {
      setStartDate(addDaysIso(today, -29));
      setEndDate(today);
    }
  };

  const handleDownload = async () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
      showToast("error", "Please select valid start and end dates.");
      return;
    }
    if (startDate > endDate) {
      showToast("error", "Start date cannot be after end date.");
      return;
    }
    setDownloading(true);
    try {
      const rawBlob = await downloadApiPostBlob("/diet-chart/recipes-html", {
        startDate,
        endDate,
        locationId,
      });
      const htmlMime = "text/html;charset=utf-8";
      const blob = String(rawBlob.type || "").startsWith("text/html")
        ? rawBlob
        : new Blob([rawBlob], { type: htmlMime });
      const fileName = `diet-chart-recipes-${startDate}-to-${endDate}.html`;
      await saveOrOpenBlob(blob, fileName);
      showToast("success", `Downloaded ${fileName}`);
    } catch (err) {
      showToast("error", err?.message || "Failed to download HTML file.");
    } finally {
      setDownloading(false);
    }
  };

  const { dateBlocks, activeTimings, totalRecipes, mealTotals } = useMemo(() => {
    const grouped = new Map();
    let count = 0;
    const totals = { Breakfast: 0, Lunch: 0, "Evening Snacks": 0, Dinner: 0 };

    for (const entry of entries) {
      const iso = String(entry?.date || "").slice(0, 10);
      const meal = String(entry?.meal || "").trim();
      if (!iso || !MEAL_TIMINGS.includes(meal)) continue;
      if (!grouped.has(iso)) {
        grouped.set(iso, {
          Breakfast: [],
          Lunch: [],
          "Evening Snacks": [],
          Dinner: [],
        });
      }
      const name = String(entry?.recipe?.name || "Recipe").trim() || "Recipe";
      grouped.get(iso)[meal].push({ name, recipe: entry?.recipe || null, date: iso, meal });
      totals[meal] += 1;
      count += 1;
    }

    const timings = MEAL_TIMINGS.filter((m) => totals[m] > 0);
    const columns = timings.length ? timings : MEAL_TIMINGS;

    const holidayMap = new Map();
    for (const h of holidays || []) {
      const hDate = String(h?.holidayDate || h?.holiday_date || h?.date || "").slice(0, 10);
      if (hDate) holidayMap.set(hDate, String(h?.name || "Holiday").trim() || "Holiday");
    }

    const blocks = [...grouped.keys()].sort().map((iso) => {
      const meals = grouped.get(iso);
      const rowSpan = Math.max(1, ...columns.map((m) => meals[m].length));
      const rows = Array.from({ length: rowSpan }, (_, idx) => ({
        idx,
        values: columns.map((m) => meals[m][idx] || null),
      }));
      const [y, m, d] = iso.split("-").map(Number);
      const isSunday = new Date(Date.UTC(y, m - 1, d)).getUTCDay() === 0;
      const holidayName = holidayMap.get(iso) || "";
      return {
        iso,
        rowSpan,
        rows,
        isSunday,
        isToday: iso === today,
        holidayName,
        isSpecialRed: isSunday || Boolean(holidayName),
        ...formatDateLabel(iso),
      };
    });

    return { dateBlocks: blocks, activeTimings: columns, totalRecipes: count, mealTotals: totals };
  }, [entries, holidays, today]);

  const selectedLocationName =
    locations.find((loc) => String(loc.id) === String(locationId))?.name || "";

  const shortStartLabel = formatDateLabel(startDate).dateText;
  const shortEndLabel = formatDateLabel(endDate).dateText;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
      {showFloatingBanner ? (
        <div
          ref={filterBannerRef}
          className="report-sticky-filter-banner"
          style={{
            top: `${stickyHeaderOffset}px`,
            cursor: "pointer",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "10px",
            flexWrap: "wrap",
          }}
          role="button"
          tabIndex={0}
          aria-label="Scroll to filters"
          onClick={scrollToFilters}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              scrollToFilters();
            }
          }}
        >
          <div
            style={{ display: "inline-flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}
          >
            <Filter size={14} />
            <span>
              {selectedLocationName ? (
                <>
                  <strong>{selectedLocationName}</strong> ·{" "}
                </>
              ) : null}
              {shortStartLabel} – {shortEndLabel} · <strong>{totalRecipes}</strong> recipes
            </span>
          </div>
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "4px",
              fontSize: "12px",
              fontWeight: 600,
              color: "var(--primary)",
              whiteSpace: "nowrap",
            }}
          >
            Filters
            <ChevronUp size={14} />
          </span>
        </div>
      ) : null}

      <div className="page-heading">
        <div>
          <h1 style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <FileSpreadsheet size={22} />
            Recipe List
          </h1>
          <p>
            Download an offline interactive HTML recipe list with clickable Recipe Details and
            Actual/Planned Stock-Out popups.
          </p>
        </div>
        <div className="form-actions">
          <button
            type="button"
            className="primary"
            disabled={downloading || loading || startDate > endDate}
            onClick={() => void handleDownload()}
            style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
          >
            <Download size={15} />
            {downloading ? "Generating HTML…" : "Download HTML"}
          </button>
        </div>
      </div>

      <div ref={filterCardRef} className="card">
        <button
          type="button"
          className="collapsible-form-toggle"
          onClick={() => setFiltersOpen((prev) => !prev)}
          aria-expanded={filtersOpen}
          aria-label={filtersOpen ? "Collapse filters" : "Expand filters"}
          style={{ marginBottom: filtersOpen ? "14px" : 0 }}
        >
          <span className="section-label" style={{ marginBottom: 0 }}>
            Filters
          </span>
          <span className="collapsible-form-toggle-left">
            {!filtersOpen ? (
              <span className="collapsible-form-toggle-hint">
                {`${selectedLocationName ? `${selectedLocationName} · ` : ""}${shortStartLabel} – ${shortEndLabel}`}
              </span>
            ) : null}
            {filtersOpen ? <ChevronUp size={17} /> : <ChevronDown size={17} />}
          </span>
        </button>

        {filtersOpen && (
          <>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
                gap: "12px",
                alignItems: "end",
              }}
            >
              <label style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
                  <MapPin size={14} />
                  Location
                </span>
                <select
                  disabled={globalLocation.isLocked}
                  value={globalLocation.isLocked ? globalLocation.id : locationId}
                  onChange={(e) => {
                    if (globalLocation.isLocked) return;
                    userChoseLocationRef.current = true;
                    setLocationId(e.target.value);
                    setAutoLocationHint("");
                  }}
                >
                  {locations.length === 0 ? (
                    <option value="">Loading locations…</option>
                  ) : (
                    locations.map((loc) => (
                      <option key={loc.id} value={String(loc.id)}>
                        {loc.name}
                      </option>
                    ))
                  )}
                </select>
              </label>

              <label style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
                  <CalendarDays size={14} />
                  Start Date
                </span>
                <input
                  type="date"
                  value={startDate}
                  max={endDate || undefined}
                  onChange={(e) => setStartDate(e.target.value)}
                />
              </label>

              <label style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
                  <CalendarDays size={14} />
                  End Date
                </span>
                <input
                  type="date"
                  value={endDate}
                  min={startDate || undefined}
                  onChange={(e) => setEndDate(e.target.value)}
                />
              </label>

              <button
                type="button"
                className="secondary"
                disabled={loading}
                onClick={() => void loadPreview()}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "6px",
                  height: "40px",
                }}
              >
                <RefreshCw size={15} />
                {loading ? "Loading…" : "Refresh Preview"}
              </button>
            </div>

            {autoLocationHint && (
              <p className="muted" style={{ margin: "8px 0 0" }}>
                {autoLocationHint}
              </p>
            )}

            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: "8px",
                marginTop: "12px",
              }}
            >
              {[
                ["past-7", "Past 7 Days"],
                ["next-7", "Next 7 Days"],
                ["this-week", "This Week"],
                ["next-week", "Next Week"],
                ["this-month", "This Month"],
                ["last-30", "Last 30 Days"],
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className="secondary"
                  onClick={() => handlePreset(key)}
                >
                  {label}
                </button>
              ))}
            </div>

            {error && (
              <div className="notice error" style={{ marginTop: "12px" }}>
                {error}
              </div>
            )}
          </>
        )}
      </div>

      <div className="card">
        <button
          type="button"
          onClick={() => setPreviewOpen((prev) => !prev)}
          aria-expanded={previewOpen}
          aria-label={previewOpen ? "Collapse preview" : "Expand preview"}
          style={{
            width: "100%",
            background: "none",
            border: "none",
            padding: 0,
            margin: 0,
            marginBottom: previewOpen ? "12px" : 0,
            color: "inherit",
            cursor: "pointer",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "8px",
            textAlign: "left",
          }}
        >
          <span style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
            {previewOpen ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
            <h2 style={{ margin: 0 }}>Preview</h2>
          </span>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
            {selectedLocationName && <span className="badge">{selectedLocationName}</span>}
            <span className="badge">{dateBlocks.length} days</span>
            <span className="badge">{totalRecipes} recipes</span>
          </div>
        </button>

        {!previewOpen ? null : loading ? (
          <p className="muted" style={{ margin: "12px 0" }}>
            Loading scheduled recipes…
          </p>
        ) : dateBlocks.length === 0 ? (
          <p className="muted" style={{ margin: "12px 0" }}>
            No recipes scheduled for the selected period and location.
          </p>
        ) : (
          <>
          {floatingHead.visible && (
            <div
              ref={floatingHeadScrollRef}
              className="recipe-list-floating-head"
              style={{
                top: `${floatingHead.top}px`,
                left: `${floatingHead.left}px`,
                width: `${floatingHead.width}px`,
              }}
              onScroll={(e) => {
                if (tableWrapRef.current) {
                  tableWrapRef.current.scrollLeft = e.currentTarget.scrollLeft;
                }
              }}
              aria-hidden="true"
            >
              <table className="recipe-list-table">
                <thead>
                  <tr>
                    <th
                      className="recipe-list-sticky-corner"
                      style={
                        floatingHead.colWidths[0]
                          ? {
                              width: `${floatingHead.colWidths[0]}px`,
                              minWidth: `${floatingHead.colWidths[0]}px`,
                              maxWidth: `${floatingHead.colWidths[0]}px`,
                            }
                          : undefined
                      }
                    >
                      Date
                    </th>
                    {activeTimings.map((meal, idx) => {
                      const w = floatingHead.colWidths[idx + 1];
                      return (
                        <th
                          key={meal}
                          className="recipe-list-sticky-header"
                          style={w ? { width: `${w}px`, minWidth: `${w}px`, maxWidth: `${w}px` } : undefined}
                        >
                          {meal}
                        </th>
                      );
                    })}
                  </tr>
                </thead>
              </table>
            </div>
          )}
          <div
            ref={tableWrapRef}
            className="recipe-list-table-wrap recipe-list-table-wrap--natural"
          >
            <table
              ref={tableRef}
              data-holiday-managed="true"
              className="recipe-list-table"
            >
              <thead ref={theadRef}>
                <tr>
                  <th className="recipe-list-sticky-corner">
                    Date
                  </th>
                  {activeTimings.map((meal) => (
                    <th
                      key={meal}
                      className="recipe-list-sticky-header"
                    >
                      {meal}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {dateBlocks.map((block, blockIdx) => {
                  const isAlt = blockIdx % 2 === 1;
                  const rowBg = block.isToday
                    ? "color-mix(in srgb, var(--primary) 13%, transparent)"
                    : block.isSpecialRed
                      ? "rgba(244, 63, 94, 0.13)"
                      : isAlt
                        ? "var(--soft)"
                        : "transparent";
                  const dateBg = block.isToday
                    ? "color-mix(in srgb, var(--primary) 20%, var(--card))"
                    : block.isSpecialRed
                      ? "color-mix(in srgb, var(--danger) 14%, var(--card))"
                      : isAlt
                        ? "var(--soft-strong)"
                        : "var(--card)";
                  const dateColor = block.isToday
                    ? "var(--primary)"
                    : block.isSpecialRed
                      ? "var(--danger)"
                      : "var(--text)";
                  const dateAccent = block.isToday
                    ? "inset 3px 0 0 var(--primary)"
                    : block.isSpecialRed
                      ? "inset 3px 0 0 var(--danger)"
                      : undefined;
                  return block.rows.map((row) => (
                    <tr key={`${block.iso}-${row.idx}`}>
                      {row.idx === 0 && (
                        <td
                          rowSpan={block.rowSpan}
                          className="recipe-list-sticky-date"
                          style={{
                            textAlign: "center",
                            verticalAlign: "middle",
                            fontWeight: 600,
                            padding: "10px 4px",
                            border: "1px solid var(--line)",
                            background: dateBg,
                            color: dateColor,
                            boxShadow: dateAccent,
                          }}
                        >
                          <div className="recipe-list-date-vertical">
                          <div>{block.dateText}</div>
                          {block.dayText && (
                            <div
                              style={{
                                fontWeight: 500,
                                color: block.isToday
                                  ? "var(--primary)"
                                  : block.isSpecialRed
                                    ? "var(--danger)"
                                    : "var(--muted)",
                              }}
                            >
                              ({block.dayText})
                            </div>
                          )}
                          {block.isToday && (
                            <div
                              style={{
                                display: "inline-block",
                                marginTop: "4px",
                                padding: "1px 8px",
                                borderRadius: "999px",
                                fontSize: "11px",
                                fontWeight: 600,
                                background: "var(--primary)",
                                color: "#ffffff",
                              }}
                            >
                              Today
                            </div>
                          )}
                          {block.holidayName && (
                            <div
                              style={{
                                fontWeight: 600,
                                marginTop: "2px",
                                whiteSpace: "normal",
                                color: "var(--danger)",
                              }}
                            >
                              {block.holidayName}
                            </div>
                          )}
                          </div>
                        </td>
                      )}
                      {row.values.map((recipeItem, mealIdx) => (
                        <td
                          key={activeTimings[mealIdx]}
                          style={{
                            padding: "8px 12px",
                            border: "1px solid var(--line)",
                            background: rowBg,
                            verticalAlign: "middle",
                          }}
                        >
                          {recipeItem ? (
                            <button
                              type="button"
                              onClick={() => void openRecipeDetail(recipeItem)}
                              title={`View ${recipeItem.name} details`}
                              style={{
                                background: "none",
                                border: "none",
                                padding: 0,
                                margin: 0,
                                color: "inherit",
                                font: "inherit",
                                fontWeight: 500,
                                textAlign: "left",
                                cursor: "pointer",
                                textDecoration: "underline",
                                textDecorationColor:
                                  "color-mix(in srgb, currentColor 35%, transparent)",
                                textUnderlineOffset: "2px",
                              }}
                            >
                              {recipeItem.name}
                            </button>
                          ) : (
                            <span className="muted">—</span>
                          )}
                        </td>
                      ))}
                    </tr>
                  ));
                })}
              </tbody>
              <tfoot>
                <tr style={{ background: "var(--soft-strong)", fontWeight: 600 }}>
                  <td
                    style={{
                      textAlign: "center",
                      padding: "9px 8px",
                      border: "1px solid var(--line)",
                    }}
                  >
                    Total ({totalRecipes})
                  </td>
                  {activeTimings.map((meal) => (
                    <td
                      key={meal}
                      style={{
                        padding: "9px 12px",
                        border: "1px solid var(--line)",
                      }}
                    >
                      {mealTotals[meal]}
                    </td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>
          </>
        )}
      </div>

      {recipeModalMounted && activeRecipeModal
        ? (() => {
            const closingClass = recipeModalClosing ? " is-closing" : "";
            const { recipeName, loading: rLoading, recipe, error: rError } = activeRecipeModal;
            const title = recipe?.name || recipeName || "Recipe Details";
            const ingredients = Array.isArray(recipe?.ingredients) ? recipe.ingredients : [];
            const steps = Array.isArray(recipe?.steps) ? recipe.steps : [];
            return (
              <div
                className={`diet-modal-backdrop${closingClass}`}
                role="dialog"
                aria-modal="true"
                aria-label={`${title} details`}
                style={{ zIndex: 1300 }}
                onMouseDown={(e) => {
                  if (!recipeModalClosing && e.target === e.currentTarget) {
                    setShowStockOutModal(false);
                    setRecipeDetailModal(null);
                  }
                }}
              >
                <section className={`diet-modal${closingClass}`}>
                  <header>
                    <h2 style={{ flex: 1, minWidth: 0 }}>{title}</h2>
                    <div
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "6px",
                        flexShrink: 0,
                      }}
                    >
                      <button
                        type="button"
                        className="icon-button"
                        disabled={stockOutState.loading || !stockOutState.data}
                        onClick={() => setShowStockOutModal(true)}
                        title={
                          stockOutState.loading
                            ? "Checking stock-out…"
                            : stockOutState.data?.source === "actual"
                              ? "View Actual Stock Out"
                              : stockOutState.data?.source === "planned"
                                ? "View Planned Stock Out"
                                : "No actual or planned stock-out available"
                        }
                        aria-label={
                          stockOutState.loading
                            ? "Checking stock-out"
                            : stockOutState.data?.source === "actual"
                              ? "View Actual Stock Out"
                              : stockOutState.data?.source === "planned"
                                ? "View Planned Stock Out"
                                : "No actual or planned stock-out available"
                        }
                        style={{
                          opacity: stockOutState.loading || !stockOutState.data ? 0.45 : 1,
                          cursor:
                            stockOutState.loading || !stockOutState.data
                              ? "not-allowed"
                              : "pointer",
                        }}
                      >
                        <PackageMinus size={18} />
                      </button>
                      <button
                        type="button"
                        className="icon-button"
                        onClick={() => {
                          setShowStockOutModal(false);
                          setRecipeDetailModal(null);
                        }}
                        aria-label="Close"
                      >
                        <X size={18} />
                      </button>
                    </div>
                  </header>

                  {rLoading ? (
                    <p className="diet-muted">Loading recipe details…</p>
                  ) : rError ? (
                    <p className="diet-muted">{rError}</p>
                  ) : recipe ? (
                    <>
                      <p className="diet-muted">
                        {recipe.category} · {recipe.region} · Prep {recipe.prepMinutes || 0} min ·
                        Cook {recipe.cookMinutes || 0} min · Serves {recipe.servings || 2}
                        {recipe.approxRecipePrice != null
                          ? ` · ₹${Number(recipe.approxRecipePrice).toFixed(2)}`
                          : ""}
                      </p>
                      <h3>Ingredients</h3>
                      <div className="diet-ingredients">
                        {ingredients.map((ingredient, i) => {
                          const ingName =
                            typeof ingredient === "string" ? ingredient : ingredient.name;
                          const ingKey = String(ingName || "")
                            .trim()
                            .toLowerCase()
                            .replace(/\s+/g, " ");
                          const mapped = ingredientMeta.mappedItems?.[ingKey];
                          const stockStatus = resolveIngredientStockStatus({
                            ingredient:
                              typeof ingredient === "string" ? { name: ingredient } : ingredient,
                            mapped,
                            ingKey,
                            stockStatusByItemId: ingredientMeta.stockStatusByItemId,
                            stockStatusByItemName: ingredientMeta.stockStatusByItemName,
                            inStockItemIdSet: ingredientMeta.inStockItemIdSet,
                            inStockItemNameSet: ingredientMeta.inStockItemNameSet,
                          });
                          return (
                            <div className="diet-view-ingredient" key={i}>
                              <span>
                                {ingName}
                                {mapped?.itemName ? (
                                  <span className="diet-mapped-item-tag">→ {mapped.itemName}</span>
                                ) : null}
                                {stockStatus === "in_stock" ? (
                                  <span className="diet-stock-badge in-stock">In Stock</span>
                                ) : stockStatus === "low_stock" ? (
                                  <span className="diet-stock-badge low-stock">Low Stock</span>
                                ) : stockStatus ? (
                                  <span className="diet-stock-badge out-of-stock">
                                    Out of Stock
                                  </span>
                                ) : null}
                              </span>
                              <strong>
                                {typeof ingredient === "string"
                                  ? "As needed"
                                  : [ingredient.quantity, ingredient.unit]
                                      .filter(Boolean)
                                      .join(" ") || "As needed"}
                              </strong>
                            </div>
                          );
                        })}
                      </div>
                      <h3>Preparation</h3>
                      <ol className="diet-steps">
                        {steps.map((step, i) => {
                          const isObj = step && typeof step === "object";
                          return (
                            <li key={i}>
                              <strong>{(isObj && step.section) || `Step ${i + 1}`}</strong>
                              <span className="diet-time">{(isObj && step.minutes) || 0} min</span>
                              <p>{isObj ? step.text : String(step || "")}</p>
                            </li>
                          );
                        })}
                      </ol>
                      {recipe.notes ? (
                        <>
                          <h3>Notes</h3>
                          <p>{recipe.notes}</p>
                        </>
                      ) : null}
                      <RecipeYouTubeVideo recipeName={recipe.name} />
                    </>
                  ) : null}
                </section>
              </div>
            );
          })()
        : null}

      {showStockOutModal && stockOutState.data && activeRecipeModal
        ? (() => {
            const isActual = stockOutState.data.source === "actual";
            const items = Array.isArray(stockOutState.data.items) ? stockOutState.data.items : [];
            const dateLabel = stockOutState.data.date
              ? formatDateLabel(stockOutState.data.date).dateText
              : "";
            return (
              <div
                className="diet-modal-backdrop"
                role="dialog"
                aria-modal="true"
                aria-label={`${isActual ? "Actual" : "Planned"} stock-out for ${activeRecipeModal.recipe?.name || activeRecipeModal.recipeName}`}
                style={{ zIndex: 1310 }}
                onMouseDown={(e) => e.target === e.currentTarget && setShowStockOutModal(false)}
              >
                <section className="diet-modal" style={{ maxWidth: "460px", width: "94vw" }}>
                  <header>
                    <div>
                      <h2 style={{ margin: 0 }}>
                        {isActual ? "Actual Stock Out" : "Planned Stock Out"}
                      </h2>
                      <p className="diet-muted" style={{ margin: "2px 0 0" }}>
                        {activeRecipeModal.recipe?.name || activeRecipeModal.recipeName}
                        {isActual && dateLabel ? ` · ${dateLabel}` : ""}
                        {isActual && stockOutState.data.foodTiming
                          ? ` · ${stockOutState.data.foodTiming}`
                          : ""}
                        {!isActual ? " · Saved planned template" : ""}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="icon-button"
                      onClick={() => setShowStockOutModal(false)}
                      aria-label="Close"
                    >
                      <X size={18} />
                    </button>
                  </header>
                  <div className="diet-ingredients">
                    {items.map((it, i) => (
                      <div
                        className="diet-view-ingredient"
                        key={`${it.itemId || it.itemName}-${i}`}
                      >
                        <span>
                          {it.itemName || "Item"}
                          {it.categoryName ? (
                            <span className="diet-mapped-item-tag">{it.categoryName}</span>
                          ) : null}
                        </span>
                        <strong>
                          {[it.quantity, it.unitName || it.unit]
                            .filter((v) => v != null && v !== "")
                            .join(" ") || "—"}
                        </strong>
                      </div>
                    ))}
                  </div>
                </section>
              </div>
            );
          })()
        : null}
    </div>
  );
}
