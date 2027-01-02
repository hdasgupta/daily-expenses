import { isGesturesEnabled } from "../../hooks/useGesturesPreference";
import { useGlobalLocationFilter } from "../../hooks/useGlobalLocationFilter";
/**
 * @file frontend/src/pages/DietChart/DietChart.jsx
 * @description React page component for Diet Chart.
 * @exports DietChart
 */

import { useHolidayTheme } from "../../hooks/useHolidayTheme";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import RequiredStar from "../../components/RequiredStar/RequiredStar";
import { usePersistedModalState } from "../../hooks/usePersistedModalState";
import { useAnimatedPresence } from "../../hooks/useAnimatedPresence";
import { isCollapsibilityEnabled, useCollapsibleMap, useCollapsibleState } from "../../hooks/useCollapsiblePreference";
import {
  AlertTriangle,
  ArrowLeftRight,
  BookOpen,
  CalendarDays,
  Check,
  ChefHat,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Download,
  LocateFixed,
  MapPin,
  Package,
  PackageMinus,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  X,
} from "lucide-react";
import { api, downloadApiPostBlob, showToast } from "../../lib/api";
import { triggerHaptic } from "../../lib/haptics";
import { OFFLINE_QUEUE_EVENT, listOfflineJobs } from "../../lib/offlineJobQueue";
import { getOfflineCache, setOfflineCache } from "../../lib/offlineCache";
import { getAllCachedItemUnitPrices } from "../../lib/offlineWarmup";
import { getItemsByCategory, getRecipeStockOutSnapshot } from "../../lib/localDb";
import { useOfflineStatus } from "../../hooks/useOfflineStatus";
import { saveOrOpenBlob } from "../../lib/download";
import { shareOnWhatsApp } from "../../lib/whatsappShare";
import { resolveIngredientStockStatus } from "../../lib/recipeStockStatus";
import { formatInventoryAmount } from "../../lib/inventoryFormat";
import WhatsAppIcon from "../../components/WhatsAppIcon/WhatsAppIcon";
import RecipeYouTubeVideo from "../../components/RecipeYouTubeVideo/RecipeYouTubeVideo";
import KitchenModeView from "./KitchenModeView";
import PrepAheadBanner from "./PrepAheadBanner";
import {
  describeAutoMatchReason,
  fetchLocationsWithGps,
  formatLocationOptionLabel,
  getCurrentGpsPosition,
  isValidCoordinates,
  pickBestLocation,
  recordLocationSelection,
} from "../../lib/locationTracker";
import ConfirmDialog from "../../components/ConfirmDialog/ConfirmDialog";
import AddIngredientToMarketingModal from "../../components/AddIngredientToMarketingModal/AddIngredientToMarketingModal";
import RecipeLastStockOutModal from "../../components/RecipeLastStockOutModal/RecipeLastStockOutModal";
import Modal from "../../components/Modal/Modal";
import {
  formatDateKolkata,
  formatLongDateWithWeekday,
  isOneWeekOldOrOlder,
  shiftIsoDate,
  todayKolkata,
} from "../../utils/dates.js";
import { indexRecipes, extractCategories, searchAndRankRecipes } from "../../lib/recipeSearch";
import { useSwipeTransition } from "../../hooks/useSwipeTransition";
import "./dietChart.css";

const meals = ["Breakfast", "Lunch", "Evening Snacks", "Dinner"];
const LOCAL_RECIPE_USAGE_KEY = "recipe-master-usage-counts-v1";
const RECIPES_CACHE_KEY = "de_recipes_catalogue_cache_v1";
const INITIAL_PICKER_LIMIT = 120;

