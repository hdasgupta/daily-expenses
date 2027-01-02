/**
 * @file frontend/src/pages/RecipeMaster/RecipeMaster.jsx
 * @description React page component for Recipe Master.
 * @exports RecipeMaster
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useGlobalLocationFilter } from "../../hooks/useGlobalLocationFilter";
import { flushSync } from "react-dom";
import RequiredStar from "../../components/RequiredStar/RequiredStar";
import { usePersistedModalState } from "../../hooks/usePersistedModalState";
import { useAnimatedPresence } from "../../hooks/useAnimatedPresence";
import {
  extractCategories,
  extractRegions,
} from "../../lib/recipeSearch";
import { resolveIngredientStockStatus } from "../../lib/recipeStockStatus";
import AddIngredientToMarketingModal from "../../components/AddIngredientToMarketingModal/AddIngredientToMarketingModal";
import RecipeLastStockOutModal from "../../components/RecipeLastStockOutModal/RecipeLastStockOutModal";
import Modal from "../../components/Modal/Modal";
import RecipeYouTubeVideo from "../../components/RecipeYouTubeVideo/RecipeYouTubeVideo";
import { useCollapsibleState } from "../../hooks/useCollapsiblePreference";
import {
  AlertTriangle,
  BookOpen,
  CalendarClock,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Clock3,
  Copy,
  Download,
  MapPin,
  PackageMinus,
  Plus,
  RefreshCw,
  Search,
  ShoppingBasket,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  X,
} from "lucide-react";
import { api, showToast } from "../../lib/api";
import { saveOrOpenBlob } from "../../lib/download";
import { buildRecipeMasterHtml } from "../../lib/recipeMasterHtml";
import {
  describeAutoMatchReason,
  fetchLocationsWithGps,
  formatLocationOptionLabel,
  getCurrentGpsPosition,
  isValidCoordinates,
  recordLocationSelection,
} from "../../lib/locationTracker";
import { formatDateKolkata, isOneWeekOldOrOlder, todayKolkata } from "../../utils/dates.js";
import { useOfflineStatus } from "../../hooks/useOfflineStatus";
import "../DailyDiet/dietChart.css";

import {
  ING_META_CACHE_KEY,
  LOCAL_RECIPE_USAGE_KEY,
  RECIPES_CACHE_KEY,
  RECIPE_MASTER_PREFS_KEY,
  RecipeDetails,
  incrementLocalRecipeUsage,
  readCachedIngMeta,
  readCachedRecipesList,
  readCachedRecipesPage,
  writeCachedRecipesPage,
  clearCachedRecipesPage,
  readLocalRecipeMasterPrefs,
  readLocalRecipeUsage,
  renderMainStockBadge,
  writeLocalRecipeMasterPrefs,
} from "./recipeMasterCache";
import { AddToDietChartModal, MEAL_OPTIONS } from "./AddToDietChartModal";
import { usePlannedStockOutModal } from "./usePlannedStockOutModal";
import { RecipeMasterModals } from "./RecipeMasterModals";

export default function RecipeMaster({ user }) {
  const isOffline = useOfflineStatus();
  const roleLower = String(user?.role || "")
    .trim()
    .toLowerCase();
  const isManagerOrAdmin = roleLower === "admin" || roleLower === "manager";
  const canEditIngredientImportance =
    roleLower === "admin" || roleLower === "manager" || roleLower === "editor";
  const initialCachedPage = useMemo(() => readCachedRecipesPage(), []);
  const initialCachedRecipes = useMemo(
    () => (initialCachedPage?.items?.length ? initialCachedPage.items : readCachedRecipesList()),
    [initialCachedPage],
  );
  const initialIngMeta = useMemo(() => readCachedIngMeta(), []);
  const [recipes, setRecipes] = useState(initialCachedRecipes);
  const [localUsage, setLocalUsage] = useState(readLocalRecipeUsage);
  const [loading, setLoading] = useState(initialCachedRecipes.length === 0);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [plannedRecipe, setPlannedRecipe] = usePersistedModalState("plannedRecipe", null);
  const [plannedRows, setPlannedRows] = usePersistedModalState("plannedRows", []);
  const [plannedLoading, setPlannedLoading] = useState(false);
  const [plannedSaving, setPlannedSaving] = useState(false);
  const [plannedError, setPlannedError] = useState("");
  const [plannedPrefillDate, setPlannedPrefillDate] = usePersistedModalState(
    "plannedPrefillDate",
    "",
  );
  const [copySourceRecipe, setCopySourceRecipe] = useState("");
  const [copyingFromRecipe, setCopyingFromRecipe] = useState(false);
  const [plannedThresholdWarning, setPlannedThresholdWarning] = usePersistedModalState(
    "plannedThresholdWarning",
    null,
  );
  const [plannedCategories, setPlannedCategories] = useState([]);
  const [plannedUnits, setPlannedUnits] = useState([]);
  const [plannedItemsByCat, setPlannedItemsByCat] = useState({});
  const [query, setQuery] = useState(() => {
    try {
      const pending = sessionStorage.getItem("voice_recipe_search");
      if (pending) {
        sessionStorage.removeItem("voice_recipe_search");
        return pending;
      }
    } catch {
      // Ignore storage errors
    }
    return "";
  });

  useEffect(() => {
    const onVoice = (event) => {
      if (event?.detail?.type === "recipe-search") {
        setQuery(String(event.detail.query || ""));
        setCategory("All");
        setVisibleCount(30);
      }
    };
    window.addEventListener("app:voice-action", onVoice);
    return () => window.removeEventListener("app:voice-action", onVoice);
  }, []);

  const [category, setCategory] = useState("All");
  const [region, setRegion] = useState("All");
  const [selectedIngredients, setSelectedIngredients] = useState([]);
  const [skippedIngredientKeys, setSkippedIngredientKeys] = useState(
    Array.isArray(initialIngMeta?.skippedKeys) ? initialIngMeta.skippedKeys : [],
  );
  const [mappedItemsByIngredient, setMappedItemsByIngredient] = useState(
    initialIngMeta?.mappedItems || {},
  );
  const [ingredientMetaLoaded, setIngredientMetaLoaded] = useState(
    Boolean(initialIngMeta?.mappedItems),
  );
  const [inStockItemIds, setInStockItemIds] = useState([]);
  const [inStockItemNames, setInStockItemNames] = useState([]);
  const [stockStatusByItemId, setStockStatusByItemId] = useState({});
  const [stockStatusByItemName, setStockStatusByItemName] = useState({});
  const [recipeByInventory, setRecipeByInventory] = useState(false);
  const [filtersCollapsed, setFiltersCollapsed] = useCollapsibleState(
    "recipe-master-filters",
    false,
  );
  const [stickyHeaderOffset, setStickyHeaderOffset] = useState(64);
  const [showFloatingFilters, setShowFloatingFilters] = useState(false);
  const filterContainerRef = useRef(null);

  useEffect(() => {
    const headerEl = document.querySelector(".site-header");
    const updateOffset = () => {
      const h = headerEl ? Math.round(headerEl.getBoundingClientRect().height || 0) : 64;
      const offset = h > 0 ? h : 64;
      setStickyHeaderOffset(offset);
      if (filterContainerRef.current) {
        const rect = filterContainerRef.current.getBoundingClientRect();
        setShowFloatingFilters(rect.bottom <= offset + 2);
      }
    };
    updateOffset();
    let ro = null;
    if (headerEl && typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(updateOffset);
      ro.observe(headerEl);
    }
    window.addEventListener("scroll", updateOffset, { passive: true, capture: true });
    window.addEventListener("resize", updateOffset);
    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener("scroll", updateOffset, { capture: true });
      window.removeEventListener("resize", updateOffset);
    };
  }, [filtersCollapsed]);

  const stickyFilterSummaryText = useMemo(() => {
    const parts = [];
    const cleanQuery = String(query || "").trim();
    if (cleanQuery) parts.push(`Search: "${cleanQuery}"`);
    if (selectedIngredients.length > 0) {
      parts.push(`Ingredients: ${selectedIngredients.join(", ")}`);
    }
    if (category && category !== "All") parts.push(`Tag: ${category}`);
    if (region && region !== "All") parts.push(`Area: ${region}`);
    if (recipeByInventory) parts.push("Recipe by Inventory");
    return parts.join(" · ");
  }, [query, selectedIngredients, category, region, recipeByInventory]);
  const [ingredientSearch, setIngredientSearch] = useState("");
  const [ingredientDropdownOpen, setIngredientDropdownOpen] = useState(false);
  const ingredientPickerRef = useRef(null);

  useEffect(() => {
    if (!ingredientDropdownOpen) return undefined;
    const handleOutsideClick = (event) => {
      if (event.target?.closest?.(".raja-widget")) return;
      if (ingredientPickerRef.current && !ingredientPickerRef.current.contains(event.target)) {
        setIngredientDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [ingredientDropdownOpen]);
  const [sortColumn, setSortColumn] = useState("usageCount");
  const [sortDirection, setSortDirection] = useState("desc");
  const [visibleCount, setVisibleCount] = useState(30);
  const [viewer, setViewer] = usePersistedModalState("viewer", null);
  const [stockOutModalOpen, setStockOutModalOpen] = usePersistedModalState(
    "stockOutModalOpen",
    false,
  );
  const [stockOutModalRecipe, setStockOutModalRecipe] = usePersistedModalState(
    "stockOutModalRecipe",
    "",
  );
  const [stockOutModalLoading, setStockOutModalLoading] = useState(false);
  const [stockOutModalData, setStockOutModalData] = usePersistedModalState(
    "stockOutModalData",
    null,
  );
  const [feedbackBusyId, setFeedbackBusyId] = useState("");
  const [ingredientImportanceBusyKey, setIngredientImportanceBusyKey] = useState("");

  const toggleRecipeFeedback = async (recipe) => {
    if (!isManagerOrAdmin) return;
    const recipeId = String(recipe?.id || "").trim();
    if (!recipeId || feedbackBusyId === recipeId) return;
    const current = ["like", "dislike"].includes(recipe?.feedback) ? recipe.feedback : "none";
    const nextStatus = current === "none" ? "like" : current === "like" ? "dislike" : "none";

    setFeedbackBusyId(recipeId);
    setRecipes((prev) =>
      prev.map((r) => (String(r.id) === recipeId ? { ...r, feedback: nextStatus } : r)),
    );
    try {
      await api("/recipes/feedback", {
        method: "PUT",
        body: JSON.stringify({
          recipeId,
          recipeName: recipe.name || "",
          status: nextStatus,
        }),
        silent: true,
      });
    } catch (err) {
      setRecipes((prev) =>
        prev.map((r) => (String(r.id) === recipeId ? { ...r, feedback: current } : r)),
      );
      showToast(err?.message || "Failed to update recipe feedback.", "error");
    } finally {
      setFeedbackBusyId("");
    }
  };

  const handleToggleIngredientImportance = async (
    targetRecipe,
    ingredient,
    ingKey,
    mapped,
    nextImportance,
  ) => {
    if (!canEditIngredientImportance || !targetRecipe?.id || !ingKey) return;
    const recipeId = String(targetRecipe.id).trim();
    const busyToken = `${recipeId}:${ingKey}`;
    if (ingredientImportanceBusyKey === busyToken) return;

    const applyPatchToRecipe = (r, nextRoles, nextIngredients) => {
      if (!r || String(r.id) !== recipeId) return r;
      return {
        ...r,
        ingredientRoles: nextRoles,
        ingredients: nextIngredients,
      };
    };

    const prevRoles = { ...(targetRecipe.ingredientRoles || {}) };
    const optimisticRoles = { ...prevRoles };
    if (nextImportance === "main" || nextImportance === "optional") {
      optimisticRoles[ingKey] = nextImportance;
    } else {
      delete optimisticRoles[ingKey];
    }
    const prevIngredients = Array.isArray(targetRecipe.ingredients) ? targetRecipe.ingredients : [];
    const optimisticIngredients = prevIngredients.map((ing) => {
      const k = String(ing?.name || "")
        .trim()
        .toLowerCase()
        .replace(/\s+/g, " ");
      if (k !== ingKey) return ing;
      if (nextImportance === "main" || nextImportance === "optional") {
        return { ...ing, importance: nextImportance };
      }
      const { importance: _drop, ...restIng } = ing;
      return restIng;
    });

    setIngredientImportanceBusyKey(busyToken);
    setRecipes((prev) =>
      prev.map((r) => applyPatchToRecipe(r, optimisticRoles, optimisticIngredients)),
    );
    setViewer((prev) => applyPatchToRecipe(prev, optimisticRoles, optimisticIngredients));

    try {
      const res = await api(`/recipes/${encodeURIComponent(recipeId)}/ingredient-importance`, {
        method: "PUT",
        body: JSON.stringify({
          ingredientKey: ingKey,
          ingredientName: ingredient?.name || "",
          importance: nextImportance,
          itemId: mapped?.itemId ?? null,
          itemName: mapped?.itemName || "",
        }),
        silent: true,
      });
      const savedRoles =
        res?.ingredientRoles && typeof res.ingredientRoles === "object"
          ? res.ingredientRoles
          : optimisticRoles;
      const savedIngredients = Array.isArray(res?.ingredients)
        ? res.ingredients
        : optimisticIngredients;

      setRecipes((prev) => prev.map((r) => applyPatchToRecipe(r, savedRoles, savedIngredients)));
      setViewer((prev) => applyPatchToRecipe(prev, savedRoles, savedIngredients));
      clearCachedRecipesPage();

      const label = mapped?.itemName || ingredient?.name || "Ingredient";
      if (nextImportance === "main") {
        showToast("success", `Marked "${label}" as Main ingredient.`);
      } else if (nextImportance === "optional") {
        showToast("success", `Marked "${label}" as Optional ingredient.`);
      } else {
        showToast("success", `Cleared Main/Optional tag for "${label}".`);
      }
    } catch (err) {
      setRecipes((prev) => prev.map((r) => applyPatchToRecipe(r, prevRoles, prevIngredients)));
      setViewer((prev) => applyPatchToRecipe(prev, prevRoles, prevIngredients));
      showToast("error", err?.message || "Failed to save ingredient classification.");
    } finally {
      setIngredientImportanceBusyKey("");
    }
  };

  useEffect(() => {
    if (!stockOutModalOpen) return;
    const name = String(stockOutModalRecipe || "").trim();
    if (!name) return;
    let cancelled = false;
    setStockOutModalLoading((prev) => prev || !stockOutModalData);
    api(
      `/inventory/recipe-last-stock-out?includePlanned=false&recipeName=${encodeURIComponent(name)}`,
      {
        silent: true,
      },
    )
      .then((res) => {
        if (!cancelled) setStockOutModalData(res || null);
      })
      .catch(() => {
        if (!cancelled) setStockOutModalData((prev) => prev || null);
      })
      .finally(() => {
        if (!cancelled) setStockOutModalLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [stockOutModalOpen, stockOutModalRecipe]);

  const {
    plannedItemSelectRefs,
    openPlannedStockOut,
    copyableRecipeGroups,
    copyPlannedFromRecipe,
    prefillPlannedFromLastStockOut,
    submitPlannedStockOut,
    savePlannedStockOut,
    openLastStockOut,
    closeLastStockOut,
  } = usePlannedStockOutModal({
    copySourceRecipe, plannedCategories, plannedItemsByCat, plannedRecipe,
    plannedRows, plannedUnits, recipes, setCopySourceRecipe,
    setCopyingFromRecipe, setPlannedCategories, setPlannedError, setPlannedItemsByCat,
    setPlannedLoading, setPlannedPrefillDate, setPlannedRecipe, setPlannedRows,
    setPlannedSaving, setPlannedThresholdWarning, setPlannedUnits, setRecipes,
    setStockOutModalData, setStockOutModalOpen, setStockOutModalRecipe,
  });
  const [currentCoords, setCurrentCoords] = useState(null);
  const [marketingCategories, setMarketingCategories] = useState([]);
  const [marketingLocations, setMarketingLocations] = useState([]);
  const [marketingUnits, setMarketingUnits] = useState([]);
  const [marketingHistoryRows, setMarketingHistoryRows] = useState([]);
  const [addIngredient, setAddIngredient] = usePersistedModalState("addIngredient", null);
  const [addingToMarketing, setAddingToMarketing] = useState(false);
  const [chartRecipe, setChartRecipe] = usePersistedModalState("chartRecipe", null);
  const [addingToChart, setAddingToChart] = useState(false);
  const [chartError, setChartError] = useState("");
  const [locations, setLocations] = useState([]);
  const sentinelRef = useRef(null);
  const prefsHydratedRef = useRef(false);
  const hasVoiceSearchOnMountRef = useRef(Boolean(query));

  // Hydrate saved search text, selected ingredients, and category for the user
  useEffect(() => {
    let active = true;
    const localPrefs = readLocalRecipeMasterPrefs(user?.id);
    if (localPrefs) {
      if (!hasVoiceSearchOnMountRef.current && typeof localPrefs.searchText === "string") {
        setQuery(localPrefs.searchText);
      }
      if (Array.isArray(localPrefs.selectedIngredients)) {
        setSelectedIngredients(localPrefs.selectedIngredients);
      }
      if (typeof localPrefs.category === "string" && localPrefs.category) {
        setCategory(localPrefs.category);
      }
      if (typeof localPrefs.region === "string" && localPrefs.region) {
        setRegion(localPrefs.region);
      }
    }

    api("/recipe-master/preferences", { silent: true })
      .then((prefs) => {
        if (!active || !prefs || typeof prefs !== "object") return;
        if (!hasVoiceSearchOnMountRef.current && typeof prefs.searchText === "string") {
          setQuery(prefs.searchText);
        }
        if (Array.isArray(prefs.selectedIngredients)) {
          setSelectedIngredients(prefs.selectedIngredients);
        }
        if (typeof prefs.category === "string" && prefs.category) {
          setCategory(prefs.category);
        }
        writeLocalRecipeMasterPrefs(user?.id, prefs);
      })
      .catch(() => {})
      .finally(() => {
        if (active) prefsHydratedRef.current = true;
      });

    return () => {
      active = false;
    };
  }, [user?.id]);

  // Persist search text, selected ingredients, and category whenever changed
  useEffect(() => {
    if (!prefsHydratedRef.current) return undefined;
    const payload = {
      searchText: query,
      selectedIngredients,
      category,
      region,
    };
    writeLocalRecipeMasterPrefs(user?.id, payload);
    const timer = setTimeout(() => {
      api("/recipe-master/preferences", {
        method: "PUT",
        body: JSON.stringify(payload),
        silent: true,
        silentToast: true,
      }).catch(() => {});
    }, 350);
    return () => clearTimeout(timer);
  }, [query, selectedIngredients, category, region, user?.id]);

  const [serverPage, setServerPage] = useState(1);
  const [serverTotal, setServerTotal] = useState(() => Number(initialCachedPage?.total || initialCachedRecipes.length || 0));
  const [serverHasMore, setServerHasMore] = useState(() => Boolean(initialCachedPage?.hasMore));
  const [serverLoadingMore, setServerLoadingMore] = useState(false);
  const [serverCategories, setServerCategories] = useState(() =>
    Array.isArray(initialCachedPage?.categories) && initialCachedPage.categories.length
      ? initialCachedPage.categories
      : ["All"],
  );
  const [serverRegions, setServerRegions] = useState(() =>
    Array.isArray(initialCachedPage?.regions) && initialCachedPage.regions.length
      ? initialCachedPage.regions
      : ["All"],
  );
  const liteFilterParamsRef = useRef({ query, category, region, selectedIngredients, sortColumn, sortDirection });
  liteFilterParamsRef.current = { query, category, region, selectedIngredients, sortColumn, sortDirection };

  const fetchServerRecipesPage = useCallback(
    async ({ pageNum = 1, append = false, bypassCache = false } = {}) => {
      const p = liteFilterParamsRef.current;
      const qs = new URLSearchParams({
        paginated: "1",
        page: String(pageNum),
        limit: "30",
        sortColumn: p.sortColumn || "usageCount",
        sortDirection: p.sortDirection || "desc",
      });
      if (String(p.query || "").trim()) qs.set("q", String(p.query).trim());
      if (p.category && p.category !== "All") qs.set("category", p.category);
      if (p.region && p.region !== "All") qs.set("region", p.region);
      if (Array.isArray(p.selectedIngredients) && p.selectedIngredients.length) {
        qs.set("ingredients", p.selectedIngredients.join(","));
      }
      if (bypassCache) qs.set("fresh", "1");
      const res = await api(`/recipes?${qs.toString()}`, {
        noCache: bypassCache,
        silent: append || (!bypassCache && pageNum === 1 && initialCachedRecipes.length > 0),
      });
      const items = Array.isArray(res?.items) ? res.items : [];
      setRecipes((prev) => (append ? [...prev, ...items] : items));
      setServerPage(pageNum);
      setServerTotal(Number(res?.total || items.length));
      setServerHasMore(Boolean(res?.hasMore));
      if (Array.isArray(res?.categories) && res.categories.length) setServerCategories(res.categories);
      if (Array.isArray(res?.regions) && res.regions.length) setServerRegions(res.regions);
      const isDefaultFirstPage =
        pageNum === 1 &&
        !append &&
        !String(p.query || "").trim() &&
        (!p.category || p.category === "All") &&
        (!p.region || p.region === "All") &&
        (!Array.isArray(p.selectedIngredients) || p.selectedIngredients.length === 0);
      if (isDefaultFirstPage && items.length > 0) {
        writeCachedRecipesPage(res);
      }
      return res;
    },
    [],
  );

  const loadRecipesData = useCallback(
    async ({ bypassCache = false, showSuccessToast = false } = {}) => {
      if (bypassCache) {
        setRefreshing(true);
      }
      setError("");
      // Load locations/GPS in background so Recipe Master never blocks initial render on GPS
      void fetchLocationsWithGps({ silent: true, fastInitial: true })
        .then((locBundle) => {
          if (!locBundle) return;
          if (isValidCoordinates(locBundle?.coords)) {
            setCurrentCoords(locBundle.coords);
          }
          if (Array.isArray(locBundle?.locations)) {
            setLocations(locBundle.locations);
            setMarketingLocations(locBundle.locations);
          }
        })
        .catch(() => {});

      try {
        await fetchServerRecipesPage({ pageNum: 1, append: false, bypassCache });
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
    [fetchServerRecipesPage],
  );

  const serverFilterMountedRef = useRef(false);
  useEffect(() => {
    if (!serverFilterMountedRef.current) {
      serverFilterMountedRef.current = true;
      return undefined;
    }
    const timer = setTimeout(() => {
      void fetchServerRecipesPage({ pageNum: 1, append: false }).catch(() => {});
    }, 240);
    return () => clearTimeout(timer);
  }, [query, category, region, selectedIngredients, sortColumn, sortDirection, fetchServerRecipesPage]);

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

  const categoryList = useMemo(
    () => (serverCategories.length > 1 ? serverCategories : extractCategories(recipes)),
    [recipes, serverCategories],
  );
  const regionList = useMemo(
    () => (serverRegions.length > 1 ? serverRegions : extractRegions(recipes)),
    [recipes, serverRegions],
  );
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
    const base = recipes;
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

  const totalMatchCount = !recipeByInventory ? serverTotal : filtered.length;
  const visibleRecipes = filtered;
  const hasMore = serverHasMore;

  const handleLoadMoreRecipes = useCallback(() => {
    if (!serverHasMore || serverLoadingMore) return;
    setServerLoadingMore(true);
    void fetchServerRecipesPage({ pageNum: serverPage + 1, append: true })
      .catch(() => {})
      .finally(() => setServerLoadingMore(false));
  }, [serverHasMore, serverLoadingMore, serverPage, fetchServerRecipesPage]);

  // Smart loading on scroll via IntersectionObserver + scroll fallback
  useEffect(() => {
    if (!hasMore || loading || serverLoadingMore) return undefined;
    const node = sentinelRef.current;
    if (!node || typeof IntersectionObserver === "undefined") return undefined;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          handleLoadMoreRecipes();
        }
      },
      { root: null, rootMargin: "320px 0px", threshold: 0.01 },
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, loading, serverLoadingMore, handleLoadMoreRecipes]);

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

  const sortOptions = [
    { value: "usageCount", label: "Most Used in Diet Chart" },
    { value: "name", label: "Recipe Name (A–Z)" },
    { value: "totalTime", label: "Cook + Prep Time" },
    { value: "ingredientCount", label: "Ingredient Count" },
  ];

  const handleViewRecipe = (recipe) => {
    if (recipe?.id) {
      setLocalUsage(incrementLocalRecipeUsage(recipe.id));
    }
    setViewer(recipe);
  };

  const openAddIngredient = async (ingredient, sourceRecipe = viewer) => {
    if (sourceRecipe?.id) {
      setLocalUsage(incrementLocalRecipeUsage(sourceRecipe.id));
    }
    setAddIngredient({ ...ingredient, name: String(ingredient?.name || "").trim() });
    try {
      const [categoriesResult, locBundle, unitsResult, historyResult] = await Promise.all([
        api("/meta/categories"),
        fetchLocationsWithGps({ coords: currentCoords, silent: true }),
        api("/meta/units"),
        marketingHistoryRows.length
          ? Promise.resolve(marketingHistoryRows)
          : api("/marketing-list", { silent: true }).catch(() => []),
      ]);
      if (isValidCoordinates(locBundle?.coords)) {
        setCurrentCoords(locBundle.coords);
      }
      setMarketingCategories(Array.isArray(categoriesResult) ? categoriesResult : []);
      setMarketingLocations(Array.isArray(locBundle?.locations) ? locBundle.locations : []);
      setMarketingUnits(Array.isArray(unitsResult) ? unitsResult : []);
      if (Array.isArray(historyResult)) {
        setMarketingHistoryRows(historyResult);
      }
    } catch (e) {
      showToast("error", e.message || "Unable to load marketing categories, locations and units.");
    }
  };

  const addIngredientToMarketing = async (values) => {
    const itemName = String(values.itemName || "").trim();
    if (!itemName || !values.purchaseDate || !values.locationId || !values.categoryId) {
      showToast(
        "warning",
        "Choose a date, location and category, and enter an ingredient. Quantity and unit are optional.",
      );
      return;
    }
    setAddingToMarketing(true);
    try {
      const coords = isValidCoordinates(currentCoords)
        ? currentCoords
        : await getCurrentGpsPosition({ timeout: 2500 });
      if (isValidCoordinates(coords)) {
        setCurrentCoords(coords);
      }
      const created = await api("/marketing-list", {
        method: "POST",
        body: JSON.stringify({
          categoryId: values.categoryId,
          itemId: String(values.itemId || ""),
          itemName,
          quantity: values.quantity === "" ? "" : String(values.quantity),
          unitId: String(values.unitId || ""),
          approximateCost:
            values.approximateCost === "" || values.approximateCost == null
              ? ""
              : String(values.approximateCost),
          purchaseDate: values.purchaseDate,
          locationId: values.locationId,
          latitude: coords ? coords.latitude : null,
          longitude: coords ? coords.longitude : null,
        }),
        silentToast: true,
      });
      if (created && created.id) {
        setMarketingHistoryRows((prev) => [created, ...prev]);
      }
      void recordLocationSelection(values.locationId, {
        coords,
        source: "recipe_master_ingredient",
      });
      showToast("success", `${itemName} added to the marketing list.`);
      setAddIngredient(null);
    } catch (e) {
      showToast("error", e.message || `Unable to add ${itemName} to the marketing list.`);
    } finally {
      setAddingToMarketing(false);
    }
  };

  const openAddToDietChart = async (recipe) => {
    if (recipe?.id) {
      setLocalUsage(incrementLocalRecipeUsage(recipe.id));
    }
    setChartError("");
    setChartRecipe(recipe);
    if (!locations.length) {
      try {
        const locBundle = await fetchLocationsWithGps({ coords: currentCoords, silent: true });
        if (isValidCoordinates(locBundle?.coords)) {
          setCurrentCoords(locBundle.coords);
        }
        if (Array.isArray(locBundle?.locations)) {
          setLocations(locBundle.locations);
          setMarketingLocations(locBundle.locations);
        }
      } catch {
        // Continue with available state
      }
    }
  };

  const addRecipeToDietChart = async (values) => {
    if (!chartRecipe?.id) return;
    const date = String(values.date || "").slice(0, 10);
    const locationId = String(values.locationId || "").trim();
    const meal = String(values.meal || "").trim();
    if (!date || !locationId || !meal) {
      showToast("warning", "Please choose a date, location and food taking time.");
      return;
    }
    setAddingToChart(true);
    setChartError("");
    try {
      const coords = isValidCoordinates(currentCoords)
        ? currentCoords
        : await getCurrentGpsPosition({ timeout: 2500 });
      if (isValidCoordinates(coords)) {
        setCurrentCoords(coords);
      }
      await api("/diet-chart", {
        method: "POST",
        body: JSON.stringify({
          date,
          locationId,
          meal,
          recipeId: chartRecipe.id,
          servings: Math.max(0.25, Number(values.servings) || Number(chartRecipe.servings) || 2),
          latitude: coords ? coords.latitude : null,
          longitude: coords ? coords.longitude : null,
        }),
      });
      void recordLocationSelection(locationId, { coords, source: "recipe_master_chart_add" });
      showToast("success", `${chartRecipe.name} added to ${meal} on ${formatDateKolkata(date)}.`);
      setChartError("");
      setChartRecipe(null);
    } catch (e) {
      const msg = e.message || `Unable to add ${chartRecipe.name} to the diet chart.`;
      setChartError(msg);
      showToast("error", msg);
    } finally {
      setAddingToChart(false);
    }
  };

  return (
    <main className="diet-page">
      <div className="page-heading">
        <div>
          <h1>Recipe Master</h1>
          <p>
            Browse, search, and manage recipes with ingredients, cooking steps, and approximate
            costs.
          </p>
        </div>
        <div className="form-actions">
          <button
            type="button"
            className="diet-secondary"
            style={{ display: "inline-flex", alignItems: "center", gap: 6, flexShrink: 0 }}
            disabled={isOffline || loading || refreshing}
            onClick={() => void loadRecipesData({ bypassCache: true, showSuccessToast: true })}
            title={isOffline ? "Unavailable offline" : "Refresh recipes"}
            aria-label="Refresh recipes"
          >
            <RefreshCw size={15} className={refreshing ? "spin" : ""} />
            {refreshing ? "Refreshing…" : "Refresh"}
          </button>
          <button
            type="button"
            className="diet-secondary"
            style={{ display: "inline-flex", alignItems: "center", gap: 6, flexShrink: 0 }}
            disabled={isOffline || loading || !filtered.length}
            onClick={() => {
              try {
                const html = buildRecipeMasterHtml({
                  recipes: filtered,
                  filterSummary: stickyFilterSummaryText || "",
                });
                const blob = new Blob([html], { type: "text/html;charset=utf-8" });
                const stamp = new Date().toISOString().slice(0, 10);
                void saveOrOpenBlob(blob, `recipe-master-${stamp}.html`);
                showToast("success", `Exported ${filtered.length} recipes to interactive HTML.`);
              } catch (err) {
                showToast("error", err?.message || "Failed to export Recipe Master HTML.");
              }
            }}
            title={isOffline ? "Unavailable offline" : `Download ${filtered.length} recipe(s) as offline interactive HTML`}
          >
            <Download size={15} />
            Download HTML
          </button>
        </div>
      </div>
      {showFloatingFilters ? (
        <div className="recipe-sticky-filter-banner" style={{ top: `${stickyHeaderOffset}px` }}>
          <Search size={15} />
          <span>{stickyFilterSummaryText || "All recipes · Search & Filters"}</span>
        </div>
      ) : null}
      {error && <div className="diet-error">{error}</div>}
      <div
        ref={filterContainerRef}
        className="diet-search-container card"
        style={{ padding: "12px 14px", marginBottom: 14 }}
      >
        <button
          type="button"
          className="collapsible-form-toggle"
          aria-expanded={!filtersCollapsed}
          onClick={() => setFiltersCollapsed((v) => !v)}
          style={!filtersCollapsed ? { marginBottom: 10 } : undefined}
        >
          <span className="collapsible-form-toggle-left">
            <Search size={16} />
            <span>Search &amp; Filters</span>
          </span>
          <span className="collapsible-form-toggle-left">
            {filtersCollapsed && stickyFilterSummaryText ? (
              <span className="collapsible-form-toggle-hint">{stickyFilterSummaryText}</span>
            ) : null}
            {filtersCollapsed ? <ChevronRight size={17} /> : <ChevronDown size={17} />}
          </span>
        </button>
        {!filtersCollapsed ? (
          <>
            <label className="diet-search">
              <Search size={17} />
              <input
                value={query}
                onChange={(e) => handleQueryChange(e.target.value)}
                placeholder="Search recipe, ingredient, category or region…"
              />
              {query && (
                <button
                  type="button"
                  className="diet-search-clear"
                  onClick={() => handleQueryChange("")}
                  aria-label="Clear search"
                  title="Clear search"
                >
                  <X size={16} />
                </button>
              )}
              <span className="diet-search-badge">
                {totalMatchCount} {totalMatchCount === 1 ? "recipe" : "recipes"}
              </span>
            </label>
            <div className="diet-ingredient-picker" ref={ingredientPickerRef}>
              <div className="diet-ingredient-input-row">
                <ShoppingBasket size={16} />
                <input
                  type="text"
                  value={ingredientSearch}
                  onFocus={() => setIngredientDropdownOpen(true)}
                  onChange={(e) => {
                    setIngredientSearch(e.target.value);
                    setIngredientDropdownOpen(true);
                  }}
                  placeholder="Choose ingredients (e.g., Potato, Onion, Sooji)…"
                  aria-label="Filter recipes by ingredients"
                />
                {selectedIngredients.length > 0 && (
                  <button
                    type="button"
                    className="diet-clear-filters-btn"
                    onClick={() => {
                      setSelectedIngredients([]);
                      setIngredientSearch("");
                      setVisibleCount(30);
                    }}
                  >
                    Clear ({selectedIngredients.length})
                  </button>
                )}
              </div>
              {selectedIngredients.length > 0 && (
                <div className="diet-ingredient-chips">
                  {selectedIngredients.map((ing) => (
                    <span key={ing} className="diet-ingredient-chip">
                      {ing}
                      <button
                        type="button"
                        aria-label={`Remove ${ing}`}
                        onClick={() => handleToggleIngredient(ing)}
                      >
                        <X size={13} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              {ingredientDropdownOpen && (
                <div className="diet-ingredient-dropdown">
                  {filteredIngredientOptions.length > 0 ? (
                    filteredIngredientOptions.map((itemName) => (
                      <button
                        key={itemName}
                        type="button"
                        className="diet-ingredient-option"
                        onClick={() => handleToggleIngredient(itemName)}
                      >
                        <Plus size={14} />
                        <span>{itemName}</span>
                      </button>
                    ))
                  ) : (
                    <span
                      className="diet-muted"
                      style={{ fontSize: "0.82rem", padding: "4px 6px" }}
                    >
                      No matching ingredients
                    </span>
                  )}
                </div>
              )}
            </div>
            <div className="diet-category-chips">
              {categoryList.map((cat) => (
                <button
                  type="button"
                  key={cat}
                  className={`diet-category-chip${category === cat ? " active" : ""}`}
                  onClick={() => handleCategoryChange(cat)}
                >
                  {cat}
                </button>
              ))}
            </div>
            <div
              className="diet-category-chips"
              role="tablist"
              aria-label="Filter recipes by area or state"
            >
              {regionList.map((reg) => (
                <button
                  type="button"
                  role="tab"
                  aria-selected={region === reg}
                  key={reg}
                  className={`diet-category-chip${region === reg ? " active" : ""}`}
                  onClick={() => handleRegionChange(reg)}
                >
                  {reg === "All" ? "All Areas" : reg}
                </button>
              ))}
            </div>
            <div className="diet-search-meta">
              <span>
                Showing <strong>{visibleRecipes.length}</strong> of{" "}
                <strong>{totalMatchCount}</strong> {totalMatchCount === 1 ? "recipe" : "recipes"}
                {category !== "All" ? ` in ${category}` : ""}
                {region !== "All" ? ` · ${region}` : ""}
                {selectedIngredients.length > 0 ? ` with ${selectedIngredients.join(", ")}` : ""}
                {query ? ` matching "${query}"` : ""}
                {recipeByInventory ? " · Using inventory items" : ""}
              </span>
              <div className="diet-sort-bar">
                <label
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "8px",
                    cursor: "pointer",
                    fontSize: "0.86rem",
                    fontWeight: 600,
                    whiteSpace: "nowrap",
                  }}
                  title="Show only recipes that can be prepared with items currently in Inventory"
                >
                  <span>Recipe by Inventory</span>
                  <span className="sliding-toggle">
                    <input
                      type="checkbox"
                      checked={recipeByInventory}
                      onChange={(e) => {
                        setRecipeByInventory(e.target.checked);
                        setVisibleCount(30);
                      }}
                    />
                    <span className="sliding-toggle-track" aria-hidden="true" />
                  </span>
                </label>
                {(query ||
                  category !== "All" ||
                  region !== "All" ||
                  selectedIngredients.length > 0 ||
                  recipeByInventory) && (
                  <button
                    type="button"
                    className="diet-clear-filters-btn"
                    onClick={handleClearFilters}
                  >
                    Clear filters
                  </button>
                )}
                <label className="diet-sort-label">
                  <span>Sort:</span>
                  <select
                    value={sortColumn}
                    onChange={(e) => {
                      const col = e.target.value;
                      setSortColumn(col);
                      setSortDirection(col === "usageCount" ? "desc" : "asc");
                      setVisibleCount(30);
                    }}
                  >
                    {sortOptions.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  className="diet-secondary diet-sort-dir-btn"
                  title={sortDirection === "asc" ? "Ascending order" : "Descending order"}
                  onClick={() => {
                    setSortDirection((d) => (d === "asc" ? "desc" : "asc"));
                    setVisibleCount(30);
                  }}
                >
                  {sortDirection === "asc" ? "↑ Asc" : "↓ Desc"}
                </button>
              </div>
            </div>
          </>
        ) : null}
      </div>
      {loading ? (
        <p>Loading recipes…</p>
      ) : (
        <>
          <div className="diet-recipe-list">
            {visibleRecipes.map((recipe) => {
              const usageCount = getRecipeUsageCount(recipe);
              return (
                <article className="diet-recipe-row" key={recipe.id}>
                  <div className="diet-recipe-main">
                    <strong>
                      {recipe.name}
                      {recipe.approxRecipePrice != null ? (
                        <span
                          style={{
                            marginLeft: 8,
                            fontSize: "0.82rem",
                            fontWeight: 600,
                            color: "var(--primary, #1769aa)",
                          }}
                        >
                          · ₹{Number(recipe.approxRecipePrice).toFixed(2)}
                        </span>
                      ) : null}
                    </strong>
                    <span>
                      {recipe.category} · {recipe.region} · {recipe.ingredients?.length || 0}{" "}
                      ingredients ·{" "}
                      {Number(recipe.prepMinutes || 0) + Number(recipe.cookMinutes || 0)} min
                      {usageCount > 0 && (
                        <span className="diet-usage-badge" style={{ marginLeft: 6 }}>
                          {usageCount}x
                        </span>
                      )}
                      {(() => {
                        const roles = recipe.ingredientRoles || {};
                        let mCnt = 0;
                        let oCnt = 0;
                        for (const ing of recipe.ingredients || []) {
                          const k = String(ing?.name || "")
                            .trim()
                            .toLowerCase()
                            .replace(/\s+/g, " ");
                          const mappedInfo = mappedItemsByIngredient?.[k];
                          if (!mappedInfo?.itemId && !mappedInfo?.itemName) continue;
                          const imp = roles[k] || ing?.importance || "";
                          if (imp === "main") mCnt += 1;
                          else if (imp === "optional") oCnt += 1;
                        }
                        if (!mCnt && !oCnt) return null;
                        return (
                          <>
                            {mCnt > 0 && (
                              <span className="diet-ing-role-badge is-main" style={{ marginLeft: 6 }}>
                                {mCnt} Main
                              </span>
                            )}
                            {oCnt > 0 && (
                              <span className="diet-ing-role-badge is-optional" style={{ marginLeft: 6 }}>
                                {oCnt} Optional
                              </span>
                            )}
                          </>
                        );
                      })()}
                      {recipe._ingredientMatch && (
                        <span
                          className={`diet-match-badge diet-match-badge--${
                            recipe._ingredientMatch.tier === 1
                              ? "exact"
                              : recipe._ingredientMatch.tier === 2
                                ? "cooked"
                                : "partial"
                          }`}
                          style={{ marginLeft: 6 }}
                          title={`Matched: ${recipe._ingredientMatch.matchedNames.join(", ")}`}
                        >
                          {recipe._ingredientMatch.tier === 1
                            ? `Exact match (${recipe._ingredientMatch.matchedCount}/${recipe._ingredientMatch.totalSelected})`
                            : recipe._ingredientMatch.tier === 2
                              ? `Cooked match (${recipe._ingredientMatch.matchedCount}/${recipe._ingredientMatch.totalSelected})`
                              : `Partial match (${recipe._ingredientMatch.matchedCount}/${recipe._ingredientMatch.totalSelected})`}
                        </span>
                      )}
                    </span>
                  </div>
                  <div className="diet-actions diet-recipe-actions-grid">
                    {(() => {
                      const neverChosen =
                        Number(recipe.usageCount || 0) <= 0 &&
                        Number(recipe.userUsageCount || 0) <= 0;
                      const fb = ["like", "dislike"].includes(recipe.feedback)
                        ? recipe.feedback
                        : "none";
                      const fbClass =
                        fb === "like" ? "is-like" : fb === "dislike" ? "is-dislike" : "is-none";
                      const fbTitle = !isManagerOrAdmin
                        ? "Disabled: only Manager or Admin can like/dislike recipes"
                        : neverChosen
                          ? "Disabled: recipe has never been chosen in Diet Chart"
                          : fb === "like"
                            ? "Liked — click to dislike"
                            : fb === "dislike"
                              ? "Disliked — click to clear"
                              : "No answer — click to like";
                      return (
                        <button
                          type="button"
                          className={`icon-button diet-recipe-feedback-btn ${fbClass}`}
                          disabled={
                            !isManagerOrAdmin || neverChosen || feedbackBusyId === String(recipe.id)
                          }
                          title={fbTitle}
                          aria-label={fbTitle}
                          onClick={() => void toggleRecipeFeedback(recipe)}
                        >
                          {fb === "dislike" ? <ThumbsDown size={17} /> : <ThumbsUp size={17} />}
                        </button>
                      );
                    })()}
                    <button
                      type="button"
                      className="icon-button diet-add-chart-btn"
                      title={`Add ${recipe.name} to diet chart`}
                      aria-label={`Add ${recipe.name} to diet chart`}
                      onClick={() => openAddToDietChart(recipe)}
                    >
                      <CalendarClock size={18} />
                    </button>
                    {isManagerOrAdmin ? (
                      <>
                        <button
                          type="button"
                          className={`icon-button diet-recipe-stock-out-btn ${
                            recipe.hasRecentStockOut ? "has-stock-out" : "no-stock-out"
                          }`}
                          disabled={!recipe.hasRecentStockOut}
                          title={
                            recipe.hasRecentStockOut
                              ? "Recent stock out record available — click to view"
                              : "No recent stock out record for this recipe"
                          }
                          aria-label={`Last stock out items for ${recipe.name}`}
                          onClick={() => void openLastStockOut(recipe)}
                        >
                          <PackageMinus size={18} />
                        </button>
                        <button
                          type="button"
                          className={`icon-button diet-planned-stock-out-btn ${
                            recipe.hasPlannedStockOut ? "has-planned" : ""
                          }`.trim()}
                          title={
                            recipe.hasPlannedStockOut
                              ? "Edit planned stock-out items for upcoming diet list"
                              : "Register planned stock-out items for upcoming diet list"
                          }
                          aria-label={`Planned stock-out items for ${recipe.name}`}
                          onClick={() => void openPlannedStockOut(recipe)}
                        >
                          <ClipboardList size={18} />
                        </button>
                      </>
                    ) : null}
                    <button
                      type="button"
                      className="icon-button"
                      title="View recipe"
                      aria-label={`View ${recipe.name}`}
                      onClick={() => handleViewRecipe(recipe)}
                    >
                      <BookOpen size={18} />
                    </button>
                  </div>
                </article>
              );
            })}
            {!filtered.length && (
              <div className="diet-empty">
                {query || category !== "All" || region !== "All" || selectedIngredients.length > 0
                  ? "No recipes match your search criteria."
                  : "No recipes found in the static catalogue."}
              </div>
            )}
          </div>
          {hasMore && (
            <div ref={sentinelRef} className="diet-scroll-sentinel">
              <span className="diet-scroll-loader">
                Loading more recipes ({visibleRecipes.length} of {totalMatchCount})…
              </span>
              <button
                type="button"
                className="diet-secondary"
                disabled={serverLoadingMore}
                onClick={handleLoadMoreRecipes}
              >
                {serverLoadingMore
                  ? "Loading…"
                  : `Load more (${Math.max(0, totalMatchCount - visibleRecipes.length)} remaining)`}
              </button>
            </div>
          )}
          {!hasMore && totalMatchCount > 30 && (
            <div className="diet-scroll-end">All {totalMatchCount} recipes loaded</div>
          )}
        </>
      )}
      <RecipeDetails
        recipe={viewer}
        onClose={() => setViewer(null)}
        onAddIngredient={openAddIngredient}
        onAddToDietChart={openAddToDietChart}
        mappedItemsByIngredient={mappedItemsByIngredient}
        inStockItemIdSet={inStockItemIdSet}
        inStockItemNameSet={inStockItemNameSet}
        stockStatusByItemId={stockStatusByItemId}
        stockStatusByItemName={stockStatusByItemName}
        canEditIngredientImportance={canEditIngredientImportance}
        ingredientImportanceBusyKey={ingredientImportanceBusyKey}
        onToggleIngredientImportance={handleToggleIngredientImportance}
      />
      <RecipeMasterModals
        copyPlannedFromRecipe={copyPlannedFromRecipe}
        copySourceRecipe={copySourceRecipe}
        copyableRecipeGroups={copyableRecipeGroups}
        copyingFromRecipe={copyingFromRecipe}
        plannedCategories={plannedCategories}
        plannedError={plannedError}
        plannedItemSelectRefs={plannedItemSelectRefs}
        plannedItemsByCat={plannedItemsByCat}
        plannedLoading={plannedLoading}
        plannedPrefillDate={plannedPrefillDate}
        plannedRecipe={plannedRecipe}
        plannedRows={plannedRows}
        plannedSaving={plannedSaving}
        plannedThresholdWarning={plannedThresholdWarning}
        plannedUnits={plannedUnits}
        prefillPlannedFromLastStockOut={prefillPlannedFromLastStockOut}
        savePlannedStockOut={savePlannedStockOut}
        setCopySourceRecipe={setCopySourceRecipe}
        setPlannedError={setPlannedError}
        setPlannedRecipe={setPlannedRecipe}
        setPlannedRows={setPlannedRows}
        setPlannedThresholdWarning={setPlannedThresholdWarning}
        stockStatusByItemId={stockStatusByItemId}
        submitPlannedStockOut={submitPlannedStockOut}
      />
      <RecipeLastStockOutModal
        open={stockOutModalOpen}
        loading={stockOutModalLoading}
        data={stockOutModalData}
        recipeName={stockOutModalRecipe}
        onClose={closeLastStockOut}
      />
      <AddIngredientToMarketingModal
        ingredient={addIngredient}
        categories={marketingCategories}
        locations={marketingLocations}
        units={marketingUnits}
        marketingRows={marketingHistoryRows}
        onClose={() => setAddIngredient(null)}
        onSubmit={addIngredientToMarketing}
        saving={addingToMarketing}
      />
      <AddToDietChartModal
        recipe={chartRecipe}
        locations={locations.length ? locations : marketingLocations}
        onClose={() => {
          setChartRecipe(null);
          setChartError("");
        }}
        onSubmit={addRecipeToDietChart}
        saving={addingToChart}
        error={chartError}
      />
    </main>
  );
}
