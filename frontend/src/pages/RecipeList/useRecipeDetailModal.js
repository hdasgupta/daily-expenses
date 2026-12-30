/**
 * @file frontend/src/pages/RecipeList/useRecipeDetailModal.js
 * @description Hook managing recipe detail modal state, Recipe Master lookup, ingredient stock status, and last stock-out loading.
 */

import { useCallback, useRef, useState } from "react";
import { api } from "../../lib/api";
import { useAnimatedPresence } from "../../hooks/useAnimatedPresence";

export function useRecipeDetailModal({ locationId }) {
  const [recipeDetailModal, setRecipeDetailModal] = useState(null);
  const recipesCacheRef = useRef(null);
  const ingredientMetaCacheRef = useRef(null);
  const stockOutCacheRef = useRef(new Map());
  const dateActualStockOutsCacheRef = useRef(new Map());
  const [stockOutState, setStockOutState] = useState({
    loading: false,
    data: null,
  });
  const [showStockOutModal, setShowStockOutModal] = useState(false);

  const loadRecipeStockOut = useCallback(
    async (recipeName, entryDate = "", entryMeal = "") => {
      const cleanName = String(recipeName || "").trim();
      const cleanDate = String(entryDate || "").slice(0, 10);
      const cleanMeal = String(entryMeal || "").trim();
      if (!cleanName) {
        setStockOutState({ loading: false, data: null });
        return;
      }
      const cacheKey = `${cleanDate}|${cleanMeal.toLowerCase()}|${cleanName.toLowerCase()}|${locationId || ""}`;
      if (stockOutCacheRef.current.has(cacheKey)) {
        setStockOutState({ loading: false, data: stockOutCacheRef.current.get(cacheKey) });
        return;
      }
      setStockOutState({ loading: true, data: null });
      try {
        // 1. Check ONLY actual stock-out entered from Diet Chart for this exact date + meal + recipe
        let actualItems = [];
        if (/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
          const dayKey = `${cleanDate}|${locationId || ""}`;
          let dayRows;
          if (dateActualStockOutsCacheRef.current.has(dayKey)) {
            dayRows = dateActualStockOutsCacheRef.current.get(dayKey);
          } else {
            const qs = new URLSearchParams({
              mode: "diet-chart-stock-outs",
              date: cleanDate,
              ...(locationId ? { locationId } : {}),
            });
            const res = await api(`/inventory?${qs.toString()}`, { silent: true }).catch(() => []);
            dayRows = Array.isArray(res) ? res : [];
            dateActualStockOutsCacheRef.current.set(dayKey, dayRows);
          }
          const lowerName = cleanName.toLowerCase();
          const lowerMeal = cleanMeal.toLowerCase();
          actualItems = dayRows.filter((row) => {
            const rName = String(row?.recipeName || "")
              .trim()
              .toLowerCase();
            if (rName !== lowerName) return false;
            const rMeal = String(row?.foodTiming || "")
              .trim()
              .toLowerCase();
            return !lowerMeal || !rMeal || rMeal === lowerMeal;
          });
        }

        let resolved = null;
        if (actualItems.length > 0) {
          resolved = {
            source: "actual",
            date: cleanDate,
            foodTiming: cleanMeal || actualItems[0]?.foodTiming || "",
            items: actualItems,
          };
        } else {
          // 2. Fallback to planned stock-out template for this recipe
          const plannedRes = await api(
            `/inventory?mode=recipe-planned-stock-out&recipeName=${encodeURIComponent(cleanName)}`,
            { silent: true },
          ).catch(() => null);
          const plannedItems = Array.isArray(plannedRes?.items) ? plannedRes.items : [];
          if (plannedItems.length > 0) {
            resolved = {
              source: "planned",
              date: "",
              foodTiming: "",
              items: plannedItems,
            };
          }
        }
        stockOutCacheRef.current.set(cacheKey, resolved);
        setStockOutState({ loading: false, data: resolved });
      } catch {
        setStockOutState({ loading: false, data: null });
      }
    },
    [locationId],
  );
  const [ingredientMeta, setIngredientMeta] = useState({
    mappedItems: {},
    inStockItemIdSet: new Set(),
    inStockItemNameSet: new Set(),
    stockStatusByItemId: {},
    stockStatusByItemName: {},
  });
  const {
    mounted: recipeModalMounted,
    closing: recipeModalClosing,
    value: activeRecipeModal,
  } = useAnimatedPresence(recipeDetailModal, 190);

  const openRecipeDetail = useCallback(
    async (item) => {
      const targetName = String(item?.name || "").trim();
      const targetId = item?.recipe?.id ?? item?.id ?? null;
      if (!targetName) return;
      setShowStockOutModal(false);
      void loadRecipeStockOut(targetName, item?.date || "", item?.meal || "");

      const hasFullDetails = (r) =>
        Boolean(
          r && Array.isArray(r.ingredients) && r.ingredients.length > 0 && Array.isArray(r.steps),
        );

      const findMatch = (list) => {
        if (targetId != null) {
          const byId = list.find((r) => String(r?.id) === String(targetId));
          if (byId) return byId;
        }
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

      const applyMeta = (metaRes) => {
        if (!metaRes || typeof metaRes !== "object") return;
        ingredientMetaCacheRef.current = metaRes;
        setIngredientMeta({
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
        });
      };

      const inlineRecipe = hasFullDetails(item?.recipe) ? item.recipe : null;
      if (inlineRecipe && ingredientMetaCacheRef.current) {
        setRecipeDetailModal({
          recipeName: targetName,
          loading: false,
          recipe: inlineRecipe,
          error: "",
        });
        return;
      }

      if (
        !inlineRecipe &&
        Array.isArray(recipesCacheRef.current) &&
        ingredientMetaCacheRef.current
      ) {
        const matched = findMatch(recipesCacheRef.current);
        setRecipeDetailModal({
          recipeName: targetName,
          loading: false,
          recipe: matched,
          error: matched ? "" : "Full recipe details were not found in Recipe Master.",
        });
        return;
      }

      setRecipeDetailModal({
        recipeName: targetName,
        loading: true,
        recipe: inlineRecipe,
        error: "",
      });
      try {
        const [res, metaRes] = await Promise.all([
          inlineRecipe
            ? Promise.resolve(null)
            : Array.isArray(recipesCacheRef.current)
              ? Promise.resolve(recipesCacheRef.current)
              : api("/recipes", { silent: true }),
          ingredientMetaCacheRef.current
            ? Promise.resolve(ingredientMetaCacheRef.current)
            : api("/ingredient-mappings/skipped", { silent: true }).catch(() => null),
        ]);
        if (metaRes) applyMeta(metaRes);
        if (inlineRecipe) {
          setRecipeDetailModal({
            recipeName: targetName,
            loading: false,
            recipe: inlineRecipe,
            error: "",
          });
          return;
        }
        const list = Array.isArray(res) ? res : [];
        recipesCacheRef.current = list;
        const matched = findMatch(list);
        setRecipeDetailModal({
          recipeName: targetName,
          loading: false,
          recipe: matched,
          error: matched ? "" : "Full recipe details were not found in Recipe Master.",
        });
      } catch (err) {
        setRecipeDetailModal({
          recipeName: targetName,
          loading: false,
          recipe: null,
          error: err?.message || "Failed to load recipe details.",
        });
      }
    },
    [loadRecipeStockOut],
  );

  return {
    recipeDetailModal,
    setRecipeDetailModal,
    stockOutState,
    showStockOutModal,
    setShowStockOutModal,
    ingredientMeta,
    recipeModalMounted,
    recipeModalClosing,
    activeRecipeModal,
    openRecipeDetail,
  };
}
