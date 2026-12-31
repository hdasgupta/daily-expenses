/**
 * @file frontend/src/pages/RecipeMaster/useRecipeMasterFilters.js
 * @description Recipe catalogue loader, usage counts, ingredient/stock filters, and pagination resets for RecipeMaster.
 */

import { useCallback, useEffect, useMemo } from "react";
import { api, showToast } from "../../lib/api";
import { extractCategories, extractRegions, filterRecipes, indexRecipes } from "../../lib/recipeSearch";
import { ING_META_CACHE_KEY, RECIPES_CACHE_KEY, readLocalRecipeUsage } from "./recipeMasterCache";
import { fetchLocationsWithGps, isValidCoordinates } from "../../lib/locationTracker";

export function useRecipeMasterFilters(ctx) {
  const loadRecipesData = useCallback(
    async ({ bypassCache = false, showSuccessToast = false } = {}) => {
      if (bypassCache) {
        setRefreshing(true);
      }
      setError("");
      try {
        const [recipesResult, locBundle] = await Promise.all([
          api(
            "/recipes",
            bypassCache ? { noCache: true } : { silent: initialCachedRecipes.length > 0 },
          ),
          fetchLocationsWithGps({ silent: true, fastInitial: true }).catch(() => null),
        ]);
        const nextRecipes = Array.isArray(recipesResult) ? recipesResult : [];
        setRecipes(nextRecipes);
        try {
          if (nextRecipes.length) {
            sessionStorage.setItem(RECIPES_CACHE_KEY, JSON.stringify(nextRecipes));
          }
        } catch {
          // ignore storage quota errors
        }
        if (locBundle) {
          if (isValidCoordinates(locBundle?.coords)) {
            setCurrentCoords(locBundle.coords);
          }
          if (Array.isArray(locBundle?.locations)) {
            setLocations(locBundle.locations);
            setMarketingLocations(locBundle.locations);
          }
        }
        if (showSuccessToast) {
          showToast("success", "Recipes refreshed.");
        }
      } catch (e) {
        const msg = e.message || "Unable to load recipes";
        setError(msg);
        if (showSuccessToast) {
          showToast("error", msg);
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [],
  );

  useEffect(() => {
    void loadRecipesData();
    api("/ingredient-mappings/skipped", { silent: true })
      .then((res) => {
        if (Array.isArray(res?.skippedKeys)) {
          setSkippedIngredientKeys(res.skippedKeys);
        }
        if (res?.mappedItems && typeof res.mappedItems === "object") {
          setMappedItemsByIngredient(res.mappedItems);
        }
        if (Array.isArray(res?.inStockItemIds)) {
          setInStockItemIds(res.inStockItemIds.map((id) => Number(id)));
        }
        if (Array.isArray(res?.inStockItemNames)) {
          setInStockItemNames(res.inStockItemNames);
        }
        if (res?.stockStatusByItemId && typeof res.stockStatusByItemId === "object") {
          setStockStatusByItemId(res.stockStatusByItemId);
        }
        if (res?.stockStatusByItemName && typeof res.stockStatusByItemName === "object") {
          setStockStatusByItemName(res.stockStatusByItemName);
        }
        try {
          if (res?.mappedItems) {
            sessionStorage.setItem(
              ING_META_CACHE_KEY,
              JSON.stringify({
                skippedKeys: res.skippedKeys || [],
                mappedItems: res.mappedItems || {},
              }),
            );
          }
        } catch {
          // ignore storage quota errors
        }
      })
      .catch(() => {})
      .finally(() => {
        setIngredientMetaLoaded(true);
      });
  }, [loadRecipesData]);

  const indexedRecipes = useMemo(() => indexRecipes(recipes), [recipes]);
  const categoryList = useMemo(() => extractCategories(recipes), [recipes]);
  const regionList = useMemo(() => extractRegions(recipes), [recipes]);
  const getRecipeUsageCount = useCallback(
    (recipe) => {
      const serverUsage = Number(recipe?.usageCount ?? recipe?.usage_count ?? 0);
      const clientUsage = Number(localUsage[String(recipe?.id)] || 0);
      return serverUsage + clientUsage;
    },
    [localUsage],
  );

  const { uniqueMappedItemOptions, mappedItemAliases } = useMemo(() => {
    const byLowerItem = new Map();
    const aliases = new Map();
    const ingKeyToLower = new Map();
    for (const [ingKey, mapped] of Object.entries(mappedItemsByIngredient || {})) {
      const itemName = String(mapped?.itemName || "").trim();
      if (!itemName) continue;
      const lower = itemName.toLowerCase();
      if (!byLowerItem.has(lower)) {
        byLowerItem.set(lower, itemName);
      }
      if (!aliases.has(lower)) {
        aliases.set(lower, new Set());
      }
      aliases.get(lower).add(ingKey);
      ingKeyToLower.set(String(ingKey).trim().toLowerCase(), lower);
    }

    const dietChartCountByItem = new Map();
    const allRecipesCountByItem = new Map();
    for (const recipe of recipes || []) {
      const fcUsage = getRecipeUsageCount(recipe);
      const seenItems = new Set();
      for (const ing of recipe?.ingredients || []) {
        const ingKey = String(ing?.name || "")
          .trim()
          .toLowerCase();
        if (!ingKey) continue;
        const itemLower = ingKeyToLower.get(ingKey);
        if (!itemLower || seenItems.has(itemLower)) continue;
        seenItems.add(itemLower);
        allRecipesCountByItem.set(itemLower, (allRecipesCountByItem.get(itemLower) || 0) + 1);
        if (fcUsage > 0) {
          dietChartCountByItem.set(itemLower, (dietChartCountByItem.get(itemLower) || 0) + fcUsage);
        }
      }
    }

    const sorted = Array.from(byLowerItem.values()).sort((a, b) => {
      const aLower = a.toLowerCase();
      const bLower = b.toLowerCase();
      const aDietChart = dietChartCountByItem.get(aLower) || 0;
      const bDietChart = dietChartCountByItem.get(bLower) || 0;
      if (bDietChart !== aDietChart) return bDietChart - aDietChart;
      const aAll = allRecipesCountByItem.get(aLower) || 0;
      const bAll = allRecipesCountByItem.get(bLower) || 0;
      if (bAll !== aAll) return bAll - aAll;
      return a.localeCompare(b);
    });
    return { uniqueMappedItemOptions: sorted, mappedItemAliases: aliases };
  }, [mappedItemsByIngredient, recipes, getRecipeUsageCount]);

  const filteredIngredientOptions = useMemo(() => {
    const selectedSet = new Set(selectedIngredients.map((item) => item.toLowerCase()));
    const term = String(ingredientSearch || "")
      .trim()
      .toLowerCase();
    const sourceList = ingredientMetaLoaded ? uniqueMappedItemOptions : [];
    const matches = [];
    for (let i = 0; i < sourceList.length; i++) {
      const itemName = sourceList[i];
      if (selectedSet.has(itemName.toLowerCase())) continue;
      if (!term || itemName.toLowerCase().includes(term)) {
        matches.push(itemName);
        if (matches.length >= 40) break;
      }
    }
    return matches;
  }, [uniqueMappedItemOptions, selectedIngredients, ingredientSearch, ingredientMetaLoaded]);

  const skippedIngredientSet = useMemo(
    () =>
      new Set(
        skippedIngredientKeys.map((item) =>
          String(item || "")
            .trim()
            .toLowerCase()
            .replace(/\s+/g, " "),
        ),
      ),
    [skippedIngredientKeys],
  );
  const inStockItemIdSet = useMemo(() => new Set(inStockItemIds), [inStockItemIds]);
  const inStockItemNameSet = useMemo(
    () =>
      new Set(
        inStockItemNames.map((n) =>
          String(n || "")
            .trim()
            .toLowerCase(),
        ),
      ),
    [inStockItemNames],
  );

  const filtered = useMemo(() => {
    const base = searchAndRankRecipes(indexedRecipes, {
      query,
      category,
      region,
      selectedIngredients,
      sortColumn,
      sortDirection,
      getUsageCount: getRecipeUsageCount,
      mappedItemAliases,
    });
    if (!recipeByInventory) return base;
    return base.filter((recipe) => {
      const ingredients = Array.isArray(recipe?.ingredients) ? recipe.ingredients : [];
      if (!ingredients.length) return false;
      let hasCheckableIngredient = false;
      for (let i = 0; i < ingredients.length; i += 1) {
        const key = String(ingredients[i]?.name || "")
          .trim()
          .toLowerCase()
          .replace(/\s+/g, " ");
        if (!key || skippedIngredientSet.has(key)) continue;
        hasCheckableIngredient = true;
        const mapped = mappedItemsByIngredient[key];
        const status = resolveIngredientStockStatus({
          ingredient: ingredients[i],
          mapped,
          ingKey: key,
          stockStatusByItemId,
          stockStatusByItemName,
          inStockItemIdSet,
          inStockItemNameSet,
        });
        if (!status || status === "out_of_stock") {
          return false;
        }
      }
      return hasCheckableIngredient;
    });
  }, [
    indexedRecipes,
    query,
    category,
    region,
    selectedIngredients,
    sortColumn,
    sortDirection,
    getRecipeUsageCount,
    mappedItemAliases,
    recipeByInventory,
    skippedIngredientSet,
    mappedItemsByIngredient,
    inStockItemIdSet,
    inStockItemNameSet,
    stockStatusByItemId,
    stockStatusByItemName,
  ]);

  const visibleRecipes = useMemo(() => filtered.slice(0, visibleCount), [filtered, visibleCount]);

  const hasMore = visibleCount < filtered.length;

  // Smart loading on scroll via IntersectionObserver + scroll fallback
  useEffect(() => {
    if (!hasMore || loading) return undefined;
    const node = sentinelRef.current;
    if (!node || typeof IntersectionObserver === "undefined") return undefined;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisibleCount((prev) => Math.min(prev + 30, filtered.length));
        }
      },
      { root: null, rootMargin: "320px 0px", threshold: 0.01 },
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, loading, filtered.length, visibleCount]);

  const handleQueryChange = (val) => {
    setQuery(val);
    setVisibleCount(30);
  };

  const handleCategoryChange = (cat) => {
    setCategory(cat);
    setVisibleCount(30);
  };

  const handleRegionChange = (nextRegion) => {
    setRegion(nextRegion);
    setVisibleCount(30);
  };

  const handleToggleIngredient = (ingredientName) => {
    const normalized = String(ingredientName || "").trim();
    if (!normalized) return;
    setSelectedIngredients((prev) => {
      const exists = prev.some((item) => item.toLowerCase() === normalized.toLowerCase());
      if (exists) {
        return prev.filter((item) => item.toLowerCase() !== normalized.toLowerCase());
      }
      return [...prev, normalized];
    });
    setIngredientSearch("");
    setVisibleCount(30);
  };

  const handleClearFilters = () => {
    setQuery("");
    setCategory("All");
    setRegion("All");
    setSelectedIngredients([]);
    setIngredientSearch("");
    setIngredientDropdownOpen(false);
    setRecipeByInventory(false);
    setVisibleCount(30);
  };

}
