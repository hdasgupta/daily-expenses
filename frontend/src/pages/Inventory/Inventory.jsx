/**
 * @file frontend/src/pages/Inventory/Inventory.jsx
 * @description React page component for Inventory.
 * @exports Inventory
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useGlobalLocationFilter } from "../../hooks/useGlobalLocationFilter";
import RequiredStar from "../../components/RequiredStar/RequiredStar";
import { usePersistedModalState } from "../../hooks/usePersistedModalState";
import { startLongPressSwipe, useSwipePagination } from "../../hooks/useSwipePagination";
import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Filter,
  Package,
  PackageX,
  Pin,
  PinOff,
  Plus,
  ShoppingBasket,
  SlidersHorizontal,
  Trash2,
  Utensils,
} from "lucide-react";
import { api, showToast } from "../../lib/api";
import { triggerHaptic } from "../../lib/haptics";
import { getOfflineCache, setOfflineCache } from "../../lib/offlineCache";
import {
  OFFLINE_QUEUE_EVENT,
  listOfflineJobs,
  removeOfflineJobWithDependents,
} from "../../lib/offlineJobQueue";
import {
  describeAutoMatchReason,
  fetchLocationsWithGps,
  getCurrentGpsPosition,
  isValidCoordinates,
  pickBestLocation,
} from "../../lib/locationTracker";
import { useCollapsibleState } from "../../hooks/useCollapsiblePreference";
import { useOfflineStatus } from "../../hooks/useOfflineStatus";
import { useStickyFilterBanner } from "../../hooks/useStickyFilterBanner";
import { useSwipeTransition } from "../../hooks/useSwipeTransition";
import Modal from "../../components/Modal/Modal";
import ConfirmDialog from "../../components/ConfirmDialog/ConfirmDialog";
import Pagination from "../../components/Pagination/Pagination";
import { ALL_ITEMS_PAGE_SIZE, usePaginationEnabled } from "../../hooks/usePaginationPreference";
import {
  formatDateKolkata,
  formatLongDateWithWeekday,
  shiftIsoDate,
  todayKolkata,
} from "../../utils/dates";
import { shareOnWhatsApp } from "../../lib/whatsappShare";
import WhatsAppIcon from "../../components/WhatsAppIcon/WhatsAppIcon";
import "./inventory.css";

import {
  INVENTORY_PREFS_PREFIX,
  KG_UNIT_NAMES,
  LITRE_UNIT_NAMES,
  SOURCE_LABELS,
  TXN_LABELS,
  formatInventoryAmount,
  isKgUnit,
  isLitreUnit,
  readLocalInventoryPrefs,
} from "./inventoryHelpers";
import { useInventoryLoaders } from "./useInventoryLoaders";
import { InventoryFilterCard } from "./InventoryFilterCard";
import { InventoryBalancesSection } from "./InventoryBalancesSection";
import { InventoryTransactionsSection } from "./InventoryTransactionsSection";
import { InventoryMovementModal } from "./InventoryMovementModal";
import { InventoryEditModals } from "./InventoryEditModals";
import { InventoryConfirmModals } from "./InventoryConfirmModals";
import { InventoryAuditMode } from "./InventoryAuditMode";

export default function Inventory({ user }) {
  const initialPrefs = readLocalInventoryPrefs(user?.id);
  const [locations, setLocations] = useState([]);
  const [categories, setCategories] = useState([]);
  const [units, setUnits] = useState([]);

  const globalLocation = useGlobalLocationFilter();
  const [locationId, setLocationId] = useState(() => (globalLocation.isLocked ? globalLocation.id : ""));
  const [categoryId, setCategoryId] = useState(initialPrefs?.stockCategoryId || "");
  const [stockLocationTab, setStockLocationTab] = useState(() =>
    globalLocation.isLocked ? globalLocation.id : initialPrefs?.stockLocationTab || "",
  );
  const [activeTab, setActiveTab] = useState(initialPrefs?.stockTab || "low_stock");
  const [auditMode, setAuditMode] = useState(false);
  const [filtersCollapsed, setFiltersCollapsed] = useCollapsibleState("inventory-filters", false);
  const filterCardRef = useRef(null);
  const { stickyHeaderOffset, showFloatingBanner } = useStickyFilterBanner(filterCardRef, [
    filtersCollapsed,
  ]);

  // Pagination & sorting for Stock On Hand
  const [stockPage, setStockPage] = useState(1);
  const paginationEnabled = usePaginationEnabled();
  const [stockPageSize, setStockPageSize] = useState(Number(initialPrefs?.stockPageSize) || 10);
  const effectiveStockPageSize = paginationEnabled ? stockPageSize : ALL_ITEMS_PAGE_SIZE;
  const [stockSearch, setStockSearch] = useState("");
  const [stockSortCol, setStockSortCol] = useState(initialPrefs?.stockSortCol || "item_name");
  const [stockSortDir, setStockSortDir] = useState(
    initialPrefs?.stockSortDir === "desc" ? "desc" : "asc",
  );

  // Pagination & sorting for Recent Stock Movements
  const [txnTab, setTxnTab] = useState(initialPrefs?.txnTab || "stock_in");
  const txnContentRef = useRef(null);
  const [txnDateFilter, setTxnDateFilter] = useState(() => todayKolkata());
  const triggerTxnDateSwipe = useSwipeTransition(txnDateFilter, txnContentRef);
  const [txnPage, setTxnPage] = useState(1);
  const [txnPageSize, setTxnPageSize] = useState(Number(initialPrefs?.txnPageSize) || 10);
  const effectiveTxnPageSize = paginationEnabled ? txnPageSize : ALL_ITEMS_PAGE_SIZE;
  const [prefsReady, setPrefsReady] = useState(false);
  const [txnSearch, setTxnSearch] = useState("");
  const [txnSortCol, setTxnSortCol] = useState(initialPrefs?.txnSortCol || "txn_date");
  const [txnSortDir, setTxnSortDir] = useState(initialPrefs?.txnSortDir === "asc" ? "asc" : "desc");

  const [rows, setRows] = useState([]);
  const [stockTotal, setStockTotal] = useState(0);
  const [stockStatusBaseCount, setStockStatusBaseCount] = useState(0);
  const [serverLocationCounts, setServerLocationCounts] = useState({});
  const [serverItemStockLookup, setServerItemStockLookup] = useState({});
  const [summary, setSummary] = useState({
    totalTracked: 0,
    inStockCount: 0,
    lowStockCount: 0,
    outOfStockCount: 0,
  });
  const [transactions, setTransactions] = useState([]);
  const isOffline = useOfflineStatus();
  const [offlineInventoryJobs, setOfflineInventoryJobs] = useState([]);

  useEffect(() => {
    if (!isOffline) return;
    const todayIso = todayKolkata();
    setTxnDateFilter(todayIso);
    setTxnForm((c) => (c.txnDate === todayIso ? c : { ...c, txnDate: todayIso }));
  }, [isOffline]);
  const [offlineDeletedTxnIds, setOfflineDeletedTxnIds] = useState(() => new Set());
  const [txnTotal, setTxnTotal] = useState(0);

  const refreshOfflineInventoryJobs = useCallback(async () => {
    const jobs = await listOfflineJobs();
    const invCreates = [];
    const deletedIds = new Set();
    for (const job of jobs) {
      const clean = String(job?.path || "").split("?")[0].toLowerCase();
      if (job.method === "POST" && clean === "/inventory") {
        invCreates.push(job);
      } else if (job.method === "DELETE") {
        const m = clean.match(/^\/inventory\/transactions\/([^/]+)$/);
        if (m) deletedIds.add(String(m[1]));
      }
    }
    setOfflineInventoryJobs(invCreates);
    setOfflineDeletedTxnIds(deletedIds);
  }, []);
  const [txnCounts, setTxnCounts] = useState({ stock_in: 0, stock_out: 0, adjustment: 0 });
  const [stockOutSummary, setStockOutSummary] = useState({
    totalCost: 0,
    pricedCount: 0,
    totalCount: 0,
  });
  useEffect(() => {
    if (!globalLocation.isLocked) return;
    setLocationId(globalLocation.id);
    setStockLocationTab(globalLocation.id);
    setTxnLocationScope(globalLocation.id);
    setTxnForm((c) => (String(c.locationId) === globalLocation.id ? c : { ...c, locationId: globalLocation.id }));
    setStockPage(1);
    setTxnPage(1);
  }, [globalLocation.isLocked, globalLocation.id]);

  const [txnLocationScope, setTxnLocationScope] = useState(() =>
    initialPrefs?.stockLocationTab ? String(initialPrefs.stockLocationTab) : "all",
  );
  const [txnCategoryId, setTxnCategoryId] = useState(
    initialPrefs?.stockCategoryId ? String(initialPrefs.stockCategoryId) : "",
  );
  const [txnLoading, setTxnLoading] = useState(false);
  const [txnError, setTxnError] = useState("");
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [deleteStockOutTarget, setDeleteStockOutTarget] = usePersistedModalState(
    "deleteStockOutTarget",
    null,
  );
  const [deletingStockOutId, setDeletingStockOutId] = useState("");
  const [pinningId, setPinningId] = useState("");
  const [recipeCategories, setRecipeCategories] = useState([]);
  const [recipeCatModalOpen, setRecipeCatModalOpen] = usePersistedModalState(
    "recipeCatModalOpen",
    false,
  );
  const [savingRecipeCatId, setSavingRecipeCatId] = useState("");
  const [todayRecipes, setTodayRecipes] = useState([]);
  const [stockOutMeal, setStockOutMeal] = usePersistedModalState("stockOutMeal", "");
  const [stockOutRecipe, setStockOutRecipe] = usePersistedModalState("stockOutRecipe", "");

  const [detectingGps, setDetectingGps] = useState(false);
  const [currentCoords, setCurrentCoords] = useState(null);
  const [autoLocationHint, setAutoLocationHint] = useState("");
  const userChoseLocationRef = useRef(false);

  // Stock Movement Modal
  const [txnModalOpen, setTxnModalOpen] = usePersistedModalState("txnModalOpen", false);
  const [txnForm, setTxnForm] = usePersistedModalState("txnForm", {
    locationId: "",
    categoryId: "",
    itemId: "",
    unitId: "",
    txnType: "stock_out",
    quantity: "",
    txnDate: todayKolkata(),
    notes: "",
  });
  const activeTxnType = txnForm.txnType === "adjustment" ? "adjustment" : "stock_out";
  const [modalItems, setModalItems] = useState([]);
  const [savingTxn, setSavingTxn] = useState(false);

  // Reorder Level Modal
  const [reorderModal, setReorderModal] = usePersistedModalState("reorderModal", null);
  const [reorderInput, setReorderInput] = usePersistedModalState("reorderInput", "");
  const [savingReorder, setSavingReorder] = useState(false);
  const [orderModal, setOrderModal] = usePersistedModalState("orderModal", null);
  const [orderDate, setOrderDate] = usePersistedModalState("orderDate", () => todayKolkata());
  const [orderQty, setOrderQty] = usePersistedModalState("orderQty", "1");
  const [savingOrder, setSavingOrder] = useState(false);
  const [catVisModalOpen, setCatVisModalOpen] = usePersistedModalState("catVisModalOpen", false);
  const [savingCatId, setSavingCatId] = useState("");
  const [visCat, setVisCat] = usePersistedModalState("visCat", null);
  const [visItems, setVisItems] = useState([]);
  const [visItemsLoading, setVisItemsLoading] = useState(false);
  const [savingVisItemId, setSavingVisItemId] = useState("");

  useEffect(() => {
    if (!catVisModalOpen || !visCat?.id) return;
    let cancelled = false;
    setVisItemsLoading(true);
    api(`/inventory/item-visibility?categoryId=${visCat.id}`, { silent: true })
      .then((list) => {
        if (!cancelled) setVisItems(Array.isArray(list) ? list : []);
      })
      .catch(() => {
        if (!cancelled) setVisItems([]);
      })
      .finally(() => {
        if (!cancelled) setVisItemsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [catVisModalOpen, visCat?.id]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetchLocationsWithGps({ silent: true, fastInitial: true }).catch(() => ({ locations: [] })),
      api("/meta/categories", { silent: true }).catch(() => []),
      api("/meta/units", { silent: true }).catch(() => []),
    ]).then(([locBundle, cats, unitList]) => {
      if (cancelled) return;
      const locs = Array.isArray(locBundle?.locations) ? locBundle.locations : [];
      setLocations(locs);
      setCategories(Array.isArray(cats) ? cats : []);
      setUnits(Array.isArray(unitList) ? unitList : []);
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
    });
    return () => {
      cancelled = true;
    };
  }, []);


  const { loadBalances, loadTransactions, loadInventory } = useInventoryLoaders({
    activeTab, categoryId, effectiveStockPageSize, effectiveTxnPageSize, locationId, prefsReady,
    setActiveTab, setCategoryId, setLoading, setModalItems, setPrefsReady, setRows,
    setServerItemStockLookup, setServerLocationCounts, setStockLocationTab, setStockOutSummary, setStockPageSize, setStockSortCol,
    setStockSortDir, setStockStatusBaseCount, setStockTotal, setSummary, setTransactions, setTxnCategoryId,
    setTxnCounts, setTxnError, setTxnLoading, setTxnLocationScope, setTxnPageSize, setTxnSortCol,
    setTxnSortDir, setTxnTab, setTxnTotal, stockLocationTab, stockPage, stockPageSize,
    stockSearch, stockSortCol, stockSortDir, txnCategoryId, txnDateFilter, txnForm,
    txnLocationScope, txnPage, txnPageSize, txnSearch, txnSortCol, txnSortDir,
    txnTab, user,
  });
  const recipeCategoryIdSet = useMemo(
    () => new Set(recipeCategories.filter((c) => c.is_recipe_category).map((c) => String(c.id))),
    [recipeCategories],
  );

  const isSelectedStockOutRecipeCategory =
    activeTxnType === "stock_out" &&
    Boolean(txnForm.categoryId) &&
    recipeCategoryIdSet.has(String(txnForm.categoryId));

  useEffect(() => {
    if (!txnModalOpen || !isSelectedStockOutRecipeCategory) {
      setTodayRecipes([]);
      return;
    }
    const qs = new URLSearchParams();
    qs.set("date", txnForm.txnDate || todayKolkata());
    const activeLoc = stockLocationTab || locationId;
    if (activeLoc) qs.set("locationId", activeLoc);
    api(`/inventory/today-recipes?${qs.toString()}`, { silent: true })
      .then((list) => setTodayRecipes(Array.isArray(list) ? list : []))
      .catch(() => setTodayRecipes([]));
  }, [
    txnModalOpen,
    isSelectedStockOutRecipeCategory,
    txnForm.txnDate,
    stockLocationTab,
    locationId,
  ]);

  const stockOutMealOptions = useMemo(() => {
    const baseMeals = ["Breakfast", "Mid-Morning Snack", "Lunch", "Evening Snack", "Dinner"];
    const extraMeals = todayRecipes
      .map((r) => String(r.meal || "").trim())
      .filter((m) => m && !baseMeals.includes(m));
    return [...baseMeals, ...new Set(extraMeals)];
  }, [todayRecipes]);

  const recipesForSelectedMeal = useMemo(() => {
    if (!stockOutMeal) return [];
    const seen = new Set();
    const list = [];
    for (const r of todayRecipes) {
      if (String(r.meal || "").toLowerCase() !== stockOutMeal.toLowerCase()) continue;
      const name = String(r.recipeName || "").trim();
      if (!name || seen.has(name.toLowerCase())) continue;
      seen.add(name.toLowerCase());
      list.push(name);
    }
    return list;
  }, [todayRecipes, stockOutMeal]);

  const inventoryCategories = useMemo(
    () => categories.filter((c) => c.show_in_inventory !== false),
    [categories],
  );

  const stockByItemId = useMemo(() => {
    const map = new Map();
    for (const [idKey, info] of Object.entries(serverItemStockLookup || {})) {
      map.set(idKey, { qty: Number(info?.qty || 0), unitName: info?.unitName || "" });
    }
    if (!map.size) {
      for (const r of rows) {
        const idKey = String(r.item_id || "");
        if (!idKey) continue;
        const qty = Number(r.quantity_on_hand || 0);
        const existing = map.get(idKey);
        if (!existing) {
          map.set(idKey, { qty, unitName: r.unit_name || "" });
        } else {
          existing.qty += qty;
        }
      }
    }
    return map;
  }, [serverItemStockLookup, rows]);

  const stockLocationCounts = useMemo(() => {
    const map = new Map();
    for (const [k, v] of Object.entries(serverLocationCounts || {})) {
      map.set(k, Number(v || 0));
    }
    return map;
  }, [serverLocationCounts]);

  const stockPageCount = Math.max(1, Math.ceil(stockTotal / effectiveStockPageSize));
  const stockSwipeAnim = useSwipePagination({
    page: stockPage,
    total: stockTotal,
    pageSize: effectiveStockPageSize,
    setPage: setStockPage,
    dataKey: rows,
  });
  const txnSwipeAnim = useSwipePagination({
    page: txnPage,
    total: txnTotal,
    pageSize: effectiveTxnPageSize,
    setPage: setTxnPage,
    dataKey: transactions,
  });
  const safeStockPage = Math.min(stockPage, stockPageCount);
  const visibleStockRows = rows;

  useEffect(() => {
    void refreshOfflineInventoryJobs();
    const onQueueChange = (e) => {
      void refreshOfflineInventoryJobs();
      const d = e?.detail || {};
      if (Number(d.succeeded || 0) > 0 || d.syncing === false || d.online === true) {
        void loadInventory(true);
      }
    };
    const onOnlineRefresh = () => {
      void loadInventory(true);
    };
    window.addEventListener(OFFLINE_QUEUE_EVENT, onQueueChange);
    window.addEventListener("online", onOnlineRefresh);
    return () => {
      window.removeEventListener(OFFLINE_QUEUE_EVENT, onQueueChange);
      window.removeEventListener("online", onOnlineRefresh);
    };
  }, [refreshOfflineInventoryJobs, loadInventory]);

  const offlineTxnRows = useMemo(() => {
    const result = [];
    const scopedLocId =
      /^\d+$/.test(String(txnLocationScope || ""))
        ? String(txnLocationScope)
        : txnLocationScope === "selected" && locationId
          ? String(locationId)
          : "";

    for (const job of offlineInventoryJobs) {
      let payload = null;
      try {
        payload = job.body ? JSON.parse(job.body) : null;
      } catch {
        payload = null;
      }
      if (!payload) continue;

      const locObj = locations.find((l) => String(l.id) === String(payload.locationId));
      const jobLocId = payload.locationId != null ? String(payload.locationId) : "";
      if (scopedLocId && jobLocId && jobLocId !== scopedLocId) continue;

      const buildRow = (itemId, quantity, unitId, txnType, suffix = "") => {
        if (txnTab && txnTab !== txnType) return;
        const balItem = rows.find((b) => String(b.item_id) === String(itemId));
        const formItem = modalItems.find((it) => String(it.id) === String(itemId));
        const unitObj = units.find((u) => String(u.id) === String(unitId));
        result.push({
          id: suffix ? `offline:${job.id}:${suffix}` : job.tempId || `offline:${job.id}`,
          offlineJobId: job.id,
          isOffline: true,
          offlineStatus: job.status || "pending",
          offlineError: job.lastError || null,
          txn_date: String(payload.txnDate || todayKolkata()).slice(0, 10),
          txn_type: txnType,
          item_id: itemId,
          item_name: balItem?.item_name || formItem?.name || `Item #${itemId}`,
          category_name: balItem?.category_name || "",
          location_name: locObj?.name || "",
          quantity: Number(quantity || 0),
          unit_name: unitObj?.name || balItem?.unit_name || "",
          source_type: payload.action === "recipe-stock-out-batch" ? "recipe_stock_out" : "manual",
          notes: payload.notes || "",
        });
      };

      if (payload.action === "transaction") {
        buildRow(payload.itemId, payload.quantity, payload.unitId, payload.txnType || "stock_out");
      } else if (payload.action === "recipe-stock-out-batch" && Array.isArray(payload.items)) {
        payload.items.forEach((it, idx) => {
          buildRow(it.itemId, it.quantity, it.unitId, "stock_out", String(idx));
        });
      }
    }
    return result;
  }, [offlineInventoryJobs, txnTab, txnLocationScope, locationId, locations, rows, modalItems, units]);

  const txnPageCount = Math.max(1, Math.ceil(txnTotal / effectiveTxnPageSize));
  const safeTxnPage = Math.min(txnPage, txnPageCount);
  const visibleTxns = useMemo(() => {
    const filteredServer = offlineDeletedTxnIds.size
      ? transactions.filter((t) => !offlineDeletedTxnIds.has(String(t.id)))
      : transactions;
    return safeTxnPage === 1 ? [...offlineTxnRows, ...filteredServer] : filteredServer;
  }, [transactions, offlineDeletedTxnIds, offlineTxnRows, safeTxnPage]);

  const stockSwipeRef = useRef({ x: 0, y: 0, t: 0, ignore: true });
  const txnSwipeRef = useRef({ x: 0, y: 0, t: 0, ignore: true });

  const hasOpenModal =
    txnModalOpen ||
    Boolean(reorderModal) ||
    catVisModalOpen ||
    Boolean(orderModal) ||
    recipeCatModalOpen ||
    Boolean(deleteStockOutTarget);

  const handleSectionTouchStart = (swipeRef, currentPage, pageCount, setPage) => (e) => {
    if (e.touches.length !== 1 || hasOpenModal || pageCount <= 1) {
      return;
    }
    const target = e.target;
    if (
      target &&
      typeof target.closest === "function" &&
      target.closest("input, select, textarea, .modal-backdrop")
    ) {
      return;
    }
    startLongPressSwipe({
      event: e,
      stateRef: swipeRef,
      canStepPrev: currentPage > 1,
      canStepNext: currentPage < pageCount,
      onStep: (delta) => setPage(currentPage + delta),
    });
  };

  const handleSectionTouchEnd = () => () => {};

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
          const best = bundle?.bestLocation || pickBestLocation(locs, coords)?.bestLocation;
          if (best?.id) {
            userChoseLocationRef.current = false;
            setLocationId(String(best.id));
            setStockLocationTab(String(best.id));
            setTxnLocationScope("selected");
            setAutoLocationHint(describeAutoMatchReason(best));
          }
        }
      }
    } finally {
      setDetectingGps(false);
    }
  };

  useEffect(() => {
    if ((!recipeCatModalOpen && !txnModalOpen) || recipeCategories.length > 0) return;
    api("/inventory/recipe-categories", { silent: true })
      .then((list) => {
        if (Array.isArray(list)) setRecipeCategories(list);
      })
      .catch(() => {});
  }, [recipeCatModalOpen, txnModalOpen, recipeCategories.length]);

  const resolveUnitIdForItem = (targetItemId) => {
    const idKey = String(targetItemId || "").trim();
    if (!idKey) return "";
    const matchUnit = (unitId, unitName) => {
      if (unitId && units.some((u) => String(u.id) === String(unitId))) {
        return String(unitId);
      }
      const norm = String(unitName || "")
        .trim()
        .toLowerCase();
      if (norm) {
        const found = units.find(
          (u) =>
            String(u.name || "")
              .trim()
              .toLowerCase() === norm,
        );
        if (found) return String(found.id);
      }
      return unitId ? String(unitId) : "";
    };
    const rowMatch = rows.find((r) => String(r.item_id || "") === idKey);
    if (rowMatch) {
      const resolved = matchUnit(rowMatch.unit_id, rowMatch.unit_name);
      if (resolved) return resolved;
    }
    const stockInfo = stockByItemId.get(idKey);
    if (stockInfo?.unitName) {
      const resolved = matchUnit(null, stockInfo.unitName);
      if (resolved) return resolved;
    }
    const txnMatch = transactions.find((t) => String(t.item_id || "") === idKey);
    if (txnMatch) {
      const resolved = matchUnit(txnMatch.unit_id, txnMatch.unit_name);
      if (resolved) return resolved;
    }
    return "";
  };

  const openMovementModal = (preset = {}) => {
    const resolvedLoc =
      preset.locationId !== undefined && preset.locationId !== null
        ? String(preset.locationId || "")
        : locationId || stockLocationTab || "";
    setTxnForm({
      locationId: resolvedLoc,
      categoryId: preset.categoryId ? String(preset.categoryId) : categoryId || "",
      itemId: preset.itemId ? String(preset.itemId) : "",
      unitId: preset.unitId ? String(preset.unitId) : "",
      txnType: preset.txnType === "adjustment" ? "adjustment" : "stock_out",
      quantity: preset.quantity ?? "",
      txnDate: todayKolkata(),
      notes: "",
    });
    setStockOutMeal("");
    setStockOutRecipe("");
    setTxnModalOpen(true);
  };

  const submitTransaction = async (e) => {
    e.preventDefault();
    if (txnForm.txnDate && txnForm.txnDate > todayKolkata()) {
      showToast("Future dates are not allowed for stock movements.", "error");
      return;
    }
    if (!txnForm.itemId || txnForm.quantity === "" || Number(txnForm.quantity) < 0) {
      showToast("Select an item and enter a valid quantity.", "error");
      return;
    }
    if (activeTxnType === "stock_out" && !String(txnForm.notes || "").trim()) {
      showToast("Note is required for stock out.", "error");
      return;
    }
    setSavingTxn(true);
    try {
      const res = await api("/inventory", {
        method: "POST",
        body: JSON.stringify({
          action: "transaction",
          locationId: txnForm.locationId || locationId || null,
          itemId: txnForm.itemId,
          txnType: activeTxnType,
          quantity: Number(txnForm.quantity),
          unitId: txnForm.unitId || null,
          txnDate: txnForm.txnDate || todayKolkata(),
          notes: txnForm.notes,
          foodTiming:
            isSelectedStockOutRecipeCategory && stockOutMeal && stockOutRecipe
              ? stockOutMeal
              : null,
          recipeName:
            isSelectedStockOutRecipeCategory && stockOutMeal && stockOutRecipe
              ? stockOutRecipe
              : null,
        }),
        loadingMessage: "Saving stock movement…",
      });
      triggerHaptic("success");
      setTxnModalOpen(false);
      if (!res?.offlineQueued) {
        showToast("success", "Inventory updated.");
      }
      await refreshOfflineInventoryJobs();
      await loadInventory();
    } catch (err) {
      showToast(err.message || "Failed to update inventory.", "error");
    } finally {
      setSavingTxn(false);
    }
  };

  const saveReorder = async (e) => {
    e.preventDefault();
    if (!reorderModal) return;
    setSavingReorder(true);
    try {
      await api("/inventory/reorder-level", {
        method: "PUT",
        baseRecord: reorderModal,
        baseUpdatedAt: reorderModal.updated_at || null,
        body: JSON.stringify({
          locationId: reorderModal.location_id ?? (locationId || null),
          itemId: reorderModal.item_id,
          unitId: reorderModal.unit_id,
          reorderLevel: Math.max(0, Number(reorderInput) || 0),
        }),
        loadingMessage: "Saving reorder level…",
      });
      setReorderModal(null);
      showToast("Reorder level updated.", "success");
      await loadInventory();
    } catch (err) {
      showToast(err.message || "Failed to save reorder level.", "error");
    } finally {
      setSavingReorder(false);
    }
  };

  const handleSyncPurchases = async () => {
    setSyncing(true);
    try {
      const res = await api("/inventory/sync-purchases", {
        method: "POST",
        body: JSON.stringify({ locationId, days: 30 }),
        loadingMessage: "Syncing last 30 days of purchases…",
      });
      showToast(
        res?.syncedCount > 0
          ? `Synced ${res.syncedCount} purchase${res.syncedCount === 1 ? "" : "s"} into inventory.`
          : "All recent purchases are already synced.",
        "success",
      );
      await loadInventory();
    } catch (err) {
      showToast(err.message || "Failed to sync purchases.", "error");
    } finally {
      setSyncing(false);
    }
  };

  const openOrderModal = (row) => {
    const qty = row.reorder_level > 0 ? row.reorder_level : 1;
    setOrderModal(row);
    setOrderDate(todayKolkata());
    setOrderQty(String(qty));
  };

  const submitOrderToMarketingList = async (e) => {
    e.preventDefault();
    if (!orderModal || !orderDate) return;
    const qty = Number(orderQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      showToast("Enter a valid quantity.", "error");
      return;
    }
    setSavingOrder(true);
    try {
      await api("/marketing-list", {
        method: "POST",
        body: JSON.stringify({
          categoryId: orderModal.category_id,
          itemId: orderModal.item_id,
          itemName: orderModal.item_name,
          quantity: qty,
          unitId: orderModal.unit_id || "",
          purchaseDate: orderDate,
          locationId: orderModal.location_id || locationId || "",
        }),
        loadingMessage: "Adding to Marketing List…",
      });
      const itemName = orderModal.item_name;
      setOrderModal(null);
      showToast(
        `Added ${itemName} to Marketing List for ${formatDateKolkata(orderDate)}.`,
        "success",
      );
    } catch (err) {
      showToast(err.message || "Could not add to Marketing List.", "error");
    } finally {
      setSavingOrder(false);
    }
  };

  const handleShareLowStockWhatsApp = async () => {
    let targetList = rows;
    try {
      const qs = new URLSearchParams({ statusTab: activeTab, _t: String(Date.now()) });
      if (locationId) qs.set("locationId", locationId);
      if (categoryId) qs.set("categoryId", categoryId);
      const fullRes = await api(`/inventory?${qs.toString()}`, { silent: true });
      if (Array.isArray(fullRes?.rows) && fullRes.rows.length) {
        targetList = fullRes.rows;
      }
    } catch {
      // fall back to currently loaded rows
    }
    if (!targetList.length) {
      void shareOnWhatsApp("", "No inventory items to share.");
      return;
    }
    const locName = locationId
      ? locations.find((l) => String(l.id) === String(locationId))?.name || "Selected location"
      : "All locations";
    const title =
      activeTab === "all"
        ? "Inventory All Stock"
        : activeTab === "out_of_stock"
          ? "Inventory Out of Stock"
          : activeTab === "low_stock"
            ? "Inventory Low Stock"
            : "Inventory In Stock";
    const lines = [`*${title} — ${formatDateKolkata(todayKolkata())}*`, `Location: ${locName}`, ""];
    targetList.forEach((row, idx) => {
      const onHand = formatInventoryAmount(row.quantity_on_hand, row.unit_name);
      const reorder =
        row.reorder_level > 0
          ? ` (Min: ${formatInventoryAmount(row.reorder_level, row.unit_name)})`
          : "";
      lines.push(`${idx + 1}. ${row.item_name} — ${onHand}${reorder}`);
    });
    void shareOnWhatsApp(lines.join("\n"));
  };

  const stickyFilterSummaryText = useMemo(() => {
    const locName = stockLocationTab
      ? locations.find((l) => String(l.id) === String(stockLocationTab))?.name ||
        "Selected location"
      : "All Locations";
    const catName = categoryId
      ? categories.find((c) => String(c.id) === String(categoryId))?.name || "Selected category"
      : "All categories";
    return `Location: ${locName} · Category: ${catName}`;
  }, [stockLocationTab, locations, categoryId, categories]);

  const filterCardProps = {
    categoryId, filterCardRef, filtersCollapsed, globalLocation, inventoryCategories, locations,
    setCategoryId, setFiltersCollapsed, setStockLocationTab, setStockPage, setTxnCategoryId, setTxnLocationScope,
    setTxnPage, stockLocationTab,
  };

  const balancesSectionProps = {
    activeTab, categoryId, effectiveStockPageSize, handleSectionTouchEnd, handleSectionTouchStart, loading,
    locationId, openMovementModal, openOrderModal, pinningId, rows, safeStockPage,
    setActiveTab, setPinningId, setReorderInput, setReorderModal, setRows, setStockPage,
    setStockPageSize, setStockSearch, setStockSortCol, setStockSortDir, stockLocationTab, stockPageCount,
    stockSearch, stockSortCol, stockSortDir, stockSwipeAnim, stockSwipeRef, stockTotal,
    summary, visibleStockRows,
  };

  const transactionsSectionProps = {
    deletingStockOutId, effectiveTxnPageSize, handleSectionTouchEnd, handleSectionTouchStart, isOffline, loadTransactions,
    locationId, safeTxnPage, setDeleteStockOutTarget, setTxnDateFilter, setTxnPage, setTxnPageSize,
    setTxnSearch, setTxnSortCol, setTxnSortDir, setTxnTab, stockOutSummary, triggerTxnDateSwipe,
    txnContentRef, txnCounts, txnDateFilter, txnError, txnLoading, txnLocationScope,
    txnPageCount, txnSearch, txnSortCol, txnSortDir, txnSwipeAnim, txnSwipeRef,
    txnTab, txnTotal, visibleTxns,
  };

  const modalsProps = {
    activeTxnType, catVisModalOpen, categories, categoryId, deleteStockOutTarget, globalLocation,
    inventoryCategories, isOffline, isSelectedStockOutRecipeCategory, loadInventory, locationId, locations,
    modalItems, orderDate, orderModal, orderQty, recipeCatModalOpen, recipeCategories,
    recipesForSelectedMeal, refreshOfflineInventoryJobs, reorderInput, reorderModal, resolveUnitIdForItem, saveReorder,
    savingCatId, savingOrder, savingRecipeCatId, savingReorder, savingTxn, savingVisItemId,
    setCatVisModalOpen, setCategories, setCategoryId, setDeleteStockOutTarget, setDeletingStockOutId, setOrderDate,
    setOrderModal, setOrderQty, setRecipeCatModalOpen, setRecipeCategories, setReorderInput, setReorderModal,
    setSavingCatId, setSavingRecipeCatId, setSavingVisItemId, setStockOutMeal, setStockOutRecipe, setTxnForm,
    setTxnModalOpen, setVisCat, setVisItems, setVisItemsLoading, stockByItemId, stockOutMeal,
    stockOutMealOptions, stockOutRecipe, submitOrderToMarketingList, submitTransaction, transactions, txnForm,
    txnModalOpen, units, visCat, visItems, visItemsLoading,
  };

  return (
    <div className="inventory-page">
      {showFloatingBanner ? (
        <div className="report-sticky-filter-banner" style={{ top: `${stickyHeaderOffset}px` }}>
          <Filter size={15} />
          <span>{stickyFilterSummaryText}</span>
        </div>
      ) : null}
      <div className="page-heading">
        <div>
          <h1>Inventory Management</h1>
          <p>
            Track stock on hand, auto-synced purchases, Diet Chart deductions, and low-stock reorder
            alerts.
          </p>
        </div>
        <div className="form-actions">
          <button
            type="button"
            className="secondary whatsapp-share-btn"
            style={{ whiteSpace: "nowrap", flexShrink: 0 }}
            disabled={!summary.lowStockCount && !summary.outOfStockCount && !stockTotal}
            onClick={() => void handleShareLowStockWhatsApp()}
            title="Share Low / Out of Stock list on WhatsApp"
          >
            <WhatsAppIcon size={15} />
            WhatsApp
          </button>
          <button
            type="button"
            className="secondary"
            style={{ whiteSpace: "nowrap", flexShrink: 0 }}
            disabled={isOffline}
            onClick={() => setCatVisModalOpen(true)}
            title={
              isOffline
                ? "Unavailable offline"
                : "Choose which categories or items are shown in Inventory"
            }
          >
            <SlidersHorizontal size={15} />
            Visibility
          </button>
          <button
            type="button"
            className="secondary"
            style={{ whiteSpace: "nowrap", flexShrink: 0 }}
            disabled={isOffline}
            onClick={() => setRecipeCatModalOpen(true)}
            title={
              isOffline
                ? "Unavailable offline"
                : "Mark categories required to cook recipes (auto-shows food timing & recipe note on Stock Out)"
            }
          >
            <Utensils size={15} />
            Categories for Recipes
          </button>
          <button
            type="button"
            className={auditMode ? "primary" : "secondary"}
            aria-pressed={auditMode}
            style={{ whiteSpace: "nowrap", flexShrink: 0 }}
            onClick={() => {
              triggerHaptic("light");
              setAuditMode((v) => !v);
            }}
            title="Toggle thumb-friendly Physical Audit Mode to reconcile shelf stock counts"
          >
            <ClipboardCheck size={15} />
            {auditMode ? "Audit Mode On" : "Physical Audit"}
          </button>
          <button
            type="button"
            className="primary"
            style={{ whiteSpace: "nowrap", flexShrink: 0 }}
            onClick={() => openMovementModal({ txnType: "stock_out" })}
          >
            <Plus size={16} />
            Record Stock Movement
          </button>
        </div>
      </div>

      <InventoryFilterCard {...filterCardProps} />
      {auditMode ? (
        <InventoryAuditMode
          locationId={locationId || stockLocationTab || ""}
          categoryId={categoryId}
          locations={locations}
          isOffline={isOffline}
          onExit={() => setAuditMode(false)}
          onReconciled={async () => {
            await refreshOfflineInventoryJobs();
            await loadInventory();
          }}
        />
      ) : (
        <>
          <InventoryBalancesSection {...balancesSectionProps} />
          <InventoryTransactionsSection {...transactionsSectionProps} />
        </>
      )}
      <InventoryMovementModal {...modalsProps} />
      <InventoryEditModals {...modalsProps} />
      <InventoryConfirmModals {...modalsProps} />
    </div>
  );
}
