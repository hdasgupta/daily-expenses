/**
 * @file frontend/src/pages/StockCoverage/useStockCoverageMarketingModal.js
 * @description Hook managing metadata, purchase history lookup, and submission for adding shortfall items to the Marketing List.
 */

import { useCallback, useState } from "react";
import { api, showToast } from "../../lib/api";
import {
  calculateApproximateCostFromHistory,
  getNearestMarketingDate,
  normalizeMarketingWeekdays,
} from "../../lib/marketingSchedule";
import { fmtShortDate } from "./stockCoverageHelpers";

export function useStockCoverageMarketingModal({
  startDate,
  locationId,
  locations,
  marketingModal,
  setMarketingModal,
  loadCoverage,
}) {
  const [metaCategories, setMetaCategories] = useState([]);
  const [metaUnits, setMetaUnits] = useState([]);
  const [itemCategoryMap, setItemCategoryMap] = useState({});
  const [metaLoaded, setMetaLoaded] = useState(false);
  const [marketingHistoryRows, setMarketingHistoryRows] = useState([]);
  const [marketingHistoryLoaded, setMarketingHistoryLoaded] = useState(false);
  const [marketingSaving, setMarketingSaving] = useState(false);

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


  return {
    metaCategories,
    metaUnits,
    marketingHistoryRows,
    marketingSaving,
    getWeekdaysForLocation,
    openAddToMarketingModal,
    handleSubmitMarketingModal,
  };
}
