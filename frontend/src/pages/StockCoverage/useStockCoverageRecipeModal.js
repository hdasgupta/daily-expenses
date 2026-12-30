/**
 * @file frontend/src/pages/StockCoverage/useStockCoverageRecipeModal.js
 * @description Hook managing recipe detail modal state, Recipe Master lookup, and ingredient stock metadata.
 */

import { useCallback, useRef, useState } from "react";
import { api } from "../../lib/api";

export function useStockCoverageRecipeModal() {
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

  return {
    recipeDetailModal,
    setRecipeDetailModal,
    ingredientMeta,
    openRecipeDetail,
  };
}
