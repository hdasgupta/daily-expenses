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

function fmtQty(q) {
  return q && Number.isFinite(Number(q.value))
    ? `${Number(q.value)}${q.unit ? ` ${q.unit}` : ""}`
    : "0";
}

function fmtShortDate(iso) {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return iso;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12));
  return new Intl.DateTimeFormat("en-IN", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    timeZone: "UTC",
  }).format(dt);
}

function fmtLongDate(iso) {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return iso || "";
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12));
  return new Intl.DateTimeFormat("en-IN", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(dt);
}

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
  const [recipeDetailModal, setRecipeDetailModal] = useState(null);
  const recipesCacheRef = useRef(null);
  const ingredientMetaCacheRef = useRef(null);
  const [ingredientMeta, setIngredientMeta] = useState({
    mappedItems: {},
    inStockItemIdSet: new Set(),
    inStockItemNameSet: new Set(),
    stockStatusByItemId: {},
    stockStatusByItemName: {},
  });

  const openRecipeDetail = useCallback(async (rd) => {
    const targetName = String(rd?.recipeName || "").trim();
    if (!targetName) return;
    const findMatch = (list) => {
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

    if (Array.isArray(recipesCacheRef.current)) {
      const matched = findMatch(recipesCacheRef.current);
      setRecipeDetailModal({
        recipeName: targetName,
        meal: rd?.meal || "",
        planned: rd?.planned || null,
        loading: false,
        recipe: matched,
        error: matched ? "" : "Full recipe details were not found in Recipe Master.",
      });
      return;
    }

    setRecipeDetailModal({
      recipeName: targetName,
      meal: rd?.meal || "",
      planned: rd?.planned || null,
      loading: true,
      recipe: null,
      error: "",
    });
    try {
      const [res, metaRes] = await Promise.all([
        api("/recipes", { silent: true }),
        ingredientMetaCacheRef.current
          ? Promise.resolve(ingredientMetaCacheRef.current)
          : api("/ingredient-mappings/skipped", { silent: true }).catch(() => null),
      ]);
      const list = Array.isArray(res) ? res : [];
      recipesCacheRef.current = list;
      if (metaRes && typeof metaRes === "object") {
        const nextMeta = {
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
        };
        ingredientMetaCacheRef.current = metaRes;
        setIngredientMeta(nextMeta);
      }
      const matched = findMatch(list);
      setRecipeDetailModal({
        recipeName: targetName,
        meal: rd?.meal || "",
        planned: rd?.planned || null,
        loading: false,
        recipe: matched,
        error: matched ? "" : "Full recipe details were not found in Recipe Master.",
      });
    } catch (err) {
      setRecipeDetailModal({
        recipeName: targetName,
        meal: rd?.meal || "",
        planned: rd?.planned || null,
        loading: false,
        recipe: null,
        error: err?.message || "Failed to load recipe details.",
      });
    }
  }, []);
  const [metaCategories, setMetaCategories] = useState([]);
  const [metaUnits, setMetaUnits] = useState([]);
  const [metaLoaded, setMetaLoaded] = useState(false);
  const [itemCategoryMap, setItemCategoryMap] = useState({});
  const [marketingSaving, setMarketingSaving] = useState(false);
  const [marketingHistoryRows, setMarketingHistoryRows] = useState([]);
  const [marketingHistoryLoaded, setMarketingHistoryLoaded] = useState(false);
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

  const ensureMarketingMeta = useCallback(async () => {
    if (metaLoaded && marketingHistoryLoaded) {
      return { categories: metaCategories, units: metaUnits, history: marketingHistoryRows };
    }
    try {
      const [catsRes, unitsRes, histRes] = await Promise.all([
        metaLoaded ? Promise.resolve(metaCategories) : api("/meta/categories"),
        metaLoaded ? Promise.resolve(metaUnits) : api("/meta/units"),
        marketingHistoryLoaded ? Promise.resolve(marketingHistoryRows) : api("/marketing-list"),
      ]);
      const cats = Array.isArray(catsRes)
        ? catsRes
        : Array.isArray(catsRes?.rows)
          ? catsRes.rows
          : [];
      const uns = Array.isArray(unitsRes)
        ? unitsRes
        : Array.isArray(unitsRes?.rows)
          ? unitsRes.rows
          : [];
      const hist = Array.isArray(histRes)
        ? histRes
        : Array.isArray(histRes?.rows)
          ? histRes.rows
          : [];
      setMetaCategories(cats);
      setMetaUnits(uns);
      setMetaLoaded(true);
      setMarketingHistoryRows(hist);
      setMarketingHistoryLoaded(true);
      return { categories: cats, units: uns, history: hist };
    } catch {
      return { categories: metaCategories, units: metaUnits, history: marketingHistoryRows };
    }
  }, [metaLoaded, metaCategories, metaUnits, marketingHistoryLoaded, marketingHistoryRows]);

  const findLastPurchasedEntry = useCallback((itemId, itemName, historyRows) => {
    const cleanItemId = String(itemId || "").trim();
    const cleanName = String(itemName || "")
      .trim()
      .toLowerCase();
    const matches = (historyRows || []).filter((row) => {
      const sameId = cleanItemId && String(row.item_id || "").trim() === cleanItemId;
      const sameName =
        cleanName &&
        String(row.item_name || "")
          .trim()
          .toLowerCase() === cleanName;
      if (!sameId && !sameName) return false;
      const qty = Number(row.purchased_quantity || row.quantity || 0);
      return qty > 0;
    });
    matches.sort((a, b) => {
      const da = String(a.purchase_date || "");
      const db = String(b.purchase_date || "");
      if (da !== db) return db.localeCompare(da);
      return Number(b.id || 0) - Number(a.id || 0);
    });
    // Prefer actually purchased entries first, then any history entry with cost/qty
    const purchased = matches.find(
      (r) =>
        r.is_purchased === true ||
        r.purchased_at ||
        Number(r.purchased_quantity || 0) > 0 ||
        Number(r.expense_price || 0) > 0 ||
        r.expense_id,
    );
    const chosen = purchased || matches[0] || null;
    if (!chosen) return null;

    const qtyNum =
      Number(chosen.purchased_quantity) > 0
        ? Number(chosen.purchased_quantity)
        : Number(chosen.quantity);
    const unitId = String(
      (Number(chosen.purchased_quantity) > 0 && chosen.purchased_unit_id
        ? chosen.purchased_unit_id
        : chosen.unit_id) || "",
    );
    const linkedCount = Number(chosen.expense_linked_item_count || 1);
    const priceCandidates = [
      linkedCount === 1 ? chosen.expense_price : null,
      linkedCount === 1 ? chosen.expense_total_cost : null,
      chosen.approximate_cost,
    ];
    let priceVal = "";
    for (const raw of priceCandidates) {
      const n = Number(String(raw ?? "").replace(/[^0-9.-]/g, ""));
      if (Number.isFinite(n) && n > 0) {
        priceVal = String(Number(n.toFixed(2)));
        break;
      }
    }
    return {
      categoryId: chosen.category_id ? String(chosen.category_id) : "",
      quantity: Number.isFinite(qtyNum) && qtyNum > 0 ? String(Number(qtyNum.toFixed(3))) : "",
      unitId,
      price: priceVal,
      purchaseDate: String(chosen.purchase_date || "").slice(0, 10),
      isPurchased: Boolean(purchased),
    };
  }, []);

  const matchUnitId = useCallback((unitLabel, unitsList) => {
    const clean = String(unitLabel || "")
      .trim()
      .toLowerCase();
    if (!clean || !Array.isArray(unitsList)) return "";
    const exact = unitsList.find(
      (u) =>
        String(u.symbol || "")
          .trim()
          .toLowerCase() === clean ||
        String(u.name || "")
          .trim()
          .toLowerCase() === clean,
    );
    return exact ? String(exact.id) : "";
  }, []);

  const getWeekdaysForLocation = useCallback(
    (locId) => {
      const loc = locations.find((l) => String(l.id) === String(locId || ""));
      return normalizeMarketingWeekdays(loc?.marketing_weekdays);
    },
    [locations],
  );

  const openAddToMarketingModal = useCallback(
    async (it) => {
      if (!String(locationId || "").trim()) {
        showToast("error", "Please select a location on the page first");
        return;
      }
      const targetLocId = String(locationId);
      const weekdays = getWeekdaysForLocation(targetLocId);
      const baseIso =
        it?.firstShortfallDate && it.firstShortfallDate >= startDate
          ? it.firstShortfallDate
          : startDate;
      const initialDate = getNearestMarketingDate(baseIso, weekdays);
      const shortfallAbs =
        it?.overallStatus === "shortfall" && Number(it?.finalBalance?.value) < 0
          ? String(Math.abs(Number(Number(it.finalBalance.value).toFixed(2))))
          : "1";
      const preferredUnitLabel = String(it?.finalBalance?.unit || it?.baseLabel || "");
      const catCacheKey = it?.itemId
        ? String(it.itemId)
        : `name:${String(it?.itemName || "")
            .trim()
            .toLowerCase()}`;
      const initialLast = findLastPurchasedEntry(it?.itemId, it?.itemName, marketingHistoryRows);
      const cachedCatId =
        itemCategoryMap[catCacheKey] ||
        (it?.categoryId ? String(it.categoryId) : "") ||
        initialLast?.categoryId ||
        "";
      const cachedCatName = cachedCatId
        ? metaCategories.find((c) => String(c.id) === String(cachedCatId))?.name || ""
        : "";
      const initialUnitId = matchUnitId(preferredUnitLabel, metaUnits);
      const initQty = initialLast?.quantity || shortfallAbs;
      const initUnit = initialLast?.unitId || initialUnitId;
      const initPrice = initialLast?.price || "";
      const initHint = initialLast
        ? `Last ${initialLast.isPurchased ? "purchased" : "entry"}: ${initialLast.quantity || "—"}${initialLast.price ? ` · ₹${initialLast.price}` : ""}${initialLast.purchaseDate ? ` (${fmtShortDate(initialLast.purchaseDate)})` : ""}`
        : "";

      setMarketingModal({
        item: it,
        locationId: targetLocId,
        baseIso,
        purchaseDate: initialDate,
        categoryId: cachedCatId,
        categoryName: cachedCatName,
        categoryLoading: !cachedCatId,
        quantity: initQty,
        unitId: initUnit,
        unitLabel: preferredUnitLabel,
        price: initPrice,
        priceHint: initHint,
      });

      const { categories, units, history } = await ensureMarketingMeta();
      const matchedUnit = matchUnitId(preferredUnitLabel, units);
      const lastEntry = findLastPurchasedEntry(it?.itemId, it?.itemName, history);
      const finalUnitId = lastEntry?.unitId || matchedUnit || initialUnitId || "";
      const finalQty = lastEntry?.quantity || shortfallAbs;
      let finalPrice = lastEntry?.price || "";
      let finalHint = lastEntry
        ? `Last ${lastEntry.isPurchased ? "purchased" : "entry"}: ${lastEntry.quantity || "—"}${lastEntry.price ? ` · ₹${lastEntry.price}` : ""}${lastEntry.purchaseDate ? ` (${fmtShortDate(lastEntry.purchaseDate)})` : ""}`
        : "";
      if (!finalPrice) {
        const est = calculateApproximateCostFromHistory(
          {
            itemId: it?.itemId || "",
            itemName: it?.itemName || "",
            quantity: finalQty,
            unitId: finalUnitId,
          },
          history,
          units,
        );
        finalPrice = est.value || "";
        finalHint = est.hint || finalHint;
      }
      const resolvedCatId = cachedCatId || lastEntry?.categoryId || "";
      setMarketingModal((prev) => {
        if (!prev || prev.item?.key !== it.key) return prev;
        const nextCatId = prev.categoryId || resolvedCatId;
        const resolvedCatName =
          prev.categoryName ||
          (nextCatId ? categories.find((c) => String(c.id) === String(nextCatId))?.name || "" : "");
        return {
          ...prev,
          quantity: lastEntry?.quantity || prev.quantity,
          unitId: lastEntry?.unitId || prev.unitId || matchedUnit || "",
          categoryId: nextCatId,
          categoryName: resolvedCatName,
          price: finalPrice || prev.price || "",
          priceHint: finalHint || prev.priceHint || "",
        };
      });
      if (resolvedCatId) {
        setItemCategoryMap((prev) => ({ ...prev, [catCacheKey]: resolvedCatId }));
        setMarketingModal((prev) =>
          prev && prev.item?.key === it.key ? { ...prev, categoryLoading: false } : prev,
        );
      } else if (categories.length) {
        const cleanItemName = String(it?.itemName || "")
          .trim()
          .toLowerCase();
        for (const cat of categories) {
          try {
            const catItems = await api(`/meta/items/${cat.id}`);
            const list = Array.isArray(catItems)
              ? catItems
              : Array.isArray(catItems?.rows)
                ? catItems.rows
                : [];
            const hit = list.find(
              (row) =>
                (it?.itemId && String(row.id) === String(it.itemId)) ||
                (cleanItemName &&
                  String(row.name || "")
                    .trim()
                    .toLowerCase() === cleanItemName),
            );
            if (hit) {
              const foundCatId = String(cat.id);
              const foundCatName = String(cat.name || "");
              setItemCategoryMap((prev) => ({ ...prev, [catCacheKey]: foundCatId }));
              setMarketingModal((prev) =>
                prev && prev.item?.key === it.key
                  ? {
                      ...prev,
                      categoryId: prev.categoryId || foundCatId,
                      categoryName: prev.categoryName || foundCatName,
                      categoryLoading: false,
                    }
                  : prev,
              );
              break;
            }
          } catch {
            // continue searching remaining categories
          }
        }
        setMarketingModal((prev) =>
          prev && prev.item?.key === it.key ? { ...prev, categoryLoading: false } : prev,
        );
      } else {
        setMarketingModal((prev) =>
          prev && prev.item?.key === it.key ? { ...prev, categoryLoading: false } : prev,
        );
      }
    },
    [
      locationId,
      locations,
      getWeekdaysForLocation,
      startDate,
      itemCategoryMap,
      matchUnitId,
      metaUnits,
      metaCategories,
      marketingHistoryRows,
      ensureMarketingMeta,
      findLastPurchasedEntry,
    ],
  );

  const handleSubmitMarketingModal = async (event) => {
    event.preventDefault();
    if (!marketingModal || marketingSaving) return;
    if (!String(marketingModal.categoryId || "").trim()) {
      showToast("error", "Please select a category");
      return;
    }
    if (!String(marketingModal.purchaseDate || "").trim()) {
      showToast("error", "Please choose a marketing date");
      return;
    }
    setMarketingSaving(true);
    try {
      await api("/marketing-list", {
        method: "POST",
        body: JSON.stringify({
          categoryId: marketingModal.categoryId,
          itemId: marketingModal.item?.itemId || "",
          itemName: marketingModal.item?.itemName || "",
          quantity: marketingModal.quantity || "",
          unitId: marketingModal.unitId || "",
          approximateCost: marketingModal.price || "",
          autoCalculateCost: !String(marketingModal.price || "").trim(),
          purchaseDate: marketingModal.purchaseDate,
          locationId: marketingModal.locationId || "",
        }),
      });
      showToast(
        "success",
        `Added ${marketingModal.item?.itemName} to Marketing List (${fmtShortDate(marketingModal.purchaseDate)})`,
      );
      setMarketingModal(null);
      void loadCoverage(startDate, locationId);
    } catch (err) {
      showToast("error", err?.message || "Failed to add item to Marketing List");
    } finally {
      setMarketingSaving(false);
    }
  };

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
      <section ref={filterCardRef} className="card" style={{ padding: "14px 16px" }}>
        <button
          type="button"
          className="sec-section-toggle"
          aria-expanded={!filtersCollapsed}
          onClick={() => setFiltersCollapsed((prev) => !prev)}
          style={{ marginBottom: filtersCollapsed ? 0 : "10px" }}
        >
          <span className="sec-section-toggle-title">
            <ChevronRight
              size={16}
              className={`sec-chevron${!filtersCollapsed ? " is-open" : ""}`}
            />
            <span>Filters &amp; Status Tabs</span>
          </span>
          {filtersCollapsed ? (
            <span className="diet-muted sec-section-summary">
              {selectedLocationName} · {rows.length} items
            </span>
          ) : null}
        </button>
        <div
          className={`sec-collapse${!filtersCollapsed ? " is-open" : ""}`}
          aria-hidden={filtersCollapsed}
        >
          <div className="sec-collapse-inner">
            <div
              style={{
                display: "flex",
                alignItems: "flex-start",
                justifyContent: "space-between",
                gap: "12px",
                flexWrap: "wrap",
              }}
            >
              {data?.summary ? (
                <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", fontSize: "0.78rem" }}>
                  <span
                    className="cov-pill-shortfall"
                    style={{ padding: "3px 10px", borderRadius: "999px", fontWeight: 600 }}
                  >
                    Shortfall: {data.summary.shortfallItems}
                  </span>
                  <span
                    className="cov-pill-covered"
                    style={{ padding: "3px 10px", borderRadius: "999px", fontWeight: 600 }}
                  >
                    w/ Purchase: {data.summary.coveredItems}
                  </span>
                  <span
                    className="cov-pill-in-stock"
                    style={{ padding: "3px 10px", borderRadius: "999px", fontWeight: 600 }}
                  >
                    In Stock: {data.summary.inStockItems}
                  </span>
                </div>
              ) : null}
            </div>

            <div
              style={{
                display: "flex",
                alignItems: "flex-end",
                gap: "10px",
                flexWrap: "wrap",
                marginTop: "14px",
              }}
            >
              <label style={{ display: "grid", gap: "4px", fontSize: "0.8rem", minWidth: "170px" }}>
                <span className="diet-muted">Location</span>
                <select
                  disabled={globalLocation.isLocked}
                  value={globalLocation.isLocked ? globalLocation.id : locationId}
                  onChange={(e) => {
                    if (globalLocation.isLocked) return;
                    const next = e.target.value;
                    userChoseLocationRef.current = true;
                    setAutoLocationHint("");
                    setLocationId(next);
                    if (next) recordLocationSelection(next);
                  }}
                >
                  {locations.map((loc) => (
                    <option key={loc.id} value={String(loc.id)}>
                      {formatLocationOptionLabel(loc)}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="cov-refresh-btn"
                onClick={() => void handleUseGpsLocation()}
                disabled={globalLocation.isLocked || gpsDetecting}
                title="Select nearest location using GPS"
              >
                <LocateFixed
                  size={15}
                  className={gpsDetecting ? "cov-refresh-icon-spin" : undefined}
                />
                {gpsDetecting ? "Locating…" : "GPS"}
              </button>
              <button
                type="button"
                className="cov-refresh-btn"
                onClick={() => void loadCoverage(startDate, locationId)}
                disabled={loading}
              >
                <RefreshCw size={15} className={loading ? "cov-refresh-icon-spin" : undefined} />
                {loading ? "Refreshing…" : "Refresh"}
              </button>
              {data?.startDate && data?.endDate ? (
                <span className="diet-muted" style={{ fontSize: "0.78rem", alignSelf: "center" }}>
                  Window: {data.startDate} to {data.endDate}
                </span>
              ) : null}
              {autoLocationHint ? (
                <span className="diet-muted" style={{ fontSize: "0.76rem", alignSelf: "center" }}>
                  {autoLocationHint}
                </span>
              ) : null}
            </div>

            <div className="cov-tabs" role="tablist" aria-label="Filter items by stock status">
              {filterTabs.map((tab) => {
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    className={`cov-tab${tab.cls}${isActive ? " is-active" : ""}`}
                    onClick={() => setActiveTab(tab.id)}
                  >
                    <span>{tab.label}</span>
                    <span className="cov-tab-count">{tab.count}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      <section className="card" style={{ marginTop: "12px", padding: "12px" }}>
        <button
          type="button"
          className="sec-section-toggle"
          aria-expanded={!tableCollapsed}
          onClick={() => setTableCollapsed((prev) => !prev)}
          style={{ marginBottom: tableCollapsed ? 0 : "10px" }}
        >
          <span className="sec-section-toggle-title">
            <ChevronRight size={16} className={`sec-chevron${!tableCollapsed ? " is-open" : ""}`} />
            <span>Week Coverage Table ({rows.length})</span>
          </span>
        </button>
        <div
          className={`sec-collapse${!tableCollapsed ? " is-open" : ""}`}
          aria-hidden={tableCollapsed}
        >
          <div className="sec-collapse-inner">
            {error ? (
              <div className="diet-error" style={{ marginBottom: "10px" }}>
                {error}
              </div>
            ) : null}

            {loading ? (
              <p className="diet-muted" style={{ margin: 0, fontSize: "0.88rem" }}>
                Calculating week cumulative stock coverage…
              </p>
            ) : !rows.length ? (
              <p className="diet-muted" style={{ margin: 0, fontSize: "0.88rem" }}>
                {activeTab === "shortfall"
                  ? "No shortfalls found for the selected week window."
                  : activeTab === "covered"
                    ? "No items covered by pending purchases for the selected week window."
                    : activeTab === "in_stock"
                      ? "No items fully covered by current stock for the selected week window."
                      : "No planned recipe stock-outs or pending purchases found for the selected week window."}
              </p>
            ) : (
              <div style={{ overflowX: "auto", width: "100%" }}>
                <table
                  className="data-table"
                  style={{ width: "100%", fontSize: "0.8rem", minWidth: "760px" }}
                >
                  <thead>
                    <tr>
                      <th className="cov-sticky-col">Item</th>
                      <th>Opening</th>
                      {dayCols.map((d) => (
                        <th key={d} style={{ whiteSpace: "nowrap", textAlign: "center" }}>
                          {fmtShortDate(d)}
                        </th>
                      ))}
                      <th>7d Buy</th>
                      <th>7d Plan</th>
                      <th>Final Bal</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagedRows.map((it) => {
                      const statusTextClass =
                        it.overallStatus === "shortfall"
                          ? "cov-text-shortfall"
                          : it.overallStatus === "covered"
                            ? "cov-text-covered"
                            : it.overallStatus === "in_stock"
                              ? "cov-text-in-stock"
                              : "";
                      return (
                        <tr key={it.key}>
                          <td className="cov-sticky-col" style={{ minWidth: "130px" }}>
                            <strong className={statusTextClass || undefined}>{it.itemName}</strong>
                            {it.hasMismatch ? (
                              <div className="diet-muted" style={{ fontSize: "0.7rem" }}>
                                Unit mismatch
                              </div>
                            ) : it.firstShortfallDate ? (
                              <div className="cov-text-shortfall" style={{ fontSize: "0.7rem" }}>
                                Short from {fmtShortDate(it.firstShortfallDate)}
                              </div>
                            ) : null}
                            {!it.hasMismatch ? (
                              <button
                                type="button"
                                className={`cov-add-mkt-btn${it.overallStatus === "shortfall" ? " is-shortfall" : ""}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void openAddToMarketingModal(it);
                                }}
                                title="Add item to Marketing List on nearest marketing date"
                              >
                                <ShoppingCart size={12} />
                                <span>
                                  {it.overallStatus === "shortfall"
                                    ? "Add Shortfall"
                                    : "Add to List"}
                                </span>
                              </button>
                            ) : null}
                          </td>
                          <td style={{ whiteSpace: "nowrap" }}>
                            <div>{fmtQty(it.initialStock)}</div>
                            {Number(it.priorPending?.value) > 0 ? (
                              <div
                                className="cov-text-buy"
                                style={{ fontSize: "0.68rem" }}
                                title="Pending marketing list items from the prior week carried forward"
                              >
                                +{fmtQty(it.priorPending)} carried
                              </div>
                            ) : null}
                          </td>
                          {(it.daily || []).map((cell) => {
                            const cellBgClass =
                              cell.status === "shortfall"
                                ? "cov-cell-shortfall"
                                : cell.status === "covered"
                                  ? "cov-cell-covered"
                                  : cell.status === "in_stock"
                                    ? "cov-cell-in-stock"
                                    : "";
                            const cellFgClass =
                              cell.status === "shortfall"
                                ? "cov-text-shortfall"
                                : cell.status === "covered"
                                  ? "cov-text-covered"
                                  : cell.status === "in_stock"
                                    ? "cov-text-in-stock"
                                    : "";
                            const tip = cell.hasActivity
                              ? `${fmtShortDate(cell.date)}: Open ${fmtQty(cell.opening)} + Buy ${fmtQty(cell.toPurchase)} − Plan ${fmtQty(cell.planned)} = ${fmtQty(cell.closing)}${cell.recipes?.length ? ` (${cell.recipes.join(", ")})` : ""}`
                              : `${fmtShortDate(cell.date)}: Balance ${fmtQty(cell.closing)}`;
                            return (
                              <td
                                key={cell.date}
                                title={`${tip}${cell.withinTolerance ? " (within −2% tolerance)" : ""} — Click to view recipe breakdown`}
                                className={cellBgClass || undefined}
                                role="button"
                                tabIndex={0}
                                onClick={() =>
                                  setCellModal({
                                    itemName: it.itemName,
                                    hasMismatch: it.hasMismatch,
                                    cell,
                                  })
                                }
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" || e.key === " ") {
                                    e.preventDefault();
                                    setCellModal({
                                      itemName: it.itemName,
                                      hasMismatch: it.hasMismatch,
                                      cell,
                                    });
                                  }
                                }}
                                style={{
                                  textAlign: "center",
                                  whiteSpace: "nowrap",
                                  padding: "4px 6px",
                                  cursor: "pointer",
                                }}
                              >
                                <div
                                  className={cellFgClass || undefined}
                                  style={{ fontWeight: 700 }}
                                >
                                  {it.hasMismatch ? "Check" : fmtQty(cell.closing)}
                                </div>
                                {cell.hasActivity && !it.hasMismatch ? (
                                  <div style={{ fontSize: "0.68rem", lineHeight: 1.2 }}>
                                    {Number(cell.toPurchase?.value) > 0 ? (
                                      <span className="cov-text-buy" style={{ marginRight: "3px" }}>
                                        +{fmtQty(cell.toPurchase)}
                                      </span>
                                    ) : null}
                                    {Number(cell.planned?.value) > 0 ? (
                                      <span className="diet-muted">−{fmtQty(cell.planned)}</span>
                                    ) : null}
                                  </div>
                                ) : null}
                              </td>
                            );
                          })}
                          <td className="cov-text-buy" style={{ whiteSpace: "nowrap" }}>
                            {Number(it.totalToPurchase?.value) > 0
                              ? `+${fmtQty(it.totalToPurchase)}`
                              : "—"}
                          </td>
                          <td style={{ whiteSpace: "nowrap" }}>
                            {Number(it.totalPlanned?.value) > 0
                              ? `−${fmtQty(it.totalPlanned)}`
                              : "—"}
                          </td>
                          <td
                            className={statusTextClass || undefined}
                            style={{ whiteSpace: "nowrap", fontWeight: 700 }}
                          >
                            {it.hasMismatch ? "Check" : fmtQty(it.finalBalance)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {!loading ? (
              <div style={{ marginTop: "12px" }}>
                <Pagination
                  page={currentPage}
                  total={rows.length}
                  pageSize={pageSize}
                  setPage={setPage}
                  setPageSize={pagination.setPageSize}
                  search={pagination.search}
                  setSearch={pagination.setSearch}
                  sortColumn={pagination.sortColumn}
                  sortDirection={pagination.sortDirection}
                  setSort={pagination.setSort}
                  sortOptions={[
                    { value: "status", label: "Status" },
                    { value: "itemName", label: "Item Name" },
                    { value: "finalBalance", label: "Final Balance" },
                    { value: "totalPlanned", label: "7d Planned" },
                    { value: "totalToPurchase", label: "7d To Purchase" },
                  ]}
                  resetKey={`${activeTab}|${startDate}|${locationId}`}
                />
              </div>
            ) : null}
          </div>
        </div>
      </section>

      {cellModal
        ? (() => {
            const { itemName, hasMismatch, cell } = cellModal;
            const details = Array.isArray(cell?.recipeDetails) ? cell.recipeDetails : [];
            const dateLabel = fmtLongDate(cell?.date);
            return (
              <div
                className="diet-modal-backdrop"
                role="dialog"
                aria-modal="true"
                aria-label={`${itemName} recipe breakdown for ${dateLabel}`}
                onClick={() => setCellModal(null)}
              >
                <div
                  className="diet-modal"
                  style={{ maxWidth: "560px", width: "94vw" }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <header>
                    <div>
                      <h3 style={{ margin: 0 }}>{itemName}</h3>
                      <div className="diet-muted" style={{ fontSize: "0.82rem", marginTop: "2px" }}>
                        {dateLabel} · {selectedLocationName}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="icon-button"
                      aria-label="Close"
                      onClick={() => setCellModal(null)}
                    >
                      <X size={18} />
                    </button>
                  </header>
                  <div style={{ display: "grid", gap: "10px" }}>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(105px, 1fr))",
                        gap: "6px",
                        fontSize: "0.8rem",
                      }}
                    >
                      <div
                        style={{
                          padding: "6px 8px",
                          borderRadius: "8px",
                          border: "1px solid var(--line)",
                        }}
                      >
                        <div className="diet-muted" style={{ fontSize: "0.7rem" }}>
                          Opening
                        </div>
                        <strong>{fmtQty(cell.opening)}</strong>
                      </div>
                      <div
                        style={{
                          padding: "6px 8px",
                          borderRadius: "8px",
                          border: "1px solid var(--line)",
                        }}
                      >
                        <div className="diet-muted" style={{ fontSize: "0.7rem" }}>
                          To Purchase
                        </div>
                        <strong className="cov-text-buy">
                          {Number(cell.toPurchase?.value) > 0 ? `+${fmtQty(cell.toPurchase)}` : "—"}
                        </strong>
                      </div>
                      <div
                        style={{
                          padding: "6px 8px",
                          borderRadius: "8px",
                          border: "1px solid var(--line)",
                        }}
                      >
                        <div className="diet-muted" style={{ fontSize: "0.7rem" }}>
                          Planned Out
                        </div>
                        <strong>
                          {Number(cell.planned?.value) > 0 ? `−${fmtQty(cell.planned)}` : "—"}
                        </strong>
                      </div>
                      <div
                        style={{
                          padding: "6px 8px",
                          borderRadius: "8px",
                          border: "1px solid var(--line)",
                        }}
                      >
                        <div className="diet-muted" style={{ fontSize: "0.7rem" }}>
                          Closing
                        </div>
                        <strong
                          className={
                            cell.status === "shortfall"
                              ? "cov-text-shortfall"
                              : cell.status === "covered"
                                ? "cov-text-covered"
                                : cell.status === "in_stock"
                                  ? "cov-text-in-stock"
                                  : undefined
                          }
                        >
                          {hasMismatch ? "Unit mismatch" : fmtQty(cell.closing)}
                        </strong>
                      </div>
                    </div>

                    {details.length === 0 ? (
                      <p className="diet-muted" style={{ margin: 0, fontSize: "0.86rem" }}>
                        No recipes have planned stock-out for <strong>{itemName}</strong> on{" "}
                        {dateLabel}.
                      </p>
                    ) : (
                      <div style={{ overflowX: "auto" }}>
                        <table
                          className="data-table"
                          style={{ width: "100%", minWidth: 0, fontSize: "0.84rem" }}
                        >
                          <thead>
                            <tr>
                              <th>Meal</th>
                              <th>Recipe</th>
                              <th style={{ textAlign: "right" }}>Planned Stock-Out</th>
                            </tr>
                          </thead>
                          <tbody>
                            {details.map((rd, idx) => (
                              <tr key={`${rd.meal}-${rd.recipeName}-${idx}`}>
                                <td style={{ whiteSpace: "nowrap" }}>{rd.meal}</td>
                                <td>
                                  <button
                                    type="button"
                                    onClick={() => void openRecipeDetail(rd)}
                                    title="View recipe details"
                                    style={{
                                      background: "none",
                                      border: "none",
                                      padding: 0,
                                      margin: 0,
                                      color: "var(--primary)",
                                      font: "inherit",
                                      fontWeight: 600,
                                      textAlign: "left",
                                      textDecoration: "underline",
                                      cursor: "pointer",
                                    }}
                                  >
                                    {rd.recipeName}
                                  </button>
                                </td>
                                <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                                  <strong>{fmtQty(rd.planned)}</strong>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                          <tfoot>
                            <tr>
                              <th colSpan={2} style={{ textAlign: "left" }}>
                                Total Planned Stock-Out
                              </th>
                              <th style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                                {fmtQty(cell.planned)}
                              </th>
                            </tr>
                          </tfoot>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })()
        : null}

      {recipeDetailModal
        ? (() => {
            const { recipeName, loading: rLoading, recipe, error: rError } = recipeDetailModal;
            const title = recipe?.name || recipeName;
            const ingredients = Array.isArray(recipe?.ingredients) ? recipe.ingredients : [];
            const steps = Array.isArray(recipe?.steps) ? recipe.steps : [];
            return (
              <div
                className="diet-modal-backdrop"
                role="dialog"
                aria-modal="true"
                aria-label={`${title} details`}
                style={{ zIndex: 1300 }}
                onMouseDown={(e) => e.target === e.currentTarget && setRecipeDetailModal(null)}
              >
                <section className="diet-modal">
                  <header>
                    <h2>{title}</h2>
                    <button
                      type="button"
                      className="icon-button"
                      onClick={() => setRecipeDetailModal(null)}
                      aria-label="Close"
                    >
                      <X size={18} />
                    </button>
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

      {marketingModal
        ? (() => {
            const locWeekdays = getWeekdaysForLocation(marketingModal.locationId);
            const prevDate = getPrevMarketingDate(marketingModal.purchaseDate, locWeekdays);
            const nextDate = getNextMarketingDate(marketingModal.purchaseDate, locWeekdays);
            const chosenLoc = locations.find(
              (l) => String(l.id) === String(marketingModal.locationId),
            );
            return (
              <div
                className="diet-modal-backdrop"
                role="dialog"
                aria-modal="true"
                aria-label={`Add ${marketingModal.item?.itemName || "item"} to Marketing List`}
                onClick={() => !marketingSaving && setMarketingModal(null)}
              >
                <div
                  className="diet-modal"
                  style={{ maxWidth: "460px", width: "94vw" }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <header>
                    <div>
                      <h3 style={{ margin: 0 }}>Add to Marketing List</h3>
                      <div className="diet-muted" style={{ fontSize: "0.82rem", marginTop: "2px" }}>
                        {marketingModal.item?.itemName}
                        {marketingModal.item?.overallStatus === "shortfall"
                          ? ` · Final bal ${fmtQty(marketingModal.item?.finalBalance)}`
                          : ""}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="icon-button"
                      aria-label="Close"
                      disabled={marketingSaving}
                      onClick={() => setMarketingModal(null)}
                    >
                      <X size={18} />
                    </button>
                  </header>

                  <form onSubmit={handleSubmitMarketingModal} className="cov-mkt-form">
                    <div className="cov-mkt-readonly-wrap">
                      <div className="cov-mkt-readonly-grid">
                        <div className="cov-mkt-field">
                          <span>Location</span>
                          <div className="cov-mkt-readonly-box">
                            {chosenLoc?.name || selectedLocationName || "—"}
                          </div>
                        </div>
                        <div className="cov-mkt-field">
                          <span>Category</span>
                          {marketingModal.categoryName || marketingModal.categoryLoading ? (
                            <div className="cov-mkt-readonly-box">
                              {marketingModal.categoryName || "Loading…"}
                            </div>
                          ) : (
                            <select
                              value={marketingModal.categoryId || ""}
                              onChange={(e) => {
                                const nextCatId = e.target.value;
                                const nextCatName =
                                  metaCategories.find((c) => String(c.id) === String(nextCatId))
                                    ?.name || "";
                                setMarketingModal((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        categoryId: nextCatId,
                                        categoryName: nextCatName,
                                      }
                                    : prev,
                                );
                              }}
                            >
                              <option value="">Select category…</option>
                              {metaCategories.map((c) => (
                                <option key={c.id} value={String(c.id)}>
                                  {c.name}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      </div>
                      <small className="diet-muted cov-mkt-days-hint">
                        Marketing days:{" "}
                        {locWeekdays.length
                          ? formatMarketingWeekdays(locWeekdays)
                          : "Not set (stepping daily)"}
                      </small>
                    </div>

                    <div className="cov-mkt-field">
                      <span>Marketing Date</span>
                      <div className="cov-mkt-date-stepper">
                        <button
                          type="button"
                          className="cov-mkt-shift-btn"
                          disabled={!prevDate || marketingSaving}
                          onClick={() =>
                            prevDate &&
                            setMarketingModal((prev) =>
                              prev ? { ...prev, purchaseDate: prevDate } : prev,
                            )
                          }
                          title={
                            prevDate
                              ? `Shift to previous marketing date (${fmtLongDate(prevDate)})`
                              : "Already at the earliest allowed marketing date"
                          }
                        >
                          <ChevronLeft size={16} />
                          <span>Prev</span>
                        </button>
                        <div className="cov-mkt-date-display">
                          <strong>{fmtLongDate(marketingModal.purchaseDate)}</strong>
                          <span>{marketingModal.purchaseDate}</span>
                        </div>
                        <button
                          type="button"
                          className="cov-mkt-shift-btn"
                          disabled={marketingSaving}
                          onClick={() =>
                            setMarketingModal((prev) =>
                              prev ? { ...prev, purchaseDate: nextDate } : prev,
                            )
                          }
                          title={`Shift to next marketing date (${fmtLongDate(nextDate)})`}
                        >
                          <span>Next</span>
                          <ChevronRight size={16} />
                        </button>
                      </div>
                    </div>

                    <div className="cov-mkt-qty-row">
                      <label className="cov-mkt-field">
                        <span>Quantity</span>
                        <input
                          type="number"
                          step="any"
                          min="0"
                          value={marketingModal.quantity}
                          onChange={(e) => {
                            const nextQty = e.target.value;
                            setMarketingModal((prev) => {
                              if (!prev) return prev;
                              const est = calculateApproximateCostFromHistory(
                                {
                                  itemId: prev.item?.itemId || "",
                                  itemName: prev.item?.itemName || "",
                                  quantity: nextQty,
                                  unitId: prev.unitId,
                                },
                                marketingHistoryRows,
                                metaUnits,
                              );
                              return {
                                ...prev,
                                quantity: nextQty,
                                price: est.value || prev.price,
                                priceHint: est.hint || prev.priceHint,
                              };
                            });
                          }}
                        />
                      </label>
                      <label className="cov-mkt-field">
                        <span>Unit</span>
                        <select
                          value={marketingModal.unitId}
                          onChange={(e) => {
                            const nextUnitId = e.target.value;
                            setMarketingModal((prev) => {
                              if (!prev) return prev;
                              const est = calculateApproximateCostFromHistory(
                                {
                                  itemId: prev.item?.itemId || "",
                                  itemName: prev.item?.itemName || "",
                                  quantity: prev.quantity,
                                  unitId: nextUnitId,
                                },
                                marketingHistoryRows,
                                metaUnits,
                              );
                              return {
                                ...prev,
                                unitId: nextUnitId,
                                price: est.value || prev.price,
                                priceHint: est.hint || prev.priceHint,
                              };
                            });
                          }}
                        >
                          <option value="">
                            {marketingModal.unitLabel
                              ? `Default (${marketingModal.unitLabel})`
                              : "Unit"}
                          </option>
                          {metaUnits.map((u) => (
                            <option key={u.id} value={String(u.id)}>
                              {u.name}
                              {u.symbol ? ` (${u.symbol})` : ""}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    <label className="cov-mkt-field">
                      <span>Price (₹)</span>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="0.00"
                        value={marketingModal.price}
                        onChange={(e) =>
                          setMarketingModal((prev) =>
                            prev
                              ? { ...prev, price: e.target.value, priceHint: "Edited manually" }
                              : prev,
                          )
                        }
                      />
                      {marketingModal.priceHint ? (
                        <small className="diet-muted">{marketingModal.priceHint}</small>
                      ) : null}
                    </label>

                    <div className="cov-mkt-actions">
                      <button
                        type="button"
                        className="cov-refresh-btn"
                        disabled={marketingSaving}
                        onClick={() => setMarketingModal(null)}
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="cov-mkt-submit-btn"
                        disabled={marketingSaving || !marketingModal.categoryId}
                      >
                        <ShoppingCart size={15} />
                        <span>{marketingSaving ? "Adding…" : "Add to Marketing List"}</span>
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            );
          })()
        : null}
    </div>
  );
}
