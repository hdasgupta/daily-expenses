/**
 * @file frontend/src/pages/MarketingVsRecipe/useMvrDataLoader.js
 * @description Hook loading weekly diet chart entries, marketing list items, inventory balances, and projections.
 */

import { useCallback, useEffect } from "react";
import { api, showToast } from "../../lib/api";

export function useMvrDataLoader({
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
}) {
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


  return { loadComparisonData };
}
