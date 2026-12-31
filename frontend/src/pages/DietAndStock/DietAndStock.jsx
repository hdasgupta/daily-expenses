/**
 * @file frontend/src/pages/MarketingVsRecipe/MarketingVsRecipe.jsx
 * @description Weekly Diet Plan vs Purchased Marketing & Live Inventory comparison page.
 * @exports MarketingVsRecipe
 */

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Calendar, Download, Filter, RefreshCw } from "lucide-react";
import { useGlobalLocationFilter } from "../../hooks/useGlobalLocationFilter";
import { useCollapsibleState } from "../../hooks/useCollapsiblePreference";
import { useStickyFilterBanner } from "../../hooks/useStickyFilterBanner";
import { useSwipeTransition } from "../../hooks/useSwipeTransition";
import { usePagination } from "../../hooks/usePagination";
import { usePersistedModalState } from "../../hooks/usePersistedModalState";
import { useHolidaysList } from "../../hooks/useHolidayHighlights";
import {
  describeAutoMatchReason,
  fetchLocationsWithGps,
  getCurrentGpsPosition,
  isValidCoordinates,
  pickBestLocation,
  recordLocationSelection,
} from "../../lib/locationTracker";
import { formatDateKolkata, todayKolkata } from "../../utils/dates";
import { MEALS, buildPurchasedMarketingItems, filterAndSortMarketingItems, getSundayToSaturdayBounds } from "./mvrHelpers";
import { useMvrDataLoader } from "./useMvrDataLoader";
import { buildStockVsPlannedComparison } from "./buildStockVsPlannedComparison";
import { useMvrGesturesAndExport } from "./useMvrGesturesAndExport";
import MvrFilterCard from "./MvrFilterCard";
import MvrDietPlanSection from "./MvrDietPlanSection";
import MvrMarketingItemsSection from "./MvrMarketingItemsSection";
import MvrStockComparisonSection from "./MvrStockComparisonSection";
import MvrRecipeStockModal from "./MvrRecipeStockModal";
import { showToast } from "../../lib/api";

