/**
 * @file frontend/src/pages/Inventory/useInventoryLoaders.js
 * @description Hook managing inventory balance/transaction loading, search debounce, and category/recipe sync.
 */

import { useCallback, useEffect, useRef } from "react";
import { api, showToast } from "../../lib/api";
import { getOfflineCache, setOfflineCache } from "../../lib/offlineCache";
import { todayKolkata } from "../../utils/dates";
import { INVENTORY_PREFS_PREFIX, readLocalInventoryPrefs } from "./inventoryHelpers";

export function useInventoryLoaders(ctx) {
  const {
    activeTab, categoryId, effectiveStockPageSize, effectiveTxnPageSize, locationId, prefsReady,
    setActiveTab, setCategoryId, setLoading, setModalItems, setPrefsReady, setRows,
    setServerItemStockLookup, setServerLocationCounts, setStockLocationTab, setStockOutSummary, setStockPageSize, setStockSortCol,
    setStockSortDir, setStockStatusBaseCount, setStockTotal, setSummary, setTransactions, setTxnCategoryId,
    setTxnCounts, setTxnError, setTxnLoading, setTxnLocationScope, setTxnPageSize, setTxnSortCol,
    setTxnSortDir, setTxnTab, setTxnTotal, stockLocationTab, stockPage, stockPageSize,
    stockSearch, stockSortCol, stockSortDir, txnCategoryId, txnDateFilter, txnForm,
    txnLocationScope, txnPage, txnPageSize, txnSearch, txnSortCol, txnSortDir,
    txnTab, user,
  } = ctx;
  const balSeqRef = useRef(0);
  const txnSeqRef = useRef(0);
  const initialBalLoadedRef = useRef(false);
  const initialTxnLoadedRef = useRef(false);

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


  return { loadBalances, loadTransactions, loadInventory };
}
