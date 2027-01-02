/**
 * @file frontend/src/pages/DailyDiet/useKitchenModeData.js
 * @description State, mapped-ingredient loading, stock guardrails, and batch stock-out submission for Kitchen Mode.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { api, showToast } from "../../lib/api";
import { triggerHaptic } from "../../lib/haptics";

export const KITCHEN_MEALS = ["Breakfast", "Lunch", "Evening Snacks", "Dinner"];

export function cleanNum(val) {
  const n = Number(String(val ?? "").replace(/[^0-9.-]/g, ""));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function stepSizeFor(qty, unitName) {
  const u = String(unitName || "").trim().toLowerCase();
  if (["g", "gm", "gms", "gram", "grams", "ml"].includes(u)) return qty >= 100 ? 50 : 10;
  if (["kg", "l", "ltr", "litre", "liter"].includes(u)) return 0.25;
  return 1;
}

function roundQty(val) {
  return Math.round(val * 1000) / 1000;
}

export function useKitchenModeData({
  date,
  locationId,
  entries,
  recipesMap,
  resolveEntryRecipe,
  dietChartStockOuts,
  isSelectedDateLocked,
  onStockOutSubmitted,
}) {
  const [prefillMode, setPrefillMode] = useState("last");
  const [activeMealFilter, setActiveMealFilter] = useState("all");
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [stockByItemId, setStockByItemId] = useState({});
  const [inventoryItems, setInventoryItems] = useState([]);
  const [customItemsByEntry, setCustomItemsByEntry] = useState({});
  const [optimisticStockOuts, setOptimisticStockOuts] = useState([]);
  const [recipeIngredientsMap, setRecipeIngredientsMap] = useState({});
  const [checkedKeys, setCheckedKeys] = useState(() => new Set());
  const [qtyDrafts, setQtyDrafts] = useState({});

  useEffect(() => {
    setOptimisticStockOuts([]);
    setCustomItemsByEntry({});
  }, [date, locationId]);

  const plannedEntries = useMemo(() => {
    const out = [];
    for (const m of KITCHEN_MEALS) {
      const mealList = (entries || [])
        .filter((e) => e.meal === m)
        .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
      for (const entry of mealList) {
        const resolved = resolveEntryRecipe(entry, recipesMap);
        const recipeName = String(resolved?.name || "").trim();
        if (!recipeName) continue;
        out.push({
          entryId: String(entry.id),
          entry,
          resolved,
          meal: m,
          recipeName,
          servings: Number(entry.servings || resolved?.servings || 2),
        });
      }
    }
    return out;
  }, [entries, recipesMap, resolveEntryRecipe]);

  const uniqueRecipeNames = useMemo(
    () => [...new Set(plannedEntries.map((e) => e.recipeName))],
    [plannedEntries],
  );

  const loadKitchenData = useCallback(async () => {
    if (!uniqueRecipeNames.length) {
      setRecipeIngredientsMap({});
      setStockByItemId({});
      return;
    }
    setLoading(true);
    try {
      const balQs = new URLSearchParams({ statusTab: "all" });
      if (locationId) balQs.set("locationId", locationId);
      const [balRes, ...recipeResults] = await Promise.all([
        api(`/inventory?${balQs.toString()}`, { silent: true }).catch(() => null),
        ...uniqueRecipeNames.map(async (recName) => {
          const lastQs = new URLSearchParams({ recipeName: recName });
          if (locationId) lastQs.set("locationId", locationId);
          const plannedQs = new URLSearchParams({ recipeName: recName });
          const [lastRes, plannedRes] = await Promise.all([
            api(`/inventory?mode=recipe-last-stock-out&${lastQs.toString()}`, { silent: true }).catch(() => null),
            api(`/inventory?mode=recipe-planned-stock-out&${plannedQs.toString()}`, { silent: true }).catch(() => null),
          ]);
          return {
            recName,
            lastItems: Array.isArray(lastRes?.items) ? lastRes.items : [],
            plannedItems: Array.isArray(plannedRes?.items) ? plannedRes.items : [],
          };
        }),
      ]);

      const nextStock = {};
      for (const r of balRes?.rows || []) {
        const idKey = String(r.item_id || "");
        if (!idKey) continue;
        const qty = Number(r.quantity_on_hand || 0);
        if (!nextStock[idKey]) {
          nextStock[idKey] = {
            itemId: idKey,
            itemName: String(r.item_name || "Item").trim(),
            categoryName: String(r.category_name || "").trim(),
            qty,
            unitId: r.unit_id ? String(r.unit_id) : "",
            unitName: String(r.unit_name || ""),
          };
        } else {
          nextStock[idKey].qty = roundQty(nextStock[idKey].qty + qty);
        }
      }
      setStockByItemId(nextStock);
      const sortedItems = Object.values(nextStock).sort((a, b) => {
        const aIn = a.qty > 0 ? 0 : 1;
        const bIn = b.qty > 0 ? 0 : 1;
        if (aIn !== bIn) return aIn - bIn;
        return a.itemName.localeCompare(b.itemName);
      });
      setInventoryItems(sortedItems);

      const nextMap = {};
      for (const rr of recipeResults) {
        nextMap[rr.recName] = { lastItems: rr.lastItems, plannedItems: rr.plannedItems };
      }
      setRecipeIngredientsMap(nextMap);
    } finally {
      setLoading(false);
    }
  }, [uniqueRecipeNames, locationId]);

  useEffect(() => {
    void loadKitchenData();
  }, [loadKitchenData]);

  const checklistByEntry = useMemo(() => {
    const out = new Map();
    for (const pe of plannedEntries) {
      const recData = recipeIngredientsMap[pe.recipeName] || { lastItems: [], plannedItems: [] };
      const preferred =
        prefillMode === "planned"
          ? recData.plannedItems.length ? recData.plannedItems : recData.lastItems
          : recData.lastItems.length ? recData.lastItems : recData.plannedItems;

      const recLower = pe.recipeName.toLowerCase();
      const mealLower = pe.meal.toLowerCase();
      const allStockOuts = [...(dietChartStockOuts || []), ...optimisticStockOuts];
      const registeredForEntry = allStockOuts.filter(
        (s) =>
          String(s.recipeName || "").trim().toLowerCase() === recLower &&
          (!s.foodTiming || String(s.foodTiming).trim().toLowerCase() === mealLower),
      );
      const registeredItemIds = new Set(
        registeredForEntry.map((s) => String(s.itemId || "")).filter(Boolean),
      );

      const seenIds = new Set();
      const rows = [];
      const customList = Array.isArray(customItemsByEntry[pe.entryId])
        ? customItemsByEntry[pe.entryId]
        : [];
      const combinedSource = [
        ...preferred.map((raw) => ({ ...raw, _isCustom: false })),
        ...registeredForEntry.map((reg) => ({
          itemId: reg.itemId,
          itemName: reg.itemName || stockByItemId[String(reg.itemId)]?.itemName || "Item",
          unitId: reg.unitId || stockByItemId[String(reg.itemId)]?.unitId || "",
          unitName: reg.unitName || stockByItemId[String(reg.itemId)]?.unitName || "",
          quantity: reg.quantity,
          _isCustom: false,
        })),
        ...customList.map((raw) => ({ ...raw, _isCustom: true })),
      ];
      for (const raw of combinedSource) {
        const itemId = String(raw.itemId || raw.item_id || "").trim();
        if (!itemId || seenIds.has(itemId)) continue;
        seenIds.add(itemId);
        const unitName = String(raw.unitName || raw.unit_name || "").trim();
        const regEntry = registeredForEntry.find((s) => String(s.itemId || "") === itemId);
        rows.push({
          rowKey: `${pe.entryId}|${itemId}`,
          entryId: pe.entryId,
          meal: pe.meal,
          recipeName: pe.recipeName,
          itemId,
          itemName: String(raw.itemName || raw.item_name || "Item").trim(),
          unitId: String(raw.unitId || raw.unit_id || "").trim(),
          unitName,
          defaultQty: cleanNum(raw.quantity ?? raw.qty ?? raw.defaultQty),
          isCustomAdded: Boolean(raw._isCustom),
          isRegistered: registeredItemIds.has(itemId),
          registeredQty: regEntry ? cleanNum(regEntry.quantity) : 0,
          registeredUnit: regEntry?.unitName || unitName,
        });
      }
      out.set(pe.entryId, {
        ...pe,
        rows,
        allLogged: rows.length > 0 && rows.every((r) => r.isRegistered),
        loggedCount: rows.filter((r) => r.isRegistered).length,
        hasAnyStockOut: registeredForEntry.length > 0,
      });
    }
    return out;
  }, [plannedEntries, recipeIngredientsMap, prefillMode, dietChartStockOuts, optimisticStockOuts, customItemsByEntry, stockByItemId]);

  useEffect(() => {
    setQtyDrafts((prev) => {
      const nextDrafts = {};
      for (const block of checklistByEntry.values()) {
        for (const r of block.rows) {
          if (Object.prototype.hasOwnProperty.call(prev, r.rowKey)) {
            nextDrafts[r.rowKey] = prev[r.rowKey];
          } else {
            nextDrafts[r.rowKey] = r.defaultQty > 0 ? String(roundQty(r.defaultQty)) : "";
          }
        }
      }
      return nextDrafts;
    });
  }, [checklistByEntry]);

  const addStockItemToRecipe = useCallback(
    (entryId, stockItem) => {
      if (isSelectedDateLocked || !entryId || !stockItem?.itemId) return;
      const itemId = String(stockItem.itemId);
      const rowKey = `${entryId}|${itemId}`;
      const baseStep = stepSizeFor(0, stockItem.unitName);
      const suggestedQty =
        stockItem.qty > 0 ? roundQty(Math.min(stockItem.qty, baseStep)) : baseStep;
      triggerHaptic("light");
      setCustomItemsByEntry((prev) => {
        const list = Array.isArray(prev[entryId]) ? prev[entryId] : [];
        if (list.some((x) => String(x.itemId) === itemId)) return prev;
        return {
          ...prev,
          [entryId]: [
            ...list,
            {
              itemId,
              itemName: stockItem.itemName,
              unitId: stockItem.unitId || "",
              unitName: stockItem.unitName || "",
              defaultQty: suggestedQty,
            },
          ],
        };
      });
      setQtyDrafts((prev) => ({
        ...prev,
        [rowKey]: prev[rowKey] || (suggestedQty > 0 ? String(suggestedQty) : "1"),
      }));
      setCheckedKeys((prev) => {
        const next = new Set(prev);
        next.add(rowKey);
        return next;
      });
    },
    [isSelectedDateLocked],
  );

  const removeCustomStockItem = useCallback((entryId, itemId) => {
    const idStr = String(itemId);
    const rowKey = `${entryId}|${idStr}`;
    triggerHaptic("light");
    setCustomItemsByEntry((prev) => {
      const list = Array.isArray(prev[entryId]) ? prev[entryId] : [];
      const filtered = list.filter((x) => String(x.itemId) !== idStr);
      return { ...prev, [entryId]: filtered };
    });
    setCheckedKeys((prev) => {
      const next = new Set(prev);
      next.delete(rowKey);
      return next;
    });
  }, []);

  const mealProgress = useMemo(
    () =>
      KITCHEN_MEALS.map((m) => {
        const mealBlocks = Array.from(checklistByEntry.values()).filter((b) => b.meal === m);
        const totalItems = mealBlocks.reduce((sum, b) => sum + b.rows.length, 0);
        const loggedItems = mealBlocks.reduce((sum, b) => sum + b.loggedCount, 0);
        const pendingItems = Math.max(0, totalItems - loggedItems);
        return {
          meal: m,
          recipeCount: mealBlocks.length,
          totalItems,
          loggedItems,
          pendingItems,
          isDone: mealBlocks.length > 0 && totalItems > 0 && pendingItems === 0,
        };
      }),
    [checklistByEntry],
  );

  const allPendingRows = useMemo(() => {
    const list = [];
    for (const block of checklistByEntry.values()) {
      for (const r of block.rows) {
        if (!r.isRegistered) list.push(r);
      }
    }
    return list;
  }, [checklistByEntry]);

  const checkedStats = useMemo(() => {
    const selected = [];
    let overStockCount = 0;
    for (const r of allPendingRows) {
      if (!checkedKeys.has(r.rowKey)) continue;
      const qty = cleanNum(qtyDrafts[r.rowKey]);
      const avail = stockByItemId[r.itemId];
      const sameUnit =
        !avail?.unitName ||
        !r.unitName ||
        avail.unitName.trim().toLowerCase() === r.unitName.trim().toLowerCase();
      const isOver = Boolean(avail && sameUnit && qty > avail.qty + 1e-6);
      if (isOver) overStockCount += 1;
      if (qty > 0) selected.push({ ...r, qty, isOver });
    }
    return { selected, overStockCount };
  }, [allPendingRows, checkedKeys, qtyDrafts, stockByItemId]);

  const toggleCheck = (rowKey) => {
    if (isSelectedDateLocked) return;
    triggerHaptic("light");
    setCheckedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(rowKey)) next.delete(rowKey);
      else next.add(rowKey);
      return next;
    });
  };

  const toggleAllForRecipe = (block) => {
    if (isSelectedDateLocked) return;
    triggerHaptic("light");
    const pendingKeys = block.rows.filter((r) => !r.isRegistered).map((r) => r.rowKey);
    if (!pendingKeys.length) return;
    setCheckedKeys((prev) => {
      const next = new Set(prev);
      const allChecked = pendingKeys.every((k) => next.has(k));
      for (const k of pendingKeys) {
        if (allChecked) next.delete(k);
        else next.add(k);
      }
      return next;
    });
  };

  const stepQty = (r, deltaSign) => {
    if (isSelectedDateLocked) return;
    triggerHaptic("light");
    const current = cleanNum(qtyDrafts[r.rowKey]);
    const step = stepSizeFor(current || r.defaultQty, r.unitName);
    const nextVal = Math.max(0, roundQty(current + deltaSign * step));
    setQtyDrafts((prev) => ({ ...prev, [r.rowKey]: nextVal > 0 ? String(nextVal) : "" }));
  };

  const handlePostStockOut = async () => {
    if (!checkedStats.selected.length || submitting || isSelectedDateLocked) return;
    if (checkedStats.overStockCount > 0) {
      showToast("Adjust highlighted quantities that exceed available in-stock balance before posting.", "error");
      return;
    }
    const groups = new Map();
    for (const item of checkedStats.selected) {
      const gKey = `${item.meal}|${item.recipeName}`;
      if (!groups.has(gKey)) {
        groups.set(gKey, { meal: item.meal, recipeName: item.recipeName, items: [] });
      }
      groups.get(gKey).items.push({ itemId: item.itemId, quantity: item.qty, unitId: item.unitId || null });
    }
    setSubmitting(true);
    try {
      let totalPosted = 0;
      for (const g of groups.values()) {
        await api("/inventory", {
          method: "POST",
          body: JSON.stringify({
            action: "recipe-stock-out-batch",
            locationId: locationId || null,
            txnDate: date,
            notes: `Kitchen Mode stock-out (${g.meal}: ${g.recipeName})`,
            foodTiming: g.meal,
            recipeName: g.recipeName,
            items: g.items,
          }),
          loadingMessage: `Posting ${g.recipeName} stock-out…`,
        });
        totalPosted += g.items.length;
      }
      const postedOptimistic = checkedStats.selected.map((item) => ({
        recipeName: item.recipeName,
        foodTiming: item.meal,
        itemId: item.itemId,
        itemName: item.itemName,
        unitId: item.unitId || "",
        unitName: item.unitName || "",
        quantity: item.qty,
      }));
      setOptimisticStockOuts((prev) => [...prev, ...postedOptimistic]);
      setCheckedKeys(new Set());
      setCustomItemsByEntry({});
      triggerHaptic("success");
      showToast(`Posted actual stock-out for ${totalPosted} ingredient${totalPosted === 1 ? "" : "s"}.`, "success");
      if (typeof onStockOutSubmitted === "function") await onStockOutSubmitted();
      setOptimisticStockOuts([]);
      await loadKitchenData();
    } catch (err) {
      showToast(err?.message || "Failed to post stock-out.", "error");
    } finally {
      setSubmitting(false);
    }
  };

  return {
    prefillMode,
    setPrefillMode,
    activeMealFilter,
    setActiveMealFilter,
    loading,
    submitting,
    stockByItemId,
    inventoryItems,
    addStockItemToRecipe,
    removeCustomStockItem,
    recipeIngredientsMap,
    plannedEntries,
    checklistByEntry,
    mealProgress,
    allPendingRows,
    checkedKeys,
    checkedStats,
    qtyDrafts,
    setQtyDrafts,
    loadKitchenData,
    toggleCheck,
    toggleAllForRecipe,
    stepQty,
    handlePostStockOut,
  };
}
