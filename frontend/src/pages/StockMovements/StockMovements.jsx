/**
 * @file frontend/src/pages/StockMovements/StockMovements.jsx
 * @description Dedicated Recent Stock Movements page moved under Manipulation.
 *              Reuses InventoryTransactionsSection with location/category filters,
 *              offline cache fallback, and Delete & Restore (with Undo toast).
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Activity, Filter, MapPin, RefreshCw, Tags } from "lucide-react";
import ConfirmDialog from "../../components/ConfirmDialog/ConfirmDialog";
import { useGlobalLocationFilter } from "../../hooks/useGlobalLocationFilter";
import { useOfflineStatus } from "../../hooks/useOfflineStatus";
import { ALL_ITEMS_PAGE_SIZE, usePaginationEnabled } from "../../hooks/usePaginationPreference";
import { useSwipePagination } from "../../hooks/useSwipePagination";
import { useSwipeTransition } from "../../hooks/useSwipeTransition";
import { api } from "../../lib/api";
import { triggerHaptic } from "../../lib/haptics";
import { fetchLocationsWithGps, formatLocationOptionLabel, recordLocationSelection } from "../../lib/locationTracker";
import { getOfflineCache, setOfflineCache } from "../../lib/offlineCache";
import { listOfflineJobs, removeOfflineJobWithDependents } from "../../lib/offlineJobQueue";
import { todayKolkata } from "../../utils/dates";
import { InventoryTransactionsSection } from "../Inventory/InventoryTransactionsSection";
import { formatInventoryAmount } from "../Inventory/inventoryHelpers";
import "../Inventory/inventory.css";

const VALID_TXN_TABS = new Set(["stock_in", "stock_out", "adjustment"]);
const TXN_TAB_STORAGE_PREFIX = "daily-expenses:stock-movements-tab:";

function readStoredTxnTab(userId) {
  try {
    const val = window.localStorage.getItem(`${TXN_TAB_STORAGE_PREFIX}${userId || "anon"}`);
    if (val && VALID_TXN_TABS.has(val)) return val;
  } catch {
    // ignore storage errors
  }
  return "stock_in";
}

function showToast(type, message, opts = undefined) {
  window.dispatchEvent(new CustomEvent("app:toast", { detail: { type, message, ...opts } }));
}

export default function StockMovements({ user } = {}) {
  const globalLocation = useGlobalLocationFilter();
  const isOffline = useOfflineStatus();
  const paginationEnabled = usePaginationEnabled();

  const [locations, setLocations] = useState([]);
  const [categories, setCategories] = useState([]);
  const [locationId, setLocationId] = useState(() => (globalLocation.isLocked ? globalLocation.id : ""));
  const [txnLocationScope, setTxnLocationScope] = useState(() =>
    globalLocation.isLocked ? globalLocation.id : "all",
  );
  const [txnCategoryId, setTxnCategoryId] = useState("");
  const [txnTab, setTxnTab] = useState(() => readStoredTxnTab(user?.id));

  useEffect(() => {
    setTxnTab(readStoredTxnTab(user?.id));
  }, [user?.id]);

  useEffect(() => {
    if (!VALID_TXN_TABS.has(txnTab)) return;
    try {
      window.localStorage.setItem(`${TXN_TAB_STORAGE_PREFIX}${user?.id || "anon"}`, txnTab);
    } catch {
      // ignore storage errors
    }
  }, [txnTab, user?.id]);
  const [txnDateFilter, setTxnDateFilter] = useState(() => todayKolkata());
  const [txnPage, setTxnPage] = useState(1);
  const [txnPageSize, setTxnPageSize] = useState(10);
  const effectiveTxnPageSize = paginationEnabled ? txnPageSize : ALL_ITEMS_PAGE_SIZE;
  const [txnSearch, setTxnSearch] = useState("");
  const [txnSortCol, setTxnSortCol] = useState("txn_date");
  const [txnSortDir, setTxnSortDir] = useState("desc");

  const [transactions, setTransactions] = useState([]);
  const [txnTotal, setTxnTotal] = useState(0);
  const [txnCounts, setTxnCounts] = useState({ stock_in: 0, stock_out: 0, adjustment: 0 });
  const [stockOutSummary, setStockOutSummary] = useState({ totalCost: 0, pricedCount: 0, totalCount: 0 });
  const [txnLoading, setTxnLoading] = useState(false);
  const [txnError, setTxnError] = useState("");

  const [deleteStockOutTarget, setDeleteStockOutTarget] = useState(null);
  const [deletingStockOutId, setDeletingStockOutId] = useState("");
  const [offlineJobs, setOfflineJobs] = useState([]);
  const [offlineDeletedTxnIds, setOfflineDeletedTxnIds] = useState(() => new Set());

  const txnContentRef = useRef(null);
  const txnSwipeRef = useRef({ x: 0, y: 0, t: 0, ignore: true });
  const txnSeqRef = useRef(0);
  const initialTxnLoadedRef = useRef(false);
  const triggerTxnDateSwipe = useSwipeTransition(txnDateFilter, txnContentRef);

  const refreshOfflineInventoryJobs = useCallback(async () => {
    try {
      const jobs = await listOfflineJobs();
      const invJobs = (jobs || []).filter((j) =>
        String(j?.path || "").split("?")[0].toLowerCase().startsWith("/inventory"),
      );
      const deletedIds = new Set();
      for (const job of invJobs) {
        if (job.method !== "DELETE") continue;
        const m = String(job?.path || "").split("?")[0].match(/^\/inventory\/transactions\/([^/]+)$/);
        if (m) deletedIds.add(String(m[1]));
      }
      setOfflineJobs(invJobs);
      setOfflineDeletedTxnIds(deletedIds);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void refreshOfflineInventoryJobs();
    const handler = () => void refreshOfflineInventoryJobs();
    window.addEventListener("app:offline-queue-changed", handler);
    return () => window.removeEventListener("app:offline-queue-changed", handler);
  }, [refreshOfflineInventoryJobs]);

  useEffect(() => {
    if (!globalLocation.isLocked) return;
    setLocationId(globalLocation.id);
    setTxnLocationScope(globalLocation.id);
    setTxnPage(1);
  }, [globalLocation.isLocked, globalLocation.id]);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetchLocationsWithGps({ silent: true, fastInitial: true }).catch(() => ({ locations: [] })),
      api("/meta/categories", { silent: true }).catch(() => []),
    ]).then(([locBundle, cats]) => {
      if (!active) return;
      const locs = Array.isArray(locBundle?.locations) ? locBundle.locations : [];
      setLocations(locs);
      setCategories(Array.isArray(cats) ? cats : []);
    });
    return () => {
      active = false;
    };
  }, []);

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
      if (txnCategoryId) qs.set("categoryId", txnCategoryId);
      if (txnDateFilter) qs.set("txnDate", txnDateFilter);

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
        showToast("error", msg);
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

  useEffect(() => {
    const timer = setTimeout(
      () => {
        void loadTransactions();
      },
      txnSearch.trim() ? 250 : 0,
    );
    return () => clearTimeout(timer);
  }, [loadTransactions, txnSearch]);

  const txnSwipeAnim = useSwipePagination({
    page: txnPage,
    total: txnTotal,
    pageSize: effectiveTxnPageSize,
    setPage: setTxnPage,
    dataKey: transactions,
  });

  const handleSectionTouchStart = (ref) => (e) => {
    const t = e.touches?.[0];
    if (!t) return;
    ref.current = { x: t.clientX, y: t.clientY, t: Date.now(), ignore: false };
  };
  const handleSectionTouchEnd = (ref, curPage, pageCount, setPageFn) => (e) => {
    if (ref.current.ignore || pageCount <= 1) return;
    const t = e.changedTouches?.[0];
    if (!t) return;
    const dx = t.clientX - ref.current.x;
    const dy = t.clientY - ref.current.y;
    const dt = Date.now() - ref.current.t;
    ref.current.ignore = true;
    if (dt > 600 || Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.6) return;
    if (dx < 0 && curPage < pageCount) setPageFn(curPage + 1);
    else if (dx > 0 && curPage > 1) setPageFn(curPage - 1);
  };

  const txnPageCount = Math.max(1, Math.ceil(txnTotal / effectiveTxnPageSize));
  const safeTxnPage = Math.min(txnPage, txnPageCount);
  const visibleTxns = useMemo(() => {
    const filtered = offlineDeletedTxnIds.size
      ? transactions.filter((t) => !offlineDeletedTxnIds.has(String(t.id)))
      : transactions;
    return filtered;
  }, [transactions, offlineDeletedTxnIds, offlineJobs, safeTxnPage]);

  const activeLocationValue = /^\d+$/.test(String(txnLocationScope || ""))
    ? String(txnLocationScope)
    : locationId || "";

  return (
    <div className="inventory-page">
      <div className="page-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px", marginBottom: "14px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <Activity size={22} />
          <div>
            <h1 style={{ margin: 0, fontSize: "1.3rem" }}>Stock Movements</h1>
            <small className="muted">Recent stock in, stock out, and adjustments</small>
          </div>
        </div>
        <button
          type="button"
          className="secondary"
          disabled={txnLoading}
          onClick={() => {
            triggerHaptic("light");
            void loadTransactions();
          }}
        >
          <RefreshCw size={15} />
          <span>Refresh</span>
        </button>
      </div>

      <section className="card" style={{ marginBottom: "14px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "6px", marginBottom: "10px", fontWeight: 600 }}>
          <Filter size={15} />
          <span>Filters</span>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "10px" }}>
          <label style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
            <span style={{ fontSize: "0.82rem", color: "var(--muted)", display: "inline-flex", alignItems: "center", gap: "4px" }}>
              <MapPin size={13} /> Location
            </span>
            <select
              value={activeLocationValue}
              disabled={globalLocation.isLocked}
              onChange={(e) => {
                const val = e.target.value;
                setLocationId(val);
                setTxnLocationScope(val || "all");
                setTxnPage(1);
                if (val) recordLocationSelection(val, user?.id);
              }}
            >
              <option value="">All Locations</option>
              {locations.map((loc) => (
                <option key={loc.id} value={String(loc.id)}>
                  {formatLocationOptionLabel(loc)}
                </option>
              ))}
            </select>
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
            <span style={{ fontSize: "0.82rem", color: "var(--muted)", display: "inline-flex", alignItems: "center", gap: "4px" }}>
              <Tags size={13} /> Category
            </span>
            <select
              value={txnCategoryId}
              onChange={(e) => {
                setTxnCategoryId(e.target.value);
                setTxnPage(1);
              }}
            >
              <option value="">All Categories</option>
              {categories.map((cat) => (
                <option key={cat.id} value={String(cat.id)}>
                  {cat.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      </section>

      <InventoryTransactionsSection
        deletingStockOutId={deletingStockOutId}
        effectiveTxnPageSize={effectiveTxnPageSize}
        handleSectionTouchEnd={handleSectionTouchEnd}
        handleSectionTouchStart={handleSectionTouchStart}
        isOffline={isOffline}
        loadTransactions={loadTransactions}
        locationId={locationId}
        safeTxnPage={safeTxnPage}
        setDeleteStockOutTarget={setDeleteStockOutTarget}
        setTxnDateFilter={setTxnDateFilter}
        setTxnPage={setTxnPage}
        setTxnPageSize={setTxnPageSize}
        setTxnSearch={setTxnSearch}
        setTxnSortCol={setTxnSortCol}
        setTxnSortDir={setTxnSortDir}
        setTxnTab={setTxnTab}
        stockOutSummary={stockOutSummary}
        triggerTxnDateSwipe={triggerTxnDateSwipe}
        txnContentRef={txnContentRef}
        txnCounts={txnCounts}
        txnDateFilter={txnDateFilter}
        txnError={txnError}
        txnLoading={txnLoading}
        txnLocationScope={txnLocationScope}
        txnPageCount={txnPageCount}
        txnSearch={txnSearch}
        txnSortCol={txnSortCol}
        txnSortDir={txnSortDir}
        txnSwipeAnim={txnSwipeAnim}
        txnSwipeRef={txnSwipeRef}
        txnTab={txnTab}
        txnTotal={txnTotal}
        visibleTxns={visibleTxns}
      />

      <ConfirmDialog
        open={Boolean(deleteStockOutTarget)}
        title="Delete Stock Out"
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
                await loadTransactions();
                showToast("success", "Stock Out deleted and inventory restored.", {
                  durationMs: 5000,
                  action: {
                    label: "Undo",
                    onClick: async () => {
                      await api(`/inventory/transactions/${deletedTxnId}/restore`, {
                        method: "POST",
                        silentToast: true,
                      });
                      await loadTransactions();
                      showToast("success", "Stock Out restored.");
                    },
                  },
                });
              }
            }
          } catch (err) {
            showToast("error", err?.message || "Failed to delete stock out.");
          } finally {
            setDeletingStockOutId("");
          }
        }}
      />
    </div>
  );
}
