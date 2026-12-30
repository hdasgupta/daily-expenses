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

const KG_UNIT_NAMES = new Set([
  "kg",
  "kgs",
  "kilo",
  "kilos",
  "kilogram",
  "kilograms",
  "kilogramkg",
]);
const LITRE_UNIT_NAMES = new Set([
  "l",
  "ltr",
  "ltrs",
  "liter",
  "liters",
  "litre",
  "litres",
  "litrel",
  "literl",
]);

function isKgUnit(unitName) {
  const lower = String(unitName || "")
    .trim()
    .toLowerCase();
  const norm = lower.replace(/[^a-z]/g, "");
  return (
    KG_UNIT_NAMES.has(norm) ||
    /\b(kg|kgs|kilo|kilos|kilo\s*gram|kilo\s*grams|kilogram|kilograms)\b/i.test(lower)
  );
}

function isLitreUnit(unitName) {
  const lower = String(unitName || "")
    .trim()
    .toLowerCase();
  const norm = lower.replace(/[^a-z]/g, "");
  return (
    LITRE_UNIT_NAMES.has(norm) ||
    (/\b(l|ltr|ltrs|liter|liters|litre|litres)\b/i.test(lower) && !/milli/i.test(lower))
  );
}

function formatInventoryAmount(value, unitName = "") {
  let num = Number(value || 0);
  let displayUnit = String(unitName || "").trim();

  if (num > 0 && num < 1) {
    if (isKgUnit(displayUnit)) {
      num = num * 1000;
      displayUnit = "g";
    } else if (isLitreUnit(displayUnit)) {
      num = num * 1000;
      displayUnit = "ml";
    }
  }

  const rounded = Number(num.toFixed(2));
  const formatted = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
  return displayUnit ? `${formatted} ${displayUnit}` : formatted;
}

const SOURCE_LABELS = {
  marketing_purchase: "Marketing List",
  direct_expense: "Add Expense",
  food_chart: "Diet Chart",
  manual: "Manual",
};

const TXN_LABELS = {
  stock_in: "Stock In",
  stock_out: "Stock Out",
  adjustment: "Adjustment",
};

const INVENTORY_PREFS_PREFIX = "daily-expenses:inventory-prefs:";