export default function MarketingVsRecipe() {
  const [anchorDate, setAnchorDate] = useState(() => todayKolkata());
  const holidays = useHolidaysList();
  const holidayByDate = useMemo(() => {
    const map = new Map();
    for (const h of holidays || []) {
      const iso = String(h?.holidayDate || "").slice(0, 10);
      if (iso) map.set(iso, h);
    }
    return map;
  }, [holidays]);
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
  const [autoLocationHint, setAutoLocationHint] = useState("");
  const [currentCoords, setCurrentCoords] = useState(null);
  const [gpsDetecting, setGpsDetecting] = useState(false);
  const userChoseLocationRef = useRef(false);

  const [dietEntries, setDietEntries] = useState([]);
  const [marketingItems, setMarketingItems] = useState([]);
  const [recipeCategories, setRecipeCategories] = useState([]);
  const [itemStockLookup, setItemStockLookup] = useState({});
  const [globalStockLookup, setGlobalStockLookup] = useState({});
  const [stockByNameLookup, setStockByNameLookup] = useState({});
  const [stockProjectionByEntryId, setStockProjectionByEntryId] = useState({});
  const [filtersCollapsed, setFiltersCollapsed] = useCollapsibleState(
    "marketing-vs-recipe-filters",
    false,
  );
  const filterCardRef = useRef(null);
  const dietTableWrapRef = useRef(null);
  const mktTableWrapRef = useRef(null);
  const mvrContentRef = useRef(null);
  const dietSwipeRef = useRef({ x: 0, y: 0, t: 0, scrollLeft: 0, ignore: true });
  const mktWeekSwipeRef = useRef({ x: 0, y: 0, t: 0, scrollLeft: 0, ignore: true });
  const pageTapStartRef = useRef({ x: 0, y: 0, t: 0, ignore: true });
  const lastTapRef = useRef({ t: 0, x: 0, y: 0 });
  const initialLoadedRef = useRef(false);
  const triggerWeekSwipe = useSwipeTransition(anchorDate, mvrContentRef);
  const { stickyHeaderOffset, showFloatingBanner } = useStickyFilterBanner(filterCardRef, [
    filtersCollapsed,
  ]);
  const [mktPage, setMktPage] = useState(1);
  const mktPagination = usePagination("marketing_vs_recipe", "itemName", "asc");
  const [selectedRecipeModal, setSelectedRecipeModal] = usePersistedModalState(
    "selectedRecipeModal",
    null,
  );
  const [loading, setLoading] = useState(false);
  const [stockPlanShortfallOnly, setStockPlanShortfallOnly] = useState(false);
  const [dietPanelCollapsed, setDietPanelCollapsed] = useState(false);
  const [mktPanelCollapsed, setMktPanelCollapsed] = useState(false);
  const [comparePanelCollapsed, setComparePanelCollapsed] = useState(false);

  const { weekStart, weekEnd, days } = useMemo(
    () => getSundayToSaturdayBounds(anchorDate),
    [anchorDate],
  );
  const currentWeekStart = getSundayToSaturdayBounds(todayKolkata()).weekStart;
  const isCurrentWeek = weekStart === currentWeekStart;

  // Auto-select location via GPS on mount + background live GPS refinement
  useEffect(() => {
    let active = true;

    (async () => {
      try {
        const locBundle = await fetchLocationsWithGps({ silent: true, fastInitial: true });
        if (!active) return;
        const locList = Array.isArray(locBundle?.locations) ? locBundle.locations : [];
        setLocations(locList);
        if (isValidCoordinates(locBundle?.coords)) {
          setCurrentCoords(locBundle.coords);
        }
        if (!userChoseLocationRef.current && locBundle?.bestLocation) {
          setLocationId((prev) => prev || String(locBundle.bestLocation.id));
          setAutoLocationHint(describeAutoMatchReason(locBundle.bestLocation));
        }

        const liveCoords = await getCurrentGpsPosition({
          timeout: 4500,
          allowCacheFallback: true,
        });
        if (!active || !isValidCoordinates(liveCoords)) return;
        setCurrentCoords(liveCoords);

        const freshBundle = await fetchLocationsWithGps({
          coords: liveCoords,
          silent: true,
        });
        if (!active) return;
        const freshList = Array.isArray(freshBundle?.locations) ? freshBundle.locations : [];
        if (freshList.length) {
          setLocations(freshList);
          if (!userChoseLocationRef.current && freshBundle?.bestLocation) {
            setLocationId(String(freshBundle.bestLocation.id));
            setAutoLocationHint(describeAutoMatchReason(freshBundle.bestLocation));
          }
        }
      } catch {
        // Non-blocking GPS lookup
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  const refreshGpsLocation = async () => {
    setGpsDetecting(true);
    try {
      const coords = await getCurrentGpsPosition({
        timeout: 6000,
        enableHighAccuracy: true,
        allowCacheFallback: true,
      });
      if (!isValidCoordinates(coords)) {
        showToast("Unable to read live GPS coordinates", "error");
        return;
      }
      setCurrentCoords(coords);
      const bundle = await fetchLocationsWithGps({ coords, silent: true });
      const locList = Array.isArray(bundle?.locations) ? bundle.locations : [];
      if (locList.length) {
        setLocations(locList);
        const picked = bundle.bestLocation || pickBestLocation(locList, coords).bestLocation;
        if (picked) {
          userChoseLocationRef.current = false;
          setLocationId(String(picked.id));
          setAutoLocationHint(describeAutoMatchReason(picked));
        }
      }
    } catch {
      showToast("GPS refresh failed", "error");
    } finally {
      setGpsDetecting(false);
    }
  };

  const handleLocationChange = (nextVal) => {
    userChoseLocationRef.current = true;
    setLocationId(nextVal);
    if (!nextVal) {
      setAutoLocationHint("Showing all locations");
      return;
    }
    const loc = locations.find((l) => String(l.id) === String(nextVal));
    setAutoLocationHint(loc ? `Selected ${loc.name}` : "");
    void recordLocationSelection(nextVal, {
      coords: currentCoords,
      source: "marketing_vs_recipe",
    });
  };


  const { loadComparisonData } = useMvrDataLoader({
    weekStart,
    weekEnd,
    locationId,
    setLoading,
    setDietEntries,
    setMarketingItems,
    setRecipeCategories,
    setItemStockLookup,
    setGlobalStockLookup,
    setStockByNameLookup,
    setStockProjectionByEntryId,
    initialLoadedRef,
  });
  // Group diet chart entries by date -> meal
  const dietByDate = useMemo(() => {
    const map = {};
    for (const day of days) {
      map[day] = { Breakfast: [], Lunch: [], "Evening Snacks": [], Dinner: [] };
    }
    for (const entry of dietEntries) {
      const d = String(entry?.date || "").slice(0, 10);
      const m = MEALS.includes(entry?.meal) ? entry.meal : "Dinner";
      if (!map[d]) {
        map[d] = { Breakfast: [], Lunch: [], "Evening Snacks": [], Dinner: [] };
      }
      map[d][m].push(entry);
    }
    return map;
  }, [days, dietEntries]);

  const recipeCategoryIds = useMemo(() => {
    const ids = new Set();
    for (const cat of recipeCategories) {
      if (cat?.is_recipe_category) {
        ids.add(String(cat.id));
      }
    }
    return ids;
  }, [recipeCategories]);

  const recipeCategoryNames = useMemo(
    () =>
      recipeCategories.filter((cat) => cat?.is_recipe_category && cat?.name).map((cat) => cat.name),
    [recipeCategories],
  );

  // Filter marketing items to purchased items (all week dates) and planned/pending items (future dates)
  // in selected week, location, and Inventory Recipe Categories

  const purchasedMarketingItems = useMemo(
    () =>
      buildPurchasedMarketingItems({
        marketingItems,
        recipeCategoryIds,
        itemStockLookup,
        globalStockLookup,
        stockByNameLookup,
        locationId,
        weekStart,
        weekEnd,
      }),
    [marketingItems, recipeCategoryIds, itemStockLookup, globalStockLookup, stockByNameLookup, locationId, weekStart, weekEnd],
  );

  const sortedFilteredMarketingItems = useMemo(
    () => filterAndSortMarketingItems(purchasedMarketingItems, mktPagination),
    [purchasedMarketingItems, mktPagination.search, mktPagination.sortKey, mktPagination.sortDir],
  );
  useEffect(() => {
    setMktPage(1);
  }, [weekStart, weekEnd, locationId, mktPagination.search, mktPagination.pageSize]);

  const mktTotalPages = Math.max(
    1,
    Math.ceil(
      sortedFilteredMarketingItems.length / Math.max(1, Number(mktPagination.pageSize) || 10),
    ),
  );
  const safeMktPage = Math.min(Math.max(1, Number(mktPage) || 1), mktTotalPages);


  const stockVsPlannedComparison = useMemo(
    () =>
      buildStockVsPlannedComparison({
        dietEntries,
        stockProjectionByEntryId,
        itemStockLookup,
        globalStockLookup,
        stockByNameLookup,
        marketingItems,
        locationId,
        weekStart,
        weekEnd,
      }),
    [
      dietEntries,
      stockProjectionByEntryId,
      itemStockLookup,
      globalStockLookup,
      stockByNameLookup,
      marketingItems,
      locationId,
      weekStart,
      weekEnd,
    ],
  );

  const visibleStockVsPlannedRows = useMemo(
    () =>
      stockPlanShortfallOnly
        ? stockVsPlannedComparison.rows.filter(
            (r) => r.status === "shortfall" || r.status === "mismatch",
          )
        : stockVsPlannedComparison.rows,
    [stockVsPlannedComparison.rows, stockPlanShortfallOnly],
  );


  const selectedLocationName =
    locations.find((l) => String(l.id) === String(locationId))?.name || "All locations";

  const {
    mktSwipe,
    handleMktTouchStart,
    handleMktTouchEnd,
    pagedMarketingItems,
    handleDietTouchStart,
    handleDietTouchEnd,
    jumpToThisWeek,
    handleDownloadHtml,
    handlePageDoubleClick,
    handlePageTouchStart,
    handlePageTouchEnd,
  } = useMvrGesturesAndExport({
    days,
    dietByDate,
    dietSwipeRef,
    dietTableWrapRef,
    lastTapRef,
    marketingItems,
    mktPagination,
    mktTableWrapRef,
    mktWeekSwipeRef,
    pageTapStartRef,
    safeMktPage,
    setAnchorDate,
    setMktPage,
    sortedFilteredMarketingItems,
    stockVsPlannedComparison,
    triggerWeekSwipe,
    weekEnd,
    weekStart,
    selectedLocationName,
  });
  return (
    <div
      className="diet-page mvr-page"
      onDoubleClick={handlePageDoubleClick}
      onTouchStart={handlePageTouchStart}
      onTouchEnd={handlePageTouchEnd}
    >
      {showFloatingBanner ? (
        <div className="report-sticky-filter-banner" style={{ top: `${stickyHeaderOffset}px` }}>
          <Filter size={15} />
          <span>
            Next 7 Days: <strong>{formatDateKolkata(weekStart)}</strong> to{" "}
            <strong>{formatDateKolkata(weekEnd)}</strong> · {selectedLocationName}
          </span>
        </div>
      ) : null}
      <div className="page-heading">
        <div>
          <h1>Diet &amp; Stock</h1>
          <p>
            Read-only next 7 days (including today) comparison of planned Diet Chart recipes and
            Marketing List items
          </p>
        </div>
        <div className="form-actions">
          <button
            type="button"
            className="secondary"
            onClick={() => void loadComparisonData()}
            disabled={loading}
            title="Refresh data"
          >
            <RefreshCw size={16} className={loading ? "spin" : ""} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => void handleDownloadHtml()}
            disabled={loading}
            title="Download self-contained interactive HTML"
          >
            <Download size={16} />
            <span>Download HTML</span>
          </button>
        </div>
      </div>

      <MvrFilterCard
        anchorDate={anchorDate}
        autoLocationHint={autoLocationHint}
        filterCardRef={filterCardRef}
        filtersCollapsed={filtersCollapsed}
        globalLocation={globalLocation}
        gpsDetecting={gpsDetecting}
        handleLocationChange={handleLocationChange}
        isCurrentWeek={isCurrentWeek}
        jumpToThisWeek={jumpToThisWeek}
        locationId={locationId}
        locations={locations}
        refreshGpsLocation={refreshGpsLocation}
        selectedLocationName={selectedLocationName}
        setAnchorDate={setAnchorDate}
        setFiltersCollapsed={setFiltersCollapsed}
        triggerWeekSwipe={triggerWeekSwipe}
        weekEnd={weekEnd}
        weekStart={weekStart}
      />

      <div className="mvr-split-grid" ref={mvrContentRef}>
        {/* 1. Selected Week's Diet Chart (Read-Only) */}
        <MvrDietPlanSection
          days={days}
          dietByDate={dietByDate}
          dietEntries={dietEntries}
          dietPanelCollapsed={dietPanelCollapsed}
          dietTableWrapRef={dietTableWrapRef}
          handleDietTouchEnd={handleDietTouchEnd}
          handleDietTouchStart={handleDietTouchStart}
          holidayByDate={holidayByDate}
          loading={loading}
          selectedLocationName={selectedLocationName}
          setDietPanelCollapsed={setDietPanelCollapsed}
          setSelectedRecipeModal={setSelectedRecipeModal}
          stockProjectionByEntryId={stockProjectionByEntryId}
        />

        <MvrMarketingItemsSection
          handleMktTouchEnd={handleMktTouchEnd}
          handleMktTouchStart={handleMktTouchStart}
          loading={loading}
          mktPagination={mktPagination}
          mktPanelCollapsed={mktPanelCollapsed}
          mktSwipe={mktSwipe}
          mktTableWrapRef={mktTableWrapRef}
          pagedMarketingItems={pagedMarketingItems}
          purchasedMarketingItems={purchasedMarketingItems}
          recipeCategoryNames={recipeCategoryNames}
          safeMktPage={safeMktPage}
          selectedLocationName={selectedLocationName}
          setMktPage={setMktPage}
          setMktPanelCollapsed={setMktPanelCollapsed}
          sortedFilteredMarketingItems={sortedFilteredMarketingItems}
        />

        <MvrStockComparisonSection
          comparePanelCollapsed={comparePanelCollapsed}
          loading={loading}
          setComparePanelCollapsed={setComparePanelCollapsed}
          setStockPlanShortfallOnly={setStockPlanShortfallOnly}
          stockPlanShortfallOnly={stockPlanShortfallOnly}
          stockVsPlannedComparison={stockVsPlannedComparison}
          visibleStockVsPlannedRows={visibleStockVsPlannedRows}
        />
      </div>

      <MvrRecipeStockModal
        selectedRecipeModal={selectedRecipeModal}
        setSelectedRecipeModal={setSelectedRecipeModal}
      />
    </div>
  );
}
