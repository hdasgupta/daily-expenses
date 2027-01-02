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
import "../DailyDiet/dietChart.css";

import {
  MEAL_TIMINGS,
  addDaysIso,
  enumerateDates,
  formatDateLabel,
  getMonthBounds,
  getWeekBounds,
  showToast,
  todayKolkataIso,
} from "./recipeListHelpers";
import { useFloatingTableHeader } from "./useFloatingTableHeader";
import { useRecipeDetailModal } from "./useRecipeDetailModal";
import RecipeListFilterCard from "./RecipeListFilterCard";
import RecipeListTableCard from "./RecipeListTableCard";
import RecipeListModals from "./RecipeListModals";
import DietChartRecipePickerModal from "./DietChartRecipePickerModal";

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

  const {
    tableWrapRef,
    tableRef,
    theadRef,
    floatingHeadScrollRef,
    floatingHead,
  } = useFloatingTableHeader({
    stickyHeaderOffset,
    showFloatingBanner,
    filterBannerHeight,
    previewOpen,
    loading,
    entries,
  });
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

  const {
    recipeDetailModal,
    setRecipeDetailModal,
    stockOutState,
    showStockOutModal,
    setShowStockOutModal,
    ingredientMeta,
    recipeModalMounted,
    recipeModalClosing,
    activeRecipeModal,
    openRecipeDetail,
  } = useRecipeDetailModal({ locationId });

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
      grouped.get(iso)[meal].push({
        id: entry?.id,
        name,
        recipe: entry?.recipe || null,
        date: iso,
        meal,
        locationId: entry?.locationId ?? null,
        hasActualStockOut: Boolean(entry?.hasActualStockOut),
        isOutsideFood: Boolean(entry?.isOutsideFood || entry?.recipe?.isOutsideFood),
      });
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

  const [recipePicker, setRecipePicker] = useState(null);
  const [mutatingRecipe, setMutatingRecipe] = useState(false);

  const lockCutoffIso = useMemo(() => addDaysIso(today, -7), [today]);

  const canModifyRecipe = useCallback(
    (iso, recipeItem) => {
      if (!recipeItem?.id || recipeItem.isOutsideFood) return false;
      if (!iso || iso <= lockCutoffIso) return false;
      return iso > today || !recipeItem.hasActualStockOut;
    },
    [today, lockCutoffIso],
  );

  const canAddToCell = useCallback(
    (iso, mealItems = []) => {
      if (!iso || iso <= lockCutoffIso) return false;
      if (iso > today) return true;
      return !(mealItems || []).some((it) => it && !it.isOutsideFood && it.hasActualStockOut);
    },
    [today, lockCutoffIso],
  );

  const handleOpenAddRecipe = useCallback((iso, meal) => {
    setRecipePicker({ mode: "add", date: iso, meal, targetItem: null });
  }, []);

  const handleOpenReplaceRecipe = useCallback((recipeItem) => {
    if (!recipeItem?.id) return;
    setRecipePicker({
      mode: "replace",
      date: recipeItem.date,
      meal: recipeItem.meal,
      targetItem: recipeItem,
    });
  }, []);

  const handleRemoveRecipe = useCallback(
    async (recipeItem) => {
      if (!recipeItem?.id || mutatingRecipe) return;
      setMutatingRecipe(true);
      try {
        await api(`/diet-chart/${recipeItem.id}`, { method: "DELETE" });
        showToast("success", `Removed "${recipeItem.name}" from ${recipeItem.meal}.`);
        await loadPreview();
      } catch (err) {
        showToast("error", err?.message || "Failed to remove recipe.");
      } finally {
        setMutatingRecipe(false);
      }
    },
    [mutatingRecipe, loadPreview],
  );

  const handleSelectPickerRecipe = useCallback(
    async (recipe) => {
      if (!recipePicker || !recipe?.id || mutatingRecipe) return;
      setMutatingRecipe(true);
      try {
        if (recipePicker.mode === "replace" && recipePicker.targetItem?.id) {
          await api(`/diet-chart/${recipePicker.targetItem.id}`, {
            method: "PUT",
            body: JSON.stringify({ recipeId: recipe.id }),
          });
          showToast("success", `Replaced with "${recipe.name}".`);
        } else {
          await api("/diet-chart", {
            method: "POST",
            body: JSON.stringify({
              date: recipePicker.date,
              meal: recipePicker.meal,
              locationId: locationId || undefined,
              recipeId: recipe.id,
            }),
          });
          showToast("success", `Added "${recipe.name}" to ${recipePicker.meal}.`);
        }
        setRecipePicker(null);
        await loadPreview();
      } catch (err) {
        showToast("error", err?.message || "Failed to update diet chart.");
      } finally {
        setMutatingRecipe(false);
      }
    },
    [recipePicker, mutatingRecipe, locationId, loadPreview],
  );

  const pickerExistingNames = useMemo(() => {
    if (!recipePicker) return [];
    return entries
      .filter(
        (e) =>
          String(e?.date || "").slice(0, 10) === recipePicker.date &&
          String(e?.meal || "").trim() === recipePicker.meal,
      )
      .map((e) => String(e?.recipe?.name || "").trim())
      .filter(Boolean);
  }, [entries, recipePicker]);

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
            Diet Chart
          </h1>
          <p>
            Download an offline interactive HTML diet chart with clickable Recipe Details and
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

      <RecipeListFilterCard
        autoLocationHint={autoLocationHint}
        endDate={endDate}
        error={error}
        filterCardRef={filterCardRef}
        filtersOpen={filtersOpen}
        globalLocation={globalLocation}
        handlePreset={handlePreset}
        loadPreview={loadPreview}
        loading={loading}
        locationId={locationId}
        locations={locations}
        selectedLocationName={selectedLocationName}
        setAutoLocationHint={setAutoLocationHint}
        setEndDate={setEndDate}
        setFiltersOpen={setFiltersOpen}
        setLocationId={setLocationId}
        setStartDate={setStartDate}
        shortEndLabel={shortEndLabel}
        shortStartLabel={shortStartLabel}
        startDate={startDate}
        userChoseLocationRef={userChoseLocationRef}
      />

      <RecipeListTableCard
        activeTimings={activeTimings}
        canAddToCell={canAddToCell}
        canModifyRecipe={canModifyRecipe}
        dateBlocks={dateBlocks}
        floatingHead={floatingHead}
        floatingHeadScrollRef={floatingHeadScrollRef}
        loading={loading}
        mealTotals={mealTotals}
        mutatingRecipe={mutatingRecipe}
        onAddRecipe={handleOpenAddRecipe}
        onRemoveRecipe={handleRemoveRecipe}
        onReplaceRecipe={handleOpenReplaceRecipe}
        openRecipeDetail={openRecipeDetail}
        previewOpen={previewOpen}
        selectedLocationName={selectedLocationName}
        setPreviewOpen={setPreviewOpen}
        tableRef={tableRef}
        tableWrapRef={tableWrapRef}
        theadRef={theadRef}
        totalRecipes={totalRecipes}
      />

      <RecipeListModals
        activeRecipeModal={activeRecipeModal}
        ingredientMeta={ingredientMeta}
        recipeModalClosing={recipeModalClosing}
        recipeModalMounted={recipeModalMounted}
        setRecipeDetailModal={setRecipeDetailModal}
        setShowStockOutModal={setShowStockOutModal}
        showStockOutModal={showStockOutModal}
        stockOutState={stockOutState}
      />

      <DietChartRecipePickerModal
        picker={recipePicker}
        busy={mutatingRecipe}
        existingNames={pickerExistingNames}
        onClose={() => setRecipePicker(null)}
        onSelect={handleSelectPickerRecipe}
      />
    </div>
  );
}
