/**
 * @file frontend/src/pages/MarketingVsRecipe/MarketingVsRecipe.jsx
 * @description React page component for Marketing Vs Recipe.
 * @exports MarketingVsRecipe
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useGlobalLocationFilter } from "../../hooks/useGlobalLocationFilter";
import { usePersistedModalState } from "../../hooks/usePersistedModalState";
import {
  Calendar,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ClipboardList,
  Download,
  Filter,
  LocateFixed,
  MapPin,
  RefreshCw,
  Utensils,
} from "lucide-react";
import { api, showToast } from "../../lib/api";
import { saveOrOpenBlob } from "../../lib/download";
import { buildDietAndStockHtml } from "../../lib/dietAndStockHtml";
import {
  describeAutoMatchReason,
  fetchLocationsWithGps,
  formatLocationOptionLabel,
  getCurrentGpsPosition,
  isValidCoordinates,
  pickBestLocation,
  recordLocationSelection,
} from "../../lib/locationTracker";
import Modal from "../../components/Modal/Modal";
import Pagination from "../../components/Pagination/Pagination";
import { useCollapsibleState } from "../../hooks/useCollapsiblePreference";
import { useStickyFilterBanner } from "../../hooks/useStickyFilterBanner";
import { isSundayDate, useHolidaysList } from "../../hooks/useHolidayTheme";
import { useSwipePagination } from "../../hooks/useSwipePagination";
import { useSwipeTransition } from "../../hooks/useSwipeTransition";
import { usePagination } from "../../hooks/usePagination";
import { formatInventoryAmount } from "../../lib/inventoryFormat";
import { formatDateKolkata, todayKolkata } from "../../utils/dates";
import "../DietChart/dietChart.css";

const MEALS = ["Breakfast", "Lunch", "Evening Snacks", "Dinner"];

function getSundayToSaturdayBounds(isoDate) {
  const clean = String(isoDate || "").slice(0, 10);
  const match = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const weekStartDate = match
    ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
    : new Date();
  const weekEndDate = new Date(weekStartDate.getTime() + 6 * 86400000);
  const weekStart = weekStartDate.toISOString().slice(0, 10);
  const weekEnd = weekEndDate.toISOString().slice(0, 10);
  const days = [];
  for (let i = 0; i < 7; i += 1) {
    days.push(new Date(weekStartDate.getTime() + i * 86400000).toISOString().slice(0, 10));
  }
  return { weekStart, weekEnd, days };
}

function formatDayHeader(isoDate) {
  const match = String(isoDate || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return isoDate;
  const [, y, m, d] = match;
  return new Intl.DateTimeFormat("en-IN", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    timeZone: "Asia/Kolkata",
  }).format(new Date(Date.UTC(Number(y), Number(m) - 1, Number(d), 12)));
}

function normalizeUnitInfo(unitName) {
  const raw = String(unitName || "")
    .trim()
    .toLowerCase();
  const compact = raw.replace(/[^a-z0-9]/g, "");
  if (!compact) return { family: "unknown", factor: 1, baseLabel: "" };
  if (
    ["kg", "kgs", "kilogram", "kilograms", "kilo", "kilos", "kilogramkg", "kgkilogram"].includes(
      compact,
    )
  ) {
    return { family: "mass", factor: 1000, baseLabel: "g" };
  }
  if (
    ["g", "gm", "gms", "gram", "grams", "gramg", "ggram", "gramme", "grammes"].includes(compact)
  ) {
    return { family: "mass", factor: 1, baseLabel: "g" };
  }
  if (["mg", "milligram", "milligrams", "milligramme", "milligrammes"].includes(compact)) {
    return { family: "mass", factor: 0.001, baseLabel: "g" };
  }
  if (
    [
      "l",
      "lt",
      "ltr",
      "ltrs",
      "liter",
      "liters",
      "litre",
      "litres",
      "litrel",
      "llitre",
      "literl",
      "lliter",
    ].includes(compact)
  ) {
    return { family: "volume", factor: 1000, baseLabel: "ml" };
  }
  if (
    [
      "ml",
      "milliliter",
      "milliliters",
      "millilitre",
      "millilitres",
      "millilitreml",
      "mlmillilitre",
    ].includes(compact)
  ) {
    return { family: "volume", factor: 1, baseLabel: "ml" };
  }
  if (["pc", "pcs", "piece", "pieces", "nos", "no", "unit", "units"].includes(compact)) {
    return { family: "count", factor: 1, baseLabel: "pcs" };
  }
  return { family: compact, factor: 1, baseLabel: raw };
}

function formatBaseAmount(baseQty, baseLabel) {
  const val = Number(baseQty || 0);
  if (!Number.isFinite(val)) return "—";
  if (baseLabel === "g" && Math.abs(val) >= 1000) {
    return `${Math.round((val / 1000) * 1000) / 1000} kg`;
  }
  if (baseLabel === "ml" && Math.abs(val) >= 1000) {
    return `${Math.round((val / 1000) * 1000) / 1000} l`;
  }
  const rounded = Math.round(val * 100) / 100;
  return baseLabel ? `${rounded} ${baseLabel}` : String(rounded);
}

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

  const loadComparisonData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        startDate: weekStart,
        endDate: weekEnd,
      });
      if (locationId) {
        qs.set("locationId", String(locationId));
        qs.set("strictLocation", "true");
      }

      const projQs = new URLSearchParams({
        mode: "weekly-recipe-stock-projection",
        startDate: weekStart,
        endDate: weekEnd,
      });
      if (locationId) {
        projQs.set("locationId", String(locationId));
      }

      const isSilent = initialLoadedRef.current;
      const locInvPromise = locationId
        ? api(
            `/inventory?${new URLSearchParams({
              pageSize: "100",
              locationId: String(locationId),
            }).toString()}`,
            { silent: isSilent },
          )
        : Promise.resolve(null);

      const [chartRows, mktRows, recipeCatRows, globalInvRes, skippedMetaRes, projRes, locInvRes] =
        await Promise.all([
          api(`/diet-chart?${qs.toString()}`, { silent: isSilent }),
          api("/marketing-list", { silent: isSilent }),
          api("/inventory/recipe-categories", { silent: isSilent }),
          api(`/inventory?pageSize=100`, { silent: isSilent }),
          api(`/ingredient-mappings/skipped`, { silent: isSilent }).catch(() => null),
          api(`/inventory?${projQs.toString()}`, { silent: isSilent }).catch(() => null),
          locInvPromise,
        ]);
      initialLoadedRef.current = true;

      setStockProjectionByEntryId(
        projRes?.byEntryId && typeof projRes.byEntryId === "object" ? projRes.byEntryId : {},
      );

      setDietEntries(Array.isArray(chartRows) ? chartRows : []);
      setMarketingItems(Array.isArray(mktRows) ? mktRows : []);
      setRecipeCategories(Array.isArray(recipeCatRows) ? recipeCatRows : []);

      const globalLookup = {
        ...(globalInvRes?.itemStockLookup && typeof globalInvRes.itemStockLookup === "object"
          ? globalInvRes.itemStockLookup
          : {}),
      };
      if (
        skippedMetaRes?.stockStatusByItemId &&
        typeof skippedMetaRes.stockStatusByItemId === "object"
      ) {
        for (const [idKey, info] of Object.entries(skippedMetaRes.stockStatusByItemId)) {
          if (!globalLookup[idKey] && info) {
            globalLookup[idKey] = {
              qty: Number(info.totalQty || 0),
              unitName: info.unitName || "",
              status:
                info.status || (Number(info.totalQty || 0) <= 0 ? "out_of_stock" : "in_stock"),
            };
          }
        }
      }

      const nameLookup = {};
      for (const r of Array.isArray(globalInvRes?.rows) ? globalInvRes.rows : []) {
        const nKey = String(r?.item_name || "")
          .trim()
          .toLowerCase();
        if (!nKey) continue;
        const qty = Number(r?.quantity_on_hand || 0);
        const reorder = Number(r?.reorder_level || 0);
        if (!nameLookup[nKey]) {
          nameLookup[nKey] = {
            qty,
            reorderLevel: reorder,
            unitName: r?.unit_name || "",
            status:
              r?.status ||
              (qty <= 0
                ? "out_of_stock"
                : reorder > 0 && qty <= reorder
                  ? "low_stock"
                  : "in_stock"),
          };
        } else {
          nameLookup[nKey].qty += qty;
          if (reorder > nameLookup[nKey].reorderLevel) {
            nameLookup[nKey].reorderLevel = reorder;
          }
          const totalQty = nameLookup[nKey].qty;
          const maxReorder = nameLookup[nKey].reorderLevel;
          nameLookup[nKey].status =
            totalQty <= 0
              ? "out_of_stock"
              : maxReorder > 0 && totalQty <= maxReorder
                ? "low_stock"
                : "in_stock";
        }
      }
      if (
        skippedMetaRes?.stockStatusByItemName &&
        typeof skippedMetaRes.stockStatusByItemName === "object"
      ) {
        for (const [rawName, info] of Object.entries(skippedMetaRes.stockStatusByItemName)) {
          const nKey = String(rawName || "")
            .trim()
            .toLowerCase();
          if (nKey && !nameLookup[nKey] && info) {
            nameLookup[nKey] = {
              qty: Number(info.totalQty || 0),
              unitName: info.unitName || "",
              status:
                info.status || (Number(info.totalQty || 0) <= 0 ? "out_of_stock" : "in_stock"),
            };
          }
        }
      }

      setGlobalStockLookup(globalLookup);
      setStockByNameLookup(nameLookup);
      setItemStockLookup(
        locationId && locInvRes?.itemStockLookup && typeof locInvRes.itemStockLookup === "object"
          ? locInvRes.itemStockLookup
          : globalLookup,
      );
    } catch (error) {
      showToast(error?.message || "Failed to load weekly comparison", "error");
    } finally {
      setLoading(false);
    }
  }, [weekStart, weekEnd, locationId]);

  useEffect(() => {
    void loadComparisonData();
  }, [loadComparisonData]);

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
  const purchasedMarketingItems = useMemo(() => {
    const byKey = new Map();
    const todayStr = todayKolkata();
    for (const item of marketingItems) {
      const itemStatus = String(item?.status || "").toLowerCase();
      const pDate = String(item?.purchase_date || "").slice(0, 10);
      if (!pDate || pDate < weekStart || pDate > weekEnd) continue;
      const isPurchased = itemStatus === "purchased";
      const isFuturePlanned = pDate > todayStr && itemStatus === "pending";
      if (!isPurchased && !isFuturePlanned) continue;
      if (locationId && String(item?.location_id || "") !== String(locationId)) {
        continue;
      }
      if (!recipeCategoryIds.has(String(item?.category_id || ""))) {
        continue;
      }
      const itemName = String(item?.item_name || item?.other_item || "Item").trim();
      const itemId = item?.item_id ? String(item.item_id) : "";
      const nameKey = itemName.toLowerCase();
      const key = itemId ? `id:${itemId}` : `name:${nameKey}`;
      if (!byKey.has(key)) {
        const stock =
          (itemId && (itemStockLookup[itemId] || globalStockLookup[itemId])) ||
          (nameKey && stockByNameLookup[nameKey]) ||
          null;
        byKey.set(key, {
          key,
          itemId,
          itemName,
          stock,
          stockQty: stock ? Number(stock.qty || 0) : -1,
          hasPurchased: isPurchased,
          hasPlanned: isFuturePlanned,
        });
      } else {
        const existing = byKey.get(key);
        if (isPurchased) existing.hasPurchased = true;
        if (isFuturePlanned) existing.hasPlanned = true;
      }
    }
    return Array.from(byKey.values());
  }, [
    marketingItems,
    weekStart,
    weekEnd,
    locationId,
    recipeCategoryIds,
    itemStockLookup,
    globalStockLookup,
    stockByNameLookup,
  ]);

  const sortedFilteredMarketingItems = useMemo(() => {
    const term = String(mktPagination.search || "")
      .trim()
      .toLowerCase();
    const filtered = term
      ? purchasedMarketingItems.filter((row) => row.itemName.toLowerCase().includes(term))
      : purchasedMarketingItems;

    const dir = mktPagination.sortDirection === "desc" ? -1 : 1;
    const col = mktPagination.sortColumn || "itemName";
    return [...filtered].sort((a, b) => {
      if (col === "stockQty") {
        if (a.stockQty !== b.stockQty) return (a.stockQty - b.stockQty) * dir;
      }
      return a.itemName.localeCompare(b.itemName) * dir;
    });
  }, [
    purchasedMarketingItems,
    mktPagination.search,
    mktPagination.sortColumn,
    mktPagination.sortDirection,
  ]);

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

  const stockVsPlannedComparison = useMemo(() => {
    const map = new Map();

    const ensureEntry = (itemId, itemName, stockInfo) => {
      const cleanId = itemId ? String(itemId) : "";
      const cleanName = String(itemName || "Item").trim();
      const nameKey = cleanName.toLowerCase();
      const key = cleanId ? `id:${cleanId}` : `name:${nameKey}`;
      if (!map.has(key)) {
        const stock =
          stockInfo ||
          (cleanId && (itemStockLookup[cleanId] || globalStockLookup[cleanId])) ||
          (nameKey && stockByNameLookup[nameKey]) ||
          null;
        const stockRawQty = Number(stock?.qty || 0);
        const stockUnitName = String(stock?.unitName || "").trim();
        const stockNorm = normalizeUnitInfo(stockUnitName);
        map.set(key, {
          key,
          itemId: cleanId,
          itemName: cleanName,
          stockRawQty: Number.isFinite(stockRawQty) ? stockRawQty : 0,
          stockUnitName,
          stockBaseQty: stockRawQty * stockNorm.factor,
          stockFamily: stockNorm.family,
          stockBaseLabel: stockNorm.baseLabel,
          toPurchaseBaseQty: 0,
          toPurchaseRawList: [],
          toPurchaseFamily: "unknown",
          toPurchaseBaseLabel: "",
          plannedBaseQty: 0,
          plannedRawList: [],
          plannedFamily: "unknown",
          plannedBaseLabel: "",
          unitMismatch: false,
        });
      }
      return map.get(key);
    };

    // 1. Sum planned stock-out amounts across all un-deducted diet entries in the selected week
    for (const entry of dietEntries) {
      const proj = stockProjectionByEntryId?.[String(entry?.id)];
      if (!proj || proj.alreadyDeducted) continue;
      const items = Array.isArray(proj.items) ? proj.items : [];
      for (const it of items) {
        const outQty = Number(it?.stockOutAmount || 0);
        if (!Number.isFinite(outQty) || outQty <= 0) continue;
        const row = ensureEntry(it.itemId, it.itemName, null);
        const unitName = String(it.stockOutUnitName || it.stockUnitName || "").trim();
        const norm = normalizeUnitInfo(unitName);
        if (row.plannedFamily === "unknown") {
          row.plannedFamily = norm.family;
          row.plannedBaseLabel = norm.baseLabel;
        } else if (norm.family !== "unknown" && row.plannedFamily !== norm.family) {
          row.unitMismatch = true;
        }
        row.plannedBaseQty += outQty * norm.factor;
        row.plannedRawList.push({ qty: outQty, unit: unitName });
      }
    }

    // 2. Sum pending ("to be purchased") marketing list items for the selected week & location
    for (const m of marketingItems) {
      const status = String(m?.status || "").toLowerCase();
      if (status !== "pending") continue;
      const pDate = String(m?.purchase_date || "").slice(0, 10);
      if (!pDate || pDate < weekStart || pDate > weekEnd) continue;
      if (locationId && String(m?.location_id || "") !== String(locationId)) continue;
      const qty = Number(m?.quantity || 0);
      if (!Number.isFinite(qty) || qty <= 0) continue;
      const row = ensureEntry(m?.item_id, m?.item_name || m?.other_item, null);
      const unitName = String(m?.unit_name || "").trim();
      const norm = normalizeUnitInfo(unitName);
      if (row.toPurchaseFamily === "unknown") {
        row.toPurchaseFamily = norm.family;
        row.toPurchaseBaseLabel = norm.baseLabel;
      } else if (norm.family !== "unknown" && row.toPurchaseFamily !== norm.family) {
        row.unitMismatch = true;
      }
      row.toPurchaseBaseQty += qty * norm.factor;
      row.toPurchaseRawList.push({ qty, unit: unitName });
    }

    const rows = Array.from(map.values()).map((row) => {
      // Determine common unit family for exact comparison when possible
      const families = new Set(
        [
          row.stockRawQty > 0 ? row.stockFamily : "unknown",
          row.toPurchaseBaseQty > 0 ? row.toPurchaseFamily : "unknown",
          row.plannedBaseQty > 0 ? row.plannedFamily : "unknown",
        ].filter((f) => f && f !== "unknown"),
      );
      const hasMismatch = row.unitMismatch || families.size > 1;
      const activeFamily =
        row.plannedBaseLabel || row.toPurchaseBaseLabel || row.stockBaseLabel || "";

      const stockVal = row.stockBaseQty;
      const purchaseVal = row.toPurchaseBaseQty;
      const plannedVal = row.plannedBaseQty;
      const totalAvail = stockVal + purchaseVal;
      const gap = totalAvail - plannedVal;

      let status = "surplus";
      let statusLabel = "Enough in Stock";
      if (hasMismatch) {
        status = "mismatch";
        statusLabel = "Unit Mismatch";
      } else if (plannedVal <= 0) {
        status = "no_plan";
        statusLabel = "No Plan";
      } else if (stockVal + 1e-6 >= plannedVal) {
        status = "in_stock";
        statusLabel = "Enough in Stock";
      } else if (totalAvail + 1e-6 >= plannedVal) {
        status = "covered";
        statusLabel = "Covered w/ Purchase";
      } else {
        status = "shortfall";
        statusLabel = "Shortfall";
      }

      return {
        ...row,
        hasMismatch,
        activeFamily,
        totalAvail,
        gap,
        status,
        statusLabel,
      };
    });

    const rank = { shortfall: 0, mismatch: 1, covered: 2, in_stock: 3, no_plan: 4 };
    rows.sort((a, b) => {
      if ((rank[a.status] ?? 9) !== (rank[b.status] ?? 9)) {
        return (rank[a.status] ?? 9) - (rank[b.status] ?? 9);
      }
      return a.itemName.localeCompare(b.itemName);
    });

    const summary = {
      total: rows.length,
      inStock: rows.filter((r) => r.status === "in_stock").length,
      covered: rows.filter((r) => r.status === "covered").length,
      shortfall: rows.filter((r) => r.status === "shortfall").length,
      mismatch: rows.filter((r) => r.status === "mismatch").length,
    };

    return { rows, summary };
  }, [
    dietEntries,
    stockProjectionByEntryId,
    marketingItems,
    weekStart,
    weekEnd,
    locationId,
    itemStockLookup,
    globalStockLookup,
    stockByNameLookup,
  ]);

  const visibleStockVsPlannedRows = useMemo(
    () =>
      stockPlanShortfallOnly
        ? stockVsPlannedComparison.rows.filter(
            (r) => r.status === "shortfall" || r.status === "mismatch",
          )
        : stockVsPlannedComparison.rows,
    [stockVsPlannedComparison.rows, stockPlanShortfallOnly],
  );

  const mktSwipe = useSwipePagination({
    page: safeMktPage,
    total: sortedFilteredMarketingItems.length,
    pageSize: mktPagination.pageSize,
    setPage: setMktPage,
  });

  const handleMktTouchStart = (e) => {
    mktSwipe.onTouchStart(e);
    if (!e.touches || e.touches.length !== 1) {
      mktWeekSwipeRef.current = { x: 0, y: 0, t: 0, scrollLeft: 0, ignore: true };
      return;
    }
    const target = e.target;
    if (
      target &&
      typeof target.closest === "function" &&
      target.closest("input, select, textarea, .modal-backdrop")
    ) {
      mktWeekSwipeRef.current = { x: 0, y: 0, t: 0, scrollLeft: 0, ignore: true };
      return;
    }
    const touch = e.touches[0];
    mktWeekSwipeRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      t: Date.now(),
      scrollLeft: mktTableWrapRef.current ? mktTableWrapRef.current.scrollLeft : 0,
      ignore: false,
    };
  };

  const handleMktTouchEnd = (e) => {
    const start = mktWeekSwipeRef.current;
    mktWeekSwipeRef.current = { x: 0, y: 0, t: 0, scrollLeft: 0, ignore: true };

    if (!start || start.ignore || !e.changedTouches || !e.changedTouches.length) {
      mktSwipe.onTouchEnd(e);
      return;
    }

    const touch = e.changedTouches[0];
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    const dt = Date.now() - start.t;
    const longSwipeThreshold = Math.min(
      180,
      Math.max(135, Math.round((typeof window !== "undefined" ? window.innerWidth : 390) * 0.35)),
    );

    if (Math.abs(dx) >= longSwipeThreshold) {
      mktSwipe.onTouchEnd(e);
      return;
    }

    if (dt > 650 || Math.abs(dx) < 50 || Math.abs(dx) <= Math.abs(dy) * 1.5) {
      return;
    }

    const wrapEl = mktTableWrapRef.current;
    if (wrapEl && Math.abs(wrapEl.scrollLeft - start.scrollLeft) > 8) {
      return;
    }

    // Fixed to next 7 days including today
  };

  const pagedMarketingItems = useMemo(() => {
    const size = Math.max(1, Number(mktPagination.pageSize) || 10);
    const start = (safeMktPage - 1) * size;
    return sortedFilteredMarketingItems.slice(start, start + size);
  }, [sortedFilteredMarketingItems, safeMktPage, mktPagination.pageSize]);

  const handleDietTouchStart = (e) => {
    if (!e.touches || e.touches.length !== 1) {
      dietSwipeRef.current = { x: 0, y: 0, t: 0, scrollLeft: 0, ignore: true };
      return;
    }
    const target = e.target;
    if (
      target &&
      typeof target.closest === "function" &&
      target.closest("input, select, textarea, .modal-backdrop")
    ) {
      dietSwipeRef.current = { x: 0, y: 0, t: 0, scrollLeft: 0, ignore: true };
      return;
    }
    const touch = e.touches[0];
    dietSwipeRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      t: Date.now(),
      scrollLeft: dietTableWrapRef.current ? dietTableWrapRef.current.scrollLeft : 0,
      ignore: false,
    };
  };

  const handleDietTouchEnd = (e) => {
    const start = dietSwipeRef.current;
    if (!start || start.ignore || !e.changedTouches || !e.changedTouches.length) return;
    dietSwipeRef.current.ignore = true;

    const touch = e.changedTouches[0];
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    const dt = Date.now() - start.t;
    const longSwipeThreshold = Math.min(
      180,
      Math.max(135, Math.round((typeof window !== "undefined" ? window.innerWidth : 390) * 0.35)),
    );

    if (dt > 900 || Math.abs(dx) < longSwipeThreshold || Math.abs(dx) <= Math.abs(dy) * 1.6) {
      return;
    }

    const wrapEl = dietTableWrapRef.current;
    if (wrapEl) {
      const endScrollLeft = wrapEl.scrollLeft;
      const consumedByScroll = Math.abs(endScrollLeft - start.scrollLeft);
      const effectiveDx = Math.abs(dx) - consumedByScroll;
      if (effectiveDx < longSwipeThreshold * 0.65) {
        return;
      }
    }

    // Fixed to next 7 days including today
  };

  const isInteractiveTapTarget = (target) =>
    Boolean(
      target &&
      typeof target.closest === "function" &&
      target.closest(
        "button, a, input, select, textarea, label, .modal-backdrop, .diet-modal-backdrop",
      ),
    );

  const jumpToThisWeek = () => {
    const target = todayKolkata();
    const targetWeekStart = getSundayToSaturdayBounds(target).weekStart;
    if (weekStart !== targetWeekStart) {
      triggerWeekSwipe(targetWeekStart > weekStart ? "next" : "prev", () => setAnchorDate(target));
    }
  };

  const handleDownloadHtml = async () => {
    try {
      const html = buildDietAndStockHtml({
        weekStart,
        weekEnd,
        locationName: selectedLocationName,
        days,
        dietByDate,
        marketingItems: sortedFilteredMarketingItems,
        stockRows: stockVsPlannedComparison.rows,
        stockSummary: stockVsPlannedComparison.summary,
      });
      const blob = new Blob([html], { type: "text/html;charset=utf-8" });
      const fileName = `diet-and-stock-${weekStart || todayKolkata()}.html`;
      await saveOrOpenBlob(blob, fileName);
      showToast("success", "Interactive Diet & Stock HTML downloaded");
    } catch (err) {
      showToast("error", err?.message || "Could not export Diet & Stock HTML");
    }
  };

  const handlePageDoubleClick = (e) => {
    if (isInteractiveTapTarget(e.target)) return;
    jumpToThisWeek();
  };

  const handlePageTouchStart = (e) => {
    if (!e.touches || e.touches.length !== 1 || isInteractiveTapTarget(e.target)) {
      pageTapStartRef.current = { x: 0, y: 0, t: 0, ignore: true };
      return;
    }
    const touch = e.touches[0];
    pageTapStartRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      t: Date.now(),
      ignore: false,
    };
  };

  const handlePageTouchEnd = (e) => {
    const start = pageTapStartRef.current;
    pageTapStartRef.current = { x: 0, y: 0, t: 0, ignore: true };
    if (!start || start.ignore || !e.changedTouches || !e.changedTouches.length) return;
    if (isInteractiveTapTarget(e.target)) return;
    const touch = e.changedTouches[0];
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    const dt = Date.now() - start.t;
    if (dt < 300 && Math.abs(dx) < 12 && Math.abs(dy) < 12) {
      const now = Date.now();
      const prev = lastTapRef.current;
      if (now - prev.t < 320 && Math.hypot(touch.clientX - prev.x, touch.clientY - prev.y) < 40) {
        lastTapRef.current = { t: 0, x: 0, y: 0 };
        jumpToThisWeek();
        return;
      }
      lastTapRef.current = { t: now, x: touch.clientX, y: touch.clientY };
    }
  };

  const selectedLocationName =
    locations.find((loc) => String(loc.id) === String(locationId))?.name || "All locations";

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

      <div className="card mvr-filter-card" ref={filterCardRef}>
        <div className="mvr-header-row">
          <span className="section-label" style={{ marginBottom: 0 }}>
            Filters
          </span>
          <button
            type="button"
            className="secondary"
            onClick={() => setFiltersCollapsed((prev) => !prev)}
            aria-expanded={!filtersCollapsed}
            title={filtersCollapsed ? "Show filters" : "Hide filters"}
          >
            {filtersCollapsed ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
            <span>{filtersCollapsed ? "Show Filters" : "Hide Filters"}</span>
          </button>
        </div>

        {filtersCollapsed ? (
          <div className="mvr-hint muted">
            Next 7 Days: <strong>{formatDateKolkata(weekStart)}</strong> to{" "}
            <strong>{formatDateKolkata(weekEnd)}</strong> · {selectedLocationName}
          </div>
        ) : (
          <div className="mvr-controls-grid">
            <div className="mvr-control-group">
              <label htmlFor="mvr-location-select">
                <MapPin size={14} /> Location (Auto-selected by GPS)
              </label>
              <div className="mvr-location-row">
                <select
                  id="mvr-location-select"
                  disabled={globalLocation.isLocked}
                  value={globalLocation.isLocked ? globalLocation.id : locationId}
                  onChange={(e) => {
                    if (globalLocation.isLocked) return;
                    handleLocationChange(e.target.value);
                  }}
                >
                  {locations.map((loc) => (
                    <option key={loc.id} value={String(loc.id)}>
                      {formatLocationOptionLabel(loc)}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="icon-button"
                  onClick={() => void refreshGpsLocation()}
                  disabled={globalLocation.isLocked || gpsDetecting}
                  title="Detect location via GPS"
                  aria-label="Detect location via GPS"
                >
                  <LocateFixed size={16} className={gpsDetecting ? "spin" : ""} />
                </button>
              </div>
              {autoLocationHint ? <span className="mvr-hint muted">{autoLocationHint}</span> : null}
            </div>

            <div className="mvr-control-group">
              <label>
                <Calendar size={14} /> Date Range (Next 7 Days)
              </label>
              <div
                className="mvr-hint"
                style={{
                  padding: "0.55rem 0.75rem",
                  borderRadius: "10px",
                  border: "1px solid var(--line)",
                  background: "var(--soft)",
                }}
              >
                <strong>{formatDateKolkata(weekStart)}</strong> to{" "}
                <strong>{formatDateKolkata(weekEnd)}</strong> · {selectedLocationName}
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="mvr-split-grid" ref={mvrContentRef}>
        {/* 1. Selected Week's Diet Chart (Read-Only) */}
        <section
          className="card mvr-panel"
          aria-label="Selected week diet chart"
          onTouchStart={handleDietTouchStart}
          onTouchEnd={handleDietTouchEnd}
        >
          <div
            className="mvr-panel-header"
            role="button"
            tabIndex={0}
            aria-expanded={!dietPanelCollapsed}
            style={{ cursor: "pointer" }}
            onClick={() => setDietPanelCollapsed((prev) => !prev)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                setDietPanelCollapsed((prev) => !prev);
              }
            }}
          >
            <div className="mvr-panel-title">
              <ChevronRight
                size={16}
                className={`sec-chevron${!dietPanelCollapsed ? " is-open" : ""}`}
              />
              <Utensils size={18} />
              <h2>Next 7 Days&apos; Diet Chart</h2>
              <span className="mvr-readonly-badge">Read Only</span>
            </div>
            <span className="mvr-count-pill">
              {dietEntries.length} {dietEntries.length === 1 ? "recipe" : "recipes"}
            </span>
          </div>
          <div
            className={`sec-collapse${!dietPanelCollapsed ? " is-open" : ""}`}
            aria-hidden={dietPanelCollapsed}
          >
            <div className="sec-collapse-inner">
              <div className="mvr-stock-legend">
                <span className="mvr-legend-item is-stock-green">All items in stock</span>
                <span className="mvr-legend-item is-stock-amber">Some items low/short</span>
                <span className="mvr-legend-item is-stock-red">All items insufficient</span>
                <span className="mvr-legend-item is-stock-blue">No stock-out data</span>
                <span className="mvr-legend-item is-stock-dark-grey">Stock-out recorded</span>
                <span className="mvr-legend-item is-stock-grey">Past</span>
              </div>

              {loading ? (
                <p className="muted">Loading diet chart…</p>
              ) : dietEntries.length === 0 ? (
                <p className="muted">
                  No diet chart recipes planned for {selectedLocationName} in this week.
                </p>
              ) : (
                <div className="mvr-table-wrap mvr-diet-table-wrap" ref={dietTableWrapRef}>
                  <table className="mvr-table mvr-diet-table">
                    <thead>
                      <tr>
                        <th className="mvr-diet-date-col">Date</th>
                        {MEALS.map((meal) => (
                          <th key={meal}>{meal}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {days.map((day) => {
                        const dayMeals = dietByDate[day] || {};
                        const isPastDay = day < todayKolkata();
                        const dayHoliday = holidayByDate.get(day) || null;
                        const isDaySun = isSundayDate(day);
                        const holidayLabel = dayHoliday
                          ? isDaySun
                            ? `Sunday · ${dayHoliday.name}`
                            : dayHoliday.name
                          : isDaySun
                            ? "Sunday"
                            : "";
                        return (
                          <tr
                            key={day}
                            data-date={day}
                            className={holidayLabel ? "holiday-table-row" : undefined}
                            title={holidayLabel || undefined}
                          >
                            <td className="mvr-diet-date-col" data-date={day}>
                              <div className="mvr-diet-date-wrap">
                                {holidayLabel ? (
                                  <span className="holiday-date-pill mvr-holiday-badge-rotated">
                                    {holidayLabel}
                                  </span>
                                ) : null}
                                <strong>{formatDayHeader(day)}</strong>
                              </div>
                            </td>
                            {MEALS.map((meal) => {
                              const entries = dayMeals[meal] || [];
                              return (
                                <td key={meal} className="mvr-diet-cell">
                                  {entries.length === 0 ? (
                                    <span className="muted">—</span>
                                  ) : (
                                    <div className="mvr-compact-recipes">
                                      {entries.map((entry) => {
                                        const proj = stockProjectionByEntryId[String(entry.id)];
                                        if (proj?.alreadyDeducted || proj?.status === "stock_out") {
                                          return (
                                            <button
                                              key={entry.id}
                                              type="button"
                                              className="mvr-compact-recipe-chip is-stock-dark-grey"
                                              title="Stock-out recorded — click to view stock-out list"
                                              onClick={() =>
                                                setSelectedRecipeModal({
                                                  recipeName:
                                                    entry?.recipe?.name || "Untitled Recipe",
                                                  date: day,
                                                  meal,
                                                  projection: proj,
                                                })
                                              }
                                            >
                                              {entry?.recipe?.name || "Untitled Recipe"}
                                            </button>
                                          );
                                        }
                                        if (isPastDay || proj?.status === "past") {
                                          return (
                                            <span
                                              key={entry.id}
                                              className="mvr-compact-recipe-chip is-stock-grey"
                                              title="Past date"
                                            >
                                              {entry?.recipe?.name || "Untitled Recipe"}
                                            </span>
                                          );
                                        }
                                        const hasStockOutData =
                                          proj &&
                                          proj.status !== "unknown" &&
                                          Array.isArray(proj.items) &&
                                          proj.items.length > 0;
                                        if (!hasStockOutData) {
                                          return (
                                            <span
                                              key={entry.id}
                                              className="mvr-compact-recipe-chip is-stock-blue"
                                              title="No probable stock-out data available"
                                            >
                                              {entry?.recipe?.name || "Untitled Recipe"}
                                            </span>
                                          );
                                        }
                                        const st = proj.status;
                                        const stClass =
                                          st === "green"
                                            ? "is-stock-green"
                                            : st === "amber"
                                              ? "is-stock-amber"
                                              : st === "red"
                                                ? "is-stock-red"
                                                : "is-stock-blue";
                                        let tip = "";
                                        if (proj.alreadyDeducted) {
                                          tip = "Stock out already deducted";
                                        } else if (st === "green") {
                                          tip = `All ${proj.totalCount} probable stock-out items available`;
                                        } else if (st === "amber" || st === "red") {
                                          const missing =
                                            Array.isArray(proj.insufficientItems) &&
                                            proj.insufficientItems.length
                                              ? ` (Low/Out: ${proj.insufficientItems.join(", ")})`
                                              : "";
                                          tip = `${proj.enoughCount} of ${proj.totalCount} probable stock-out items available${missing}`;
                                        }
                                        return (
                                          <button
                                            key={entry.id}
                                            type="button"
                                            className={`mvr-compact-recipe-chip ${stClass}`.trim()}
                                            title={tip || "Click to view probable stock-out items"}
                                            onClick={() =>
                                              setSelectedRecipeModal({
                                                recipeName:
                                                  entry?.recipe?.name || "Untitled Recipe",
                                                date: day,
                                                meal,
                                                projection: proj,
                                              })
                                            }
                                          >
                                            {entry?.recipe?.name || "Untitled Recipe"}
                                          </button>
                                        );
                                      })}
                                    </div>
                                  )}
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* 2. Selected Week's Marketing List (Read-Only) */}
        <section
          className="card mvr-panel"
          aria-label="Selected week marketing list"
          style={{ touchAction: "pan-y" }}
          onTouchStart={handleMktTouchStart}
          onTouchEnd={handleMktTouchEnd}
        >
          <div
            className="mvr-panel-header"
            role="button"
            tabIndex={0}
            aria-expanded={!mktPanelCollapsed}
            style={{ cursor: "pointer" }}
            onClick={() => setMktPanelCollapsed((prev) => !prev)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                setMktPanelCollapsed((prev) => !prev);
              }
            }}
          >
            <div className="mvr-panel-title">
              <ChevronRight
                size={16}
                className={`sec-chevron${!mktPanelCollapsed ? " is-open" : ""}`}
              />
              <ClipboardList size={18} />
              <h2>Selected Week&apos;s Marketing List</h2>
              <span className="mvr-readonly-badge">Read Only</span>
            </div>
            <span className="mvr-count-pill">
              {purchasedMarketingItems.length}{" "}
              {purchasedMarketingItems.length === 1 ? "item" : "items"}
            </span>
          </div>
          <div
            className={`sec-collapse${!mktPanelCollapsed ? " is-open" : ""}`}
            aria-hidden={mktPanelCollapsed}
          >
            <div className="sec-collapse-inner">
              {recipeCategoryNames.length > 0 ? (
                <div className="mvr-hint muted">
                  Recipe Categories: {recipeCategoryNames.join(", ")}
                </div>
              ) : !loading ? (
                <div className="mvr-hint muted">No recipe categories selected in Inventory.</div>
              ) : null}

              {loading ? (
                <p className="muted">Loading marketing list…</p>
              ) : purchasedMarketingItems.length === 0 ? (
                <p className="muted">
                  No purchased or planned recipe-category items for {selectedLocationName} in this
                  week.
                </p>
              ) : (
                <>
                  <Pagination
                    page={safeMktPage}
                    total={sortedFilteredMarketingItems.length}
                    pageSize={mktPagination.pageSize}
                    setPage={setMktPage}
                    setPageSize={mktPagination.setPageSize}
                    search={mktPagination.search}
                    setSearch={mktPagination.setSearch}
                    sortColumn={mktPagination.sortColumn}
                    sortDirection={mktPagination.sortDirection}
                    setSort={mktPagination.setSort}
                    sortOptions={[
                      { value: "itemName", label: "Item Name" },
                      { value: "stockQty", label: "Currently In Stock" },
                    ]}
                  />
                  <div className="mvr-table-wrap" ref={mktTableWrapRef}>
                    <table className="mvr-table">
                      <thead>
                        <tr>
                          <th>Marketing Item</th>
                          <th>Currently In Stock</th>
                        </tr>
                      </thead>
                      <tbody ref={mktSwipe.rowsRef}>
                        {pagedMarketingItems.length === 0 ? (
                          <tr>
                            <td colSpan={2} className="muted">
                              No matching items for &ldquo;{mktPagination.search}&rdquo;.
                            </td>
                          </tr>
                        ) : (
                          pagedMarketingItems.map((row) => {
                            const stockText = row.stock
                              ? formatInventoryAmount(row.stock.qty, row.stock.unitName)
                              : "—";
                            const stockStatus =
                              row.stock?.status ||
                              (row.stock
                                ? Number(row.stock.qty || 0) <= 0
                                  ? "out_of_stock"
                                  : Number(row.stock.reorderLevel || 0) > 0 &&
                                      Number(row.stock.qty || 0) <=
                                        Number(row.stock.reorderLevel || 0)
                                    ? "low_stock"
                                    : "in_stock"
                                : "out_of_stock");
                            const stockColorClass =
                              stockStatus === "in_stock"
                                ? "is-stock-green"
                                : stockStatus === "low_stock"
                                  ? "is-stock-amber"
                                  : "is-stock-red";
                            return (
                              <tr key={row.key}>
                                <td>
                                  <strong className={`mvr-mkt-item-name ${stockColorClass}`}>
                                    {row.itemName}
                                  </strong>
                                  {!row.hasPurchased && row.hasPlanned ? (
                                    <span className="mvr-planned-badge">Planned</span>
                                  ) : null}
                                </td>
                                <td>{stockText}</td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                  <Pagination
                    page={safeMktPage}
                    total={sortedFilteredMarketingItems.length}
                    pageSize={mktPagination.pageSize}
                    setPage={setMktPage}
                    setPageSize={mktPagination.setPageSize}
                    search={mktPagination.search}
                    setSearch={mktPagination.setSearch}
                    sortColumn={mktPagination.sortColumn}
                    sortDirection={mktPagination.sortDirection}
                    setSort={mktPagination.setSort}
                    sortOptions={[
                      { value: "itemName", label: "Item Name" },
                      { value: "stockQty", label: "Currently In Stock" },
                    ]}
                  />
                </>
              )}
            </div>
          </div>
        </section>

        {/* 3. Stock + To Purchase vs. Recipe Planned Stock-Out */}
        <section
          className="card mvr-panel"
          aria-label="Stock plus to purchase versus recipe planned stock-out"
        >
          <div
            className="mvr-panel-header"
            role="button"
            tabIndex={0}
            aria-expanded={!comparePanelCollapsed}
            style={{ cursor: "pointer" }}
            onClick={() => setComparePanelCollapsed((prev) => !prev)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                setComparePanelCollapsed((prev) => !prev);
              }
            }}
          >
            <div className="mvr-panel-title">
              <ChevronRight
                size={16}
                className={`sec-chevron${!comparePanelCollapsed ? " is-open" : ""}`}
              />
              <Utensils size={18} />
              <h2>Stock + To Purchase vs. Planned Stock-Out</h2>
            </div>
            <div
              style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap", alignItems: "center" }}
              onClick={(e) => e.stopPropagation()}
            >
              <span className="mvr-count-pill">{stockVsPlannedComparison.summary.total} items</span>
              <button
                type="button"
                className={stockPlanShortfallOnly ? "primary" : "secondary"}
                style={{ padding: "0.28rem 0.65rem", fontSize: "0.78rem" }}
                onClick={() => setStockPlanShortfallOnly((prev) => !prev)}
              >
                {stockPlanShortfallOnly ? "Showing Shortfall Only" : "Shortfall Only"}
              </button>
            </div>
          </div>
          <div
            className={`sec-collapse${!comparePanelCollapsed ? " is-open" : ""}`}
            aria-hidden={comparePanelCollapsed}
          >
            <div className="sec-collapse-inner">
              <div
                style={{
                  display: "flex",
                  gap: "0.5rem",
                  flexWrap: "wrap",
                  marginBottom: "0.65rem",
                  fontSize: "0.8rem",
                }}
              >
                <span className="mvr-status-pill is-purchased">
                  Enough in Stock: {stockVsPlannedComparison.summary.inStock}
                </span>
                <span
                  className="mvr-status-pill"
                  style={{
                    background: "var(--covered-bg, rgba(217,119,6,0.14))",
                    color: "var(--covered-fg, #b45309)",
                  }}
                >
                  Covered w/ Purchase: {stockVsPlannedComparison.summary.covered}
                </span>
                <span className="mvr-status-pill is-insufficient">
                  Shortfall: {stockVsPlannedComparison.summary.shortfall}
                </span>
                {stockVsPlannedComparison.summary.mismatch > 0 ? (
                  <span
                    className="mvr-status-pill"
                    style={{ background: "rgba(100,116,139,0.15)", color: "#475569" }}
                  >
                    Unit Mismatch: {stockVsPlannedComparison.summary.mismatch}
                  </span>
                ) : null}
              </div>

              {loading ? (
                <p className="muted">Calculating stock vs. planned stock-out…</p>
              ) : visibleStockVsPlannedRows.length === 0 ? (
                <p className="muted" style={{ margin: 0 }}>
                  {stockPlanShortfallOnly
                    ? "No shortfalls found for the selected week and location."
                    : "No planned recipe stock-outs or pending marketing items found for this week."}
                </p>
              ) : (
                <div className="mvr-table-wrap">
                  <table className="mvr-table">
                    <thead>
                      <tr>
                        <th>Item</th>
                        <th>In Stock</th>
                        <th>To Purchase</th>
                        <th>Available (Stock + Purchase)</th>
                        <th>Planned Stock-Out</th>
                        <th>Gap</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleStockVsPlannedRows.map((row) => {
                        const inStockText =
                          row.stockRawQty > 0
                            ? formatBaseAmount(row.stockBaseQty, row.stockBaseLabel)
                            : "0";
                        const purchaseText =
                          row.toPurchaseBaseQty > 0
                            ? formatBaseAmount(row.toPurchaseBaseQty, row.toPurchaseBaseLabel)
                            : "—";
                        const availText = row.hasMismatch
                          ? "Check units"
                          : formatBaseAmount(row.totalAvail, row.activeFamily);
                        const plannedText =
                          row.plannedBaseQty > 0
                            ? formatBaseAmount(row.plannedBaseQty, row.plannedBaseLabel)
                            : "—";
                        const gapText = row.hasMismatch
                          ? "—"
                          : row.plannedBaseQty <= 0
                            ? "—"
                            : row.gap >= 0
                              ? `+${formatBaseAmount(row.gap, row.activeFamily)}`
                              : `-${formatBaseAmount(Math.abs(row.gap), row.activeFamily)}`;
                        const nameColor =
                          row.status === "shortfall"
                            ? "var(--danger)"
                            : row.status === "covered"
                              ? "var(--covered-fg, #b45309)"
                              : row.status === "in_stock"
                                ? "#15803d"
                                : undefined;
                        return (
                          <tr key={row.key}>
                            <td>
                              <strong style={nameColor ? { color: nameColor } : undefined}>
                                {row.itemName}
                              </strong>
                            </td>
                            <td style={{ whiteSpace: "nowrap" }}>{inStockText}</td>
                            <td style={{ whiteSpace: "nowrap" }}>{purchaseText}</td>
                            <td style={{ whiteSpace: "nowrap" }}>
                              <strong>{availText}</strong>
                            </td>
                            <td style={{ whiteSpace: "nowrap" }}>{plannedText}</td>
                            <td
                              style={{
                                whiteSpace: "nowrap",
                                fontWeight: 600,
                                color:
                                  row.status === "shortfall"
                                    ? "var(--danger)"
                                    : row.gap >= 0 && row.plannedBaseQty > 0 && !row.hasMismatch
                                      ? "#15803d"
                                      : undefined,
                              }}
                            >
                              {gapText}
                            </td>
                            <td>
                              <span
                                className={`mvr-status-pill ${
                                  row.status === "shortfall"
                                    ? "is-insufficient"
                                    : row.status === "in_stock"
                                      ? "is-purchased"
                                      : ""
                                }`.trim()}
                                style={
                                  row.status === "covered"
                                    ? {
                                        background: "var(--covered-bg, rgba(217,119,6,0.14))",
                                        color: "var(--covered-fg, #b45309)",
                                      }
                                    : row.status === "mismatch" || row.status === "no_plan"
                                      ? { background: "rgba(100,116,139,0.15)", color: "#475569" }
                                      : undefined
                                }
                              >
                                {row.statusLabel}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </section>
      </div>

      <Modal
        open={Boolean(selectedRecipeModal)}
        title={
          selectedRecipeModal
            ? `${selectedRecipeModal.recipeName} (${formatDayHeader(selectedRecipeModal.date)} · ${selectedRecipeModal.meal})`
            : ""
        }
        onClose={() => setSelectedRecipeModal(null)}
        footer={
          <button type="button" className="secondary" onClick={() => setSelectedRecipeModal(null)}>
            Close
          </button>
        }
      >
        {selectedRecipeModal
          ? (() => {
              const proj = selectedRecipeModal.projection;
              const items = Array.isArray(proj?.items) ? proj.items : [];
              if (!items.length) {
                return (
                  <p className="muted" style={{ margin: 0 }}>
                    {proj?.alreadyDeducted
                      ? "No stock-out items recorded for this recipe."
                      : "No probable stock-out items found for this recipe yet."}
                  </p>
                );
              }
              return (
                <div className="mvr-table-wrap">
                  {proj?.alreadyDeducted ? (
                    <p
                      className="muted"
                      style={{ marginTop: 0, marginBottom: 10, fontSize: "0.85rem" }}
                    >
                      Recorded stock-out list for this recipe.
                    </p>
                  ) : null}
                  <table className="mvr-table">
                    <thead>
                      <tr>
                        <th>Item</th>
                        <th>Stock Out Amount</th>
                        <th>Total Amount in Stock</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((it) => {
                        const outText =
                          Number(it.stockOutAmount) > 0
                            ? formatInventoryAmount(it.stockOutAmount, it.stockOutUnitName)
                            : "—";
                        const totalText = formatInventoryAmount(it.totalInStock, it.stockUnitName);
                        const showProjected =
                          !proj?.alreadyDeducted &&
                          Math.abs(
                            Number(it.projectedInStock || 0) - Number(it.totalInStock || 0),
                          ) > 1e-6;
                        return (
                          <tr key={`${it.itemId}-${it.itemName}`}>
                            <td>
                              <strong
                                style={{
                                  color: it.isEnough ? "#15803d" : "var(--danger)",
                                }}
                              >
                                {it.itemName}
                              </strong>
                            </td>
                            <td>{outText}</td>
                            <td>
                              <div>{totalText}</div>
                              {showProjected ? (
                                <div className="muted" style={{ fontSize: "0.75rem" }}>
                                  Projected at meal:{" "}
                                  {formatInventoryAmount(it.projectedInStock, it.stockUnitName)}
                                </div>
                              ) : null}
                              {!proj?.alreadyDeducted && Number(it.plannedPurchaseAdded || 0) > 0 ? (
                                <div style={{ fontSize: "0.75rem", color: "#15803d" }}>
                                  Incl. to be purchased: +
                                  {formatInventoryAmount(it.plannedPurchaseAdded, it.stockUnitName)}
                                </div>
                              ) : null}
                            </td>
                            <td>
                              <span
                                className={`mvr-status-pill ${
                                  it.isEnough ? "is-purchased" : "is-insufficient"
                                }`}
                              >
                                {it.isEnough ? "Enough" : "Insufficient"}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              );
            })()
          : null}
      </Modal>
    </div>
  );
}