function readLocalInventoryPrefs(userId) {
  try {
    const raw = localStorage.getItem(`${INVENTORY_PREFS_PREFIX}${userId || "anon"}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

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

  const balSeqRef = useRef(0);
  const txnSeqRef = useRef(0);

  const initialBalLoadedRef = useRef(false);
  const loadBalances = useCallback(async () => {
    const reqId = ++balSeqRef.current;
    const isSilent = initialBalLoadedRef.current;
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        statusTab: activeTab,
        page: String(stockPage),
        pageSize: String(effectiveStockPageSize),
        sortCol: stockSortCol,
        sortDir: stockSortDir,
        _t: String(Date.now()),
      });
      if (locationId) qs.set("locationId", locationId);
      if (categoryId) qs.set("categoryId", categoryId);
      if (stockLocationTab) qs.set("stockLocationTab", stockLocationTab);
      if (stockSearch.trim()) qs.set("search", stockSearch.trim());
      const balRes = await api(`/inventory?${qs.toString()}`, { silent: isSilent });
      initialBalLoadedRef.current = true;
      if (reqId !== balSeqRef.current) return;
      if (balRes && typeof balRes === "object") {
        void setOfflineCache(`inventory:latest-balances:${activeTab}`, balRes);
        void setOfflineCache("inventory:latest-balances", balRes);
      }
      const fetchedRows = Array.isArray(balRes?.rows) ? balRes.rows : [];
      setRows(fetchedRows);
      setStockTotal(Number(balRes?.total ?? fetchedRows.length));
      setStockStatusBaseCount(Number(balRes?.statusBaseCount ?? fetchedRows.length));
      setServerLocationCounts(balRes?.locationCounts || {});
      setServerItemStockLookup(balRes?.itemStockLookup || {});
      setSummary(
        balRes?.summary || {
          totalTracked: 0,
          inStockCount: 0,
          lowStockCount: 0,
          outOfStockCount: 0,
        },
      );
    } catch (e) {
      const fallbackHit =
        (await getOfflineCache(`inventory:latest-balances:${activeTab}`)) ||
        (await getOfflineCache("inventory:latest-balances"));
      if (fallbackHit?.data && typeof fallbackHit.data === "object") {
        const balRes = fallbackHit.data;
        const fetchedRows = Array.isArray(balRes?.rows) ? balRes.rows : [];
        setRows(fetchedRows);
        setStockTotal(Number(balRes?.total ?? fetchedRows.length));
        setStockStatusBaseCount(Number(balRes?.statusBaseCount ?? fetchedRows.length));
        setServerLocationCounts(balRes?.locationCounts || {});
        setServerItemStockLookup(balRes?.itemStockLookup || {});
        setSummary(
          balRes?.summary || {
            totalTracked: 0,
            inStockCount: 0,
            lowStockCount: 0,
            outOfStockCount: 0,
          },
        );
      } else {
        showToast(e?.message || "Unable to load inventory.", "error");
      }
    } finally {
      setLoading(false);
    }
  }, [
    locationId,
    categoryId,
    activeTab,
    stockLocationTab,
    stockPage,
    effectiveStockPageSize,
    stockSearch,
    stockSortCol,
    stockSortDir,
  ]);

  const initialTxnLoadedRef = useRef(false);
  const loadTransactions = useCallback(async () => {
    const reqId = ++txnSeqRef.current;
    const isSilent = initialTxnLoadedRef.current;
    setTxnLoading(true);
    setTxnError("");
    try {
      const qs = new URLSearchParams({
        mode: "transactions",
        txnType: txnTab,
        page: String(txnPage),
        pageSize: String(effectiveTxnPageSize),
        sortCol: txnSortCol,
        sortDir: txnSortDir,
        _t: String(Date.now()),
      });
      if (txnSearch.trim()) qs.set("search", txnSearch.trim());
      const resolvedTxnLocId = /^\d+$/.test(String(txnLocationScope || ""))
        ? String(txnLocationScope)
        : txnLocationScope === "selected" && locationId
          ? String(locationId)
          : "";
      if (resolvedTxnLocId) {
        qs.set("locationId", resolvedTxnLocId);
        qs.set("includeGlobal", "false");
      }
      if (txnCategoryId) {
        qs.set("categoryId", txnCategoryId);
      }
      if (txnDateFilter) {
        qs.set("txnDate", txnDateFilter);
      }
      const res = await api(`/inventory?${qs.toString()}`, { silent: isSilent });
      initialTxnLoadedRef.current = true;
      if (reqId !== txnSeqRef.current) return;
      const txnDateKey = String(txnDateFilter || todayKolkata()).slice(0, 10);
      if (res && typeof res === "object") {
        void setOfflineCache(`inventory:latest-txns:${txnDateKey}:${txnTab}`, res);
      }
      if (Array.isArray(res)) {
        setTransactions(res);
        setTxnTotal(res.length);
      } else {
        setTransactions(Array.isArray(res?.rows) ? res.rows : []);
        setTxnTotal(Number(res?.total || 0));
        if (res?.counts) setTxnCounts(res.counts);
        setStockOutSummary(res?.stockOutSummary || { totalCost: 0, pricedCount: 0, totalCount: 0 });
      }
    } catch (e) {
      const txnDateKey = String(txnDateFilter || todayKolkata()).slice(0, 10);
      const fallbackHit = await getOfflineCache(`inventory:latest-txns:${txnDateKey}:${txnTab}`);
      if (fallbackHit?.data) {
        const res = fallbackHit.data;
        if (Array.isArray(res)) {
          setTransactions(res);
          setTxnTotal(res.length);
        } else {
          setTransactions(Array.isArray(res?.rows) ? res.rows : []);
          setTxnTotal(Number(res?.total || 0));
          if (res?.counts) setTxnCounts(res.counts);
          setStockOutSummary(res?.stockOutSummary || { totalCost: 0, pricedCount: 0, totalCount: 0 });
        }
      } else {
        const msg = e?.message || "Unable to load stock movements.";
        setTxnError(msg);
        showToast(msg, "error");
      }
    } finally {
      setTxnLoading(false);
    }
  }, [
    locationId,
    txnLocationScope,
    txnCategoryId,
    txnDateFilter,
    txnTab,
    txnPage,
    effectiveTxnPageSize,
    txnSearch,
    txnSortCol,
    txnSortDir,
  ]);

  const loadInventory = useCallback(async () => {
    await Promise.all([loadBalances(), loadTransactions()]);
  }, [loadBalances, loadTransactions]);

  useEffect(() => {
    const timer = setTimeout(
      () => {
        void loadBalances();
      },
      stockSearch.trim() ? 250 : 0,
    );
    return () => clearTimeout(timer);
  }, [loadBalances, stockSearch]);

  useEffect(() => {
    const timer = setTimeout(
      () => {
        void loadTransactions();
      },
      txnSearch.trim() ? 250 : 0,
    );
    return () => clearTimeout(timer);
  }, [loadTransactions, txnSearch]);

  useEffect(() => {
    let active = true;
    const localPrefs = readLocalInventoryPrefs(user?.id);
    if (localPrefs) {
      if (localPrefs.stockTab) setActiveTab(localPrefs.stockTab);
      if (localPrefs.stockPageSize) setStockPageSize(Number(localPrefs.stockPageSize) || 10);
      if (localPrefs.stockSortCol) setStockSortCol(localPrefs.stockSortCol);
      if (localPrefs.stockSortDir === "asc" || localPrefs.stockSortDir === "desc") {
        setStockSortDir(localPrefs.stockSortDir);
      }
      if (localPrefs.txnTab) setTxnTab(localPrefs.txnTab);
      if (localPrefs.txnPageSize) setTxnPageSize(Number(localPrefs.txnPageSize) || 10);
      if (localPrefs.txnSortCol) setTxnSortCol(localPrefs.txnSortCol);
      if (localPrefs.txnSortDir === "asc" || localPrefs.txnSortDir === "desc") {
        setTxnSortDir(localPrefs.txnSortDir);
      }
      if (localPrefs.stockLocationTab !== undefined) {
        const locVal = String(localPrefs.stockLocationTab || "");
        setStockLocationTab(locVal);
        setTxnLocationScope(locVal || "all");
      }
      if (localPrefs.stockCategoryId !== undefined) {
        const catVal = String(localPrefs.stockCategoryId || "");
        setCategoryId(catVal);
        setTxnCategoryId(catVal);
      }
    }
    api("/inventory/preferences", { silent: true })
      .then((res) => {
        if (!active || !res) return;
        if (res.stockTab) setActiveTab(res.stockTab);
        if (res.stockPageSize) setStockPageSize(Number(res.stockPageSize) || 10);
        if (res.stockSortCol) setStockSortCol(res.stockSortCol);
        if (res.stockSortDir === "asc" || res.stockSortDir === "desc") {
          setStockSortDir(res.stockSortDir);
        }
        if (res.txnTab) setTxnTab(res.txnTab);
        if (res.txnPageSize) setTxnPageSize(Number(res.txnPageSize) || 10);
        if (res.txnSortCol) setTxnSortCol(res.txnSortCol);
        if (res.txnSortDir === "asc" || res.txnSortDir === "desc") {
          setTxnSortDir(res.txnSortDir);
        }
        if (res.stockLocationTab !== undefined) {
          const locVal = String(res.stockLocationTab || "");
          setStockLocationTab(locVal);
          setTxnLocationScope(locVal || "all");
        }
        if (res.stockCategoryId !== undefined) {
          const catVal = String(res.stockCategoryId || "");
          setCategoryId(catVal);
          setTxnCategoryId(catVal);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setPrefsReady(true);
      });
    return () => {
      active = false;
    };
  }, [user?.id]);

  useEffect(() => {
    if (!prefsReady) return undefined;
    const payload = {
      stockTab: activeTab,
      stockPageSize: Number(stockPageSize) || 10,
      stockSortCol: stockSortCol || "item_name",
      stockSortDir: stockSortDir === "desc" ? "desc" : "asc",
      txnTab,
      txnPageSize: Number(txnPageSize) || 10,
      txnSortCol: txnSortCol || "txn_date",
      txnSortDir: txnSortDir === "asc" ? "asc" : "desc",
      stockLocationTab: stockLocationTab || "",
      stockCategoryId: categoryId || "",
      txnLocationScope:
        txnLocationScope === "selected" || /^\d+$/.test(String(txnLocationScope || ""))
          ? String(txnLocationScope)
          : "all",
      txnCategoryId: txnCategoryId || "",
    };
    try {
      localStorage.setItem(
        `${INVENTORY_PREFS_PREFIX}${user?.id || "anon"}`,
        JSON.stringify(payload),
      );
    } catch {
      // ignore storage errors
    }
    const timer = setTimeout(() => {
      api("/inventory/preferences", {
        method: "PUT",
        body: JSON.stringify(payload),
        silent: true,
        silentToast: true,
      }).catch(() => {});
    }, 300);
    return () => clearTimeout(timer);
  }, [
    prefsReady,
    activeTab,
    stockPageSize,
    stockSortCol,
    stockSortDir,
    txnTab,
    txnPageSize,
    txnSortCol,
    txnSortDir,
    stockLocationTab,
    categoryId,
    txnLocationScope,
    txnCategoryId,
    user?.id,
  ]);

  useEffect(() => {
    if (!txnForm.categoryId) {
      setModalItems([]);
      return;
    }
    api(`/meta/items/${txnForm.categoryId}`, { silent: true })
      .then((list) =>
        setModalItems(
          Array.isArray(list) ? list.filter((it) => it.show_in_inventory !== false) : [],
        ),
      )
      .catch(() => setModalItems([]));
  }, [txnForm.categoryId]);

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
            className="primary"
            style={{ whiteSpace: "nowrap", flexShrink: 0 }}
            onClick={() => openMovementModal({ txnType: "stock_out" })}
          >
            <Plus size={16} />
            Record Stock Movement
          </button>
        </div>
      </div>

      <div className="card" ref={filterCardRef} style={{ marginBottom: 14 }}>
        <button
          type="button"
          className="collapsible-form-toggle"
          aria-expanded={!filtersCollapsed}
          onClick={() => setFiltersCollapsed((v) => !v)}
          style={!filtersCollapsed ? { marginBottom: 10 } : undefined}
        >
          <span className="collapsible-form-toggle-left">
            <span>Filters</span>
          </span>
          {filtersCollapsed ? <ChevronRight size={17} /> : <ChevronDown size={17} />}
        </button>
        {!filtersCollapsed ? (
          <>
            <div className="inventory-subtabs" role="tablist" aria-label="Inventory location tabs">
              {locations.map((loc) => {
                const locKey = String(loc.id);
                return (
                  <button
                    key={loc.id}
                    type="button"
                    role="tab"
                    aria-selected={stockLocationTab === locKey}
                    disabled={globalLocation.isLocked}
                    className={`inventory-subtab-btn${(globalLocation.isLocked ? globalLocation.id : stockLocationTab) === locKey ? " is-active" : ""}`}
                    onClick={() => {
                      if (globalLocation.isLocked) return;
                      setStockLocationTab(locKey);
                      setTxnLocationScope(locKey);
                      setStockPage(1);
                      setTxnPage(1);
                    }}
                  >
                    <span>{loc.name}</span>
                  </button>
                );
              })}
            </div>

            <div className="inventory-stock-cat-bar" style={{ marginBottom: 0 }}>
              <label className="inventory-stock-cat-label">
                <span>Category</span>
                <select
                  value={categoryId}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCategoryId(val);
                    setTxnCategoryId(val);
                    setStockPage(1);
                    setTxnPage(1);
                  }}
                >
                  <option value="">All categories</option>
                  {inventoryCategories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </>
        ) : null}
      </div>

      <section
        className="card"
        style={{ touchAction: "pan-y" }}
        onTouchStart={handleSectionTouchStart(
          stockSwipeRef,
          safeStockPage,
          stockPageCount,
          setStockPage,
        )}
        onTouchEnd={handleSectionTouchEnd(
          stockSwipeRef,
          safeStockPage,
          stockPageCount,
          setStockPage,
        )}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: "10px",
          }}
        >
          <h2 style={{ margin: 0 }}>Stock On Hand</h2>
          <span style={{ fontSize: "0.85rem", color: "var(--muted)" }}>
            {loading ? "Loading…" : `${stockTotal} item${stockTotal === 1 ? "" : "s"}`}
          </span>
        </div>

        {summary?.staleExpiryCount > 0 ? (
          <div className="inventory-expiry-alert-banner" role="alert">
            <div className="inventory-expiry-alert-head">
              <AlertTriangle size={16} />
              <strong>
                Expiry Alert: {summary.staleExpiryCount} item
                {summary.staleExpiryCount === 1 ? "" : "s"} in stock for 7+ days without stock-out
              </strong>
            </div>
            {Array.isArray(summary.staleExpiryItems) && summary.staleExpiryItems.length ? (
              <div className="inventory-expiry-alert-chips">
                {summary.staleExpiryItems.slice(0, 8).map((item) => (
                  <span
                    key={item.id}
                    className={`inventory-expiry-chip is-${item.expiry_alert_level || "warning"}`}
                    title={
                      item.last_stock_out_date
                        ? `Last stock-out: ${item.last_stock_out_date} (${item.days_without_stock_out} days ago)`
                        : `No stock-out recorded for ${item.days_without_stock_out} days`
                    }
                  >
                    {item.item_name} · {item.days_without_stock_out}d
                  </span>
                ))}
                {summary.staleExpiryCount > 8 ? (
                  <span className="inventory-expiry-chip is-more">
                    +{summary.staleExpiryCount - 8} more
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="inventory-tabs" role="tablist" aria-label="Stock status tabs">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "all"}
            className={`inventory-tab-btn${activeTab === "all" ? " is-active" : ""}`}
            onClick={() => {
              setActiveTab("all");
              setStockPage(1);
            }}
          >
            <Package size={15} />
            <span>All Stock</span>
            <span className="inventory-tab-count">{summary.totalTracked ?? 0}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "in_stock"}
            className={`inventory-tab-btn${activeTab === "in_stock" ? " is-active" : ""}`}
            onClick={() => {
              setActiveTab("in_stock");
              if (stockSortCol === "status") setStockSortCol("item_name");
              setStockPage(1);
            }}
          >
            <Package size={15} />
            <span>In Stock</span>
            <span className="inventory-tab-count">{summary.inStockCount ?? 0}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "low_stock"}
            className={`inventory-tab-btn${activeTab === "low_stock" ? " is-active" : ""}`}
            onClick={() => {
              setActiveTab("low_stock");
              if (stockSortCol === "status") setStockSortCol("item_name");
              setStockPage(1);
            }}
          >
            <AlertTriangle size={15} />
            <span>Low Stock</span>
            <span className="inventory-tab-count">{summary.lowStockCount ?? 0}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "out_of_stock"}
            className={`inventory-tab-btn${activeTab === "out_of_stock" ? " is-active" : ""}`}
            onClick={() => {
              setActiveTab("out_of_stock");
              if (stockSortCol === "status") setStockSortCol("item_name");
              setStockPage(1);
            }}
          >
            <PackageX size={15} />
            <span>Out of Stock</span>
            <span className="inventory-tab-count">{summary.outOfStockCount ?? 0}</span>
          </button>
        </div>

        <Pagination
          resetKey={activeTab}
          page={safeStockPage}
          setPage={setStockPage}
          total={stockTotal}
          pageSize={effectiveStockPageSize}
          setPageSize={(next) => {
            setStockPageSize(next);
            setStockPage(1);
          }}
          search={stockSearch}
          setSearch={(val) => {
            setStockSearch(val);
            setStockPage(1);
          }}
          sortColumn={stockSortCol}
          sortDirection={stockSortDir}
          setSort={(col, dir) => {
            setStockSortCol(col);
            setStockSortDir(dir);
            setStockPage(1);
          }}
          sortOptions={[
            { value: "item_name", label: "Item" },
            { value: "category_name", label: "Category" },
            { value: "location_name", label: "Location" },
            { value: "quantity_on_hand", label: "On Hand" },
            { value: "reorder_level", label: "Reorder Level" },
            ...(activeTab === "all" ? [{ value: "status", label: "Stock Status" }] : []),
          ]}
        />

        <div>
          {visibleStockRows.length ? (
            <div className="inventory-table-wrap">
              <table className="inventory-table inventory-stock-table">
                <thead>
                  <tr>
                    <th className="inventory-col-pin" aria-label="Pin"></th>
                    <th className="inventory-col-item">Item</th>
                    {!stockLocationTab && !locationId ? (
                      <th className="inventory-col-location">Location</th>
                    ) : null}
                    <th>On Hand</th>
                    <th>Reorder Level</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody ref={stockSwipeAnim.rowsRef}>
                  {visibleStockRows.map((row) => (
                    <tr key={row.id} className={row.is_pinned ? "inventory-row-pinned" : undefined}>
                      <td className="inventory-col-pin">
                          <button
                            type="button"
                            className={`inventory-pin-icon-btn${row.is_pinned ? " is-pinned" : ""}`}
                            disabled={pinningId === String(row.id)}
                            title={
                              row.is_pinned
                                ? "Unpin priority item"
                                : "Pin item to top (stays on top across In Stock, Low Stock, and Out of Stock)"
                            }
                            aria-label={
                              row.is_pinned ? `Unpin ${row.item_name}` : `Pin ${row.item_name}`
                            }
                            onClick={async () => {
                              const nextPinned = !row.is_pinned;
                              setPinningId(String(row.id));
                              try {
                                const updated = await api("/inventory/pin", {
                                  method: "PUT",
                                  body: JSON.stringify({ balanceId: row.id, pinned: nextPinned }),
                                  silent: true,
                                });
                                setRows((prev) =>
                                  prev.map((r) =>
                                    String(r.id) === String(row.id)
                                      ? {
                                          ...r,
                                          is_pinned: Boolean(updated?.is_pinned ?? nextPinned),
                                          pinned_at: updated?.pinned_at || null,
                                        }
                                      : r,
                                  ),
                                );
                              } catch (err) {
                                showToast(err.message || "Failed to update pin status.", "error");
                              } finally {
                                setPinningId("");
                              }
                            }}
                          >
                            {row.is_pinned ? <PinOff size={14} /> : <Pin size={14} />}
                          </button>
                      </td>
                      <td className="inventory-col-item">
                        <div className="inventory-item-name-cell">
                          <div className="inventory-item-name-wrap">
                            <strong>{row.item_name}</strong>
                            {activeTab === "all" ? (
                              <span
                                className={`inventory-status-icon-badge is-${row.status || "in_stock"}`}
                                title={
                                  row.status === "out_of_stock"
                                    ? "Out of Stock"
                                    : row.status === "low_stock"
                                      ? "Low Stock"
                                      : "In Stock"
                                }
                                aria-label={
                                  row.status === "out_of_stock"
                                    ? "Out of Stock"
                                    : row.status === "low_stock"
                                      ? "Low Stock"
                                      : "In Stock"
                                }
                              >
                                {row.status === "out_of_stock" ? (
                                  <PackageX size={13} />
                                ) : row.status === "low_stock" ? (
                                  <AlertTriangle size={13} />
                                ) : (
                                  <Package size={13} />
                                )}
                              </span>
                            ) : null}
                            {row.category_name ? (
                              <span className="inventory-cat-badge">{row.category_name}</span>
                            ) : null}
                            {row.is_stale_expiry_alert ? (
                              <span
                                className={`inventory-expiry-badge is-${row.expiry_alert_level || "warning"}`}
                                title={
                                  row.last_stock_out_date
                                    ? `Expiry alert: ${row.days_without_stock_out} days without stock-out (last: ${row.last_stock_out_date})`
                                    : `Expiry alert: in stock ${row.days_without_stock_out} days with no stock-out recorded`
                                }
                              >
                                <AlertTriangle size={11} />
                                {row.days_without_stock_out}d no out
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </td>
                      {!stockLocationTab && !locationId ? (
                        <td className="inventory-col-location">{row.location_name || "All"}</td>
                      ) : null}
                      <td>
                        <strong>
                          {formatInventoryAmount(row.quantity_on_hand, row.unit_name)}
                        </strong>
                      </td>
                      <td>
                        {row.reorder_level > 0
                          ? formatInventoryAmount(row.reorder_level, row.unit_name)
                          : "—"}
                      </td>
                      <td>
                        <div className="inventory-row-actions">
                          <button
                            type="button"
                            className="secondary inventory-mini-btn"
                            onClick={() =>
                              openMovementModal({
                                locationId: row.location_id || "",
                                categoryId: row.category_id,
                                itemId: row.item_id,
                                unitId: row.unit_id,
                                txnType: "stock_out",
                              })
                            }
                            title="Deduct stock"
                          >
                            <ArrowDownCircle size={13} /> Out
                          </button>
                          <button
                            type="button"
                            className="secondary inventory-mini-btn"
                            onClick={() => {
                              setReorderModal(row);
                              setReorderInput(String(row.reorder_level || 0));
                            }}
                            title="Set low-stock reorder level"
                          >
                            <SlidersHorizontal size={13} /> Reorder
                          </button>
                          {(row.status === "low_stock" || row.status === "out_of_stock") && (
                            <button
                              type="button"
                              className="primary inventory-mini-btn"
                              onClick={() => openOrderModal(row)}
                              title="Choose date and add to Marketing List"
                            >
                              <ShoppingBasket size={13} /> Order
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p style={{ color: "var(--muted)", margin: "8px 0" }}>
              {rows.length === 0
                ? 'No inventory items yet. Click "Record Stock Movement" to add stock.'
                : activeTab === "all"
                  ? "No stock items match your filters."
                  : activeTab === "in_stock"
                    ? "No in-stock items match your filters."
                    : "No low-stock or out-of-stock items."}
            </p>
          )}
        </div>

        <Pagination
          resetKey={activeTab}
          page={safeStockPage}
          setPage={setStockPage}
          total={stockTotal}
          pageSize={effectiveStockPageSize}
          setPageSize={(next) => {
            setStockPageSize(next);
            setStockPage(1);
          }}
          search={stockSearch}
          setSearch={(val) => {
            setStockSearch(val);
            setStockPage(1);
          }}
          sortColumn={stockSortCol}
          sortDirection={stockSortDir}
          setSort={(col, dir) => {
            setStockSortCol(col);
            setStockSortDir(dir);
            setStockPage(1);
          }}
          sortOptions={[
            { value: "item_name", label: "Item" },
            { value: "category_name", label: "Category" },
            { value: "location_name", label: "Location" },
            { value: "quantity_on_hand", label: "On Hand" },
            { value: "reorder_level", label: "Reorder Level" },
            ...(activeTab === "all" ? [{ value: "status", label: "Stock Status" }] : []),
          ]}
        />
      </section>

      <section
        className="card"
        style={{ touchAction: "pan-y" }}
        onTouchStart={handleSectionTouchStart(txnSwipeRef, safeTxnPage, txnPageCount, setTxnPage)}
        onTouchEnd={handleSectionTouchEnd(txnSwipeRef, safeTxnPage, txnPageCount, setTxnPage)}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: "10px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <h2 style={{ margin: 0 }}>Recent Stock Movements</h2>
            <span
              style={{
                fontSize: "0.85rem",
                fontWeight: 700,
                color: "var(--primary, #1769aa)",
                background: "var(--soft, rgba(23, 105, 170, 0.08))",
                padding: "2px 8px",
                borderRadius: "999px",
                whiteSpace: "nowrap",
              }}
              title={`Estimated from ${stockOutSummary.pricedCount} of ${stockOutSummary.totalCount} stock-out item(s) using latest Marketing List prices`}
            >
              Stock Out: ₹{Number(stockOutSummary.totalCost || 0).toFixed(2)}
            </span>
          </div>
          <span style={{ fontSize: "0.85rem", color: "var(--muted)" }}>
            {txnLoading ? "Loading…" : `${txnTotal} movement${txnTotal === 1 ? "" : "s"}`}
          </span>
        </div>

        <div
          className="inventory-stock-cat-bar"
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: "8px",
            marginBottom: "10px",
          }}
        >
          <div
            style={{ display: "inline-flex", alignItems: "center", gap: "6px", flexWrap: "nowrap" }}
          >
            <button
              type="button"
              className="icon-button"
              aria-label="Previous date"
              title="Previous date"
              disabled={isOffline}
              onClick={() => {
                triggerTxnDateSwipe("prev", () => {
                  const base = txnDateFilter || todayKolkata();
                  setTxnDateFilter(shiftIsoDate(base, -1));
                  setTxnPage(1);
                });
              }}
            >
              <ChevronLeft size={16} />
            </button>
            <label className="inventory-stock-cat-label" style={{ flex: "0 1 auto" }}>
              <span>Date</span>
              <input
                type="date"
                value={txnDateFilter}
                max={todayKolkata()}
                disabled={isOffline}
                onChange={(e) => {
                  if (isOffline) return;
                  const val = e.target.value;
                  const maxDate = todayKolkata();
                  setTxnDateFilter(val && val > maxDate ? maxDate : val);
                  setTxnPage(1);
                }}
              />
            </label>
            <button
              type="button"
              className="icon-button"
              aria-label="Next date"
              title="Next date"
              disabled={isOffline || !txnDateFilter || txnDateFilter >= todayKolkata()}
              onClick={() => {
                triggerTxnDateSwipe("next", () => {
                  const next = shiftIsoDate(txnDateFilter, 1);
                  const today = todayKolkata();
                  setTxnDateFilter(next > today ? today : next);
                  setTxnPage(1);
                });
              }}
            >
              <ChevronRight size={16} />
            </button>
          </div>
          {txnDateFilter && !isOffline ? (
            <button
              type="button"
              className="secondary"
              style={{ padding: "6px 10px", fontSize: "12px" }}
              onClick={() => {
                setTxnDateFilter("");
                setTxnPage(1);
              }}
            >
              All dates
            </button>
          ) : null}
          {txnDateFilter !== todayKolkata() ? (
            <button
              type="button"
              className="secondary"
              style={{ padding: "6px 10px", fontSize: "12px" }}
              onClick={() => {
                setTxnDateFilter(todayKolkata());
                setTxnPage(1);
              }}
            >
              Today
            </button>
          ) : null}
        </div>

        <div className="inventory-tabs" role="tablist" aria-label="Stock movement type tabs">
          <button
            type="button"
            role="tab"
            aria-selected={txnTab === "stock_in"}
            className={`inventory-tab-btn${txnTab === "stock_in" ? " is-active" : ""}`}
            onClick={() => {
              setTxnTab("stock_in");
              setTxnPage(1);
            }}
          >
            <ArrowUpCircle size={15} />
            <span>Stock In</span>
            <span className="inventory-tab-count">{txnCounts.stock_in}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={txnTab === "stock_out"}
            className={`inventory-tab-btn${txnTab === "stock_out" ? " is-active" : ""}`}
            onClick={() => {
              setTxnTab("stock_out");
              setTxnPage(1);
            }}
          >
            <ArrowDownCircle size={15} />
            <span>Stock Out</span>
            <span className="inventory-tab-count">{txnCounts.stock_out}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={txnTab === "adjustment"}
            className={`inventory-tab-btn${txnTab === "adjustment" ? " is-active" : ""}`}
            onClick={() => {
              setTxnTab("adjustment");
              setTxnPage(1);
            }}
          >
            <SlidersHorizontal size={15} />
            <span>Adjustments</span>
            <span className="inventory-tab-count">{txnCounts.adjustment}</span>
          </button>
        </div>

        {txnError ? (
          <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "10px" }}>
            <span style={{ color: "var(--danger, #dc2626)", fontSize: "0.9rem" }}>{txnError}</span>
            <button type="button" className="secondary" onClick={() => void loadTransactions()}>
              Retry
            </button>
          </div>
        ) : null}
        <Pagination
          resetKey={txnTab}
          page={safeTxnPage}
          setPage={setTxnPage}
          total={txnTotal}
          pageSize={effectiveTxnPageSize}
          setPageSize={(next) => {
            setTxnPageSize(next);
            setTxnPage(1);
          }}
          search={txnSearch}
          setSearch={(val) => {
            setTxnSearch(val);
            setTxnPage(1);
          }}
          sortColumn={txnSortCol}
          sortDirection={txnSortDir}
          setSort={(col, dir) => {
            setTxnSortCol(col);
            setTxnSortDir(dir);
            setTxnPage(1);
          }}
          sortOptions={[
            { value: "txn_date", label: "Date" },
            { value: "item_name", label: "Item" },
            { value: "txn_type", label: "Type" },
            { value: "quantity", label: "Quantity" },
            { value: "source_type", label: "Source" },
          ]}
        />

        <div ref={txnContentRef}>
          {visibleTxns.length ? (
            <div className="inventory-table-wrap">
              <table className="inventory-table inventory-txn-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th className="inventory-col-item">Item</th>
                    {!/^\d+$/.test(String(txnLocationScope || "")) &&
                    !(txnLocationScope === "selected" && locationId) ? (
                      <th className="inventory-col-location">Location</th>
                    ) : null}
                    <th>Quantity</th>
                    <th>Source</th>
                    <th>Notes</th>
                    {txnTab === "stock_out" ? <th>Action</th> : null}
                  </tr>
                </thead>
                <tbody ref={txnSwipeAnim.rowsRef}>
                  {visibleTxns.map((txn) => {
                    const txnDateIso = String(txn.txn_date || "").slice(0, 10);
                    const todayIso = todayKolkata();
                    const minDeletableDate = shiftIsoDate(todayIso, -6);
                    const canDeleteRecentStockOut =
                      txn.txn_type === "stock_out" &&
                      Boolean(txnDateIso) &&
                      txnDateIso >= minDeletableDate &&
                      txnDateIso <= todayIso;
                    return (
                      <tr key={txn.id}>
                        <td>{formatDateKolkata(txn.txn_date)}</td>
                        <td className="inventory-col-item">
                          <div className="inventory-item-cell">
                            <strong>
                              {txn.item_name}
                              {txn.isOffline ? (
                                <span
                                  className={`offline-data-badge status-${txn.offlineStatus || "pending"}`}
                                  style={{ marginLeft: "6px" }}
                                  title={
                                    txn.offlineStatus === "failed"
                                      ? `Sync failed: ${txn.offlineError || "Unknown error"}`
                                      : "Added offline — will sync automatically when back online"
                                  }
                                >
                                  {txn.offlineStatus === "failed" ? "Offline · Failed" : "Offline"}
                                </span>
                              ) : null}
                            </strong>
                            {txn.category_name ? (
                              <div>
                                <span className="inventory-cat-badge">{txn.category_name}</span>
                              </div>
                            ) : null}
                          </div>
                        </td>
                        {!/^\d+$/.test(String(txnLocationScope || "")) &&
                        !(txnLocationScope === "selected" && locationId) ? (
                          <td className="inventory-col-location">{txn.location_name || "All"}</td>
                        ) : null}
                        <td>
                          <strong>
                            {txn.txn_type === "stock_in"
                              ? "+"
                              : txn.txn_type === "stock_out"
                                ? "-"
                                : ""}
                            {formatInventoryAmount(txn.quantity, txn.unit_name)}
                          </strong>
                        </td>
                        <td>{SOURCE_LABELS[txn.source_type] || txn.source_type}</td>
                        <td style={{ color: "var(--muted)" }}>{txn.notes || "—"}</td>
                        {txnTab === "stock_out" ? (
                          <td>
                            {canDeleteRecentStockOut ? (
                              <button
                                type="button"
                                className="icon-button danger-soft"
                                disabled={deletingStockOutId === String(txn.id)}
                                title="Delete stock out & restore inventory"
                                onClick={() => setDeleteStockOutTarget(txn)}
                              >
                                <Trash2 size={15} />
                              </button>
                            ) : (
                              <span style={{ color: "var(--muted)", fontSize: "0.8rem" }}>—</span>
                            )}
                          </td>
                        ) : null}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p style={{ color: "var(--muted)", margin: 0 }}>
              {txnLoading ? "Loading stock movements…" : "No stock movements recorded yet."}
            </p>
          )}
        </div>

        <Pagination
          resetKey={txnTab}
          page={safeTxnPage}
          setPage={setTxnPage}
          total={txnTotal}
          pageSize={effectiveTxnPageSize}
          setPageSize={(next) => {
            setTxnPageSize(next);
            setTxnPage(1);
          }}
          search={txnSearch}
          setSearch={(val) => {
            setTxnSearch(val);
            setTxnPage(1);
          }}
          sortColumn={txnSortCol}
          sortDirection={txnSortDir}
          setSort={(col, dir) => {
            setTxnSortCol(col);
            setTxnSortDir(dir);
            setTxnPage(1);
          }}
          sortOptions={[
            { value: "txn_date", label: "Date" },
            { value: "item_name", label: "Item" },
            { value: "txn_type", label: "Type" },
            { value: "quantity", label: "Quantity" },
            { value: "source_type", label: "Source" },
          ]}
        />
      </section>

      <Modal
        open={txnModalOpen}
        title="Record Stock Movement"
        onClose={() => setTxnModalOpen(false)}
        footer={
          <>
            <button type="button" className="secondary" onClick={() => setTxnModalOpen(false)}>
              Cancel
            </button>
            {(() => {
              const missing = [];
              if (!String(txnForm.categoryId || "").trim()) missing.push("Category");
              if (!String(txnForm.itemId || "").trim()) missing.push("Item");
              const rawQty = String(txnForm.quantity ?? "").trim();
              const numQty = Number(rawQty);
              const qtyOk =
                rawQty !== "" &&
                Number.isFinite(numQty) &&
                (activeTxnType === "adjustment" ? numQty >= 0 : numQty > 0);
              if (!qtyOk) missing.push("Quantity");
              if (!String(txnForm.unitId || "").trim()) missing.push("Unit");
              const canSubmit = missing.length === 0;
              return (
                <button
                  type="submit"
                  form="inventory-txn-form"
                  className="primary"
                  disabled={savingTxn || !canSubmit}
                  title={!canSubmit ? `Required: ${missing.join(", ")}` : undefined}
                >
                  {savingTxn ? "Saving…" : "Save"}
                </button>
              );
            })()}
          </>
        }
      >
        <form id="inventory-txn-form" className="form-grid" onSubmit={submitTransaction}>
          <label>
            Date
            <input
              type="date"
              max={todayKolkata()}
              value={txnForm.txnDate}
              disabled={isOffline}
              onChange={(e) => {
                if (isOffline) return;
                const val = e.target.value;
                const maxDate = todayKolkata();
                setTxnForm((c) => ({ ...c, txnDate: val && val > maxDate ? maxDate : val }));
              }}
            />
          </label>
          <label>
            Location
            <select
              value={globalLocation.isLocked ? globalLocation.id : txnForm.locationId}
              disabled={globalLocation.isLocked}
              onChange={(e) => {
                if (globalLocation.isLocked) return;
                setTxnForm((c) => ({ ...c, locationId: e.target.value }));
              }}
            >
              {locations.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Movement Type
            <select
              value={activeTxnType}
              onChange={(e) => setTxnForm((c) => ({ ...c, txnType: e.target.value }))}
            >
              <option value="stock_out">Stock Out (- Use)</option>
              <option value="adjustment">Adjustment (Set Exact Stock)</option>
            </select>
          </label>
          <label>
            <span>
              Category <RequiredStar />
            </span>
            <select
              required
              value={txnForm.categoryId}
              onChange={(e) =>
                setTxnForm((c) => ({ ...c, categoryId: e.target.value, itemId: "" }))
              }
            >
              <option value="">Select category</option>
              {inventoryCategories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>
              Item <RequiredStar />
            </span>
            <select
              required
              value={txnForm.itemId}
              onChange={(e) => {
                const nextItemId = e.target.value;
                const autoUnitId = nextItemId ? resolveUnitIdForItem(nextItemId) : "";
                setTxnForm((c) => ({
                  ...c,
                  itemId: nextItemId,
                  unitId: nextItemId ? autoUnitId || c.unitId : "",
                }));
              }}
            >
              <option value="">Select item</option>
              {modalItems.map((it) => {
                const stock = stockByItemId.get(String(it.id));
                const hasStock = stock && Number(stock.qty) > 0;
                return (
                  <option key={it.id} value={it.id}>
                    {hasStock
                      ? `${it.name} (${formatInventoryAmount(stock.qty, stock.unitName)})`
                      : it.name}
                  </option>
                );
              })}
            </select>
          </label>
          <label>
            <span>
              Quantity <RequiredStar />
            </span>
            <input
              type="number"
              step="0.001"
              min={activeTxnType === "adjustment" ? "0" : "0.001"}
              required
              value={txnForm.quantity}
              onChange={(e) => setTxnForm((c) => ({ ...c, quantity: e.target.value }))}
            />
          </label>
          <label>
            <span>
              Unit <RequiredStar />
            </span>
            <select
              required
              value={txnForm.unitId}
              onChange={(e) => setTxnForm((c) => ({ ...c, unitId: e.target.value }))}
            >
              <option value="">Select unit</option>
              {units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
          </label>
          {isSelectedStockOutRecipeCategory ? (
            <>
              <label>
                Food Timing (Optional)
                <select
                  value={stockOutMeal}
                  onChange={(e) => {
                    const nextMeal = e.target.value;
                    setStockOutMeal(nextMeal);
                    setStockOutRecipe("");
                  }}
                >
                  <option value="">Select food timing</option>
                  {stockOutMealOptions.map((mealOpt) => (
                    <option key={mealOpt} value={mealOpt}>
                      {mealOpt}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Today&apos;s Recipe (Optional)
                <select
                  value={stockOutRecipe}
                  disabled={!stockOutMeal}
                  onChange={(e) => {
                    const nextRecipe = e.target.value;
                    setStockOutRecipe(nextRecipe);
                    if (stockOutMeal && nextRecipe) {
                      setTxnForm((c) => ({
                        ...c,
                        notes: `to prepare ${nextRecipe.toLowerCase()} for ${stockOutMeal.toLowerCase()}`,
                      }));
                    }
                  }}
                >
                  <option value="">
                    {!stockOutMeal
                      ? "Select food timing first"
                      : recipesForSelectedMeal.length
                        ? "Select recipe"
                        : "No recipe planned for this timing"}
                  </option>
                  {recipesForSelectedMeal.map((rName) => (
                    <option key={rName} value={rName}>
                      {rName}
                    </option>
                  ))}
                </select>
              </label>
            </>
          ) : null}
          <label style={{ gridColumn: "1 / -1" }}>
            <span>
              Notes
              <RequiredStar show={activeTxnType === "stock_out"} />
            </span>
            <input
              type="text"
              required={activeTxnType === "stock_out"}
              value={txnForm.notes}
              onChange={(e) => setTxnForm((c) => ({ ...c, notes: e.target.value }))}
              placeholder={
                activeTxnType === "stock_out"
                  ? "Enter reason or kitchen note (required)"
                  : "Optional reason or kitchen note"
              }
            />
          </label>
        </form>
      </Modal>

      <Modal
        open={Boolean(reorderModal)}
        title={`Reorder Level — ${reorderModal?.item_name || ""}`}
        onClose={() => setReorderModal(null)}
        footer={
          <>
            <button type="button" className="secondary" onClick={() => setReorderModal(null)}>
              Cancel
            </button>
            <button
              type="submit"
              form="inventory-reorder-form"
              className="primary"
              disabled={savingReorder}
            >
              {savingReorder ? "Saving…" : "Save"}
            </button>
          </>
        }
      >
        <form id="inventory-reorder-form" onSubmit={saveReorder}>
          <label>
            <span>
              Minimum quantity before Low Stock alert ({reorderModal?.unit_name || "units"})
              <RequiredStar />
            </span>
            <input
              type="number"
              step="0.001"
              min="0"
              required
              value={reorderInput}
              onChange={(e) => setReorderInput(e.target.value)}
            />
          </label>
        </form>
      </Modal>

      <Modal
        open={catVisModalOpen}
        title={
          visCat ? `Item Visibility — ${visCat.name}` : "Inventory Visibility (Categories & Items)"
        }
        onClose={() => {
          setVisCat(null);
          setCatVisModalOpen(false);
        }}
        footer={
          <div
            style={{ display: "flex", gap: "8px", width: "100%", justifyContent: "space-between" }}
          >
            {visCat ? (
              <button type="button" className="secondary" onClick={() => setVisCat(null)}>
                ← All Categories
              </button>
            ) : (
              <span />
            )}
            <button
              type="button"
              className="primary"
              onClick={() => {
                setVisCat(null);
                setCatVisModalOpen(false);
              }}
            >
              Done
            </button>
          </div>
        }
      >
        {!visCat ? (
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "10px",
              maxHeight: "55vh",
              overflowY: "auto",
            }}
          >
            <p style={{ margin: 0, fontSize: "0.85rem", color: "var(--muted)" }}>
              Toggle an entire category, or click <strong>Items</strong> to hide specific items
              inside a category.
            </p>
            {categories.map((cat) => {
              const visible = cat.show_in_inventory !== false;
              const totalCount = Number(cat.total_item_count || 0);
              const visibleCount = Number(cat.visible_item_count ?? totalCount);
              const isPartial = visible && totalCount > 0 && visibleCount < totalCount;
              const busy = savingCatId === String(cat.id);
              return (
                <div
                  key={cat.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "10px",
                    padding: "8px 10px",
                    border: "1px solid var(--line)",
                    borderRadius: "8px",
                  }}
                >
                  <span style={{ flex: 1, fontWeight: 600 }}>{cat.name}</span>
                  <button
                    type="button"
                    className="secondary inventory-mini-btn"
                    onClick={async () => {
                      setVisCat(cat);
                      setVisItemsLoading(true);
                      try {
                        const list = await api(`/inventory/item-visibility?categoryId=${cat.id}`, {
                          silent: true,
                        });
                        const arr = Array.isArray(list) ? list : [];
                        setVisItems(arr);
                        setCategories((prev) =>
                          prev.map((c) =>
                            String(c.id) === String(cat.id)
                              ? {
                                  ...c,
                                  total_item_count: arr.length,
                                  visible_item_count: arr.filter(
                                    (x) => x.show_in_inventory !== false,
                                  ).length,
                                }
                              : c,
                          ),
                        );
                      } finally {
                        setVisItemsLoading(false);
                      }
                    }}
                  >
                    Items
                  </button>
                  <label
                    className={`sliding-toggle${isPartial ? " is-partial" : ""}`}
                    title={
                      isPartial
                        ? `Partially visible (${visibleCount}/${totalCount} items shown)`
                        : "Show/hide whole category in Inventory"
                    }
                  >
                    <input
                      type="checkbox"
                      checked={visible}
                      disabled={busy}
                      onChange={async (e) => {
                        const nextVal = e.target.checked;
                        setSavingCatId(String(cat.id));
                        try {
                          await api("/inventory/category-visibility", {
                            method: "PUT",
                            body: JSON.stringify({ categoryId: cat.id, showInInventory: nextVal }),
                            silent: true,
                          });
                          setCategories((prev) =>
                            prev.map((c) =>
                              String(c.id) === String(cat.id)
                                ? { ...c, show_in_inventory: nextVal }
                                : c,
                            ),
                          );
                          if (!nextVal && String(categoryId) === String(cat.id)) {
                            setCategoryId("");
                          }
                          await loadInventory();
                        } catch (err) {
                          showToast(
                            err.message || "Failed to update category visibility.",
                            "error",
                          );
                        } finally {
                          setSavingCatId("");
                        }
                      }}
                    />
                    <span className="sliding-toggle-track" aria-hidden="true" />
                  </label>
                </div>
              );
            })}
          </div>
        ) : (
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "10px",
              maxHeight: "55vh",
              overflowY: "auto",
            }}
          >
            <p style={{ margin: 0, fontSize: "0.85rem", color: "var(--muted)" }}>
              Toggle individual items in <strong>{visCat.name}</strong> to show or hide them in
              Inventory.
            </p>
            {visItemsLoading ? (
              <p style={{ color: "var(--muted)", margin: 0 }}>Loading items…</p>
            ) : visItems.length ? (
              visItems.map((it) => {
                const visible = it.show_in_inventory !== false;
                const busy = savingVisItemId === String(it.id);
                return (
                  <label
                    key={it.id}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      padding: "8px 10px",
                      border: "1px solid var(--line)",
                      borderRadius: "8px",
                      cursor: "pointer",
                    }}
                  >
                    <span>{it.name}</span>
                    <span className="sliding-toggle">
                      <input
                        type="checkbox"
                        checked={visible}
                        disabled={busy}
                        onChange={async (e) => {
                          const nextVal = e.target.checked;
                          setSavingVisItemId(String(it.id));
                          try {
                            await api("/inventory/item-visibility", {
                              method: "PUT",
                              body: JSON.stringify({ itemId: it.id, showInInventory: nextVal }),
                              silent: true,
                            });
                            setVisItems((prev) => {
                              const nextList = prev.map((x) =>
                                String(x.id) === String(it.id)
                                  ? { ...x, show_in_inventory: nextVal }
                                  : x,
                              );
                              setCategories((catsPrev) =>
                                catsPrev.map((c) =>
                                  String(c.id) === String(visCat.id)
                                    ? {
                                        ...c,
                                        total_item_count: nextList.length,
                                        visible_item_count: nextList.filter(
                                          (x) => x.show_in_inventory !== false,
                                        ).length,
                                      }
                                    : c,
                                ),
                              );
                              return nextList;
                            });
                            await loadInventory();
                          } catch (err) {
                            showToast(err.message || "Failed to update item visibility.", "error");
                          } finally {
                            setSavingVisItemId("");
                          }
                        }}
                      />
                      <span className="sliding-toggle-track" aria-hidden="true" />
                    </span>
                  </label>
                );
              })
            ) : (
              <p style={{ color: "var(--muted)", margin: 0 }}>No items in this category.</p>
            )}
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(orderModal)}
        title={`Order Item — ${orderModal?.item_name || ""}`}
        onClose={() => setOrderModal(null)}
        footer={
          <>
            <button type="button" className="secondary" onClick={() => setOrderModal(null)}>
              Cancel
            </button>
            <button
              type="submit"
              form="inventory-order-form"
              className="primary"
              disabled={savingOrder}
            >
              {savingOrder ? "Adding…" : "Add to Marketing List"}
            </button>
          </>
        }
      >
        <form id="inventory-order-form" className="form-grid" onSubmit={submitOrderToMarketingList}>
          <label>
            <span>
              Purchase Date <RequiredStar />
            </span>
            <input
              type="date"
              required
              value={orderDate}
              onChange={(e) => setOrderDate(e.target.value)}
            />
            {orderDate ? (
              <span className="date-long-preview">{formatLongDateWithWeekday(orderDate)}</span>
            ) : null}
          </label>
          <label>
            <span>
              Quantity ({orderModal?.unit_name || "units"}) <RequiredStar />
            </span>
            <input
              type="number"
              step="0.001"
              min="0.001"
              required
              value={orderQty}
              onChange={(e) => setOrderQty(e.target.value)}
            />
          </label>
        </form>
      </Modal>
      <Modal
        open={recipeCatModalOpen}
        title="Categories for Recipes"
        onClose={() => setRecipeCatModalOpen(false)}
        footer={
          <button type="button" className="primary" onClick={() => setRecipeCatModalOpen(false)}>
            Done
          </button>
        }
      >
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "10px",
            maxHeight: "58vh",
            overflowY: "auto",
          }}
        >
          <p style={{ margin: 0, fontSize: "0.85rem", color: "var(--muted)" }}>
            Mark categories required to cook food. Registering a Stock Out for these categories
            shows Food Timing and Today&apos;s Recipe to auto-fill the note.
          </p>
          {recipeCategories.map((cat) => {
            const checked = Boolean(cat.is_recipe_category);
            const busy = savingRecipeCatId === String(cat.id);
            return (
              <div
                key={cat.id}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "10px",
                  padding: "8px 10px",
                  border: "1px solid var(--line)",
                  borderRadius: "8px",
                }}
              >
                <span style={{ fontWeight: 600 }}>{cat.name}</span>
                <label
                  className="sliding-toggle"
                  title="Mark category as required for cooking recipes"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={busy}
                    onChange={async (e) => {
                      const nextVal = e.target.checked;
                      setSavingRecipeCatId(String(cat.id));
                      try {
                        await api("/inventory/recipe-categories", {
                          method: "PUT",
                          body: JSON.stringify({
                            categoryId: cat.id,
                            isRecipeCategory: nextVal,
                          }),
                          loadingMessage: "Updating recipe category…",
                        });
                        setRecipeCategories((prev) =>
                          prev.map((c) =>
                            String(c.id) === String(cat.id)
                              ? { ...c, is_recipe_category: nextVal }
                              : c,
                          ),
                        );
                      } catch (err) {
                        showToast(err.message || "Failed to update recipe category.", "error");
                      } finally {
                        setSavingRecipeCatId("");
                      }
                    }}
                  />
                  <span className="sliding-toggle-track" aria-hidden="true" />
                </label>
              </div>
            );
          })}
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteStockOutTarget)}
        title="Delete Today's Stock Out"
        message={
          deleteStockOutTarget
            ? `Delete Stock Out of ${formatInventoryAmount(deleteStockOutTarget.quantity, deleteStockOutTarget.unit_name)} for ${deleteStockOutTarget.item_name}? Inventory stock will automatically be restored.`
            : ""
        }
        confirmText="Delete & Restore"
        onCancel={() => setDeleteStockOutTarget(null)}
        onConfirm={async () => {
          const target = deleteStockOutTarget;
          if (!target) return;
          setDeleteStockOutTarget(null);
          setDeletingStockOutId(String(target.id));
          try {
            if (target.isOffline && target.offlineJobId) {
              await removeOfflineJobWithDependents(target.offlineJobId);
              await refreshOfflineInventoryJobs();
              showToast("success", "Offline stock out removed from queue.");
            } else {
              const deletedTxnId = target.id;
              const res = await api(`/inventory/transactions/${deletedTxnId}`, {
                method: "DELETE",
                loadingMessage: "Deleting stock out & restoring inventory…",
                silentToast: true,
              });
              triggerHaptic("warning");
              await refreshOfflineInventoryJobs();
              if (!res?.offlineQueued) {
                await loadInventory();
                showToast("success", "Stock Out deleted and inventory restored.", {
                  durationMs: 5000,
                  action: {
                    label: "Undo",
                    onClick: async () => {
                      await api(`/inventory/transactions/${deletedTxnId}/restore`, {
                        method: "POST",
                        silentToast: true,
                      });
                      await loadInventory();
                      showToast("success", "Stock Out restored.");
                    },
                  },
                });
              }
            }
          } catch (err) {
            showToast("error", err.message || "Failed to delete stock out.");
          } finally {
            setDeletingStockOutId("");
          }
        }}
      />
    </div>
  );
}