function readLocalRecipeUsage() {
  try {
    const raw = localStorage.getItem(LOCAL_RECIPE_USAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function incrementLocalRecipeUsage(recipeId) {
  if (!recipeId) return readLocalRecipeUsage();
  const current = readLocalRecipeUsage();
  const key = String(recipeId);
  const next = {
    ...current,
    [key]: Number(current[key] || 0) + 1,
  };
  try {
    localStorage.setItem(LOCAL_RECIPE_USAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

function readCachedRecipes() {
  try {
    const raw = sessionStorage.getItem(RECIPES_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeCachedRecipes(list) {
  try {
    if (Array.isArray(list) && list.length) {
      sessionStorage.setItem(RECIPES_CACHE_KEY, JSON.stringify(list));
    }
  } catch {
    // Ignore sessionStorage quota errors
  }
}

function resolveEntryRecipe(entry, recipesMap) {
  let r = entry?.recipe ?? entry?.recipe_snapshot ?? null;
  if (typeof r === "string") {
    try {
      r = JSON.parse(r);
    } catch {
      r = null;
    }
  }
  const fallbackId = entry?.recipeId ?? entry?.recipe_id ?? r?.id;
  const fallback = fallbackId != null ? recipesMap.get(String(fallbackId)) : null;
  if (r && typeof r === "object" && (r.name || r.title)) {
    return {
      ...(fallback || {}),
      ...r,
      name: r.name || r.title || fallback?.name || "Recipe",
      category: r.category || fallback?.category || "Recipe",
      region: r.region || fallback?.region || "Indian",
      ingredients:
        Array.isArray(r.ingredients) && r.ingredients.length
          ? r.ingredients
          : fallback?.ingredients || [],
      steps: Array.isArray(r.steps) && r.steps.length ? r.steps : fallback?.steps || [],
    };
  }
  if (fallback) return fallback;
  return {
    name: entry?.recipeName || entry?.name || "Recipe",
    category: "Recipe",
    region: "Indian",
    ingredients: [],
    steps: [],
  };
}

function renderMainStockBadge({
  ingredient,
  mapped,
  ingKey,
  stockStatusByItemId,
  stockStatusByItemName,
  inStockItemIdSet,
  inStockItemNameSet,
  servingsRatio = 1,
}) {
  const status = resolveIngredientStockStatus({
    ingredient,
    mapped,
    ingKey,
    stockStatusByItemId,
    stockStatusByItemName,
    inStockItemIdSet,
    inStockItemNameSet,
    servingsRatio,
  });
  if (!status) return <span className="diet-stock-badge not-tracked">Not Tracked</span>;
  if (status === "in_stock") return <span className="diet-stock-badge in-stock">In Stock</span>;
  if (status === "low_stock") return <span className="diet-stock-badge low-stock">Low Stock</span>;
  return <span className="diet-stock-badge out-of-stock">Out of Stock</span>;
}

function RecipeViewer({
  entry,
  recipe,
  onClose,
  onAddIngredient,
  onRegisterStockOut,
  onOpenBatchUpdateInventory,
  isLocked = false,
  canRegisterStockOut = true,
  showStockOutButton = true,
  dietChartStockOuts = [],
  mappedItemsByIngredient = {},
  inStockItemIdSet = new Set(),
  inStockItemNameSet = new Set(),
  stockStatusByItemId = {},
  stockStatusByItemName = {},
  onAddFromPicker = null,
  isAlreadyInMeal = false,
  addingSaving = false,
  recentDaysAgo = null,
}) {
  const {
    mounted,
    closing,
    value: activePair,
  } = useAnimatedPresence(entry && recipe ? { entry, recipe } : null, 190);
  if (!mounted || !activePair) return null;
  const activeEntry = activePair.entry;
  const activeRecipe = activePair.recipe;
  const closingClass = closing ? " is-closing" : "";
  const ratio =
    Number(activeEntry.servings || activeRecipe.servings || 2) / Number(activeRecipe.servings || 2);

  return (
    <div
      className={`diet-modal-backdrop${closingClass}`}
      onMouseDown={(e) => !closing && e.target === e.currentTarget && onClose()}
    >
      <section className={`diet-modal${closingClass}`}>
        <header>
          <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0, flex: 1, flexWrap: "wrap" }}>
            <h2 style={{ margin: 0 }}>{activeRecipe.name}</h2>
            {recentDaysAgo != null ? (
              <span
                className="diet-usage-badge"
                style={{
                  background: "#fef3c7",
                  color: "#78350f",
                  border: "1px solid #d97706",
                  fontWeight: 700,
                }}
              >
                Served {recentDaysAgo} {recentDaysAgo === 1 ? "day" : "days"} ago
              </span>
            ) : null}
            {activeEntry._fromPicker && onAddFromPicker ? (
              <button
                type="button"
                className={isAlreadyInMeal ? "icon-button" : "icon-button diet-picker-add-icon"}
                disabled={addingSaving || isAlreadyInMeal}
                title={
                  isAlreadyInMeal
                    ? `"${activeRecipe.name}" is already planned for ${activeEntry.meal} on this date and location`
                    : `Add ${activeRecipe.name} to ${activeEntry.meal}`
                }
                aria-label={
                  isAlreadyInMeal
                    ? `${activeRecipe.name} already added`
                    : `Add ${activeRecipe.name} to ${activeEntry.meal}`
                }
                onClick={() => onAddFromPicker(activeRecipe)}
              >
                {isAlreadyInMeal ? <Check size={15} /> : <Plus size={15} />}
              </button>
            ) : null}
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </header>
        {!activeEntry._fromPicker ? (
          <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: 10 }}>
            <button
              type="button"
              className="diet-secondary"
              disabled={isLocked || !canRegisterStockOut}
              title={
                isLocked
                  ? "Locked: 1 week old or older"
                  : !canRegisterStockOut
                    ? "Update Inventory is only available for the last 7 days"
                    : "Update inventory from last stock out of this recipe"
              }
              onClick={() => onOpenBatchUpdateInventory(activeEntry, activeRecipe)}
            >
              <PackageMinus size={15} />
              Update Inventory
            </button>
          </div>
        ) : null}
        <p className="diet-muted">
          {activeRecipe.category} · {activeRecipe.region} · Prep {activeRecipe.prepMinutes || 0} min
          · Cook {activeRecipe.cookMinutes || 0} min · Planned servings {activeEntry.servings}
          {activeRecipe.approxRecipePrice != null
            ? ` · ₹${Number(activeRecipe.approxRecipePrice).toFixed(2)}`
            : ""}
        </p>
        <h3>Ingredients</h3>
        <div className="diet-ingredients">
          {(activeRecipe.ingredients || []).map((x, i) => {
            const ingKey = String(x.name || "")
              .trim()
              .toLowerCase()
              .replace(/\s+/g, " ");
            const mapped = mappedItemsByIngredient?.[ingKey];
            const recipeLower = String(activeRecipe.name || "")
              .trim()
              .toLowerCase();
            const mealLower = String(activeEntry.meal || "")
              .trim()
              .toLowerCase();
            const mappedNameLower = String(mapped?.itemName || "")
              .trim()
              .toLowerCase()
              .replace(/\s+/g, " ");
            const matchedStockOuts = dietChartStockOuts.filter((s) => {
              if (
                String(s.recipeName || "")
                  .trim()
                  .toLowerCase() !== recipeLower
              )
                return false;
              if (
                s.foodTiming &&
                mealLower &&
                String(s.foodTiming).trim().toLowerCase() !== mealLower
              ) {
                return false;
              }
              if (mapped?.itemId && Number(s.itemId) === Number(mapped.itemId)) return true;
              const sItemLower = String(s.itemName || "")
                .trim()
                .toLowerCase()
                .replace(/\s+/g, " ");
              if (mappedNameLower && sItemLower === mappedNameLower) return true;
              return sItemLower === ingKey;
            });
            const totalStockOutQty = matchedStockOuts.reduce(
              (sum, s) => sum + Number(s.quantity || 0),
              0,
            );
            const stockOutUnit = matchedStockOuts[0]?.unitName || "";
            return (
              <div className="diet-view-ingredient" key={i}>
                <span className="diet-view-ingredient-info">
                  <span className="diet-view-ingredient-name">{x.name}</span>
                  <div className="diet-ingredient-badges">
                    {mapped?.itemName ? (
                      <span className="diet-mapped-item-tag" title={`Mapped to ${mapped.itemName}`}>
                        → {mapped.itemName}
                      </span>
                    ) : (
                      <span
                        className="diet-mapped-item-tag is-unmapped"
                        title="No mapped inventory item"
                      >
                        Unmapped
                      </span>
                    )}
                    {renderMainStockBadge({
                      ingredient: x,
                      mapped,
                      ingKey,
                      stockStatusByItemId,
                      stockStatusByItemName,
                      inStockItemIdSet,
                      inStockItemNameSet,
                      servingsRatio: ratio,
                    })}
                    {matchedStockOuts.length > 0 ? (
                      <span
                        className="diet-stock-out-badge"
                        title="Stock Out registered for this recipe"
                      >
                        Stock Out: {formatInventoryAmount(totalStockOutQty, stockOutUnit)}
                      </span>
                    ) : (
                      <span
                        className="diet-stock-out-badge is-none"
                        title="No stock out registered yet for this recipe"
                      >
                        No Stock Out
                      </span>
                    )}
                  </div>
                </span>
                <strong>
                  {[x.quantity, x.unit].filter(Boolean).join(" ") || "As needed"}
                  {x.quantity && Number.isFinite(Number(x.quantity))
                    ? ` × ${ratio.toFixed(2)}`
                    : ""}
                </strong>
                <div className="diet-view-ingredient-actions">
                  {showStockOutButton ? (
                    <button
                      type="button"
                      className={`icon-button diet-stock-out-btn${matchedStockOuts.length > 0 ? " is-registered" : ""}`}
                      disabled={isLocked || !canRegisterStockOut}
                      title={
                        isLocked
                          ? "Locked: 1 week old or older"
                          : !canRegisterStockOut
                            ? "Stock Out can only be registered for the last 7 days"
                            : `Register Stock Out for ${x.name}`
                      }
                      aria-label={`Register Stock Out for ${x.name}`}
                      onClick={() => onRegisterStockOut(x, mapped, ratio, entry, recipe)}
                    >
                      <PackageMinus size={17} />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="icon-button diet-add-marketing-item"
                    title={`Add ${x.name} to marketing list`}
                    aria-label={`Add ${x.name} to marketing list`}
                    onClick={() =>
                      onAddIngredient({
                        ...x,
                        quantity:
                          x.quantity && Number.isFinite(Number(x.quantity))
                            ? String(Number(x.quantity) * ratio)
                            : x.quantity,
                      })
                    }
                  >
                    <Plus size={17} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
        <h3>Preparation</h3>
        <ol className="diet-steps">
          {(activeRecipe.steps || []).map((x, i) => (
            <li key={i}>
              <strong>{x.section || `Step ${i + 1}`}</strong>
              <span className="diet-time">{x.minutes || 0} min</span>
              <p>{x.text}</p>
            </li>
          ))}
        </ol>
        {activeRecipe.notes && (
          <>
            <h3>Notes</h3>
            <p>{activeRecipe.notes}</p>
          </>
        )}
        <RecipeYouTubeVideo recipeName={activeRecipe.name} />
      </section>
    </div>
  );
}

export default function DietChart({ user } = {}) {
  const roleLower = String(user?.role || "")
    .trim()
    .toLowerCase();
  const isManagerOrAdmin = roleLower === "admin" || roleLower === "manager";
  const isEditor = roleLower === "editor";
  const canSubmitStockOut = isManagerOrAdmin || isEditor;
  const isProtectedForEditor = (row) => {
    if (!isEditor) return false;
    const creatorRole = String(row?.createdByRole || row?.created_by_role || "")
      .trim()
      .toLowerCase();
    return creatorRole === "admin" || creatorRole === "manager";
  };
  const [date, setDate] = useState(todayKolkata());
  const holidayInfo = useHolidayTheme(date);
  const isSelectedDateLocked = isOneWeekOldOrOlder(date);
  useEffect(() => {
    if (isSelectedDateLocked) {
      setAdding(false);
    }
  }, [isSelectedDateLocked]);
  const canRegisterIngredientStockOut =
    Boolean(date) && !isSelectedDateLocked && date <= todayKolkata();
  const globalLocation = useGlobalLocationFilter();
  const [locationId, setLocationId] = useState(() =>
    globalLocation.isLocked ? globalLocation.id : "",
  );
  useEffect(() => {
    if (!globalLocation.isLocked) return;
    userChoseLocationRef.current = true;
    setAutoLocationHint("Locked by Settings location filter");
    setLocationId((prev) => (prev === globalLocation.id ? prev : globalLocation.id));
  }, [globalLocation.isLocked, globalLocation.id]);
  const [locations, setLocations] = useState([]);
  const [currentCoords, setCurrentCoords] = useState(null);
  const [autoLocationHint, setAutoLocationHint] = useState("");
  const [detectingGps, setDetectingGps] = useState(false);
  const [entries, setEntries] = useState([]);
  const [recipes, setRecipes] = useState(readCachedRecipes);
  const [mappedItemsByIngredient, setMappedItemsByIngredient] = useState({});
  const [inStockItemIds, setInStockItemIds] = useState([]);
  const [inStockItemNames, setInStockItemNames] = useState([]);
  const [stockStatusByItemId, setStockStatusByItemId] = useState({});
  const [stockStatusByItemName, setStockStatusByItemName] = useState({});
  const [recipesLoading, setRecipesLoading] = useState(false);
  const [localUsage, setLocalUsage] = useState(readLocalRecipeUsage);
  const [localMealUsage, setLocalMealUsage] = useState({});
  const [localMealWeekdayUsage, setLocalMealWeekdayUsage] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [adding, setAdding] = usePersistedModalState("adding", false);
  const addingPresence = useAnimatedPresence(adding, 190);
  const [collapsedMeals, toggleMealCollapse] = useCollapsibleMap("diet-chart-meals");
  const [controlsCollapsed, setControlsCollapsed] = useCollapsibleState(
    "diet-chart-controls",
    false,
  );
  const [pickerLimit, setPickerLimit] = useState(INITIAL_PICKER_LIMIT);
  const [meal, setMeal] = usePersistedModalState("addingMeal", "Breakfast");
  const [query, setQuery] = usePersistedModalState("addingQuery", "");
  const [pickerCategory, setPickerCategory] = usePersistedModalState("addingPickerCategory", "All");
  const [viewer, setViewer] = usePersistedModalState("viewer", null);
  const [stockOutModalOpen, setStockOutModalOpen] = usePersistedModalState(
    "stockOutModalOpen",
    false,
  );
  const [stockOutModalMeal, setStockOutModalMeal] = useState("");
  const [stockOutModalRecipe, setStockOutModalRecipe] = usePersistedModalState(
    "stockOutModalRecipe",
    "",
  );
  const [stockOutModalLoading, setStockOutModalLoading] = useState(false);
  const [stockOutModalData, setStockOutModalData] = usePersistedModalState(
    "stockOutModalData",
    null,
  );
  const isOffline = useOfflineStatus();
  const [dietChartStockOuts, setDietChartStockOuts] = useState([]);

  useEffect(() => {
    if (!isOffline) return;
    const todayIso = todayKolkata();
    setDate((current) => (current === todayIso ? current : todayIso));
  }, [isOffline]);
  const [ingStockOutOpen, setIngStockOutOpen] = usePersistedModalState("ingStockOutOpen", false);
  const [ingStockOutForm, setIngStockOutForm] = usePersistedModalState("ingStockOutForm", {
    categoryId: "",
    itemId: "",
    quantity: "",
    unitId: "",
    notes: "",
    foodTiming: "",
    recipeName: "",
    ingredientName: "",
  });
  const [ingStockOutItems, setIngStockOutItems] = useState([]);
  const [savingIngStockOut, setSavingIngStockOut] = useState(false);
  const [batchInvOpen, setBatchInvOpen] = usePersistedModalState("batchInvOpen", false);
  const [batchInvLoading, setBatchInvLoading] = useState(false);
  const [batchInvSaving, setBatchInvSaving] = useState(false);
  const [batchInvMeta, setBatchInvMeta] = usePersistedModalState("batchInvMeta", {
    recipeName: "",
    foodTiming: "",
    notes: "",
    lastDate: null,
    source: null,
  });
  const [batchInvRows, setBatchInvRows] = usePersistedModalState("batchInvRows", []);
  const batchItemSelectRefs = useRef({});
  const batchInvRowsRef = useRef(batchInvRows);
  batchInvRowsRef.current = batchInvRows;
  const [batchItemsByCat, setBatchItemsByCat] = useState({});
  const [batchLiveStockByItemId, setBatchLiveStockByItemId] = useState({});
  const [stockWarningModal, setStockWarningModal] = usePersistedModalState(
    "stockWarningModal",
    null,
  );
  const [editServingsTarget, setEditServingsTarget] = usePersistedModalState(
    "editServingsTarget",
    null,
  );
  const [editServingsValue, setEditServingsValue] = usePersistedModalState("editServingsValue", "");
  const [editServingsSaving, setEditServingsSaving] = useState(false);
  const [removeEntryTarget, setRemoveEntryTarget] = usePersistedModalState(
    "removeEntryTarget",
    null,
  );
  const [removeEntryBusy, setRemoveEntryBusy] = useState(false);

  const resolveUnitIdForDietChartItem = (targetItemId) => {
    const idKey = String(targetItemId || "").trim();
    if (!idKey) return "";
    const matchUnit = (unitId, unitName) => {
      if (unitId && marketingUnits.some((u) => String(u.id) === String(unitId))) {
        return String(unitId);
      }
      const norm = String(unitName || "")
        .trim()
        .toLowerCase();
      if (norm) {
        const found = marketingUnits.find(
          (u) =>
            String(u.name || "")
              .trim()
              .toLowerCase() === norm,
        );
        if (found) return String(found.id);
      }
      return unitId ? String(unitId) : "";
    };
    const batchBal = batchLiveStockByItemId[idKey];
    if (batchBal) {
      const resolved = matchUnit(batchBal.unitId, batchBal.unitName);
      if (resolved) return resolved;
    }
    const statusBal = stockStatusByItemId?.[idKey];
    if (statusBal) {
      const resolved = matchUnit(statusBal.unitId, statusBal.unitName);
      if (resolved) return resolved;
    }
    const prevOut = dietChartStockOuts.find((s) => String(s.itemId || "") === idKey);
    if (prevOut) {
      const resolved = matchUnit(prevOut.unitId, prevOut.unitName);
      if (resolved) return resolved;
    }
    return "";
  };

  const ensureBatchCategoryItems = async (catId) => {
    const key = String(catId || "").trim();
    if (!key || (Array.isArray(batchItemsByCat[key]) && batchItemsByCat[key].length > 0)) return;
    let visible = [];
    try {
      const list = await api(`/meta/items/${key}`, { silent: true });
      visible = Array.isArray(list)
        ? list.filter((it) => it.show_in_inventory !== false)
        : [];
    } catch {
      visible = [];
    }
    if (!visible.length) {
      try {
        const dbItems = await getItemsByCategory(key);
        if (Array.isArray(dbItems) && dbItems.length) {
          visible = dbItems;
        }
      } catch {
        // ignore localDb errors
      }
    }
    if (!visible.length) {
      try {
        const allPrices = (await getAllCachedItemUnitPrices()) || {};
        visible = Object.values(allPrices)
          .filter((it) => String(it?.categoryId || "") === key)
          .map((it) => ({
            id: it.itemId,
            name: it.itemName || `Item #${it.itemId}`,
            category_id: it.categoryId,
            unit_id: it.unitId || null,
            show_in_inventory: true,
          }));
      } catch {
        // ignore fallback cache errors
      }
    }
    setBatchItemsByCat((prev) => ({
      ...prev,
      [key]: visible.length ? visible : Array.isArray(prev[key]) ? prev[key] : [],
    }));
  };

  const getOfflineCachedBalances = useCallback(async () => {
    const hit =
      (await getOfflineCache("inventory:latest-balances:all")) ||
      (await getOfflineCache("inventory:latest-balances:in_stock")) ||
      (await getOfflineCache("inventory:latest-balances:low_stock")) ||
      (await getOfflineCache("inventory:latest-balances"));
    return hit?.data && typeof hit.data === "object" ? hit.data : null;
  }, []);

  const getOfflineTodayStockOutForRecipe = useCallback(
    async (recName, mealName = "", catsList = []) => {
      const targetDate = String(date || todayKolkata()).slice(0, 10);
      const recLower = String(recName || "").trim().toLowerCase();
      const mealLower = String(mealName || "").trim().toLowerCase();
      const targetLoc = locationId ? String(locationId) : "";
      const catsSource = Array.isArray(catsList) && catsList.length ? catsList : marketingCategories;

      const resolveCatId = (rawCatId, rawCatName) => {
        if (rawCatId) return String(rawCatId);
        const normName = String(rawCatName || "").trim().toLowerCase();
        if (!normName) return "";
        const found = (catsSource || []).find(
          (c) => String(c.name || "").trim().toLowerCase() === normName,
        );
        return found ? String(found.id) : "";
      };

      const matched = [];
      const seen = new Set();

      const addItem = (item) => {
        const itemId = String(item.itemId || "").trim();
        if (!itemId || seen.has(itemId)) return;
        seen.add(itemId);
        matched.push(item);
      };

      // 1. Read today's cached stock-out transactions (populated by warmup & Inventory page)
      try {
        const txnHit = await getOfflineCache(`inventory:latest-txns:${targetDate}:stock_out`);
        const rawData = txnHit?.data;
        const txnRows = Array.isArray(rawData)
          ? rawData
          : Array.isArray(rawData?.rows)
            ? rawData.rows
            : [];
        for (const r of txnRows) {
          const rRecipe = String(r.recipe_name || r.recipeName || "").trim().toLowerCase();
          if (!rRecipe || rRecipe !== recLower) continue;
          const rMeal = String(r.food_timing || r.foodTiming || "").trim().toLowerCase();
          if (mealLower && rMeal && rMeal !== mealLower) continue;
          const rLoc = r.location_id != null ? String(r.location_id) : "";
          if (targetLoc && rLoc && rLoc !== targetLoc) continue;
          addItem({
            itemId: Number(r.item_id || r.itemId),
            itemName: r.item_name || r.itemName || "",
            categoryId: resolveCatId(r.category_id || r.categoryId, r.category_name || r.categoryName),
            categoryName: r.category_name || r.categoryName || "",
            quantity: Number(r.quantity || 0),
            unitId: r.unit_id || r.unitId || null,
            unitName: r.unit_name || r.unitName || "",
            foodTiming: r.food_timing || r.foodTiming || "",
            recipeName: r.recipe_name || r.recipeName || "",
          });
        }
      } catch {
        // ignore cache read errors
      }

      // 2. Also include dietChartStockOuts (includes today's diet-chart stock-outs + offline queued entries)
      for (const s of dietChartStockOuts || []) {
        const sRecipe = String(s.recipeName || "").trim().toLowerCase();
        if (!sRecipe || sRecipe !== recLower) continue;
        const sMeal = String(s.foodTiming || "").trim().toLowerCase();
        if (mealLower && sMeal && sMeal !== mealLower) continue;
        addItem({
          itemId: Number(s.itemId),
          itemName: s.itemName || "",
          categoryId: resolveCatId(s.categoryId, s.categoryName),
          categoryName: s.categoryName || "",
          quantity: Number(s.quantity || 0),
          unitId: s.unitId || null,
          unitName: s.unitName || "",
          foodTiming: s.foodTiming || "",
          recipeName: s.recipeName || "",
        });
      }

      let cachedPrices = {};
      try {
        cachedPrices = (await getAllCachedItemUnitPrices()) || {};
      } catch {
        cachedPrices = {};
      }

      const normUnitKey = (u) => {
        const s = String(u || "")
          .trim()
          .toLowerCase()
          .replace(/[^a-z]/g, "");
        if (["g", "gm", "gms", "gram", "grams"].includes(s)) return "g";
        if (["kg", "kgs", "kilo", "kilos", "kilogram", "kilograms"].includes(s)) return "kg";
        if (["ml", "milliliter", "millilitre", "milliliters", "millilitres"].includes(s)) return "ml";
        if (["l", "ltr", "ltrs", "liter", "liters", "litre", "litres"].includes(s)) return "l";
        if (["pc", "pcs", "piece", "pieces", "no", "nos", "unit", "units"].includes(s)) return "pc";
        return s;
      };

      const computeOfflineApproxPrice = (item) => {
        if (item.approxPrice != null && Number.isFinite(Number(item.approxPrice))) {
          return Number(item.approxPrice);
        }
        const qty = Number(item.quantity || 0);
        if (!(qty > 0)) return null;
        const priceInfo = cachedPrices[String(item.itemId)];
        if (!priceInfo) return null;

        let unitRate = Number(priceInfo.latestPricePerUnit);
        if (!(Number.isFinite(unitRate) && unitRate > 0)) {
          const totalCost = Number(priceInfo.latestTotalCost);
          const latestQty = Number(priceInfo.latestQuantity);
          if (Number.isFinite(totalCost) && totalCost > 0 && Number.isFinite(latestQty) && latestQty > 0) {
            unitRate = totalCost / latestQty;
          }
        }
        if (!(Number.isFinite(unitRate) && unitRate > 0)) return null;

        const fromU = normUnitKey(item.unitName);
        const toU = normUnitKey(priceInfo.latestUnitName);
        let convertedQty = qty;
        if (fromU && toU && fromU !== toU) {
          if (fromU === "g" && toU === "kg") convertedQty = qty / 1000;
          else if (fromU === "kg" && toU === "g") convertedQty = qty * 1000;
          else if (fromU === "ml" && toU === "l") convertedQty = qty / 1000;
          else if (fromU === "l" && toU === "ml") convertedQty = qty * 1000;
        }
        return Math.round(convertedQty * unitRate * 100) / 100;
      };

      const enrichedItems = matched.map((it, idx) => {
        const priceInfo = cachedPrices[String(it.itemId)] || null;
        return {
          ...it,
          id: it.id || `offline-so-${it.itemId}-${idx}`,
          itemName: it.itemName || priceInfo?.itemName || `Item #${it.itemId}`,
          categoryName: it.categoryName || priceInfo?.categoryName || "",
          approxPrice: computeOfflineApproxPrice(it),
        };
      });

      return {
        date: targetDate,
        recipeName: recName,
        foodTiming: mealName || enrichedItems[0]?.foodTiming || "",
        source: "offline_today_cache",
        items: enrichedItems,
      };
    },
    [date, locationId, dietChartStockOuts],
  );

  useEffect(() => {
    if (!batchInvOpen) return;
    const recName = String(batchInvMeta?.recipeName || "").trim();
    const mealName = String(batchInvMeta?.foodTiming || "").trim();
    if (!recName) return;

    let cancelled = false;
    const existingRows = Array.isArray(batchInvRowsRef.current) ? batchInvRowsRef.current : [];
    const shouldPopulateRows = existingRows.length === 0;
    if (shouldPopulateRows) {
      setBatchInvLoading(true);
    }

    (async () => {
      try {
        const lastQs = new URLSearchParams({ recipeName: recName });
        if (locationId) lastQs.set("locationId", locationId);
        const balQs = new URLSearchParams();
        if (locationId) balQs.set("locationId", locationId);
        const offlineNow = isOffline || (typeof navigator !== "undefined" && navigator.onLine === false);
        const recKey = recName.toLowerCase();
        const getCachedLastStockOut = async () => {
          try {
            const dbSnap = await getRecipeStockOutSnapshot(recName, locationId);
            if (Array.isArray(dbSnap?.items) && dbSnap.items.length) return dbSnap;
          } catch {
            // ignore localDb errors
          }
          const hitLoc = locationId
            ? await getOfflineCache(`inventory:recipe-last-stock-out:${recKey}:${locationId}`)
            : null;
          if (Array.isArray(hitLoc?.data?.items) && hitLoc.data.items.length) return hitLoc.data;
          const hitBase = await getOfflineCache(`inventory:recipe-last-stock-out:${recKey}`);
          if (Array.isArray(hitBase?.data?.items) && hitBase.data.items.length) return hitBase.data;
          const hitPlanned = await getOfflineCache(`inventory:recipe-planned-stock-out:${recKey}`);
          if (Array.isArray(hitPlanned?.data?.items) && hitPlanned.data.items.length) {
            return {
              ...hitPlanned.data,
              source: hitPlanned.data.source || "recipe_planned",
            };
          }
          return hitLoc?.data || hitBase?.data || hitPlanned?.data || null;
        };

        const plannedQs = new URLSearchParams({ recipeName: recName });
        const [cats, uList, fetchedLastRes, fetchedPlannedRes, fetchedBalRes] = await Promise.all([
          marketingCategories.length
            ? Promise.resolve(marketingCategories)
            : api("/meta/categories", { silent: true }).catch(() => []),
          marketingUnits.length
            ? Promise.resolve(marketingUnits)
            : api("/meta/units", { silent: true }).catch(() => []),
          api(`/inventory?mode=recipe-last-stock-out&${lastQs.toString()}`, {
            silent: true,
          })
            .then(async (res) => {
              if (!offlineNow && res && typeof res === "object") {
                await setOfflineCache(`inventory:recipe-last-stock-out:${recKey}`, res);
                if (locationId) {
                  await setOfflineCache(`inventory:recipe-last-stock-out:${recKey}:${locationId}`, res);
                }
              }
              return res;
            })
            .catch(() => null),
          api(`/inventory?mode=recipe-planned-stock-out&${plannedQs.toString()}`, {
            silent: true,
          })
            .then(async (res) => {
              if (!offlineNow && res && typeof res === "object") {
                await setOfflineCache(`inventory:recipe-planned-stock-out:${recKey}`, res);
              }
              return res;
            })
            .catch(() => null),
          offlineNow
            ? Promise.resolve(null)
            : api(`/inventory?${balQs.toString()}`, { silent: true }).catch(() => null),
        ]);
        const hasItems = (obj) => Array.isArray(obj?.items) && obj.items.length > 0;
        const cachedLastRes = hasItems(fetchedLastRes)
          ? fetchedLastRes
          : hasItems(fetchedPlannedRes)
            ? { ...fetchedPlannedRes, source: fetchedPlannedRes.source || "recipe_planned" }
            : await getCachedLastStockOut();
        const todayOfflineRes = !hasItems(cachedLastRes)
          ? await getOfflineTodayStockOutForRecipe(recName, mealName, cats)
          : null;
        const lastRes =
          (hasItems(cachedLastRes) ? cachedLastRes : null) ||
          (hasItems(todayOfflineRes) ? todayOfflineRes : null) ||
          (cachedLastRes?.items ? cachedLastRes : null) ||
          todayOfflineRes ||
          null;
        const balRes =
          Array.isArray(fetchedBalRes?.rows) ? fetchedBalRes : await getOfflineCachedBalances();
        if (cancelled) return;
        if (Array.isArray(cats) && cats.length) setMarketingCategories(cats);
        if (Array.isArray(balRes?.rows)) {
          const stockMap = {};
          for (const r of balRes.rows) {
            const idKey = String(r.item_id || "");
            if (!idKey) continue;
            const qty = Number(r.quantity_on_hand || 0);
            if (!stockMap[idKey]) {
              stockMap[idKey] = {
                totalQty: qty,
                unitId: r.unit_id ? String(r.unit_id) : "",
                unitName: r.unit_name || "",
              };
            } else {
              stockMap[idKey].totalQty += qty;
            }
          }
          setBatchLiveStockByItemId(stockMap);
        }
        const allVisibleCats = (Array.isArray(cats) ? cats : []).filter(
          (c) => c.show_in_inventory !== false,
        );
        await Promise.all(allVisibleCats.map((c) => ensureBatchCategoryItems(c.id)));
        if (cancelled) return;
        const availableUnits = Array.isArray(uList) && uList.length ? uList : marketingUnits;
        if (Array.isArray(uList) && uList.length) setMarketingUnits(uList);

        setBatchInvMeta((prev) => ({
          ...prev,
          lastDate: lastRes?.date || prev?.lastDate || null,
          source: lastRes?.source || prev?.source || null,
        }));

        if (!shouldPopulateRows) {
          const rowCatIds = [
            ...new Set(existingRows.map((it) => String(it.categoryId || "")).filter(Boolean)),
          ];
          if (rowCatIds.length) {
            await Promise.all(rowCatIds.map((cid) => ensureBatchCategoryItems(cid)));
          }
          return;
        }

        const resolveRowUnitId = (rowUnitId, rowUnitName) => {
          if (rowUnitId && availableUnits.some((u) => String(u.id) === String(rowUnitId))) {
            return String(rowUnitId);
          }
          const targetNorm = String(rowUnitName || "")
            .trim()
            .toLowerCase();
          if (targetNorm) {
            const matched = availableUnits.find(
              (u) =>
                String(u.name || "")
                  .trim()
                  .toLowerCase() === targetNorm,
            );
            if (matched) return String(matched.id);
          }
          return rowUnitId ? String(rowUnitId) : "";
        };

        const lastItems = Array.isArray(lastRes?.items) ? lastRes.items : [];
        const recLower = recName.toLowerCase();
        const mealLower = mealName.toLowerCase();
        const registeredForRecipe = dietChartStockOuts.filter(
          (s) =>
            String(s.recipeName || "")
              .trim()
              .toLowerCase() === recLower &&
            (!s.foodTiming ||
              !mealLower ||
              String(s.foodTiming).trim().toLowerCase() === mealLower),
        );
        const registeredItemIds = new Set(
          registeredForRecipe.map((s) => String(s.itemId || "")).filter(Boolean),
        );

        const mergedRows = [];
        const seenRegIds = new Set();
        for (const s of registeredForRecipe) {
          const itemKey = String(s.itemId || "");
          if (!itemKey || seenRegIds.has(itemKey)) continue;
          seenRegIds.add(itemKey);
          mergedRows.push({
            categoryId: s.categoryId ? String(s.categoryId) : "",
            itemId: itemKey,
            itemName: s.itemName || "",
            quantity: s.quantity != null ? String(s.quantity) : "",
            unitId: resolveRowUnitId(s.unitId, s.unitName),
            isRegistered: true,
          });
        }
        for (const it of lastItems) {
          const itemKey = String(it.itemId || "");
          if (itemKey && registeredItemIds.has(itemKey)) continue;
          mergedRows.push({
            categoryId: it.categoryId ? String(it.categoryId) : "",
            itemId: itemKey,
            itemName: it.itemName || "",
            quantity: it.quantity != null ? String(it.quantity) : "",
            unitId: resolveRowUnitId(it.unitId, it.unitName),
            isRegistered: false,
          });
        }

        if (mergedRows.length) {
          const catIds = [
            ...new Set(mergedRows.map((it) => String(it.categoryId || "")).filter(Boolean)),
          ];
          await Promise.all(catIds.map((cid) => ensureBatchCategoryItems(cid)));
          if (cancelled) return;
          setBatchInvRows((prev) =>
            Array.isArray(prev) && prev.length > 0
              ? prev
              : mergedRows.map((it, idx) => ({
                  key: `row-${Date.now()}-${idx}`,
                  ...it,
                })),
          );
        } else {
          setBatchInvRows((prev) =>
            Array.isArray(prev) && prev.length > 0
              ? prev
              : [
                  {
                    key: `row-${Date.now()}-0`,
                    categoryId: "",
                    itemId: "",
                    quantity: "",
                    unitId: "",
                    isRegistered: false,
                  },
                ],
          );
        }
      } finally {
        if (!cancelled) setBatchInvLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [batchInvOpen, batchInvMeta?.recipeName, batchInvMeta?.foodTiming, locationId]);

  const openBatchUpdateInventory = (entryObj, recipeObj) => {
    const recName = String(recipeObj?.name || entryObj?.recipeName || "").trim();
    const mealName = String(entryObj?.meal || "").trim();
    if (!recName) return;

    batchInvRowsRef.current = [];
    setBatchInvMeta({
      recipeName: recName,
      foodTiming: mealName,
      notes: mealName
        ? `to prepare ${recName.toLowerCase()} for ${mealName.toLowerCase()}`
        : `to prepare ${recName.toLowerCase()}`,
      lastDate: null,
      source: null,
    });
    setBatchInvRows([]);
    setBatchInvOpen(true);
  };

  const closeBatchUpdateInventory = () => {
    batchInvRowsRef.current = [];
    setBatchInvOpen(false);
    setBatchInvMeta({
      recipeName: "",
      foodTiming: "",
      notes: "",
      lastDate: null,
      source: null,
    });
    setBatchInvRows([]);
  };

  const submitBatchUpdateInventory = async (e, keepOpen = false) => {
    if (e && typeof e.preventDefault === "function") e.preventDefault();
    const valid = batchInvRows.filter(
      (r) => !r.isRegistered && r.itemId && r.quantity !== "" && Number(r.quantity) > 0,
    );
    if (!valid.length) {
      showToast("Add at least one new item with a valid quantity.", "error");
      return;
    }
    const overStockWarnings = findOverStockWarnings(
      valid.map((r) => ({
        itemId: r.itemId,
        quantity: Number(r.quantity),
        unitId: r.unitId,
      })),
    );
    if (overStockWarnings.length > 0) {
      setStockWarningModal({
        title: "Stock Out Exceeds In-Stock Amount",
        items: overStockWarnings,
      });
      return;
    }
    setBatchInvSaving(true);
    try {
      const res = await api("/inventory", {
        method: "POST",
        body: JSON.stringify({
          action: "recipe-stock-out-batch",
          locationId: locationId || null,
          txnDate: date,
          notes: batchInvMeta.notes,
          foodTiming: batchInvMeta.foodTiming || null,
          recipeName: batchInvMeta.recipeName || null,
          items: valid.map((r) => ({
            itemId: r.itemId,
            quantity: Number(r.quantity),
            unitId: r.unitId || null,
          })),
        }),
        loadingMessage: "Updating inventory…",
      });
      triggerHaptic("success");
      if (keepOpen) {
        const submittedKeys = new Set(valid.map((r) => r.key));
        setBatchInvRows((prev) =>
          prev.map((r) => (submittedKeys.has(r.key) ? { ...r, isRegistered: true } : r)),
        );
      } else {
        closeBatchUpdateInventory();
      }
      if (!res?.offlineQueued) {
        showToast(
          `Updated inventory with ${res?.submittedCount || valid.length} stock out item(s).`,
          "success",
        );
      }
      await Promise.all([
        loadDietChartStockOuts(),
        loadRecipesCatalogue(true, true),
        api("/ingredient-mappings/skipped", { silent: true })
          .then((meta) => {
            if (Array.isArray(meta?.inStockItemIds)) {
              setInStockItemIds(meta.inStockItemIds.map((id) => Number(id)));
            }
            if (Array.isArray(meta?.inStockItemNames)) {
              setInStockItemNames(meta.inStockItemNames);
            }
            if (meta?.stockStatusByItemId && typeof meta.stockStatusByItemId === "object") {
              setStockStatusByItemId(meta.stockStatusByItemId);
            }
            if (meta?.stockStatusByItemName && typeof meta.stockStatusByItemName === "object") {
              setStockStatusByItemName(meta.stockStatusByItemName);
            }
          })
          .catch(() => {}),
      ]);
    } catch (err) {
      showToast(err.message || "Failed to update inventory.", "error");
    } finally {
      setBatchInvSaving(false);
    }
  };

  useEffect(() => {
    if (!stockOutModalOpen) return;
    const name = String(stockOutModalRecipe || "").trim();
    if (!name) return;
    let cancelled = false;
    setStockOutModalLoading((prev) => prev || !stockOutModalData);
    const offlineNow = isOffline || (typeof navigator !== "undefined" && navigator.onLine === false);
    if (offlineNow) {
      const qsOff = new URLSearchParams({ recipeName: name, includePlanned: "false" });
      if (locationId) qsOff.set("locationId", locationId);
      if (date) qsOff.set("date", date);
      if (stockOutModalMeal) qsOff.set("foodTiming", stockOutModalMeal);
      const nameKey = name.toLowerCase();
      Promise.all([
        getOfflineTodayStockOutForRecipe(name, stockOutModalMeal),
        api(`/inventory?mode=recipe-last-stock-out&${qsOff.toString()}`, { silent: true }).catch(() => null),
        locationId ? getOfflineCache(`inventory:recipe-last-stock-out:${nameKey}:${locationId}`) : Promise.resolve(null),
        getOfflineCache(`inventory:recipe-last-stock-out:${nameKey}`),
      ])
        .then(([todayRes, apiRes, hitLoc, hitBase]) => {
          const picked =
            (Array.isArray(todayRes?.items) && todayRes.items.length ? todayRes : null) ||
            (Array.isArray(apiRes?.items) && apiRes.items.length ? apiRes : null) ||
            (Array.isArray(hitLoc?.data?.items) && hitLoc.data.items.length ? hitLoc.data : null) ||
            (Array.isArray(hitBase?.data?.items) && hitBase.data.items.length ? hitBase.data : null);
          if (!cancelled) setStockOutModalData(picked || null);
        })
        .finally(() => {
          if (!cancelled) setStockOutModalLoading(false);
        });
      return () => {
        cancelled = true;
      };
    }
    const qs = new URLSearchParams({ recipeName: name, includePlanned: "false" });
    if (locationId) qs.set("locationId", locationId);
    if (date) qs.set("date", date);
    if (stockOutModalMeal) qs.set("foodTiming", stockOutModalMeal);
    api(`/inventory?mode=recipe-last-stock-out&${qs.toString()}`, {
      silent: true,
    })
      .then((res) => {
        if (!cancelled) setStockOutModalData(res || null);
      })
      .catch(async () => {
        const fallback = await getOfflineTodayStockOutForRecipe(name, stockOutModalMeal);
        if (!cancelled) setStockOutModalData(fallback || null);
      })
      .finally(() => {
        if (!cancelled) setStockOutModalLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [stockOutModalOpen, stockOutModalRecipe, stockOutModalMeal, date, locationId, isOffline, getOfflineTodayStockOutForRecipe]);

  const openLastStockOut = (entry) => {
    const resolved = resolveEntryRecipe(entry, recipesMap);
    const name = String(resolved?.name || entry?.recipeName || "").trim();
    if (!name) return;
    setStockOutModalRecipe(name);
    setStockOutModalMeal(String(entry?.meal || "").trim());
    setStockOutModalData(null);
    setStockOutModalOpen(true);
  };

  const closeLastStockOut = () => {
    setStockOutModalOpen(false);
    setStockOutModalRecipe("");
    setStockOutModalMeal("");
    setStockOutModalData(null);
  };
  const [saving, setSaving] = useState(false);
  const [marketingCategories, setMarketingCategories] = useState([]);
  const visibleBatchCategories = useMemo(() => {
    const invCats = (marketingCategories || []).filter((c) => c.show_in_inventory !== false);
    const recipeMarked = invCats.filter((c) => c.is_recipe_category === true);
    return recipeMarked.length > 0 ? recipeMarked : invCats;
  }, [marketingCategories]);
  const [marketingLocations, setMarketingLocations] = useState([]);
  const [marketingUnits, setMarketingUnits] = useState([]);

  const findOverStockWarnings = useCallback(
    (entriesToCheck = []) => {
      const unitFamily = {
        kg: { family: "mass", toBase: 1000 },
        kilogram: { family: "mass", toBase: 1000 },
        kilograms: { family: "mass", toBase: 1000 },
        kilo: { family: "mass", toBase: 1000 },
        kilos: { family: "mass", toBase: 1000 },
        g: { family: "mass", toBase: 1 },
        gm: { family: "mass", toBase: 1 },
        gms: { family: "mass", toBase: 1 },
        gram: { family: "mass", toBase: 1 },
        grams: { family: "mass", toBase: 1 },
        l: { family: "volume", toBase: 1000 },
        ltr: { family: "volume", toBase: 1000 },
        ltrs: { family: "volume", toBase: 1000 },
        liter: { family: "volume", toBase: 1000 },
        liters: { family: "volume", toBase: 1000 },
        litre: { family: "volume", toBase: 1000 },
        litres: { family: "volume", toBase: 1000 },
        ml: { family: "volume", toBase: 1 },
        milliliter: { family: "volume", toBase: 1 },
        millilitre: { family: "volume", toBase: 1 },
        milliliters: { family: "volume", toBase: 1 },
        millilitres: { family: "volume", toBase: 1 },
        doz: { family: "count", toBase: 12 },
        dozen: { family: "count", toBase: 12 },
        dozens: { family: "count", toBase: 12 },
        pc: { family: "count", toBase: 1 },
        pcs: { family: "count", toBase: 1 },
        piece: { family: "count", toBase: 1 },
        pieces: { family: "count", toBase: 1 },
        no: { family: "count", toBase: 1 },
        nos: { family: "count", toBase: 1 },
        unit: { family: "count", toBase: 1 },
        units: { family: "count", toBase: 1 },
      };
      const normUnit = (name) =>
        String(name || "")
          .trim()
          .toLowerCase()
          .replace(/[^a-z]/g, "");
      const convertQty = (qty, srcUnitId, srcUnitName, tgtUnitId, tgtUnitName) => {
        const num = Number(qty);
        if (!Number.isFinite(num) || num < 0) return 0;
        if (
          (srcUnitId && tgtUnitId && String(srcUnitId) === String(tgtUnitId)) ||
          (normUnit(srcUnitName) && normUnit(srcUnitName) === normUnit(tgtUnitName))
        ) {
          return num;
        }
        const srcMeta = unitFamily[normUnit(srcUnitName)];
        const tgtMeta = unitFamily[normUnit(tgtUnitName)];
        if (srcMeta && tgtMeta && srcMeta.family === tgtMeta.family) {
          return (num * srcMeta.toBase) / tgtMeta.toBase;
        }
        return num;
      };
      const unitNameById = new Map((marketingUnits || []).map((u) => [String(u.id), u.name || ""]));
      const itemNameById = new Map();
      for (const list of Object.values(batchItemsByCat || {})) {
        for (const it of list || []) {
          if (it?.id != null && it?.name) itemNameById.set(String(it.id), it.name);
        }
      }
      for (const it of ingStockOutItems || []) {
        if (it?.id != null && it?.name) itemNameById.set(String(it.id), it.name);
      }

      const grouped = new Map();
      for (const entry of entriesToCheck) {
        const idKey = String(entry?.itemId || "").trim();
        const qty = Number(entry?.quantity);
        if (!idKey || !Number.isFinite(qty) || qty <= 0) continue;
        const bal = batchLiveStockByItemId[idKey] || stockStatusByItemId?.[idKey] || null;
        const inStockQty = Math.max(0, Number(bal?.totalQty ?? 0));
        const inStockUnitId = bal?.unitId ? String(bal.unitId) : "";
        const inStockUnitName =
          bal?.unitName || (inStockUnitId ? unitNameById.get(inStockUnitId) || "" : "");
        const reqUnitId = entry?.unitId ? String(entry.unitId) : "";
        const reqUnitName = reqUnitId ? unitNameById.get(reqUnitId) || "" : inStockUnitName;
        const convertedReq = convertQty(
          qty,
          reqUnitId,
          reqUnitName,
          inStockUnitId,
          inStockUnitName,
        );
        const existing = grouped.get(idKey);
        if (existing) {
          existing.totalConvertedReq += convertedReq;
          if (existing.singleUnitName === reqUnitName) {
            existing.totalRawReq += qty;
          } else {
            existing.mixedUnits = true;
          }
        } else {
          grouped.set(idKey, {
            itemId: idKey,
            itemName:
              itemNameById.get(idKey) || String(entry?.itemName || "").trim() || `Item #${idKey}`,
            inStockQty,
            inStockUnitName,
            totalConvertedReq: convertedReq,
            totalRawReq: qty,
            singleUnitName: reqUnitName,
            mixedUnits: false,
          });
        }
      }

      const warnings = [];
      for (const item of grouped.values()) {
        if (item.totalConvertedReq > item.inStockQty + 1e-6) {
          const requestedLabel = item.mixedUnits
            ? formatInventoryAmount(item.totalConvertedReq, item.inStockUnitName)
            : formatInventoryAmount(item.totalRawReq, item.singleUnitName || item.inStockUnitName);
          const availableLabel =
            item.inStockQty > 0
              ? formatInventoryAmount(item.inStockQty, item.inStockUnitName)
              : item.inStockUnitName
                ? `0 ${item.inStockUnitName}`
                : "0";
          warnings.push({
            itemId: item.itemId,
            itemName: item.itemName,
            requestedLabel,
            availableLabel,
          });
        }
      }
      return warnings;
    },
    [
      batchItemsByCat,
      batchLiveStockByItemId,
      ingStockOutItems,
      marketingUnits,
      stockStatusByItemId,
    ],
  );
  const [marketingHistoryRows, setMarketingHistoryRows] = useState([]);
  const [addIngredient, setAddIngredient] = usePersistedModalState("addIngredient", null);
  const [addingToMarketing, setAddingToMarketing] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = usePersistedModalState("confirmResetOpen", false);
  const [resetting, setResetting] = useState(false);
  const [autoAdding, setAutoAdding] = useState(false);
  const [weeklyAutoAdding, setWeeklyAutoAdding] = useState(false);
  const [swapTarget, setSwapTarget] = useState(null);
  const [kitchenModeOverride, setKitchenModeOverride] = useState(null);
  const kitchenModeEligibility = useMemo(() => {
    const todayIso = todayKolkata();
    const targetIso = String(date || todayIso).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(targetIso)) {
      return { eligible: true, isToday: true, reason: "" };
    }
    if (targetIso > todayIso) {
      return {
        eligible: false,
        isToday: false,
        reason: "Kitchen Mode is not available for future dates.",
      };
    }
    const minAllowedIso = shiftIsoDate(todayIso, -7);
    if (targetIso <= minAllowedIso) {
      return {
        eligible: false,
        isToday: false,
        reason: "Kitchen Mode is not available for dates 7 or more days in the past.",
      };
    }
    return { eligible: true, isToday: targetIso === todayIso, reason: "" };
  }, [date]);
  useEffect(() => {
    setKitchenModeOverride(null);
  }, [date]);
  const kitchenMode =
    kitchenModeEligibility.eligible &&
    (kitchenModeOverride !== null ? kitchenModeOverride : kitchenModeEligibility.isToday);
  const toggleKitchenMode = () => {
    if (!kitchenModeEligibility.eligible) {
      showToast("info", kitchenModeEligibility.reason);
      return;
    }
    triggerHaptic("light");
    setKitchenModeOverride(!kitchenMode);
  };
  const [weeklyHtmlDownloading, setWeeklyHtmlDownloading] = useState(false);
  async function handleDownloadWeeklyHtml() {
    setWeeklyHtmlDownloading(true);
    try {
      const rawBlob = await downloadApiPostBlob("/diet-chart/weekly-html", { date, locationId });
      const htmlBlob = new Blob([rawBlob], { type: "text/html;charset=utf-8" });
      const fileName = `weekly-diet-chart-${weekStatus.weekStart || date}-to-${weekStatus.weekEnd || date}.html`;
      await saveOrOpenBlob(htmlBlob, fileName);
      showToast("success", "Weekly Diet Chart HTML downloaded.");
    } catch (err) {
      showToast("error", err?.message || "Failed to download weekly diet chart HTML.");
    } finally {
      setWeeklyHtmlDownloading(false);
    }
  }
  const [weekStatus, setWeekStatus] = useState({
    weekStart: "",
    weekEnd: "",
    isEmpty: false,
    loading: false,
  });
  const dietMealsRef = useRef(null);
  const triggerDateSwipe = useSwipeTransition(date, dietMealsRef);
  const [reloadTick, setReloadTick] = useState(0);
  const load = useCallback(() => setReloadTick((t) => t + 1), []);

  const loadDietChartStockOuts = useCallback(async () => {
    let serverList = [];
    const targetDateKey = String(date || todayKolkata()).slice(0, 10);
    const offlineNow = typeof navigator !== "undefined" && navigator.onLine === false;
    if (!offlineNow) {
      try {
        const qs = new URLSearchParams({ date });
        if (locationId) qs.set("locationId", locationId);
        const list = await api(`/inventory?mode=diet-chart-stock-outs&${qs.toString()}`, {
          silent: true,
        });
        serverList = Array.isArray(list) ? list : [];
        void setOfflineCache(`inventory:latest-diet-chart-stock-outs:${targetDateKey}`, serverList);
      } catch {
        serverList = [];
      }
    }

    if (offlineNow || serverList.length === 0) {
      try {
        const [dcHit, txnHit] = await Promise.all([
          getOfflineCache(`inventory:latest-diet-chart-stock-outs:${targetDateKey}`),
          getOfflineCache(`inventory:latest-txns:${targetDateKey}:stock_out`),
        ]);
        const cachedDc = Array.isArray(dcHit?.data) ? dcHit.data : [];
        const rawTxns = txnHit?.data;
        const cachedTxnRows = Array.isArray(rawTxns)
          ? rawTxns
          : Array.isArray(rawTxns?.rows)
            ? rawTxns.rows
            : [];
        const fromTxns = cachedTxnRows
          .filter((r) => String(r.recipe_name || r.recipeName || "").trim())
          .map((r) => ({
            id: Number(r.id) || r.id,
            itemId: Number(r.item_id || r.itemId),
            itemName: r.item_name || r.itemName || "",
            categoryId: r.category_id || r.categoryId || null,
            categoryName: r.category_name || r.categoryName || "",
            quantity: Number(r.quantity || 0),
            unitId: r.unit_id || r.unitId || null,
            unitName: r.unit_name || r.unitName || "",
            foodTiming: r.food_timing || r.foodTiming || "",
            recipeName: r.recipe_name || r.recipeName || "",
            notes: r.notes || "",
          }));

        if (cachedDc.length > 0 || fromTxns.length > 0) {
          const seenIds = new Set(serverList.map((x) => String(x.id)));
          const merged = [...serverList];
          for (const item of [...cachedDc, ...fromTxns]) {
            const k = String(item.id);
            if (!seenIds.has(k)) {
              seenIds.add(k);
              merged.push(item);
            }
          }
          serverList = merged;
        }
      } catch {
        // ignore offline cache fallback errors
      }
    }

    try {
      const jobs = await listOfflineJobs();
      const deletedIds = new Set();
      const offlineRows = [];
      const targetDate = String(date || "").slice(0, 10);
      const targetLoc = locationId ? String(locationId) : "";

      for (const job of jobs) {
        const clean = String(job?.path || "").split("?")[0].toLowerCase();
        if (job.method === "DELETE") {
          const m = clean.match(/^\/inventory\/transactions\/([^/]+)$/);
          if (m) deletedIds.add(String(m[1]));
          continue;
        }
        if (job.method !== "POST" || clean !== "/inventory") continue;
        let payload = null;
        try {
          payload = job.body ? JSON.parse(job.body) : null;
        } catch {
          payload = null;
        }
        if (!payload) continue;
        const jobDate = String(payload.txnDate || "").slice(0, 10);
        if (targetDate && jobDate && jobDate !== targetDate) continue;
        const jobLoc = payload.locationId != null ? String(payload.locationId) : "";
        if (targetLoc && jobLoc && jobLoc !== targetLoc) continue;

        if (payload.action === "recipe-stock-out-batch" && Array.isArray(payload.items)) {
          payload.items.forEach((it, idx) => {
            if (!it?.itemId || !(Number(it.quantity) > 0)) return;
            const unitObj = (marketingUnits || []).find((u) => String(u.id) === String(it.unitId));
            offlineRows.push({
              id: `offline:${job.id}:${idx}`,
              isOffline: true,
              itemId: Number(it.itemId) || it.itemId,
              quantity: Number(it.quantity),
              unitId: it.unitId || null,
              unitName: unitObj?.name || "",
              txnDate: jobDate || targetDate,
              foodTiming: payload.foodTiming || null,
              recipeName: payload.recipeName || null,
              notes: payload.notes || "",
            });
          });
        } else if (payload.action === "transaction" && payload.txnType === "stock_out") {
          const unitObj = (marketingUnits || []).find((u) => String(u.id) === String(payload.unitId));
          offlineRows.push({
            id: job.tempId || `offline:${job.id}`,
            isOffline: true,
            itemId: Number(payload.itemId) || payload.itemId,
            quantity: Number(payload.quantity),
            unitId: payload.unitId || null,
            unitName: unitObj?.name || "",
            txnDate: jobDate || targetDate,
            foodTiming: payload.foodTiming || null,
            recipeName: payload.recipeName || null,
            notes: payload.notes || "",
          });
        }
      }

      const filteredServer = deletedIds.size
        ? serverList.filter((row) => !deletedIds.has(String(row?.id ?? "")))
        : serverList;
      setDietChartStockOuts([...offlineRows, ...filteredServer]);
    } catch {
      setDietChartStockOuts(serverList);
    }
  }, [date, locationId, marketingUnits]);

  useEffect(() => {
    void loadDietChartStockOuts();
  }, [loadDietChartStockOuts]);

  useEffect(() => {
    const onQueueChange = (e) => {
      void loadDietChartStockOuts();
      const d = e?.detail || {};
      if (Number(d.succeeded || 0) > 0 || d.syncing === false || d.online === true) {
        load();
      }
    };
    const onOnlineRefresh = () => {
      void loadDietChartStockOuts();
      load();
    };
    window.addEventListener(OFFLINE_QUEUE_EVENT, onQueueChange);
    window.addEventListener("online", onOnlineRefresh);
    return () => {
      window.removeEventListener(OFFLINE_QUEUE_EVENT, onQueueChange);
      window.removeEventListener("online", onOnlineRefresh);
    };
  }, [loadDietChartStockOuts, load]);

  useEffect(() => {
    if (!ingStockOutOpen || !ingStockOutForm.categoryId) {
      setIngStockOutItems([]);
      return;
    }
    api(`/meta/items/${ingStockOutForm.categoryId}`, { silent: true })
      .then((list) =>
        setIngStockOutItems(
          Array.isArray(list) ? list.filter((it) => it.show_in_inventory !== false) : [],
        ),
      )
      .catch(() => setIngStockOutItems([]));
  }, [ingStockOutOpen, ingStockOutForm.categoryId]);

  const openIngredientStockOut = async (ingredient, mapped, ratio, entryObj, recipeObj) => {
    const mealName = String(entryObj?.meal || "").trim();
    const recName = String(recipeObj?.name || "").trim();
    const rawQty = Number(ingredient?.quantity);
    const scaled =
      Number.isFinite(rawQty) && rawQty > 0 ? String(Math.round(rawQty * ratio * 1000) / 1000) : "";

    let unitsList = marketingUnits;
    let lastStockOutRes = null;
    try {
      const lastQs = new URLSearchParams({ recipeName: recName });
      const balQs = new URLSearchParams();
      if (locationId) {
        lastQs.set("locationId", locationId);
        balQs.set("locationId", locationId);
      }
      const offlineNow = isOffline || (typeof navigator !== "undefined" && navigator.onLine === false);
      const [cats, uList, fetchedLastRes, fetchedBalRes] = await Promise.all([
        marketingCategories.length
          ? Promise.resolve(marketingCategories)
          : api("/meta/categories", { silent: true }).catch(() => []),
        unitsList.length
          ? Promise.resolve(unitsList)
          : api("/meta/units", { silent: true }).catch(() => []),
        recName && !offlineNow
          ? api(`/inventory?mode=recipe-last-stock-out&${lastQs.toString()}`, {
              silent: true,
            }).catch(() => null)
          : Promise.resolve(null),
        offlineNow
          ? Promise.resolve(null)
          : api(`/inventory?${balQs.toString()}`, { silent: true }).catch(() => null),
      ]);
      const lastRes =
        fetchedLastRes ||
        (recName ? await getOfflineTodayStockOutForRecipe(recName, mealName, cats) : null);
      const balRes =
        Array.isArray(fetchedBalRes?.rows) ? fetchedBalRes : await getOfflineCachedBalances();
      if (Array.isArray(cats) && cats.length) setMarketingCategories(cats);
      if (Array.isArray(uList) && uList.length) {
        setMarketingUnits(uList);
        unitsList = uList;
      }
      if (Array.isArray(balRes?.rows)) {
        const stockMap = {};
        for (const r of balRes.rows) {
          const idKey = String(r.item_id || "");
          if (!idKey) continue;
          const qty = Number(r.quantity_on_hand || 0);
          if (!stockMap[idKey]) {
            stockMap[idKey] = { totalQty: qty, unitName: r.unit_name || "" };
          } else {
            stockMap[idKey].totalQty += qty;
          }
        }
        setBatchLiveStockByItemId(stockMap);
      }
      const allVisibleCats = (Array.isArray(cats) ? cats : []).filter(
        (c) => c.show_in_inventory !== false,
      );
      await Promise.all(allVisibleCats.map((c) => ensureBatchCategoryItems(c.id)));
      lastStockOutRes = lastRes;
    } catch {
      // ignore fetch errors
    }

    const normUnit = (s) =>
      String(s || "")
        .trim()
        .toLowerCase()
        .replace(/[^a-z]/g, "");
    const unitAliases = {
      g: ["g", "gm", "gms", "gram", "grams"],
      gm: ["g", "gm", "gms", "gram", "grams"],
      gram: ["g", "gm", "gms", "gram", "grams"],
      grams: ["g", "gm", "gms", "gram", "grams"],
      kg: ["kg", "kgs", "kilo", "kilos", "kilogram", "kilograms"],
      kilogram: ["kg", "kgs", "kilo", "kilos", "kilogram", "kilograms"],
      ml: ["ml", "milliliter", "millilitre", "milliliters", "millilitres"],
      l: ["l", "ltr", "ltrs", "liter", "liters", "litre", "litres"],
      litre: ["l", "ltr", "ltrs", "liter", "liters", "litre", "litres"],
      liter: ["l", "ltr", "ltrs", "liter", "liters", "litre", "litres"],
      pc: ["pc", "pcs", "piece", "pieces", "no", "nos", "unit", "units"],
      pcs: ["pc", "pcs", "piece", "pieces", "no", "nos", "unit", "units"],
      piece: ["pc", "pcs", "piece", "pieces", "no", "nos", "unit", "units"],
      pieces: ["pc", "pcs", "piece", "pieces", "no", "nos", "unit", "units"],
    };
    const ingNorm = normUnit(ingredient?.unit);
    const stockUnitNorm = mapped?.itemId
      ? normUnit(stockStatusByItemId?.[String(mapped.itemId)]?.unitName)
      : "";
    const matchByAliases = (targetNorm) => {
      if (!targetNorm) return null;
      const candidates = unitAliases[targetNorm] || [targetNorm];
      return unitsList.find((u) => candidates.includes(normUnit(u.name))) || null;
    };
    const matchedUnit = matchByAliases(ingNorm) || matchByAliases(stockUnitNorm) || null;
    const ingLower = String(ingredient?.name || "")
      .trim()
      .toLowerCase();
    const lastItems = Array.isArray(lastStockOutRes?.items) ? lastStockOutRes.items : [];
    const matchedLast =
      lastItems.find((it) =>
        mapped?.itemId
          ? Number(it.itemId) === Number(mapped.itemId)
          : String(it.itemName || "")
              .trim()
              .toLowerCase() === ingLower,
      ) || null;

    const finalQuantity =
      matchedLast && Number(matchedLast.quantity) > 0 ? String(matchedLast.quantity) : scaled;
    const finalUnitId = matchedLast?.unitId
      ? String(matchedLast.unitId)
      : matchedLast?.unitName
        ? String(matchByAliases(normUnit(matchedLast.unitName))?.id || matchedUnit?.id || "")
        : matchedUnit?.id
          ? String(matchedUnit.id)
          : "";

    setIngStockOutForm({
      categoryId: mapped?.categoryId ? String(mapped.categoryId) : "",
      itemId: mapped?.itemId ? String(mapped.itemId) : "",
      quantity: finalQuantity,
      unitId: finalUnitId,
      notes:
        recName && mealName
          ? `to prepare ${recName.toLowerCase()} for ${mealName.toLowerCase()}`
          : recName
            ? `to prepare ${recName.toLowerCase()}`
            : "",
      foodTiming: mealName,
      recipeName: recName,
      ingredientName: String(ingredient?.name || "").trim(),
    });
    setIngStockOutOpen(true);
  };

  const submitIngredientStockOut = async (e) => {
    e.preventDefault();
    if (
      !ingStockOutForm.itemId ||
      ingStockOutForm.quantity === "" ||
      Number(ingStockOutForm.quantity) <= 0
    ) {
      showToast("Please select an item and enter a valid quantity.", "error");
      return;
    }
    const overStockWarnings = findOverStockWarnings([
      {
        itemId: ingStockOutForm.itemId,
        itemName: ingStockOutForm.ingredientName,
        quantity: Number(ingStockOutForm.quantity),
        unitId: ingStockOutForm.unitId,
      },
    ]);
    if (overStockWarnings.length > 0) {
      setStockWarningModal({
        title: "Stock Out Exceeds In-Stock Amount",
        items: overStockWarnings,
      });
      return;
    }
    setSavingIngStockOut(true);
    try {
      const res = await api("/inventory", {
        method: "POST",
        body: JSON.stringify({
          action: "transaction",
          locationId: locationId || null,
          itemId: ingStockOutForm.itemId,
          txnType: "stock_out",
          quantity: Number(ingStockOutForm.quantity),
          unitId: ingStockOutForm.unitId || null,
          txnDate: date,
          notes: ingStockOutForm.notes,
          foodTiming: ingStockOutForm.foodTiming || null,
          recipeName: ingStockOutForm.recipeName || null,
        }),
        loadingMessage: "Registering Stock Out…",
      });
      triggerHaptic("success");
      setIngStockOutOpen(false);
      if (!res?.offlineQueued) {
        showToast("success", "Stock Out registered for recipe.");
      }
      await Promise.all([
        loadDietChartStockOuts(),
        loadRecipesCatalogue(true, true),
        api("/ingredient-mappings/skipped", { silent: true })
          .then((res) => {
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
          })
          .catch(() => {}),
      ]);
    } catch (err) {
      showToast(err.message || "Failed to register Stock Out.", "error");
    } finally {
      setSavingIngStockOut(false);
    }
  };
  const userChoseLocationRef = useRef(false);
  const hasEntriesForDateRef = useRef(false);

  const loadRecipesCatalogue = useCallback(async (silent = false, forceFresh = false) => {
    setRecipesLoading(true);
    try {
      const master = await api("/recipes", { silent, noCache: forceFresh });
      if (Array.isArray(master) && master.length) {
        setRecipes(master);
        writeCachedRecipes(master);
      }
    } catch (e) {
      if (!silent) {
        setError(e.message || "Unable to load recipes");
      }
    } finally {
      setRecipesLoading(false);
    }
  }, []);

  // Load recipe catalogue and locations independently so neither blocks the other on Android WebView
  useEffect(() => {
    let active = true;
    void loadRecipesCatalogue(true);
    Promise.all([
      api("/meta/categories", { silent: true }).catch(() => []),
      api("/meta/units", { silent: true }).catch(() => []),
    ])
      .then(([cats, unitList]) => {
        if (!active) return;
        if (Array.isArray(cats) && cats.length) setMarketingCategories(cats);
        if (Array.isArray(unitList) && unitList.length) setMarketingUnits(unitList);
      })
      .catch(() => {});
    api("/ingredient-mappings/skipped", { silent: true })
      .then((res) => {
        if (active && res?.mappedItems && typeof res.mappedItems === "object") {
          setMappedItemsByIngredient(res.mappedItems);
        }
        if (active && Array.isArray(res?.inStockItemIds)) {
          setInStockItemIds(res.inStockItemIds.map((id) => Number(id)));
        }
        if (active && Array.isArray(res?.inStockItemNames)) {
          setInStockItemNames(res.inStockItemNames);
        }
        if (active && res?.stockStatusByItemId && typeof res.stockStatusByItemId === "object") {
          setStockStatusByItemId(res.stockStatusByItemId);
        }
        if (active && res?.stockStatusByItemName && typeof res.stockStatusByItemName === "object") {
          setStockStatusByItemName(res.stockStatusByItemName);
        }
      })
      .catch(() => {});

    (async () => {
      try {
        const locBundle = await fetchLocationsWithGps({ silent: true, fastInitial: true });
        if (!active) return;
        const locList = Array.isArray(locBundle?.locations) ? locBundle.locations : [];
        setLocations(locList);
        if (isValidCoordinates(locBundle?.coords)) {
          setCurrentCoords(locBundle.coords);
        }
        if (!userChoseLocationRef.current && locBundle?.bestLocation) {
          setLocationId((prev) => prev || String(locBundle.bestLocation.id));
          setAutoLocationHint(describeAutoMatchReason(locBundle.bestLocation));
        }

        // Refine location with live GPS in background ONLY if the user has not chosen a location
        // and the currently displayed date does not already have planned recipes.
        getCurrentGpsPosition({ timeout: 6000 }).then(async (liveCoords) => {
          if (!active || !isValidCoordinates(liveCoords)) return;
          setCurrentCoords(liveCoords);
          try {
            const refreshed = await fetchLocationsWithGps({ coords: liveCoords, silent: true });
            if (!active) return;
            if (Array.isArray(refreshed?.locations) && refreshed.locations.length) {
              setLocations(refreshed.locations);
              if (
                !userChoseLocationRef.current &&
                !hasEntriesForDateRef.current &&
                refreshed.bestLocation
              ) {
                setLocationId(String(refreshed.bestLocation.id));
                setAutoLocationHint(describeAutoMatchReason(refreshed.bestLocation));
              }
            }
          } catch {
            const localRefined = pickBestLocation(locList, liveCoords);
            if (!active) return;
            setLocations(localRefined.locations);
            if (
              !userChoseLocationRef.current &&
              !hasEntriesForDateRef.current &&
              localRefined.bestLocation
            ) {
              setLocationId(String(localRefined.bestLocation.id));
              setAutoLocationHint(describeAutoMatchReason(localRefined.bestLocation));
            }
          }
        });
      } catch {
        // Non-fatal: diet chart entries still load by date even if locations fail
      }
    })();

    return () => {
      active = false;
    };
  }, [loadRecipesCatalogue]);

  // If the Add Recipe modal is opened and recipes haven't loaded yet, fetch them immediately
  useEffect(() => {
    if (adding && recipes.length === 0 && !recipesLoading) {
      void loadRecipesCatalogue(false);
    }
  }, [adding, recipes.length, recipesLoading, loadRecipesCatalogue]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const strictFlag = userChoseLocationRef.current ? "&strictLocation=true" : "";
    api(
      `/diet-chart?date=${encodeURIComponent(date)}&locationId=${encodeURIComponent(
        locationId || "",
      )}${strictFlag}`,
    )
      .then((chart) => {
        if (!active) return;
        const list = Array.isArray(chart) ? chart : [];
        hasEntriesForDateRef.current = list.length > 0;
        setEntries(list);
        // If auto-location had no entries for this date and the server returned entries planned
        // under another location on this date, sync the location dropdown to match.
        if (!globalLocation.isLocked && !userChoseLocationRef.current && list.length > 0) {
          const entryLoc = list.find((item) => item?.locationId != null)?.locationId;
          if (entryLoc != null && String(entryLoc) !== String(locationId)) {
            setLocationId(String(entryLoc));
          }
        }
        setError("");
      })
      .catch((e) => {
        if (active) setError(e.message || "Unable to load diet chart");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [date, locationId, reloadTick]);

  useEffect(() => {
    const onRecipeRequestsUpdated = () => {
      setReloadTick((t) => t + 1);
    };
    window.addEventListener("app:recipe-requests-updated", onRecipeRequestsUpdated);
    return () => window.removeEventListener("app:recipe-requests-updated", onRecipeRequestsUpdated);
  }, []);

  const handleAutoDetectLocation = async () => {
    setDetectingGps(true);
    try {
      const coords = await getCurrentGpsPosition({
        timeout: 8000,
        maximumAge: 0,
        enableHighAccuracy: true,
      });
      setCurrentCoords(coords);
      const refreshed = await fetchLocationsWithGps({ coords, silent: true });
      const locList = Array.isArray(refreshed?.locations) ? refreshed.locations : locations;
      setLocations(locList);
      if (refreshed?.bestLocation) {
        userChoseLocationRef.current = false;
        setLocationId(String(refreshed.bestLocation.id));
        const reason = describeAutoMatchReason(refreshed.bestLocation);
        setAutoLocationHint(reason);
        showToast("success", `${refreshed.bestLocation.name} selected (${reason}).`);
      }
    } catch (e) {
      showToast("warning", e.message || "Unable to auto-detect location.");
    } finally {
      setDetectingGps(false);
    }
  };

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

  const recipesMap = useMemo(() => new Map(recipes.map((r) => [String(r.id), r])), [recipes]);

  const getActualRecipeStockOutPrice = useCallback(
    (recipeName, mealName) => {
      const recLower = String(recipeName || "")
        .trim()
        .toLowerCase();
      if (!recLower) return null;
      const mealLower = String(mealName || "")
        .trim()
        .toLowerCase();
      let sum = 0;
      let hasPrice = false;
      for (const s of dietChartStockOuts || []) {
        if (
          String(s?.recipeName || "")
            .trim()
            .toLowerCase() !== recLower
        ) {
          continue;
        }
        if (
          s?.foodTiming &&
          mealLower &&
          String(s.foodTiming).trim().toLowerCase() !== mealLower
        ) {
          continue;
        }
        const p = Number(s?.approxPrice);
        if (s?.approxPrice != null && Number.isFinite(p)) {
          sum += p;
          hasPrice = true;
        }
      }
      return hasPrice ? Math.round(sum * 100) / 100 : null;
    },
    [dietChartStockOuts],
  );

  const dayRecipeSummary = useMemo(() => {
    let total = 0;
    let pricedCount = 0;
    for (const entry of entries) {
      const resolved = resolveEntryRecipe(entry, recipesMap);
      const actualPrice = getActualRecipeStockOutPrice(resolved?.name, entry.meal);
      if (actualPrice != null && Number.isFinite(actualPrice)) {
        total += actualPrice;
        pricedCount += 1;
      }
    }
    return {
      total: Math.round(total * 100) / 100,
      pricedCount,
      totalCount: entries.length,
      hasPrice: pricedCount > 0,
    };
  }, [entries, recipesMap, getActualRecipeStockOutPrice]);

  const isRecipeAlreadyInMeal = useCallback(
    (recipe, targetMeal = meal) => {
      if (!recipe) return false;
      const targetId = String(recipe.id || "").trim();
      const targetName = String(recipe.name || "")
        .trim()
        .toLowerCase();
      const effectiveLoc = locationId ? String(locationId).trim() : "";
      return entries.some((entry) => {
        if (entry.meal !== targetMeal) return false;
        if (effectiveLoc) {
          const entryLoc = entry.locationId != null ? String(entry.locationId).trim() : "";
          if (entryLoc && entryLoc !== effectiveLoc) return false;
        }
        const resolved = resolveEntryRecipe(entry, recipesMap);
        const entryId = String(
          entry.recipeId ?? entry.recipe_id ?? resolved?.id ?? entry.recipe?.id ?? "",
        ).trim();
        const entryName = String(resolved?.name || entry.recipe?.name || "")
          .trim()
          .toLowerCase();
        if (targetId && entryId && targetId === entryId) return true;
        if (targetName && entryName && targetName === entryName) return true;
        return false;
      });
    },
    [entries, meal, locationId, recipesMap],
  );

  const getRecipeUsageCount = useCallback(
    (recipe) => {
      const serverUsage = Number(recipe?.usageCount ?? recipe?.usage_count ?? 0);
      const clientUsage = Number(localUsage[String(recipe?.id)] || 0);
      return serverUsage + clientUsage;
    },
    [localUsage],
  );

  const getRecipeMealUsageCount = useCallback(
    (recipe, targetMeal) => {
      const m = String(targetMeal || "").trim();
      if (!m) return 0;
      const serverMealUsage = Number(recipe?.usageByMeal?.[m] || 0);
      const clientMealUsage = Number(localMealUsage[`${m}|${recipe?.id}`] || 0);
      return serverMealUsage + clientMealUsage;
    },
    [localMealUsage],
  );

  const selectedWeekday = useMemo(() => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date || "").trim());
    if (!m) return null;
    return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).getUTCDay();
  }, [date]);

  const selectedWeekdayLabel = useMemo(() => {
    if (selectedWeekday == null) return "";
    return ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][
      selectedWeekday
    ];
  }, [selectedWeekday]);

  const getRecipeMealWeekdayUsageCount = useCallback(
    (recipe, targetMeal, weekday) => {
      const m = String(targetMeal || "").trim();
      if (!m || weekday == null) return 0;
      const key = `${m}|${weekday}`;
      const serverCount = Number(recipe?.usageByMealWeekday?.[key] || 0);
      const clientCount = Number(localMealWeekdayUsage[`${key}|${recipe?.id}`] || 0);
      return serverCount + clientCount;
    },
    [localMealWeekdayUsage],
  );

  const getPickerUsageScore = useCallback(
    (recipe) => {
      const mealWeekdayUsage = getRecipeMealWeekdayUsageCount(recipe, meal, selectedWeekday);
      const mealUsage = getRecipeMealUsageCount(recipe, meal);
      const totalUsage = getRecipeUsageCount(recipe);
      return mealWeekdayUsage * 1000000000 + mealUsage * 1000000 + totalUsage;
    },
    [
      getRecipeMealWeekdayUsageCount,
      getRecipeMealUsageCount,
      getRecipeUsageCount,
      meal,
      selectedWeekday,
    ],
  );

  const indexedRecipes = useMemo(() => indexRecipes(recipes), [recipes]);
  const pickerCategories = useMemo(() => extractCategories(recipes), [recipes]);

  const filteredRecipes = useMemo(() => {
    return searchAndRankRecipes(indexedRecipes, {
      query,
      category: pickerCategory,
      sortColumn: "usageCount",
      sortDirection: "desc",
      getUsageCount: getPickerUsageScore,
    });
  }, [indexedRecipes, query, pickerCategory, getPickerUsageScore]);

  const visiblePickerRecipes = useMemo(
    () => filteredRecipes.slice(0, pickerLimit),
    [filteredRecipes, pickerLimit],
  );

  const add = async (recipe) => {
    if (!String(meal || "").trim()) {
      const msg = "Meal section is required.";
      setError(msg);
      showToast("error", msg);
      return;
    }
    if (isRecipeAlreadyInMeal(recipe, meal)) {
      const msg = `"${recipe.name}" is already planned for ${meal} on this date and location. Duplicate entries are not allowed for the same timing.`;
      setError(msg);
      showToast("warning", msg);
      return;
    }
    setSaving(true);
    setError("");
    try {
      const coords = isValidCoordinates(currentCoords)
        ? currentCoords
        : await getCurrentGpsPosition({ timeout: 2500 });
      if (isValidCoordinates(coords)) {
        setCurrentCoords(coords);
      }
      const effectiveLocationId =
        locationId || (locations[0]?.id != null ? String(locations[0].id) : "");
      const result = await api("/diet-chart", {
        method: "POST",
        body: JSON.stringify({
          date,
          locationId: effectiveLocationId,
          meal,
          recipeId: recipe.id,
          servings: recipe.servings || 2,
          latitude: coords ? coords.latitude : null,
          longitude: coords ? coords.longitude : null,
        }),
      });
      if (recipe?.id) {
        setLocalUsage(incrementLocalRecipeUsage(recipe.id));
        setLocalMealUsage((prev) => {
          const key = `${meal}|${recipe.id}`;
          return { ...prev, [key]: (prev[key] || 0) + 1 };
        });
      }
      if (effectiveLocationId) {
        void recordLocationSelection(effectiveLocationId, { coords, source: "diet_chart_add" });
      }
      hasEntriesForDateRef.current = true;
      setEntries((old) => [...old, result]);
      setAdding(false);
      setQuery("");
      setError("");
    } catch (e) {
      setError(e.message || "Unable to add recipe");
    } finally {
      setSaving(false);
    }
  };

  const closePicker = () => {
    setAdding(false);
    setSwapTarget(null);
  };

  const openSwapPicker = (entry, resolved) => {
    if (isSelectedDateLocked || isProtectedForEditor(entry)) return;
    const targetMeal = entry.meal || "Breakfast";
    const targetCategory = String(resolved?.category || "").trim();
    setSwapTarget({
      entry,
      recipeName: resolved?.name || "Recipe",
      category: targetCategory,
    });
    setMeal(targetMeal);
    setPickerCategory(
      targetCategory && pickerCategories.includes(targetCategory) ? targetCategory : "All",
    );
    setQuery("");
    setPickerLimit(INITIAL_PICKER_LIMIT);
    setAdding(true);
  };

  const swapDish = async (recipe) => {
    if (!swapTarget?.entry || saving) return;
    const targetEntry = swapTarget.entry;
    const targetMeal = targetEntry.meal || meal;
    if (isRecipeAlreadyInMeal(recipe, targetMeal)) {
      const msg = `"${recipe.name}" is already planned for ${targetMeal} on this date and location.`;
      setError(msg);
      showToast("warning", msg);
      return;
    }
    setSaving(true);
    setError("");
    try {
      const updated = await api(`/diet-chart/${targetEntry.id}`, {
        method: "PUT",
        body: JSON.stringify({
          recipeId: recipe.id,
          servings: targetEntry.servings || recipe.servings || 2,
        }),
        loadingMessage: `Swapping to ${recipe.name}…`,
      });
      if (recipe?.id) {
        setLocalUsage(incrementLocalRecipeUsage(recipe.id));
        setLocalMealUsage((prev) => {
          const key = `${targetMeal}|${recipe.id}`;
          return { ...prev, [key]: (prev[key] || 0) + 1 };
        });
      }
      triggerHaptic("success");
      setEntries((old) =>
        old.map((x) => (String(x.id) === String(targetEntry.id) ? updated : x)),
      );
      showToast("success", `Swapped "${swapTarget.recipeName}" → "${recipe.name}".`);
      closePicker();
      setQuery("");
    } catch (err) {
      const msg = err?.message || "Unable to swap recipe";
      setError(msg);
      showToast("error", msg);
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    if (editServingsTarget?.entry && editServingsValue === "") {
      setEditServingsValue(String(editServingsTarget.entry.servings || 2));
    }
  }, [editServingsTarget, editServingsValue]);

  const closeEditServings = () => {
    if (editServingsSaving) return;
    setEditServingsTarget(null);
    setEditServingsValue("");
  };

  const edit = (entry) => {
    const resolved = resolveEntryRecipe(entry, recipesMap);
    setEditServingsTarget({
      entry,
      recipeName: resolved?.name || "Recipe",
    });
    setEditServingsValue(String(entry.servings || 2));
  };

  const submitEditServings = async (e) => {
    if (e?.preventDefault) e.preventDefault();
    if (!editServingsTarget?.entry || editServingsSaving) return;
    const servings = Number(editServingsValue);
    if (!Number.isFinite(servings) || servings <= 0) {
      setError("Enter a serving quantity greater than zero.");
      return;
    }
    setEditServingsSaving(true);
    try {
      const updated = await api(`/diet-chart/${editServingsTarget.entry.id}`, {
        method: "PUT",
        body: JSON.stringify({ servings }),
      });
      setEntries((old) =>
        old.map((x) => (String(x.id) === String(editServingsTarget.entry.id) ? updated : x)),
      );
      setError("");
      setEditServingsTarget(null);
      setEditServingsValue("");
    } catch (err) {
      setError(err.message || "Unable to update recipe");
    } finally {
      setEditServingsSaving(false);
    }
  };

  const remove = (entry) => {
    const resolved = resolveEntryRecipe(entry, recipesMap);
    setRemoveEntryTarget({
      entry,
      recipeName: resolved?.name || "this recipe",
      mealName: mealFor(entry),
    });
  };

  const confirmRemoveEntry = async () => {
    if (!removeEntryTarget?.entry || removeEntryBusy) return;
    setRemoveEntryBusy(true);
    const removedEntryId = removeEntryTarget.entry.id;
    const removedRecipeName = removeEntryTarget.recipeName || "recipe";
    try {
      const delRes = await api(`/diet-chart/${removedEntryId}`, {
        method: "DELETE",
        silentToast: true,
      });
      triggerHaptic("warning");
      setEntries((old) => old.filter((x) => String(x.id) !== String(removedEntryId)));
      setRemoveEntryTarget(null);
      if (!delRes?.offlineQueued) {
        showToast("success", `Removed ${removedRecipeName} from Diet Chart.`, {
          durationMs: 5000,
          action: {
            label: "Undo",
            onClick: async () => {
              await api(`/diet-chart/${removedEntryId}/restore`, {
                method: "POST",
                silentToast: true,
              });
              load();
              showToast("success", `Restored ${removedRecipeName} to Diet Chart.`);
            },
          },
        });
      }
    } catch (e) {
      setError(e.message || "Unable to remove recipe");
    } finally {
      setRemoveEntryBusy(false);
    }
  };

  const openAddIngredient = async (ingredient) => {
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
      setMarketingCategories(Array.isArray(categoriesResult) ? categoriesResult : []);
      setMarketingLocations(Array.isArray(locBundle?.locations) ? locBundle.locations : locations);
      setMarketingUnits(Array.isArray(unitsResult) ? unitsResult : []);
      if (Array.isArray(historyResult)) {
        setMarketingHistoryRows(historyResult);
      }
    } catch (e) {
      showToast("error", e.message || "Unable to load marketing categories, locations and units.");
    }
  };

  const addIngredientToMarketing = async (formValues) => {
    const itemName = String(formValues.itemName || "").trim();
    if (!itemName || !formValues.purchaseDate || !formValues.locationId || !formValues.categoryId) {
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
      const created = await api("/marketing-list", {
        method: "POST",
        body: JSON.stringify({
          categoryId: formValues.categoryId,
          itemId: String(formValues.itemId || ""),
          itemName,
          quantity: formValues.quantity === "" ? "" : String(formValues.quantity),
          unitId: String(formValues.unitId || ""),
          approximateCost:
            formValues.approximateCost === "" || formValues.approximateCost == null
              ? ""
              : String(formValues.approximateCost),
          purchaseDate: formValues.purchaseDate,
          locationId: formValues.locationId,
          latitude: coords ? coords.latitude : null,
          longitude: coords ? coords.longitude : null,
        }),
        silentToast: true,
      });
      if (created && created.id) {
        setMarketingHistoryRows((prev) => [created, ...prev]);
      }
      void recordLocationSelection(formValues.locationId, {
        coords,
        source: "diet_chart_ingredient",
      });
      showToast("success", `${itemName} added to the marketing list.`);
      setAddIngredient(null);
    } catch (e) {
      showToast("error", e.message || `Unable to add ${itemName} to the marketing list.`);
    } finally {
      setAddingToMarketing(false);
    }
  };

  const selectedLocationName =
    locations.find((loc) => String(loc.id) === String(locationId))?.name || "All locations";

  const refreshWeekStatus = useCallback(async () => {
    if (!date) return;
    setWeekStatus((prev) => ({ ...prev, loading: true }));
    try {
      const qs = new URLSearchParams({ date });
      if (locationId) qs.set("locationId", String(locationId));
      const res = await api(`/diet-chart/week-status?${qs.toString()}`, { silent: true });
      setWeekStatus({
        weekStart: res?.weekStart || "",
        weekEnd: res?.weekEnd || "",
        isEmpty: Boolean(res?.isEmpty),
        loading: false,
      });
    } catch {
      setWeekStatus((prev) => ({ ...prev, isEmpty: false, loading: false }));
    }
  }, [date, locationId]);

  useEffect(() => {
    void refreshWeekStatus();
  }, [refreshWeekStatus, entries.length]);

  const handleWeeklyAutoAddRecipes = async () => {
    if (weeklyAutoAdding || !weekStatus.isEmpty) return;
    setWeeklyAutoAdding(true);
    setError("");
    try {
      const coords = isValidCoordinates(currentCoords)
        ? currentCoords
        : await getCurrentGpsPosition({ timeout: 2500 });
      if (isValidCoordinates(coords)) {
        setCurrentCoords(coords);
      }
      const res = await api("/diet-chart/auto-add-week", {
        method: "POST",
        body: JSON.stringify({
          date,
          locationId,
          latitude: coords ? coords.latitude : null,
          longitude: coords ? coords.longitude : null,
        }),
        silentToast: true,
      });
      await load();
      await refreshWeekStatus();
      const addedCount = Number(res?.addedCount || 0);
      if (addedCount > 0) {
        showToast(
          "success",
          `Weekly Auto Add Recipe: added ${addedCount} ${addedCount === 1 ? "recipe" : "recipes"} for ${res.weekStart} to ${res.weekEnd}.`,
        );
      } else {
        showToast(
          "information",
          `No historical recipes found to fill the week (${res?.weekStart || ""} to ${res?.weekEnd || ""}).`,
        );
      }
    } catch (e) {
      const msg = e.message || "Unable to weekly auto-add recipes.";
      setError(msg);
      showToast("error", msg);
    } finally {
      setWeeklyAutoAdding(false);
    }
  };

  const handleAutoAddRecipes = async () => {
    if (autoAdding) return;
    setAutoAdding(true);
    setError("");
    try {
      const coords = isValidCoordinates(currentCoords)
        ? currentCoords
        : await getCurrentGpsPosition({ timeout: 2500 });
      if (isValidCoordinates(coords)) {
        setCurrentCoords(coords);
      }
      const res = await api("/diet-chart/auto-add", {
        method: "POST",
        body: JSON.stringify({
          date,
          locationId,
          minCount: 5,
          latitude: coords ? coords.latitude : null,
          longitude: coords ? coords.longitude : null,
        }),
        silentToast: true,
      });
      await load();
      const addedList = Array.isArray(res?.added) ? res.added : [];
      const weekday = res?.weekdayName || "this weekday";
      if (addedList.length > 0) {
        const summary = addedList.map((item) => `${item.meal}: ${item.recipeName}`).join(", ");
        showToast(
          "success",
          `Auto-added ${addedList.length} ${addedList.length === 1 ? "recipe" : "recipes"} for ${weekday} (${summary}).`,
        );
      } else if (Array.isArray(res?.skippedExisting) && res.skippedExisting.length === 4) {
        showToast("information", `All 4 meal timings already have recipes for ${date}.`);
      } else {
        showToast(
          "information",
          `No historical recipes with at least 5 uses found for ${weekday} in the empty meal timings.`,
        );
      }
    } catch (e) {
      const msg = e.message || "Unable to auto-add recipes for this date.";
      setError(msg);
      showToast("error", msg);
    } finally {
      setAutoAdding(false);
    }
  };

  const confirmResetDietChart = async () => {
    if (resetting) return;
    setResetting(true);
    setError("");
    try {
      const qs = new URLSearchParams({ date });
      if (locationId) qs.set("locationId", String(locationId));
      const res = await api(`/diet-chart?${qs.toString()}`, {
        method: "DELETE",
        silentToast: true,
      });
      setConfirmResetOpen(false);
      await load();
      const deletedCount = Number(res?.deletedCount || 0);
      const deletedIds = Array.isArray(res?.deletedIds) ? res.deletedIds : [];
      if (deletedCount > 0 && deletedIds.length > 0 && !res?.offlineQueued) {
        showToast(
          "success",
          `Removed ${deletedCount} ${deletedCount === 1 ? "recipe" : "recipes"} from the Diet Chart.`,
          {
            durationMs: 5000,
            action: {
              label: "Undo",
              onClick: async () => {
                await api("/diet-chart/restore-bulk", {
                  method: "POST",
                  body: JSON.stringify({ ids: deletedIds }),
                  silentToast: true,
                });
                load();
                showToast(
                  "success",
                  `Restored ${deletedCount} ${deletedCount === 1 ? "recipe" : "recipes"} to the Diet Chart.`,
                );
              },
            },
          },
        );
      } else {
        showToast(
          "success",
          deletedCount
            ? `Removed ${deletedCount} ${deletedCount === 1 ? "recipe" : "recipes"} from the Diet Chart.`
            : "Diet Chart is already empty for this date and location.",
        );
      }
    } catch (e) {
      setError(e.message || "Unable to reset diet chart.");
    } finally {
      setResetting(false);
    }
  };

  useEffect(() => {
    const onVoice = (event) => {
      const detail = event?.detail;
      if (!detail) return;
      if (detail.type === "refresh-diet-chart") {
        if (detail.date) setDate(detail.date);
        void load();
      } else if (detail.type === "date-step") {
        if (detail.direction === "today") jumpToToday();
        else if (detail.direction === "prev")
          triggerDateSwipe("prev", () => setDate((c) => shiftIsoDate(c || todayKolkata(), -1)));
        else if (detail.direction === "next")
          triggerDateSwipe("next", () => setDate((c) => shiftIsoDate(c || todayKolkata(), 1)));
      }
    };
    window.addEventListener("app:voice-action", onVoice);
    return () => window.removeEventListener("app:voice-action", onVoice);
  }, [load]);

  const mealFor = (entry) => entry.meal;
  const hasRecipesForSelectedDateAndLocation = entries.some(
    (entry) => !locationId || !entry.locationId || String(entry.locationId) === String(locationId),
  );

  const handleShareMenuWhatsApp = () => {
    if (!entries.length) {
      void shareOnWhatsApp("", "No recipes planned for this date to share.");
      return;
    }
    const locName = locationId
      ? locations.find((l) => String(l.id) === String(locationId))?.name || "Selected location"
      : "All locations";
    const lines = [`*Daily Diet — ${formatLongDateWithWeekday(date)}*`, `Location: ${locName}`, ""];
    for (const m of meals) {
      const mealEntries = entries.filter((e) => e.meal === m);
      if (!mealEntries.length) continue;
      lines.push(`*${m}:*`);
      for (const entry of mealEntries) {
        const srv = Number(entry.servings) || 0;
        lines.push(`• ${entry.recipe?.name || "Recipe"}${srv > 0 ? ` (${srv} srv)` : ""}`);
      }
      lines.push("");
    }
    void shareOnWhatsApp(lines.join("\n"));
  };

  const [stickyHeaderOffset, setStickyHeaderOffset] = useState(64);
  const [showFloatingDate, setShowFloatingDate] = useState(false);
  const dateBarRef = useRef(null);
  const controlsCardRef = useRef(null);

  useEffect(() => {
    const headerEl = document.querySelector(".site-header");
    const updateOffset = () => {
      const h = headerEl ? Math.round(headerEl.getBoundingClientRect().height || 0) : 64;
      const offset = h > 0 ? h : 64;
      setStickyHeaderOffset(offset);
      const targetEl = dateBarRef.current || controlsCardRef.current;
      if (targetEl) {
        const rect = targetEl.getBoundingClientRect();
        setShowFloatingDate(rect.bottom <= offset + 2);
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
  }, [controlsCollapsed]);

  const touchSwipeRef = useRef({ x: 0, y: 0, t: 0, ignore: true });
  const lastTapRef = useRef({ t: 0, x: 0, y: 0 });
  const jumpToToday = () => {
    const target = todayKolkata();
    if (date !== target) {
      triggerDateSwipe(target > date ? "next" : "prev", () => setDate(target));
    }
  };
  const handleDoubleClick = (e) => {
    const target = e.target;
    if (
      target &&
      typeof target.closest === "function" &&
      target.closest(
        "[data-no-date-swipe], button, a, input, select, textarea, label, .modal-backdrop, .diet-modal-backdrop",
      )
    ) {
      return;
    }
    jumpToToday();
  };

  const hasAnyRecipeStockOut = useMemo(() => {
    if (!entries.length || !dietChartStockOuts.length) return false;
    return entries.some((entry) => {
      const resolved = resolveEntryRecipe(entry, recipesMap);
      const recLower = String(resolved?.name || "")
        .trim()
        .toLowerCase();
      const mealLower = String(entry?.meal || "")
        .trim()
        .toLowerCase();
      return dietChartStockOuts.some(
        (s) =>
          String(s.recipeName || "")
            .trim()
            .toLowerCase() === recLower &&
          (!s.foodTiming || String(s.foodTiming).trim().toLowerCase() === mealLower),
      );
    });
  }, [entries, recipesMap, dietChartStockOuts]);

  const handleTouchStart = (e) => {
    if (!isGesturesEnabled()) return;
    if (
      e.touches.length !== 1 ||
      adding ||
      Boolean(viewer) ||
      ingStockOutOpen ||
      batchInvOpen ||
      stockOutModalOpen ||
      Boolean(stockWarningModal) ||
      Boolean(editServingsTarget) ||
      Boolean(removeEntryTarget) ||
      Boolean(addIngredient)
    ) {
      touchSwipeRef.current = { x: 0, y: 0, t: 0, ignore: true };
      return;
    }
    const target = e.target;
    if (
      target &&
      typeof target.closest === "function" &&
      target.closest(
        "input, select, textarea, .table-scroll, .diet-modal-backdrop, .modal-backdrop",
      )
    ) {
      touchSwipeRef.current = { x: 0, y: 0, t: 0, ignore: true };
      return;
    }
    const touch = e.touches[0];
    touchSwipeRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      t: Date.now(),
      ignore: false,
    };
  };

  const handleTouchEnd = (e) => {
    const start = touchSwipeRef.current;
    if (!start || start.ignore || !e.changedTouches || !e.changedTouches.length) return;
    touchSwipeRef.current.ignore = true;
    const touch = e.changedTouches[0];
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    const dt = Date.now() - start.t;
    if (dt < 300 && Math.abs(dx) < 12 && Math.abs(dy) < 12) {
      const target = e.target;
      if (!(
        target &&
        typeof target.closest === "function" &&
        target.closest(
          "button, a, input, select, textarea, label, .modal-backdrop, .diet-modal-backdrop",
        )
      )) {
        const now = Date.now();
        const prev = lastTapRef.current;
        if (now - prev.t < 320 && Math.hypot(touch.clientX - prev.x, touch.clientY - prev.y) < 40) {
          lastTapRef.current = { t: 0, x: 0, y: 0 };
          jumpToToday();
          return;
        }
        lastTapRef.current = { t: now, x: touch.clientX, y: touch.clientY };
      }
      return;
    }
    if (dt > 700 || Math.abs(dx) < 60 || Math.abs(dx) <= Math.abs(dy) * 1.5) {
      return;
    }
    if (dx > 0) {
      // Swipe left-to-right -> previous day
      triggerDateSwipe("prev", () => setDate((c) => shiftIsoDate(c || todayKolkata(), -1)));
    } else {
      // Swipe right-to-left -> next day
      triggerDateSwipe("next", () => setDate((c) => shiftIsoDate(c || todayKolkata(), 1)));
    }
  };

  const [recentDishDaysAgo, setRecentDishDaysAgo] = useState(() => new Map());
  useEffect(() => {
    if (!date || isOffline) {
      setRecentDishDaysAgo(new Map());
      return undefined;
    }
    let cancelled = false;
    const dayOffsets = [-7, -6, -5, -4, -3, -2, -1];
    const queries = dayOffsets.map((offset) => {
      const iso = shiftIsoDate(date, offset);
      const qs = new URLSearchParams({ date: iso });
      if (locationId) qs.set("locationId", String(locationId));
      return api(`/diet-chart?${qs.toString()}`, { silent: true })
        .then((res) => ({ daysAgo: Math.abs(offset), rows: Array.isArray(res) ? res : [] }))
        .catch(() => ({ daysAgo: Math.abs(offset), rows: [] }));
    });
    Promise.all(queries).then((results) => {
      if (cancelled) return;
      const map = new Map();
      for (const { daysAgo, rows: dayRows } of results) {
        for (const row of dayRows) {
          const resolved = resolveEntryRecipe(row, recipesMap);
          const key = String(resolved?.name || row?.recipeSnapshot?.name || "")
            .trim()
            .toLowerCase();
          if (!key) continue;
          const prev = map.get(key);
          if (prev == null || daysAgo < prev) map.set(key, daysAgo);
        }
      }
      setRecentDishDaysAgo(map);
    });
    return () => {
      cancelled = true;
    };
  }, [date, locationId, isOffline, recipesMap, reloadTick]);

  return (
    <main
      className="diet-page"
      style={{ touchAction: "pan-y" }}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      onDoubleClick={handleDoubleClick}
    >
      <div className="page-heading">
        <div>
          <h1>Daily Diet</h1>
          <p>Plan meals independently for each date using your reusable recipe library.</p>
        </div>
        <div className="form-actions">
          <button
            type="button"
            className={kitchenMode ? "diet-primary" : "diet-secondary"}
            aria-pressed={kitchenMode}
            disabled={!kitchenModeEligibility.eligible}
            onClick={toggleKitchenMode}
            title={
              !kitchenModeEligibility.eligible
                ? kitchenModeEligibility.reason
                : kitchenMode
                  ? "Exit Kitchen Mode back to full Daily Diet view"
                  : "Switch to thumb-friendly Kitchen Mode checklist for quick actual stock-out updates"
            }
            style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
          >
            <ChefHat size={16} />
            <span>{kitchenMode ? "Kitchen Mode On" : "Kitchen Mode"}</span>
          </button>
          {!kitchenMode && (
            <>
          <button
            type="button"
            className="diet-primary"
            disabled={isSelectedDateLocked}
            title={isSelectedDateLocked ? "Locked: 1 week old or older" : "Add recipe"}
            onClick={() => {
              if (isSelectedDateLocked) return;
              setSwapTarget(null);
              setMeal("Breakfast");
              setPickerLimit(INITIAL_PICKER_LIMIT);
              setPickerCategory("All");
              setAdding(true);
            }}
          >
            <Plus size={17} /> Add Recipe
          </button>
          <button
            type="button"
            className="diet-secondary"
            disabled={
              isOffline || isSelectedDateLocked || autoAdding || loading || hasRecipesForSelectedDateAndLocation
            }
            onClick={() => void handleAutoAddRecipes()}
            title={
              isOffline
                ? "Unavailable offline"
                : hasRecipesForSelectedDateAndLocation
                  ? "Auto Add Recipe is disabled because recipes are already added for this date and location"
                  : "Auto-add the most frequently used recipe (5+ uses) for each empty meal on this weekday"
            }
          >
            <Sparkles size={16} /> {autoAdding ? "Auto adding…" : "Auto Add Recipe"}
          </button>
          <button
            type="button"
            className="diet-secondary"
            onClick={() => setConfirmResetOpen(true)}
            disabled={
              isSelectedDateLocked ||
              resetting ||
              loading ||
              !entries.length ||
              hasAnyRecipeStockOut
            }
            title={
              hasAnyRecipeStockOut
                ? "Cannot reset: at least one recipe on this day/location already has stock out registered"
                : "Remove all recipes in Breakfast, Lunch, Evening Snacks, and Dinner for the selected date and location"
            }
          >
            <RotateCcw size={16} /> {resetting ? "Resetting…" : "Reset"}
          </button>
            </>
          )}
        </div>
      </div>
      <section ref={controlsCardRef} className="card" style={{ marginBottom: 12 }}>
        <button
          type="button"
          className="collapsible-form-toggle"
          aria-expanded={!controlsCollapsed}
          onClick={() => setControlsCollapsed((v) => !v)}
          style={!controlsCollapsed ? { marginBottom: 10 } : undefined}
        >
          <span className="collapsible-form-toggle-left">
            <CalendarDays size={17} />
            <span>Date, Location &amp; Quick Actions</span>
          </span>
          <span className="collapsible-form-toggle-left">
            {controlsCollapsed ? (
              <span className="collapsible-form-toggle-hint">
                {formatLongDateWithWeekday(date)}
              </span>
            ) : null}
            {controlsCollapsed ? <ChevronRight size={17} /> : <ChevronDown size={17} />}
          </span>
        </button>
        {!controlsCollapsed ? (
          <>
            {!kitchenMode ? (
            <div
              className="diet-weekly-auto-bar"
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                flexWrap: "wrap",
                gap: "8px",
                marginBottom: "8px",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                <button
                  type="button"
                  className="diet-secondary"
                  disabled={
                    isOffline ||
                    isSelectedDateLocked ||
                    weeklyAutoAdding ||
                    weekStatus.loading ||
                    loading ||
                    !weekStatus.isEmpty
                  }
                  onClick={() => void handleWeeklyAutoAddRecipes()}
                  title={
                    isOffline
                      ? "Unavailable offline"
                      : weekStatus.isEmpty
                        ? `Fill Sunday–Saturday (${weekStatus.weekStart} to ${weekStatus.weekEnd}) from history & Marketing List ingredients`
                        : `Disabled: ${weekStatus.weekStart || "This week"} – ${weekStatus.weekEnd || ""} already has recipes`
                  }
                  style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
                >
                  <Sparkles size={15} />
                  {weeklyAutoAdding ? "Adding week…" : "Weekly Auto Add Recipe"}
                </button>
                <button
                  type="button"
                  className="diet-secondary"
                  disabled={isOffline || weekStatus.loading || loading || weeklyHtmlDownloading}
                  onClick={() => void handleDownloadWeeklyHtml()}
                  title={
                    isOffline
                      ? "Unavailable offline"
                      : `Download Sunday–Saturday (${weekStatus.weekStart || ""} to ${weekStatus.weekEnd || ""}) Interactive Diet Chart HTML`
                  }
                  style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
                >
                  <Download size={15} />
                  {weeklyHtmlDownloading ? "Generating HTML…" : "Weekly Diet Chart HTML"}
                </button>
                <button
                  type="button"
                  className="diet-secondary whatsapp-share-btn"
                  disabled={loading || !entries.length}
                  onClick={handleShareMenuWhatsApp}
                  title="Share today's Daily Diet menu on WhatsApp"
                >
                  <WhatsAppIcon size={15} />
                  WhatsApp
                </button>
              </div>
              {weekStatus.weekStart && weekStatus.weekEnd ? (
                <span className="diet-muted" style={{ fontSize: "0.82rem" }}>
                  Week (Sun–Sat): {weekStatus.weekStart} to {weekStatus.weekEnd}
                  {weekStatus.isEmpty ? " · Empty" : " · Has recipes"}
                </span>
              ) : null}
            </div>
            ) : null}
            <div className="diet-date-bar" ref={dateBarRef}>
              <CalendarDays size={18} />
              <label htmlFor="diet-chart-date">Selected date</label>
              <input
                id="diet-chart-date"
                type="date"
                value={date}
                disabled={isOffline}
                onChange={(e) => {
                  if (isOffline) return;
                  setDate(e.target.value);
                }}
              />
              <span className="date-long-preview">{formatLongDateWithWeekday(date)}</span>
              {holidayInfo.isHolidayTheme ? (
                <span className="holiday-date-pill">{holidayInfo.label}</span>
              ) : null}
              <div className="date-nav-row">
                <button
                  type="button"
                  className="diet-secondary date-nav-btn"
                  disabled={isOffline}
                  onClick={() =>
                    triggerDateSwipe("prev", () =>
                      setDate((current) => shiftIsoDate(current || todayKolkata(), -1)),
                    )
                  }
                >
                  <ChevronLeft size={14} />
                  <span>Previous date</span>
                </button>
                <button
                  type="button"
                  className="diet-secondary date-nav-btn"
                  disabled={isOffline || date === todayKolkata()}
                  onClick={() => {
                    const target = todayKolkata();
                    if (date !== target) {
                      triggerDateSwipe(target > date ? "next" : "prev", () => setDate(target));
                    }
                  }}
                  title="Reset date to today"
                >
                  <span>Today</span>
                </button>
                <button
                  type="button"
                  className="diet-secondary date-nav-btn"
                  disabled={isOffline}
                  onClick={() =>
                    triggerDateSwipe("next", () =>
                      setDate((current) => shiftIsoDate(current || todayKolkata(), 1)),
                    )
                  }
                >
                  <span>Next date</span>
                  <ChevronRight size={14} />
                </button>
              </div>
            </div>
            <div className="diet-date-bar">
              <MapPin size={18} />
              <label htmlFor="diet-chart-location">Location</label>
              <select
                id="diet-chart-location"
                disabled={globalLocation.isLocked}
                value={globalLocation.isLocked ? globalLocation.id : locationId}
                onChange={(e) => {
                  const val = e.target.value;
                  userChoseLocationRef.current = Boolean(val);
                  setAutoLocationHint("");
                  setLocationId(val);
                  setAdding(false);
                  if (val) {
                    void recordLocationSelection(val, {
                      coords: currentCoords,
                      source: "diet_chart_select",
                    });
                  }
                }}
              >
                {locations.map((location) => (
                  <option key={location.id} value={location.id}>
                    {formatLocationOptionLabel(location)}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="diet-secondary diet-gps-btn"
                onClick={handleAutoDetectLocation}
                disabled={globalLocation.isLocked || detectingGps || !locations.length}
                title="Auto-select nearest & most frequent location from current GPS"
              >
                <LocateFixed size={15} />
                <span>{detectingGps ? "Locating…" : "Auto GPS"}</span>
              </button>
              {autoLocationHint && (
                <span className="diet-auto-location-hint">{autoLocationHint}</span>
              )}
            </div>
          </>
        ) : null}
      </section>
      {date <= todayKolkata() ? (
        <div
          className="diet-date-bar"
          style={{
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "8px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <span style={{ fontWeight: 600 }}>Day&apos;s Total Recipe Expense:</span>
            <strong style={{ color: "var(--primary, #1769aa)", fontSize: "1.05rem" }}>
              {dayRecipeSummary.hasPrice ? `₹${dayRecipeSummary.total.toFixed(2)}` : "—"}
            </strong>
          </div>
          {dayRecipeSummary.totalCount > 0 ? (
            <span className="diet-muted" style={{ fontSize: "0.84rem" }}>
              {dayRecipeSummary.pricedCount} of {dayRecipeSummary.totalCount}{" "}
              {dayRecipeSummary.totalCount === 1 ? "recipe" : "recipes"} priced
            </span>
          ) : null}
        </div>
      ) : null}
      {showFloatingDate ? (
        <div className="diet-sticky-date-banner" style={{ top: `${stickyHeaderOffset}px` }}>
          <CalendarDays size={16} />
          <span>
            {[
              date ? formatLongDateWithWeekday(date) : null,
              selectedLocationName ? `Location: ${selectedLocationName}` : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </div>
      ) : null}
      {error && <div className="diet-error">{error}</div>}
      {isSelectedDateLocked && (
        <div
          className="diet-error"
          style={{
            background: "var(--soft, #f1f5f9)",
            color: "var(--muted, #475569)",
            borderColor: "var(--line, #cbd5e1)",
          }}
        >
          Locked: Food chart entries that are 1 week old or older are read-only and cannot be
          edited.
        </div>
      )}
      <div ref={dietMealsRef}>
        {loading ? (
          <p>Loading diet chart…</p>
        ) : kitchenMode ? (
          <KitchenModeView
            date={date}
            locationId={locationId}
            entries={entries}
            recipesMap={recipesMap}
            resolveEntryRecipe={resolveEntryRecipe}
            dietChartStockOuts={dietChartStockOuts}
            isSelectedDateLocked={isSelectedDateLocked}
            isOffline={isOffline}
            isProtectedForEditor={isProtectedForEditor}
            onReplaceRecipe={openSwapPicker}
            onRemoveRecipe={remove}
            onAddRecipe={(targetMeal) => {
              if (isSelectedDateLocked) return;
              setSwapTarget(null);
              setMeal(targetMeal);
              setPickerLimit(INITIAL_PICKER_LIMIT);
              setPickerCategory("All");
              setQuery("");
              setAdding(true);
            }}
            onStockOutSubmitted={async () => {
              await Promise.all([
                loadDietChartStockOuts(),
                loadRecipesCatalogue(true, true),
              ]);
            }}
          />
        ) : (
          <div className="diet-meals">
            {meals.map((m) => {
              const list = entries
                .filter((x) => x.meal === m)
                .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
              let mealApproxTotal = 0;
              let hasMealApproxPrice = false;
              for (const entry of list) {
                const resolved = resolveEntryRecipe(entry, recipesMap);
                const actualPrice = getActualRecipeStockOutPrice(resolved?.name, entry.meal || m);
                if (actualPrice != null && Number.isFinite(actualPrice)) {
                  mealApproxTotal += actualPrice;
                  hasMealApproxPrice = true;
                }
              }
              const collapsibleMealsOn = isCollapsibilityEnabled();
              const isCollapsed = collapsibleMealsOn ? Boolean(collapsedMeals[m]) : false;
              return (
                <section className="diet-meal-card" key={m}>
                  <header
                    style={{ cursor: collapsibleMealsOn ? "pointer" : "default" }}
                    onClick={collapsibleMealsOn ? () => toggleMealCollapse(m) : undefined}
                    aria-expanded={collapsibleMealsOn ? !isCollapsed : undefined}
                  >
                    {collapsibleMealsOn ? (
                      <span
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          color: "var(--muted)",
                          flexShrink: 0,
                        }}
                        aria-hidden="true"
                      >
                        {isCollapsed ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
                      </span>
                    ) : null}
                    <h2>
                      {m}
                      {hasMealApproxPrice ? (
                        <span
                          style={{
                            marginLeft: 8,
                            fontSize: "0.84rem",
                            fontWeight: 600,
                            color: "var(--primary, #1769aa)",
                          }}
                        >
                          · ₹{mealApproxTotal.toFixed(2)}
                        </span>
                      ) : null}
                    </h2>
                    <span>
                      {list.length} {list.length === 1 ? "recipe" : "recipes"}
                    </span>
                    <button
                      type="button"
                      className="diet-secondary diet-add-meal"
                      disabled={isSelectedDateLocked}
                      title={
                        isSelectedDateLocked ? "Locked: 1 week old or older" : `Add recipe to ${m}`
                      }
                      onClick={(e) => {
                        e.stopPropagation();
                        if (isSelectedDateLocked) return;
                        setSwapTarget(null);
                        setMeal(m);
                        setPickerLimit(INITIAL_PICKER_LIMIT);
                        setPickerCategory("All");
                        setAdding(true);
                        setQuery("");
                      }}
                    >
                      <Plus size={15} /> Add
                    </button>
                  </header>
                  {isCollapsed ? null : list.length ? (
                    <div className="diet-meal-entries">
                      {list.map((entry) => {
                        const resolved = resolveEntryRecipe(entry, recipesMap);
                        const recLower = String(resolved.name || "")
                          .trim()
                          .toLowerCase();
                        const mealLower = String(entry.meal || m || "")
                          .trim()
                          .toLowerCase();
                        const hasRecipeStockOut = dietChartStockOuts.some(
                          (s) =>
                            String(s.recipeName || "")
                              .trim()
                              .toLowerCase() === recLower &&
                            (!s.foodTiming ||
                              String(s.foodTiming).trim().toLowerCase() === mealLower),
                        );
                        const actualRecipePrice = getActualRecipeStockOutPrice(
                          resolved.name,
                          entry.meal || m,
                        );
                        const isOutsideFood = Boolean(
                          entry?.isOutsideFood || entry?.recipe?.isOutsideFood,
                        );
                        if (isOutsideFood) {
                          return (
                            <article className="diet-recipe-row" key={entry.id}>
                              <div className="diet-recipe-main">
                                <strong>
                                  {resolved.name}
                                  <span className="outside-food-badge">Outside Food</span>
                                </strong>
                              </div>
                            </article>
                          );
                        }
                        return (
                          <article className="diet-recipe-row" key={entry.id}>
                            <div className="diet-recipe-main">
                              <strong>
                                {resolved.name}
                                {entry.requestedByGuest ? (
                                  <span
                                    className="diet-requested-badge"
                                    title={
                                      entry.requestedByName
                                        ? entry.requestedRecipeName &&
                                          entry.requestedRecipeName.trim().toLowerCase() !==
                                            String(resolved.name || "").trim().toLowerCase()
                                          ? `Requested by ${entry.requestedByName} ("${entry.requestedRecipeName}")`
                                          : `Requested by ${entry.requestedByName}`
                                        : "Requested"
                                    }
                                  >
                                    Requested
                                  </span>
                                ) : null}
                                {actualRecipePrice != null ? (
                                  <span
                                    style={{
                                      marginLeft: 8,
                                      fontSize: "0.82rem",
                                      fontWeight: 600,
                                      color: "var(--primary, #1769aa)",
                                    }}
                                  >
                                    · ₹{actualRecipePrice.toFixed(2)}
                                  </span>
                                ) : null}
                              </strong>
                              <span>
                                {resolved.category} · Serves {entry.servings}
                              </span>
                            </div>
                            <div className="diet-actions diet-actions-compact">
                              {(() => {
                                const fb = ["like", "dislike"].includes(resolved?.feedback)
                                  ? resolved.feedback
                                  : "none";
                                const fbClass =
                                  fb === "like"
                                    ? "is-like"
                                    : fb === "dislike"
                                      ? "is-dislike"
                                      : "is-none";
                                const fbTitle =
                                  fb === "like"
                                    ? "Liked"
                                    : fb === "dislike"
                                      ? "Disliked"
                                      : "No feedback";
                                return (
                                  <button
                                    type="button"
                                    className={`icon-button diet-recipe-feedback-btn is-diet-chart-readonly ${fbClass}`}
                                    disabled
                                    title={fbTitle}
                                    aria-label={fbTitle}
                                  >
                                    {fb === "dislike" ? (
                                      <ThumbsDown size={16} strokeWidth={2.4} />
                                    ) : (
                                      <ThumbsUp size={16} strokeWidth={2.4} />
                                    )}
                                  </button>
                                );
                              })()}
                              <button
                                type="button"
                                className="icon-button"
                                title={
                                  isSelectedDateLocked
                                    ? "Locked: 1 week old or older"
                                    : hasRecipeStockOut
                                      ? "Cannot swap: stock out already registered for this recipe"
                                      : isProtectedForEditor(entry)
                                        ? "Editors cannot modify entries created by an Admin or Manager"
                                        : "Quick swap dish (in-place replace)"
                                }
                                aria-label={`Swap ${resolved.name}`}
                                disabled={
                                  isSelectedDateLocked ||
                                  hasRecipeStockOut ||
                                  isProtectedForEditor(entry)
                                }
                                onClick={() => openSwapPicker(entry, resolved)}
                              >
                                <ArrowLeftRight size={15} />
                              </button>
                              <button
                                className="icon-button"
                                title={
                                  isSelectedDateLocked
                                    ? "Locked: 1 week old or older"
                                    : "Edit servings"
                                }
                                aria-label="Edit servings"
                                title={
                                  isProtectedForEditor(entry)
                                    ? "Editors cannot modify entries created by an Admin or Manager"
                                    : undefined
                                }
                                disabled={isSelectedDateLocked || isProtectedForEditor(entry)}
                                onClick={() => edit(entry)}
                              >
                                <Pencil size={15} />
                              </button>
                              {canSubmitStockOut ? (
                                <>
                                  <button
                                    type="button"
                                    className={`icon-button diet-stock-out-btn${hasRecipeStockOut ? " is-registered" : ""}`}
                                    disabled={!hasRecipeStockOut}
                                    title={
                                      hasRecipeStockOut
                                        ? "Stock out registered — click to view items"
                                        : "No stock out registered for this recipe"
                                    }
                                    aria-label="View last stock out items"
                                    onClick={() => void openLastStockOut(entry)}
                                  >
                                    <ClipboardList size={15} />
                                  </button>
                                  <button
                                    type="button"
                                    className="icon-button diet-update-inventory-btn"
                                    disabled={
                                      isSelectedDateLocked || !canRegisterIngredientStockOut
                                    }
                                    title={
                                      isSelectedDateLocked
                                        ? "Locked: 1 week old or older"
                                        : !canRegisterIngredientStockOut
                                          ? "Update Inventory is only available for the last 7 days"
                                          : "Add / update inventory from last stock out of this recipe"
                                    }
                                    aria-label="Add or update inventory"
                                    onClick={() => void openBatchUpdateInventory(entry, resolved)}
                                  >
                                    <Package size={15} />
                                  </button>
                                </>
                              ) : null}
                              <button
                                className="icon-button"
                                title="View recipe"
                                aria-label="View recipe"
                                onClick={() => setViewer(entry)}
                              >
                                <BookOpen size={15} />
                              </button>
                              <button
                                className="icon-button danger"
                                title={
                                  isSelectedDateLocked
                                    ? "Locked: 1 week old or older"
                                    : isProtectedForEditor(entry)
                                      ? "Editors cannot remove entries created by an Admin or Manager"
                                      : hasRecipeStockOut
                                        ? "Cannot remove: stock out already registered for this recipe"
                                        : "Remove from this day's chart"
                                }
                                aria-label="Remove recipe"
                                disabled={
                                  isSelectedDateLocked ||
                                  hasRecipeStockOut ||
                                  isProtectedForEditor(entry)
                                }
                                onClick={() => remove(entry)}
                              >
                                <Trash2 size={15} />
                              </button>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="diet-empty">No recipes planned for {m.toLowerCase()}.</p>
                  )}
                </section>
              );
            })}
          </div>
        )}
        <PrepAheadBanner
          date={date}
          locationId={locationId}
          recipesMap={recipesMap}
          resolveEntryRecipe={resolveEntryRecipe}
          isOffline={isOffline}
          onJumpToTomorrow={(nextIso) =>
            triggerDateSwipe("next", () => setDate(nextIso))
          }
        />
      </div>
      {addingPresence.mounted && (
        <div
          className={`diet-modal-backdrop${addingPresence.closing ? " is-closing" : ""}`}
          onMouseDown={(e) =>
            !addingPresence.closing && e.target === e.currentTarget && closePicker()
          }
        >
          <section
            className={`diet-modal diet-picker${addingPresence.closing ? " is-closing" : ""}`}
          >
            <header>
              <div>
                <h2>{swapTarget ? "Swap Recipe" : "Add Recipe"}</h2>
                <p className="diet-muted">
                  {swapTarget ? (
                    <>
                      Replacing <strong>{swapTarget.recipeName}</strong> in {meal} · Tap a dish to
                      swap in place.
                    </>
                  ) : (
                    <>
                      {date} ·{" "}
                      {locations.find((x) => String(x.id) === String(locationId))?.name ||
                        "All locations"}{" "}
                      · Choose the meal and recipe to add.
                    </>
                  )}
                </p>
              </div>
              <button className="icon-button" onClick={closePicker} aria-label="Close">
                <X size={18} />
              </button>
            </header>
            <label>
              <span>
                Meal section <RequiredStar />
              </span>
              <select
                required
                value={meal}
                disabled={Boolean(swapTarget)}
                onChange={(e) => setMeal(e.target.value)}
              >
                {meals.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </label>
            <label className="diet-search">
              <Search size={17} />
              <input
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPickerLimit(INITIAL_PICKER_LIMIT);
                }}
                placeholder="Search recipe, ingredient, category or region…"
              />
              {query && (
                <button
                  type="button"
                  className="diet-search-clear"
                  onClick={() => {
                    setQuery("");
                    setPickerLimit(INITIAL_PICKER_LIMIT);
                  }}
                  aria-label="Clear search"
                  title="Clear search"
                >
                  <X size={15} />
                </button>
              )}
              <span className="diet-search-badge">
                {filteredRecipes.length} {filteredRecipes.length === 1 ? "match" : "matches"}
              </span>
            </label>
            <div className="diet-category-chips diet-picker-chips">
              {pickerCategories.map((cat) => (
                <button
                  type="button"
                  key={cat}
                  className={`diet-category-chip${pickerCategory === cat ? " active" : ""}`}
                  onClick={() => {
                    setPickerCategory(cat);
                    setPickerLimit(INITIAL_PICKER_LIMIT);
                  }}
                >
                  {cat}
                </button>
              ))}
            </div>
            {(query || pickerCategory !== "All") && (
              <div className="diet-search-meta" style={{ margin: "-2px 0 10px" }}>
                <span>
                  Showing {filteredRecipes.length}{" "}
                  {filteredRecipes.length === 1 ? "match" : "matches"}
                  {pickerCategory !== "All" ? ` in ${pickerCategory}` : ""}
                  {query ? ` for "${query}"` : ""}
                </span>
                <button
                  type="button"
                  className="diet-clear-filters-btn"
                  onClick={() => {
                    setQuery("");
                    setPickerCategory("All");
                    setPickerLimit(INITIAL_PICKER_LIMIT);
                  }}
                >
                  Clear filters
                </button>
              </div>
            )}
            <div className="diet-picker-list">
              {recipesLoading && !recipes.length ? (
                <p className="diet-empty">Loading recipes…</p>
              ) : (
                <>
                  {visiblePickerRecipes.map((r) => {
                    const usageCount = getRecipeUsageCount(r);
                    const mealUsageCount = getRecipeMealUsageCount(r, meal);
                    const mealWeekdayUsageCount = getRecipeMealWeekdayUsageCount(
                      r,
                      meal,
                      selectedWeekday,
                    );
                    const isDuplicate = isRecipeAlreadyInMeal(r, meal);
                    return (
                      <div
                        className={`diet-picker-item${isDuplicate ? " is-duplicate-item" : ""}`}
                        key={r.id}
                      >
                        <div>
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 8,
                              flexWrap: "wrap",
                            }}
                          >
                            <strong>
                              {r.name}
                              {r.approxRecipePrice != null ? (
                                <span
                                  style={{
                                    marginLeft: 8,
                                    fontSize: "0.82rem",
                                    fontWeight: 600,
                                    color: "var(--primary, #1769aa)",
                                  }}
                                >
                                  · ₹{Number(r.approxRecipePrice).toFixed(2)}
                                </span>
                              ) : null}
                            </strong>
                            {isDuplicate && (
                              <span className="diet-duplicate-badge">
                                Already planned for {meal}
                              </span>
                            )}
                            {(() => {
                              const daysAgo = recentDishDaysAgo.get(
                                String(r.name || "").trim().toLowerCase(),
                              );
                              if (daysAgo == null) return null;
                              return (
                                <span
                                  className="diet-usage-badge"
                                  style={{
                                    background: "#fef3c7",
                                    color: "#78350f",
                                    border: "1px solid #d97706",
                                    fontWeight: 700,
                                  }}
                                >
                                  Served {daysAgo} {daysAgo === 1 ? "day" : "days"} ago
                                </span>
                              );
                            })()}
                          </div>
                          <span>
                            {r.category} · {r.region} · {r.ingredients?.length || 0} ingredients
                            {(mealWeekdayUsageCount > 0 ||
                              mealUsageCount > 0 ||
                              usageCount > 0) && (
                              <span className="diet-usage-badge" style={{ marginLeft: 6 }}>
                                {mealWeekdayUsageCount > 0
                                  ? `Used ${mealWeekdayUsageCount}x on ${selectedWeekdayLabel} ${meal}`
                                  : mealUsageCount > 0
                                    ? `Used ${mealUsageCount}x in ${meal}`
                                    : `Used ${usageCount}x`}
                              </span>
                            )}
                          </span>
                        </div>
                        <div className="diet-picker-actions">
                          <button
                            type="button"
                            className="icon-button"
                            title={`View details for ${r.name}`}
                            aria-label={`View details for ${r.name}`}
                            onClick={() =>
                              setViewer({
                                recipeId: r.id,
                                recipeName: r.name,
                                meal,
                                servings: r.servings || 2,
                                recipeSnapshot: r,
                                _fromPicker: true,
                              })
                            }
                          >
                            <BookOpen size={15} />
                          </button>
                          <button
                            type="button"
                            className={
                              isDuplicate ? "icon-button" : "icon-button diet-picker-add-icon"
                            }
                            disabled={saving || isDuplicate}
                            title={
                              isDuplicate
                                ? `"${r.name}" is already planned for ${meal} on this date and location`
                                : swapTarget
                                  ? `Swap "${swapTarget.recipeName}" with "${r.name}"`
                                  : `Add ${r.name} to ${meal}`
                            }
                            aria-label={
                              isDuplicate
                                ? `${r.name} already added`
                                : swapTarget
                                  ? `Swap with ${r.name}`
                                  : `Add ${r.name} to ${meal}`
                            }
                            onClick={() => (swapTarget ? void swapDish(r) : void add(r))}
                          >
                            {isDuplicate ? (
                              <Check size={15} />
                            ) : swapTarget ? (
                              <ArrowLeftRight size={15} />
                            ) : (
                              <Plus size={15} />
                            )}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                  {filteredRecipes.length > visiblePickerRecipes.length && (
                    <div className="diet-picker-more">
                      <button
                        type="button"
                        className="diet-secondary"
                        onClick={() => setPickerLimit((n) => n + INITIAL_PICKER_LIMIT)}
                      >
                        Show more recipes ({filteredRecipes.length - visiblePickerRecipes.length}{" "}
                        more)
                      </button>
                    </div>
                  )}
                  {!filteredRecipes.length && (
                    <div className="diet-empty">
                      <p style={{ margin: "0 0 8px" }}>
                        {query ? "No matching recipes found." : "Unable to load recipes."}
                      </p>
                      {!query && (
                        <button
                          type="button"
                          className="diet-secondary"
                          onClick={() => void loadRecipesCatalogue(false)}
                        >
                          Retry loading recipes
                        </button>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          </section>
        </div>
      )}
      <RecipeLastStockOutModal
        open={stockOutModalOpen}
        loading={stockOutModalLoading}
        data={stockOutModalData}
        recipeName={stockOutModalRecipe}
        onClose={closeLastStockOut}
      />
      <RecipeViewer
        entry={viewer}
        recipe={viewer ? resolveEntryRecipe(viewer, recipesMap) : null}
        onClose={() => setViewer(null)}
        onAddFromPicker={
          viewer?._fromPicker
            ? async (r) => {
                await add(r);
                setViewer(null);
              }
            : null
        }
        isAlreadyInMeal={
          viewer?._fromPicker
            ? isRecipeAlreadyInMeal(resolveEntryRecipe(viewer, recipesMap), viewer.meal || meal)
            : false
        }
        addingSaving={saving}
                  recentDaysAgo={recentDishDaysAgo.get(
                    String(resolveEntryRecipe(viewer, recipesMap)?.name || "")
                      .trim()
                      .toLowerCase(),
                  ) ?? null}
        onAddIngredient={openAddIngredient}
        showStockOutButton={canSubmitStockOut}
        onRegisterStockOut={openIngredientStockOut}
        onOpenBatchUpdateInventory={openBatchUpdateInventory}
        isLocked={isSelectedDateLocked}
        canRegisterStockOut={canRegisterIngredientStockOut}
        dietChartStockOuts={dietChartStockOuts}
        mappedItemsByIngredient={mappedItemsByIngredient}
        inStockItemIdSet={inStockItemIdSet}
        inStockItemNameSet={inStockItemNameSet}
        stockStatusByItemId={stockStatusByItemId}
        stockStatusByItemName={stockStatusByItemName}
      />
      <Modal
        open={ingStockOutOpen}
        title={`Register Stock Out${ingStockOutForm.ingredientName ? ` — ${ingStockOutForm.ingredientName}` : ""}`}
        onClose={() => setIngStockOutOpen(false)}
        footer={
          <>
            <button type="button" className="secondary" onClick={() => setIngStockOutOpen(false)}>
              Cancel
            </button>
            <button
              type="submit"
              form="fc-ing-stock-out-form"
              className="primary"
              disabled={savingIngStockOut}
            >
              {savingIngStockOut ? "Saving…" : "Register Stock Out"}
            </button>
          </>
        }
      >
        <form id="fc-ing-stock-out-form" className="form-grid" onSubmit={submitIngredientStockOut}>
          <label>
            <span>
              Item <RequiredStar />
            </span>
            <select
              required
              value={ingStockOutForm.itemId}
              onChange={(e) => {
                const nextItem = e.target.value;
                const matchedCat = visibleBatchCategories.find((c) =>
                  (batchItemsByCat[String(c.id)] || []).some(
                    (it) => String(it.id) === String(nextItem),
                  ),
                );
                const autoUnitId = nextItem ? resolveUnitIdForDietChartItem(nextItem) : "";
                setIngStockOutForm((c) => ({
                  ...c,
                  itemId: nextItem,
                  categoryId: matchedCat ? String(matchedCat.id) : c.categoryId,
                  unitId: nextItem ? autoUnitId || c.unitId : "",
                }));
              }}
            >
              <option value="">Select item</option>
              {visibleBatchCategories.map((cat) => {
                const catItems = batchItemsByCat[String(cat.id)] || [];
                if (!catItems.length) return null;
                return (
                  <optgroup key={cat.id} label={cat.name}>
                    {catItems.map((it) => {
                      const bal =
                        batchLiveStockByItemId[String(it.id)] ||
                        stockStatusByItemId?.[String(it.id)];
                      const qty = Number(bal?.totalQty ?? 0);
                      const unitName = bal?.unitName || "";
                      const label =
                        qty > 0 ? `${it.name} (${formatInventoryAmount(qty, unitName)})` : it.name;
                      return (
                        <option key={it.id} value={it.id}>
                          {label}
                        </option>
                      );
                    })}
                  </optgroup>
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
              min="0.001"
              required
              value={ingStockOutForm.quantity}
              onChange={(e) => setIngStockOutForm((c) => ({ ...c, quantity: e.target.value }))}
            />
          </label>
          <label>
            Unit
            <select
              value={ingStockOutForm.unitId}
              onChange={(e) => setIngStockOutForm((c) => ({ ...c, unitId: e.target.value }))}
            >
              <option value="">Select unit</option>
              {marketingUnits.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
          </label>
          <label style={{ gridColumn: "1 / -1" }}>
            Notes
            <input
              type="text"
              value={ingStockOutForm.notes}
              onChange={(e) => setIngStockOutForm((c) => ({ ...c, notes: e.target.value }))}
            />
          </label>
        </form>
      </Modal>
      <Modal
        open={batchInvOpen}
        title={`Update Inventory — ${batchInvMeta.recipeName || "Recipe"}`}
        onClose={closeBatchUpdateInventory}
        footer={
          <>
            <button type="button" className="secondary" onClick={closeBatchUpdateInventory}>
              Cancel
            </button>
            <button
              type="button"
              className="secondary"
              disabled={
                batchInvLoading || batchInvSaving || !batchInvRows.some((r) => !r.isRegistered)
              }
              title="Submit current items without closing this popup"
              onClick={() => void submitBatchUpdateInventory(null, true)}
            >
              {batchInvSaving ? "Submitting…" : "Save & Keep Open"}
            </button>
            <button
              type="submit"
              form="fc-batch-inv-form"
              className="primary"
              disabled={
                batchInvLoading || batchInvSaving || !batchInvRows.some((r) => !r.isRegistered)
              }
            >
              {batchInvSaving ? "Submitting…" : "Submit Stock Out"}
            </button>
          </>
        }
      >
        {batchInvLoading ? (
          <p className="muted" style={{ margin: 0 }}>
            Loading last stock out items…
          </p>
        ) : (
          <form
            id="fc-batch-inv-form"
            className="fc-batch-inv-form"
            onSubmit={submitBatchUpdateInventory}
          >
            {batchInvMeta.source === "planned" ? (
              <p
                className="muted"
                style={{ margin: "0 0 6px", fontSize: "0.78rem", lineHeight: 1.25 }}
              >
                Pre-filled from <strong>Recipe Master planned stock-out list</strong>. Edit, add, or
                remove items below.
              </p>
            ) : batchInvMeta.lastDate ? (
              <p
                className="muted"
                style={{ margin: "0 0 6px", fontSize: "0.78rem", lineHeight: 1.25 }}
              >
                Pre-filled from last Stock Out on{" "}
                <strong>{formatDateKolkata(batchInvMeta.lastDate)}</strong>. Edit, add, or remove
                items below.
              </p>
            ) : (
              <p
                className="muted"
                style={{ margin: "0 0 6px", fontSize: "0.78rem", lineHeight: 1.25 }}
              >
                No previous Stock Out found for this recipe. Add items below to register Stock Out.
              </p>
            )}
            <div className="table-scroll">
              <table className="data-table fc-batch-inv-table">
                <thead>
                  <tr>
                    <th>
                      Item <RequiredStar show={batchInvRows.some((r) => !r.isRegistered)} />
                    </th>
                    <th style={{ width: "74px" }}>
                      Qty <RequiredStar show={batchInvRows.some((r) => !r.isRegistered)} />
                    </th>
                    <th style={{ width: "92px" }}>Unit</th>
                    <th style={{ width: "30px" }} />
                  </tr>
                </thead>
                <tbody>
                  {batchInvRows.map((row) => {
                    return (
                      <tr
                        key={row.key}
                        className={row.isRegistered ? "fc-batch-row-readonly" : undefined}
                        title={row.isRegistered ? "Already added to Stock Out registry" : undefined}
                      >
                        <td>
                          <select
                            ref={(el) => {
                              if (el) batchItemSelectRefs.current[row.key] = el;
                              else delete batchItemSelectRefs.current[row.key];
                            }}
                            required={!row.isRegistered}
                            disabled={Boolean(row.isRegistered)}
                            value={row.itemId}
                            onChange={(e) => {
                              const nextItem = e.target.value;
                              const matchedCat = visibleBatchCategories.find((c) =>
                                (batchItemsByCat[String(c.id)] || []).some(
                                  (it) => String(it.id) === String(nextItem),
                                ),
                              );
                              const autoUnitId = nextItem
                                ? resolveUnitIdForDietChartItem(nextItem)
                                : "";
                              setBatchInvRows((prev) =>
                                prev.map((r) =>
                                  r.key === row.key
                                    ? {
                                        ...r,
                                        itemId: nextItem,
                                        categoryId: matchedCat
                                          ? String(matchedCat.id)
                                          : r.categoryId,
                                        unitId: nextItem ? autoUnitId || r.unitId : "",
                                      }
                                    : r,
                                ),
                              );
                            }}
                          >
                            <option value="">Select item</option>
                            {visibleBatchCategories.map((cat) => {
                              const catItems = batchItemsByCat[String(cat.id)] || [];
                              if (!catItems.length) return null;
                              return (
                                <optgroup key={cat.id} label={cat.name}>
                                  {catItems.map((it) => {
                                    const bal =
                                      batchLiveStockByItemId[String(it.id)] ||
                                      stockStatusByItemId?.[String(it.id)];
                                    const qty = Number(bal?.totalQty ?? 0);
                                    const unitName = bal?.unitName || "";
                                    const label =
                                      qty > 0
                                        ? `${it.name} (${formatInventoryAmount(qty, unitName)})`
                                        : it.name;
                                    return (
                                      <option key={it.id} value={it.id}>
                                        {label}
                                      </option>
                                    );
                                  })}
                                </optgroup>
                              );
                            })}
                          </select>
                        </td>
                        <td>
                          <input
                            type="number"
                            step="0.001"
                            min="0.001"
                            required={!row.isRegistered}
                            readOnly={Boolean(row.isRegistered)}
                            disabled={Boolean(row.isRegistered)}
                            value={row.quantity}
                            onChange={(e) => {
                              const nextQty = e.target.value;
                              setBatchInvRows((prev) =>
                                prev.map((r) =>
                                  r.key === row.key ? { ...r, quantity: nextQty } : r,
                                ),
                              );
                            }}
                          />
                        </td>
                        <td>
                          <select
                            disabled={Boolean(row.isRegistered)}
                            value={row.unitId}
                            onChange={(e) => {
                              const nextUnit = e.target.value;
                              setBatchInvRows((prev) =>
                                prev.map((r) =>
                                  r.key === row.key ? { ...r, unitId: nextUnit } : r,
                                ),
                              );
                            }}
                          >
                            <option value="">Unit</option>
                            {marketingUnits.map((u) => (
                              <option key={u.id} value={u.id}>
                                {u.name}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="icon-button danger-soft"
                            disabled={Boolean(row.isRegistered) || batchInvRows.length <= 1}
                            title={
                              row.isRegistered ? "Already in Stock Out registry" : "Remove row"
                            }
                            onClick={() =>
                              setBatchInvRows((prev) => prev.filter((r) => r.key !== row.key))
                            }
                          >
                            <Trash2 size={15} />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "6px",
                marginTop: "6px",
                flexWrap: "wrap",
              }}
            >
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  const newKey = `row-${Date.now()}-${batchInvRows.length}`;
                  flushSync(() => {
                    setBatchInvRows((prev) => [
                      ...prev,
                      {
                        key: newKey,
                        categoryId: "",
                        itemId: "",
                        quantity: "",
                        unitId: "",
                      },
                    ]);
                  });
                  const sel = batchItemSelectRefs.current[newKey];
                  if (sel) {
                    sel.scrollIntoView({ block: "nearest", behavior: "smooth" });
                    sel.focus({ preventScroll: true });
                    if (typeof sel.showPicker === "function") {
                      try {
                        sel.showPicker();
                      } catch {
                        // ignore if browser blocks showPicker
                      }
                    }
                  }
                }}
              >
                <Plus size={14} /> Add Item
              </button>
            </div>
            <label
              style={{ display: "flex", flexDirection: "column", gap: "2px", marginTop: "6px" }}
            >
              Notes
              <input
                type="text"
                value={batchInvMeta.notes}
                onChange={(e) => setBatchInvMeta((prev) => ({ ...prev, notes: e.target.value }))}
              />
            </label>
          </form>
        )}
      </Modal>
      <AddIngredientToMarketingModal
        ingredient={addIngredient}
        categories={marketingCategories}
        locations={marketingLocations}
        defaultLocationId={locationId}
        units={marketingUnits}
        marketingRows={marketingHistoryRows}
        onClose={() => setAddIngredient(null)}
        onSubmit={addIngredientToMarketing}
        saving={addingToMarketing}
      />
      <ConfirmDialog
        open={Boolean(removeEntryTarget)}
        title="Remove Recipe"
        message={`Remove ${removeEntryTarget?.recipeName || "this recipe"} from ${removeEntryTarget?.mealName || "this meal"} on ${date}? It will remain in Recipe Master.`}
        confirmLabel="Remove"
        onCancel={() => !removeEntryBusy && setRemoveEntryTarget(null)}
        onConfirm={confirmRemoveEntry}
        busy={removeEntryBusy}
      />
      <ConfirmDialog
        open={confirmResetOpen}
        title="Reset Diet Chart"
        message={`Remove all recipes in Breakfast, Lunch, Evening Snacks, and Dinner for ${date} (${selectedLocationName})?`}
        confirmLabel="Reset"
        onCancel={() => resetting || setConfirmResetOpen(false)}
        onConfirm={confirmResetDietChart}
        busy={resetting}
      />
      <Modal
        open={Boolean(editServingsTarget)}
        title="Edit Servings"
        onClose={closeEditServings}
        footer={
          <>
            <button
              type="button"
              className="secondary"
              disabled={editServingsSaving}
              onClick={closeEditServings}
            >
              Cancel
            </button>
            <button
              type="submit"
              form="diet-edit-servings-form"
              className="primary"
              disabled={editServingsSaving}
            >
              {editServingsSaving ? "Saving…" : "Save"}
            </button>
          </>
        }
      >
        <form id="diet-edit-servings-form" className="form-stack" onSubmit={submitEditServings}>
          {editServingsTarget?.recipeName ? (
            <p style={{ margin: 0 }}>
              <strong>{editServingsTarget.recipeName}</strong>
            </p>
          ) : null}
          <label>
            <span>
              How many servings should this recipe make? <RequiredStar />
            </span>
            <input
              type="number"
              min="0.5"
              step="any"
              required
              autoFocus
              value={editServingsValue}
              disabled={editServingsSaving}
              onChange={(e) => setEditServingsValue(e.target.value)}
            />
          </label>
        </form>
      </Modal>
      <Modal
        open={Boolean(stockWarningModal)}
        title={
          <span
            style={{ display: "inline-flex", alignItems: "center", gap: "8px", color: "#d97706" }}
          >
            <AlertTriangle size={18} />
            {stockWarningModal?.title || "Insufficient Stock"}
          </span>
        }
        onClose={() => setStockWarningModal(null)}
        footer={
          <button type="button" className="primary" onClick={() => setStockWarningModal(null)}>
            OK
          </button>
        }
      >
        <p style={{ marginTop: 0 }}>
          Stock out cannot be submitted because the requested quantity is greater than the current
          in-stock amount:
        </p>
        <ul style={{ margin: "8px 0 0", paddingLeft: "18px", display: "grid", gap: "6px" }}>
          {(stockWarningModal?.items || []).map((w) => (
            <li key={w.itemId}>
              <strong>{w.itemName}</strong>: Stock Out <strong>{w.requestedLabel}</strong> (In
              Stock: <strong>{w.availableLabel}</strong>)
            </li>
          ))}
        </ul>
      </Modal>
    </main>
  );
}
