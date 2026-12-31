/**
 * @file frontend/src/pages/StockCoverage/StockCoverage.jsx
 * @description React page component for Seven Day Stock Coverage.
 * @exports StockCoverage
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useGlobalLocationFilter } from "../../hooks/useGlobalLocationFilter";
import {
  ChevronLeft,
  ChevronRight,
  Filter,
  LocateFixed,
  RefreshCw,
  ShoppingCart,
  X,
} from "lucide-react";
import { api, showToast } from "../../lib/api";
import {
  describeAutoMatchReason,
  fetchLocationsWithGps,
  formatLocationOptionLabel,
  getCurrentGpsPosition,
  isValidCoordinates,
  pickBestLocation,
  recordLocationSelection,
} from "../../lib/locationTracker";
import { useStickyFilterBanner } from "../../hooks/useStickyFilterBanner";
import { usePagination } from "../../hooks/usePagination";
import Pagination from "../../components/Pagination/Pagination";
import RecipeYouTubeVideo from "../../components/RecipeYouTubeVideo/RecipeYouTubeVideo";
import { resolveIngredientStockStatus } from "../../lib/recipeStockStatus";
import { todayKolkata } from "../../utils/dates.js";
import { calculateApproximateCostFromHistory } from "../../lib/marketingHistory";
import {
  formatMarketingWeekdays,
  getNearestMarketingDate,
  getNextMarketingDate,
  getPrevMarketingDate,
  normalizeMarketingWeekdays,
} from "../../utils/marketingDates";
import "../DietChart/dietChart.css";
import "./sevenDayStockCoverage.css";

import { fmtLongDate, fmtQty, fmtShortDate } from "./stockCoverageHelpers";
import { useStockCoverageRecipeModal } from "./useStockCoverageRecipeModal";
import { useStockCoverageMarketingModal } from "./useStockCoverageMarketingModal";
import StockCoverageFilterCard from "./StockCoverageFilterCard";
import StockCoverageTableCard from "./StockCoverageTableCard";
import StockCoverageCellAndRecipeModals from "./StockCoverageCellAndRecipeModals";
import StockCoverageMarketingModal from "./StockCoverageMarketingModal";

export default function StockCoverage() {
  const startDate = todayKolkata();
  const [filtersCollapsed, setFiltersCollapsed] = useState(false);
  const [tableCollapsed, setTableCollapsed] = useState(false);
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
  const [gpsDetecting, setGpsDetecting] = useState(false);
  const [autoLocationHint, setAutoLocationHint] = useState("");
  const userChoseLocationRef = useRef(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [data, setData] = useState(null);
  const [activeTab, setActiveTab] = useState("all");
  const [page, setPage] = useState(1);
  const pagination = usePagination("seven_day_stock_coverage", "status", "asc");
  const [cellModal, setCellModal] = useState(null);
  const [marketingModal, setMarketingModal] = useState(null);

  const {
    recipeDetailModal,
    setRecipeDetailModal,
    ingredientMeta,
    openRecipeDetail,
  } = useStockCoverageRecipeModal();
  const filterCardRef = useRef(null);
  const { stickyHeaderOffset, showFloatingBanner } = useStickyFilterBanner(filterCardRef, [
    activeTab,
    startDate,
    locationId,
  ]);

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
            (isValidCoordinates(bundle?.coords)
              ? pickBestLocation(list, bundle.coords).bestLocation
              : null);
          if (picked?.id != null) {
            setLocationId(String(picked.id));
            setAutoLocationHint(describeAutoMatchReason(picked) || "");
          }
        }
      })
      .catch(() => {
        // Non-fatal: coverage still loads for all locations
      });
    return () => {
      active = false;
    };
  }, []);

  const handleUseGpsLocation = async () => {
    if (gpsDetecting) return;
    setGpsDetecting(true);
    try {
      let coords = await getCurrentGpsPosition({
        enableHighAccuracy: true,
        timeout: 10000,
        allowCacheFallback: false,
      }).catch(() => null);
      if (!isValidCoordinates(coords)) {
        coords = await getCurrentGpsPosition({
          enableHighAccuracy: false,
          timeout: 8000,
          allowCacheFallback: true,
        }).catch(() => null);
      }
      if (!isValidCoordinates(coords)) {
        showToast("error", "Unable to read GPS coordinates. Please check location permission.");
        return;
      }
      const bundle = await fetchLocationsWithGps({ coords, silent: true });
      const list = Array.isArray(bundle?.locations) ? bundle.locations : [];
      if (list.length) {
        setLocations(list);
        const picked = bundle.bestLocation || pickBestLocation(list, coords).bestLocation;
        if (picked?.id != null) {
          userChoseLocationRef.current = false;
          setLocationId(String(picked.id));
          setAutoLocationHint(describeAutoMatchReason(picked) || "");
          showToast("success", `Selected nearest location: ${picked.name}`);
        }
      }
    } catch {
      showToast("error", "GPS location detection failed");
    } finally {
      setGpsDetecting(false);
    }
  };


  const {
    metaCategories,
    metaUnits,
    marketingHistoryRows,
    marketingSaving,
    getWeekdaysForLocation,
    openAddToMarketingModal,
    handleSubmitMarketingModal,
  } = useStockCoverageMarketingModal({
    startDate,
    locationId,
    locations,
    marketingModal,
    setMarketingModal,
    loadCoverage: (...args) => loadCoverageRef.current?.(...args),
  });
  const loadCoverageRef = useRef(null);
  const selectedLocationName = useMemo(() => {
    if (!locationId) return "All Locations";
    return locations.find((loc) => String(loc.id) === String(locationId))?.name || "All Locations";
  }, [locations, locationId]);

  const loadCoverage = useCallback(async (targetDate, targetLoc) => {
    setLoading(true);
    setError("");
    try {
      const qs = new URLSearchParams({
        mode: "diet-chart-stock-coverage",
        startDate: targetDate || todayKolkata(),
        days: "7",
      });
      if (targetLoc) qs.set("locationId", String(targetLoc));
      const res = await api(`/inventory?${qs.toString()}`, { silent: true });
      setData(res || null);
    } catch (err) {
      setError(err?.message || "Failed to load stock coverage.");
      setData(null);
    } finally {
      setLoading(false);
    }
  }, []);
  loadCoverageRef.current = loadCoverage;

  useEffect(() => {
    void loadCoverage(startDate, locationId);
  }, [startDate, locationId, loadCoverage]);

  const allItems = Array.isArray(data?.items) ? data.items : [];
  const tabCounts = useMemo(
    () => ({
      all: allItems.length,
      shortfall: allItems.filter(
        (it) => it.overallStatus === "shortfall" || it.overallStatus === "mismatch",
      ).length,
      covered: allItems.filter((it) => it.overallStatus === "covered").length,
      in_stock: allItems.filter((it) => it.overallStatus === "in_stock").length,
    }),
    [allItems],
  );

  const statusRank = { shortfall: 0, mismatch: 1, covered: 2, in_stock: 3, no_plan: 4 };
  const rows = useMemo(() => {
    let list = allItems;
    if (activeTab === "shortfall") {
      list = list.filter(
        (it) => it.overallStatus === "shortfall" || it.overallStatus === "mismatch",
      );
    } else if (activeTab === "covered") {
      list = list.filter((it) => it.overallStatus === "covered");
    } else if (activeTab === "in_stock") {
      list = list.filter((it) => it.overallStatus === "in_stock");
    }
    const term = String(pagination.search || "")
      .trim()
      .toLowerCase();
    if (term) {
      list = list.filter((it) =>
        String(it.itemName || "")
          .toLowerCase()
          .includes(term),
      );
    }
    const dir = pagination.sortDirection === "desc" ? -1 : 1;
    const col = pagination.sortColumn || "status";
    const sorted = [...list].sort((a, b) => {
      if (col === "itemName") {
        return String(a.itemName || "").localeCompare(String(b.itemName || "")) * dir;
      }
      if (col === "finalBalance") {
        return ((Number(a.finalBalance?.value) || 0) - (Number(b.finalBalance?.value) || 0)) * dir;
      }
      if (col === "totalPlanned") {
        return ((Number(a.totalPlanned?.value) || 0) - (Number(b.totalPlanned?.value) || 0)) * dir;
      }
      if (col === "totalToPurchase") {
        return (
          ((Number(a.totalToPurchase?.value) || 0) - (Number(b.totalToPurchase?.value) || 0)) * dir
        );
      }
      const ra = statusRank[a.overallStatus] ?? 9;
      const rb = statusRank[b.overallStatus] ?? 9;
      if (ra !== rb) return (ra - rb) * dir;
      return String(a.itemName || "").localeCompare(String(b.itemName || ""));
    });
    return sorted;
  }, [allItems, activeTab, pagination.search, pagination.sortColumn, pagination.sortDirection]);

  useEffect(() => {
    setPage(1);
  }, [activeTab, startDate, locationId, pagination.search, pagination.pageSize]);

  const pageSize = Math.max(1, Number(pagination.pageSize) || 10);
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const currentPage = Math.min(Math.max(1, page), totalPages);
  const pagedRows = useMemo(
    () => rows.slice((currentPage - 1) * pageSize, currentPage * pageSize),
    [rows, currentPage, pageSize],
  );

  const dayCols = Array.isArray(data?.days) ? data.days : [];

  const filterTabs = [
    { id: "all", label: "All", count: tabCounts.all, cls: "" },
    { id: "shortfall", label: "Shortfall", count: tabCounts.shortfall, cls: " cov-tab-shortfall" },
    { id: "covered", label: "w/ Purchase", count: tabCounts.covered, cls: " cov-tab-covered" },
    { id: "in_stock", label: "In Stock", count: tabCounts.in_stock, cls: " cov-tab-in-stock" },
  ];

  const activeTabLabel = filterTabs.find((t) => t.id === activeTab)?.label || "All";

  const scrollToFilters = () => {
    filterCardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="diet-page">
      {showFloatingBanner ? (
        <div
          className="report-sticky-filter-banner cov-sticky-banner"
          style={{ top: `${stickyHeaderOffset}px` }}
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
          <div className="cov-sticky-summary">
            <Filter size={14} />
            <span>
              <strong>{fmtShortDate(startDate)}</strong> · {selectedLocationName} ·{" "}
              <strong>{activeTabLabel}</strong>
            </span>
          </div>
          <div className="cov-sticky-tabs" onClick={(e) => e.stopPropagation()}>
            {filterTabs.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={isActive}
                  className={`cov-tab cov-tab-compact${tab.cls}${isActive ? " is-active" : ""}`}
                  onClick={() => setActiveTab(tab.id)}
                >
                  <span>{tab.label}</span>
                  <span className="cov-tab-count">{tab.count}</span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
      <div className="page-heading">
        <div>
          <h1>Stock Coverage</h1>
          <p>
            Cumulative day-by-day balance · Opening + To Purchase − Planned = Closing · Allows down
            to −2% of last bought
          </p>
        </div>
      </div>
      <StockCoverageFilterCard
        activeTab={activeTab}
        autoLocationHint={autoLocationHint}
        data={data}
        filterCardRef={filterCardRef}
        filterTabs={filterTabs}
        filtersCollapsed={filtersCollapsed}
        globalLocation={globalLocation}
        gpsDetecting={gpsDetecting}
        handleUseGpsLocation={handleUseGpsLocation}
        loadCoverage={loadCoverage}
        loading={loading}
        locationId={locationId}
        locations={locations}
        rows={rows}
        selectedLocationName={selectedLocationName}
        setActiveTab={setActiveTab}
        setAutoLocationHint={setAutoLocationHint}
        setFiltersCollapsed={setFiltersCollapsed}
        setLocationId={setLocationId}
        startDate={startDate}
        userChoseLocationRef={userChoseLocationRef}
      />

      <StockCoverageTableCard
        activeTab={activeTab}
        locationId={locationId}
        startDate={startDate}
        currentPage={currentPage}
        data={data}
        dayCols={dayCols}
        error={error}
        loading={loading}
        openAddToMarketingModal={openAddToMarketingModal}
        page={page}
        pageSize={pageSize}
        pagedRows={pagedRows}
        pagination={pagination}
        rows={rows}
        setCellModal={setCellModal}
        setPage={setPage}
        setTableCollapsed={setTableCollapsed}
        tableCollapsed={tableCollapsed}
      />

      <StockCoverageCellAndRecipeModals
        cellModal={cellModal}
        ingredientMeta={ingredientMeta}
        openRecipeDetail={openRecipeDetail}
        recipeDetailModal={recipeDetailModal}
        selectedLocationName={selectedLocationName}
        setCellModal={setCellModal}
        setRecipeDetailModal={setRecipeDetailModal}
      />

      <StockCoverageMarketingModal
        getWeekdaysForLocation={getWeekdaysForLocation}
        handleSubmitMarketingModal={handleSubmitMarketingModal}
        locationId={locationId}
        locations={locations}
        marketingHistoryRows={marketingHistoryRows}
        marketingModal={marketingModal}
        marketingSaving={marketingSaving}
        metaCategories={metaCategories}
        metaUnits={metaUnits}
        selectedLocationName={selectedLocationName}
        setMarketingModal={setMarketingModal}
      />
    </div>
  );
}
