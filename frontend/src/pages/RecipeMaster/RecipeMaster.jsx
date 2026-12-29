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
  indexRecipes,
  extractCategories,
  extractRegions,
  searchAndRankRecipes,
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
import "../DietChart/dietChart.css";

const LOCAL_RECIPE_USAGE_KEY = "recipe-master-usage-counts-v1";
const RECIPES_CACHE_KEY = "de_recipes_catalogue_cache_v1";
const ING_META_CACHE_KEY = "daily-expenses:ing-meta-cache-v1";

function readCachedRecipesList() {
  try {
    const raw = sessionStorage.getItem(RECIPES_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function readCachedIngMeta() {
  try {
    const raw = sessionStorage.getItem(ING_META_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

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
  if (!recipeId) return {};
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
  if (!status) return null;
  if (status === "in_stock") return <span className="diet-stock-badge in-stock">In Stock</span>;
  if (status === "low_stock") return <span className="diet-stock-badge low-stock">Low Stock</span>;
  return <span className="diet-stock-badge out-of-stock">Out of Stock</span>;
}

function RecipeDetails({
  recipe,
  onClose,
  onAddIngredient,
  onAddToDietChart,
  mappedItemsByIngredient = {},
  inStockItemIdSet = new Set(),
  inStockItemNameSet = new Set(),
  stockStatusByItemId = {},
  stockStatusByItemName = {},
}) {
  const { mounted, closing, value: activeRecipe } = useAnimatedPresence(recipe, 190);
  if (!mounted || !activeRecipe) return null;
  const closingClass = closing ? " is-closing" : "";
  return (
    <div
      className={`diet-modal-backdrop${closingClass}`}
      onMouseDown={(e) => !closing && e.target === e.currentTarget && onClose()}
    >
      <section className={`diet-modal${closingClass}`}>
        <header>
          <h2>{activeRecipe.name}</h2>
          <button className="icon-button" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </header>
        {onAddToDietChart && (
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
            <button
              type="button"
              className="diet-primary"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                padding: "6px 12px",
                fontSize: "13px",
              }}
              title={`Add ${activeRecipe.name} to diet chart`}
              aria-label={`Add ${activeRecipe.name} to diet chart`}
              onClick={() => {
                onClose();
                onAddToDietChart(recipe);
              }}
            >
              <CalendarClock size={15} /> Add to Diet Chart
            </button>
          </div>
        )}
        <p className="diet-muted">
          {activeRecipe.category} · {activeRecipe.region} · Prep {activeRecipe.prepMinutes || 0} min
          · Cook {activeRecipe.cookMinutes || 0} min · Serves {activeRecipe.servings || 2}
          {activeRecipe.approxRecipePrice != null
            ? ` · ₹${Number(activeRecipe.approxRecipePrice).toFixed(2)}`
            : ""}
        </p>
        <h3>Ingredients</h3>
        <p className="diet-muted" style={{ margin: "-6px 0 8px", fontSize: "0.84rem" }}>
          Required items, quantities, and stock availability
        </p>
        <div className="diet-ingredients">
          {(activeRecipe.ingredients || []).map((ingredient, i) => {
            const ingKey = String(ingredient.name || "")
              .trim()
              .toLowerCase()
              .replace(/\s+/g, " ");
            const mapped = mappedItemsByIngredient?.[ingKey];
            return (
              <div className="diet-view-ingredient" key={i}>
                <span>
                  {ingredient.name}
                  {mapped?.itemName ? (
                    <span className="diet-mapped-item-tag">→ {mapped.itemName}</span>
                  ) : null}
                  {renderMainStockBadge({
                    ingredient,
                    mapped,
                    ingKey,
                    stockStatusByItemId,
                    stockStatusByItemName,
                    inStockItemIdSet,
                    inStockItemNameSet,
                  })}
                </span>
                <strong>
                  {[ingredient.quantity, ingredient.unit].filter(Boolean).join(" ") || "As needed"}
                </strong>
                <button
                  type="button"
                  className="icon-button diet-add-marketing-item"
                  title={`Add ${ingredient.name} to marketing list`}
                  aria-label={`Add ${ingredient.name} to marketing list`}
                  onClick={() => onAddIngredient(ingredient, recipe)}
                >
                  <Plus size={17} />
                </button>
              </div>
            );
          })}
        </div>
        <h3>Preparation</h3>
        <p className="diet-muted" style={{ margin: "-6px 0 8px", fontSize: "0.84rem" }}>
          Step-by-step cooking instructions and timing
        </p>
        <ol className="diet-steps">
          {(activeRecipe.steps || []).map((step, i) => (
            <li key={i}>
              <strong>{step.section || `Step ${i + 1}`}</strong>
              <span className="diet-time">{step.minutes || 0} min</span>
              <p>{step.text}</p>
            </li>
          ))}
        </ol>
        {activeRecipe.notes && (
          <>
            <h3>Notes</h3>
            <p className="diet-muted" style={{ margin: "-6px 0 6px", fontSize: "0.84rem" }}>
              Additional tips and serving notes
            </p>
            <p>{activeRecipe.notes}</p>
          </>
        )}
        <RecipeYouTubeVideo recipeName={activeRecipe.name} />
      </section>
    </div>
  );
}

const MEAL_OPTIONS = [
  { value: "Breakfast", label: "Breakfast (Morning)" },
  { value: "Lunch", label: "Lunch (Noon)" },
  { value: "Evening Snacks", label: "Evening Snacks (Afternoon / Evening)" },
  { value: "Dinner", label: "Dinner (Night)" },
];

function AddToDietChartModal({ recipe, locations, onClose, onSubmit, saving, error }) {
  const isOffline = useOfflineStatus();
  const globalLocation = useGlobalLocationFilter();
  const [form, setForm] = useState({
    date: todayKolkata(),
    locationId: "",
    meal: "Breakfast",
    servings: recipe?.servings || 2,
  });

  useEffect(() => {
    if (!isOffline) return;
    const todayIso = todayKolkata();
    setForm((f) => (f.date === todayIso ? f : { ...f, date: todayIso }));
  }, [isOffline]);
  const [autoHint, setAutoHint] = useState("");
  useEffect(() => {
    if (!globalLocation.isLocked) return;
    setAutoHint("Locked by Settings location filter");
    setForm((f) =>
      String(f.locationId) === globalLocation.id ? f : { ...f, locationId: globalLocation.id },
    );
  }, [globalLocation.isLocked, globalLocation.id, form.locationId]);
  const [scheduledMeals, setScheduledMeals] = useState(new Set());
  const [scheduledEntries, setScheduledEntries] = useState([]);
  const [checkingMeals, setCheckingMeals] = useState(false);

  useEffect(() => {
    if (!recipe) return;
    const recommendedLoc =
      locations.find((loc) => loc.auto_recommended) ||
      locations.find((loc) => loc.is_nearest) ||
      locations.find((loc) => loc.is_most_frequent) ||
      locations[0] ||
      null;

    let defaultMeal = "Breakfast";
    const currentHour = new Date().getHours();
    if (currentHour >= 5 && currentHour < 11) {
      defaultMeal = "Breakfast";
    } else if (currentHour >= 11 && currentHour < 15) {
      defaultMeal = "Lunch";
    } else if (currentHour >= 15 && currentHour < 18) {
      defaultMeal = "Evening Snacks";
    } else if (currentHour >= 18) {
      defaultMeal = "Dinner";
    }

    if (recommendedLoc) {
      setAutoHint(describeAutoMatchReason(recommendedLoc));
    } else {
      setAutoHint("");
    }

    setForm({
      date: todayKolkata(),
      locationId: recommendedLoc ? String(recommendedLoc.id) : "",
      meal: defaultMeal,
      servings: Number(recipe.servings) || 2,
    });
  }, [recipe, locations]);

  // Check food times where this recipe is already scheduled for the selected date & location
  useEffect(() => {
    if (!recipe || !form.date) return;
    let active = true;
    setCheckingMeals(true);
    const dateQuery = encodeURIComponent(String(form.date).slice(0, 10));
    const locQuery = form.locationId
      ? `&locationId=${encodeURIComponent(form.locationId)}&strictLocation=true`
      : "";
    api(`/diet-chart?date=${dateQuery}${locQuery}`, { silent: true })
      .then((rows) => {
        if (!active) return;
        const safeRows = Array.isArray(rows) ? rows : [];
        setScheduledEntries(safeRows);
        const busy = new Set();
        const targetId = String(recipe.id || "").trim();
        const targetName = String(activeRecipe.name || "")
          .trim()
          .toLowerCase();
        for (const row of safeRows) {
          const rowRecipe = row.recipe || row.recipe_snapshot || {};
          const rowRecipeId = String(row.recipeId || rowRecipe.id || "").trim();
          const rowRecipeName = String(rowRecipe.name || "")
            .trim()
            .toLowerCase();
          if (
            (targetId && rowRecipeId && targetId === rowRecipeId) ||
            (targetName && rowRecipeName && targetName === rowRecipeName)
          ) {
            if (row.meal) busy.add(row.meal);
          }
        }
        setScheduledMeals(busy);

        // If currently selected meal is already scheduled, automatically switch to first available
        setForm((current) => {
          if (busy.has(current.meal)) {
            const firstAvailable = MEAL_OPTIONS.find((opt) => !busy.has(opt.value));
            if (firstAvailable) {
              return { ...current, meal: firstAvailable.value };
            }
          }
          return current;
        });
      })
      .catch(() => {
        if (active) {
          setScheduledMeals(new Set());
          setScheduledEntries([]);
        }
      })
      .finally(() => {
        if (active) setCheckingMeals(false);
      });

    return () => {
      active = false;
    };
  }, [recipe, form.date, form.locationId]);

  const isDateLocked = isOneWeekOldOrOlder(form.date);

  const { mounted, closing, value: activeRecipe } = useAnimatedPresence(recipe, 190);
  if (!mounted || !activeRecipe) return null;
  const closingClass = closing ? " is-closing" : "";

  return (
    <div
      className={`diet-modal-backdrop diet-add-chart-modal-backdrop${closingClass}`}
      onMouseDown={(e) => !closing && e.target === e.currentTarget && !saving && onClose()}
    >
      <form
        className={`diet-modal diet-add-chart-modal${closingClass}`}
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit(form);
        }}
      >
        <header>
          <div>
            <h2>Add recipe to Diet Chart</h2>
            <p className="diet-muted">
              Add <strong>{activeRecipe.name}</strong> to the diet chart for the selected date,
              location, and meal time.
            </p>
          </div>
          <button
            type="button"
            className="icon-button"
            onClick={onClose}
            disabled={saving}
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </header>

        {error && (
          <div className="diet-error" style={{ margin: "0 0 10px" }}>
            {error}
          </div>
        )}

        <label>
          <span>
            <CalendarDays size={15} /> Date <RequiredStar />
          </span>
          <input
            required
            type="date"
            value={isOffline ? todayKolkata() : form.date}
            onChange={(e) => {
              if (isOffline) return;
              setForm((f) => ({ ...f, date: e.target.value }));
            }}
            disabled={saving || isOffline}
          />
          {isDateLocked && (
            <small className="diet-auto-location-hint" style={{ color: "var(--danger, #dc2626)" }}>
              Food chart entries that are 1 week old or older cannot be edited.
            </small>
          )}
        </label>

        <label>
          <span>
            <MapPin size={15} /> Location <RequiredStar />
          </span>
          <select
            required
            value={globalLocation.isLocked ? globalLocation.id : form.locationId}
            onChange={(e) => {
              if (globalLocation.isLocked) return;
              setAutoHint("");
              setForm((f) => ({ ...f, locationId: e.target.value }));
            }}
            disabled={globalLocation.isLocked || saving}
          >
            <option value="">Choose location</option>
            {locations.map((location) => (
              <option key={location.id} value={location.id}>
                {formatLocationOptionLabel(location)}
              </option>
            ))}
          </select>
          {autoHint && <small className="diet-auto-location-hint">{autoHint}</small>}
        </label>

        <label>
          <span>
            <Clock3 size={15} /> Food taking time <RequiredStar />
            {checkingMeals && <small className="diet-muted"> (checking availability…)</small>}
          </span>
          <select
            required
            value={form.meal}
            onChange={(e) => setForm((f) => ({ ...f, meal: e.target.value }))}
            disabled={saving || scheduledMeals.size >= MEAL_OPTIONS.length}
          >
            {MEAL_OPTIONS.map((opt) => {
              const isScheduled = scheduledMeals.has(opt.value);
              return (
                <option key={opt.value} value={opt.value} disabled={isScheduled}>
                  {opt.label}
                  {isScheduled ? " — Already scheduled" : ""}
                </option>
              );
            })}
          </select>
          {scheduledMeals.size >= MEAL_OPTIONS.length && (
            <small className="diet-auto-location-hint" style={{ color: "var(--danger, #dc2626)" }}>
              {activeRecipe.name} is already scheduled for all meal times on {form.date}. Choose
              another date.
            </small>
          )}
          {scheduledMeals.size > 0 && scheduledMeals.size < MEAL_OPTIONS.length && (
            <small className="diet-muted">
              Unavailable for: {[...scheduledMeals].join(", ")} (already scheduled).
            </small>
          )}
        </label>

        {(() => {
          const mealRows = scheduledEntries.filter(
            (row) => String(row.meal || "").trim() === String(form.meal || "").trim(),
          );
          return (
            <div
              style={{
                padding: "9px 12px",
                borderRadius: 8,
                border: "1px solid var(--border, #d9dde3)",
                background: "var(--diet-surface, #f8fafc)",
                fontSize: "0.84rem",
                marginBottom: 10,
              }}
            >
              <strong style={{ display: "block", marginBottom: 4 }}>
                Already in Diet Chart for {form.meal} ({mealRows.length})
              </strong>
              {checkingMeals ? (
                <span className="diet-muted">Checking Diet Chart…</span>
              ) : mealRows.length ? (
                <ul style={{ margin: 0, paddingLeft: 18 }}>
                  {mealRows.map((row, idx) => {
                    const rObj = row.recipe || row.recipe_snapshot || {};
                    const rName = rObj.name || "Recipe";
                    return (
                      <li key={row.id || `${rName}-${idx}`}>
                        {rName}
                        {row.servings ? ` (Serves ${row.servings})` : ""}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <span className="diet-muted">
                  No recipes selected yet for {form.meal} on this date and location.
                </span>
              )}
            </div>
          );
        })()}

        <label>
          <span>Servings</span>
          <input
            type="number"
            min="0.25"
            step="0.25"
            value={form.servings}
            onChange={(e) => setForm((f) => ({ ...f, servings: e.target.value }))}
            disabled={saving}
          />
        </label>

        <footer>
          <button type="button" className="diet-secondary" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button
            type="submit"
            className="diet-primary"
            disabled={
              saving ||
              isDateLocked ||
              !form.date ||
              !form.locationId ||
              !form.meal ||
              scheduledMeals.has(form.meal) ||
              scheduledMeals.size >= MEAL_OPTIONS.length
            }
          >
            <CalendarClock size={16} />
            {saving ? "Adding to diet chart…" : "Add to Diet Chart"}
          </button>
        </footer>
      </form>
    </div>
  );
}

const RECIPE_MASTER_PREFS_KEY = "recipe-master-user-prefs-v1";

function readLocalRecipeMasterPrefs(userId) {
  try {
    const raw = localStorage.getItem(`${RECIPE_MASTER_PREFS_KEY}:${userId || "anon"}`);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function writeLocalRecipeMasterPrefs(userId, prefs) {
  try {
    localStorage.setItem(`${RECIPE_MASTER_PREFS_KEY}:${userId || "anon"}`, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

export default function RecipeMaster({ user }) {
  const isOffline = useOfflineStatus();
  const roleLower = String(user?.role || "")
    .trim()
    .toLowerCase();
  const isManagerOrAdmin = roleLower === "admin" || roleLower === "manager";
  const initialCachedRecipes = useMemo(() => readCachedRecipesList(), []);
  const initialIngMeta = useMemo(() => readCachedIngMeta(), []);
  const [recipes, setRecipes] = useState(initialCachedRecipes);
  const [localUsage, setLocalUsage] = useState(readLocalRecipeUsage);
  const [loading, setLoading] = useState(initialCachedRecipes.length === 0);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [plannedRecipe, setPlannedRecipe] = usePersistedModalState("plannedRecipe", null);
  const [plannedRows, setPlannedRows] = usePersistedModalState("plannedRows", []);
  const plannedItemSelectRefs = useRef({});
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

  const ensurePlannedCategoryItems = useCallback(
    async (categoryId) => {
      const key = String(categoryId || "");
      if (!key) return [];
      if (Array.isArray(plannedItemsByCat[key])) return plannedItemsByCat[key];
      try {
        const list = await api(`/meta/items/${encodeURIComponent(key)}`, {
          silent: true,
        });
        const normalized = Array.isArray(list)
          ? list.filter((it) => it.show_in_inventory !== false)
          : [];
        setPlannedItemsByCat((prev) => ({ ...prev, [key]: normalized }));
        return normalized;
      } catch {
        return [];
      }
    },
    [plannedItemsByCat],
  );

  useEffect(() => {
    if (!plannedRecipe) return;
    let cancelled = false;
    (async () => {
      try {
        const [cats, uList] = await Promise.all([
          plannedCategories.length
            ? Promise.resolve(plannedCategories)
            : api("/meta/categories", { silent: true }).catch(() => []),
          plannedUnits.length
            ? Promise.resolve(plannedUnits)
            : api("/meta/units", { silent: true }).catch(() => []),
        ]);
        if (cancelled) return;
        const catArr = Array.isArray(cats) ? cats : [];
        const unitArr = Array.isArray(uList) ? uList : [];
        if (!plannedCategories.length && catArr.length) setPlannedCategories(catArr);
        if (!plannedUnits.length && unitArr.length) setPlannedUnits(unitArr);

        const invCats = catArr.filter((c) => c.show_in_inventory !== false);
        const recipeMarked = invCats.filter((c) => c.is_recipe_category === true);
        const visibleCats = recipeMarked.length > 0 ? recipeMarked : invCats;
        const extraCatIds = (Array.isArray(plannedRows) ? plannedRows : [])
          .map((r) => String(r.categoryId || ""))
          .filter(Boolean);
        const allCatIds = [...new Set([...visibleCats.map((c) => String(c.id)), ...extraCatIds])];
        await Promise.all(allCatIds.map((cid) => ensurePlannedCategoryItems(cid)));
      } catch {
        // ignore hydration errors
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [plannedRecipe]);

  const openPlannedStockOut = async (recipe) => {
    if (!recipe?.name) return;
    setPlannedRecipe(recipe);
    setPlannedError("");
    setPlannedPrefillDate("");
    setCopySourceRecipe("");
    setPlannedLoading(true);
    setPlannedRows([]);
    try {
      const [cats, uList, plannedRes] = await Promise.all([
        plannedCategories.length
          ? Promise.resolve(plannedCategories)
          : api("/meta/categories", { silent: true }).catch(() => []),
        plannedUnits.length
          ? Promise.resolve(plannedUnits)
          : api("/meta/units", { silent: true }).catch(() => []),
        api(
          `/inventory?mode=recipe-planned-stock-out&recipeName=${encodeURIComponent(recipe.name)}`,
          { silent: true },
        ).catch(() => ({ items: [] })),
      ]);
      const catArr = Array.isArray(cats) ? cats : [];
      const unitArr = Array.isArray(uList) ? uList : [];
      if (catArr.length) setPlannedCategories(catArr);
      if (unitArr.length) setPlannedUnits(unitArr);

      const invCats = catArr.filter((c) => c.show_in_inventory !== false);
      const recipeMarked = invCats.filter((c) => c.is_recipe_category === true);
      const visibleCats = recipeMarked.length > 0 ? recipeMarked : invCats;
      await Promise.all(visibleCats.map((c) => ensurePlannedCategoryItems(c.id)));

      const existingItems = Array.isArray(plannedRes?.items) ? plannedRes.items : [];
      if (existingItems.length) {
        const rowCats = [
          ...new Set(existingItems.map((it) => String(it.categoryId || "")).filter(Boolean)),
        ];
        await Promise.all(rowCats.map((cid) => ensurePlannedCategoryItems(cid)));
        setPlannedRows(
          existingItems.map((it, idx) => ({
            key: `plan-${Date.now()}-${idx}`,
            categoryId: it.categoryId ? String(it.categoryId) : "",
            itemId: it.itemId ? String(it.itemId) : "",
            quantity: it.quantity != null ? String(it.quantity) : "",
            unitId: it.unitId ? String(it.unitId) : "",
          })),
        );
      } else {
        const lastRes = await api(
          `/inventory?mode=recipe-last-stock-out&includePlanned=false&recipeName=${encodeURIComponent(
            recipe.name,
          )}`,
          { silent: true },
        ).catch(() => ({ items: [] }));
        const lastItems = Array.isArray(lastRes?.items) ? lastRes.items : [];
        if (lastItems.length) {
          const rowCats = [
            ...new Set(lastItems.map((it) => String(it.categoryId || "")).filter(Boolean)),
          ];
          await Promise.all(rowCats.map((cid) => ensurePlannedCategoryItems(cid)));
          setPlannedPrefillDate(lastRes?.date || "");
          setPlannedRows(
            lastItems.map((it, idx) => ({
              key: `plan-${Date.now()}-${idx}`,
              categoryId: it.categoryId ? String(it.categoryId) : "",
              itemId: it.itemId ? String(it.itemId) : "",
              quantity: it.quantity != null ? String(it.quantity) : "",
              unitId: it.unitId ? String(it.unitId) : "",
            })),
          );
        } else {
          setPlannedRows([
            {
              key: `plan-${Date.now()}-0`,
              categoryId: "",
              itemId: "",
              quantity: "",
              unitId: "",
            },
          ]);
        }
      }
    } catch (e) {
      setPlannedError(e.message || "Unable to load planned stock-out items.");
    } finally {
      setPlannedLoading(false);
    }
  };

  const copyableRecipeGroups = useMemo(() => {
    if (!plannedRecipe?.name) return { similar: [], others: [], total: 0 };
    const targetName = String(plannedRecipe.name || "").trim();
    const targetLower = targetName.toLowerCase();
    const targetCat = String(plannedRecipe.category || "")
      .trim()
      .toLowerCase();
    const targetReg = String(plannedRecipe.region || "")
      .trim()
      .toLowerCase();
    const stopWords = new Set(["with", "and", "the", "for", "style", "recipe", "masala", "curry"]);
    const targetWords = new Set(
      targetLower.split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !stopWords.has(w)),
    );
    const targetIngs = new Set(
      (Array.isArray(plannedRecipe.ingredients) ? plannedRecipe.ingredients : [])
        .map((ing) =>
          String(typeof ing === "string" ? ing : ing?.name || "")
            .trim()
            .toLowerCase(),
        )
        .filter(Boolean),
    );

    const candidates = (Array.isArray(recipes) ? recipes : [])
      .filter(
        (r) =>
          r?.name &&
          String(r.name).trim().toLowerCase() !== targetLower &&
          (r.hasPlannedStockOut || r.hasRecentStockOut),
      )
      .map((r) => {
        const nameLower = String(r.name || "")
          .trim()
          .toLowerCase();
        const catLower = String(r.category || "")
          .trim()
          .toLowerCase();
        const regLower = String(r.region || "")
          .trim()
          .toLowerCase();
        let score = 0;
        if (targetCat && catLower === targetCat) score += 3;
        if (targetReg && regLower === targetReg) score += 2;
        for (const w of nameLower.split(/[^a-z0-9]+/)) {
          if (w.length >= 3 && targetWords.has(w)) score += 2;
        }
        for (const ing of Array.isArray(r.ingredients) ? r.ingredients : []) {
          const ingName = String(typeof ing === "string" ? ing : ing?.name || "")
            .trim()
            .toLowerCase();
          if (ingName && targetIngs.has(ingName)) score += 1;
        }
        return {
          name: String(r.name).trim(),
          category: r.category || "",
          hasPlannedStockOut: Boolean(r.hasPlannedStockOut),
          hasRecentStockOut: Boolean(r.hasRecentStockOut),
          score,
        };
      });

    candidates.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.hasPlannedStockOut !== a.hasPlannedStockOut) {
        return b.hasPlannedStockOut ? 1 : -1;
      }
      return a.name.localeCompare(b.name);
    });

    const similar = candidates.filter((c) => c.score > 0).slice(0, 40);
    const similarSet = new Set(similar.map((c) => c.name.toLowerCase()));
    const others = candidates.filter((c) => !similarSet.has(c.name.toLowerCase()));
    return { similar, others, total: candidates.length };
  }, [plannedRecipe, recipes]);

  const copyPlannedFromRecipe = async () => {
    const sourceName = String(copySourceRecipe || "").trim();
    if (!sourceName) return;
    setCopyingFromRecipe(true);
    setPlannedError("");
    try {
      const res = await api(
        `/inventory?mode=recipe-last-stock-out&recipeName=${encodeURIComponent(sourceName)}`,
        { silent: true },
      );
      const items = Array.isArray(res?.items) ? res.items : [];
      if (!items.length) {
        showToast(`No stock-out items found for "${sourceName}".`, "info");
        return;
      }
      const rowCats = [...new Set(items.map((it) => String(it.categoryId || "")).filter(Boolean))];
      await Promise.all(rowCats.map((cid) => ensurePlannedCategoryItems(cid)));
      setPlannedPrefillDate("");
      setPlannedRows(
        items.map((it, idx) => ({
          key: `plan-${Date.now()}-${idx}`,
          categoryId: it.categoryId ? String(it.categoryId) : "",
          itemId: it.itemId ? String(it.itemId) : "",
          quantity: it.quantity != null ? String(it.quantity) : "",
          unitId: it.unitId ? String(it.unitId) : "",
        })),
      );
      showToast(`Copied ${items.length} item(s) from "${sourceName}".`, "success");
    } catch (e) {
      setPlannedError(e.message || "Unable to copy items from selected recipe.");
    } finally {
      setCopyingFromRecipe(false);
    }
  };

  const prefillPlannedFromLastStockOut = async () => {
    if (!plannedRecipe?.name) return;
    setPlannedLoading(true);
    setPlannedError("");
    try {
      const lastRes = await api(
        `/inventory?mode=recipe-last-stock-out&includePlanned=false&recipeName=${encodeURIComponent(
          plannedRecipe.name,
        )}`,
        { silent: true },
      );
      const lastItems = Array.isArray(lastRes?.items) ? lastRes.items : [];
      if (!lastItems.length) {
        showToast("No recent stock-out record found for this recipe.", "info");
        return;
      }
      const rowCats = [
        ...new Set(lastItems.map((it) => String(it.categoryId || "")).filter(Boolean)),
      ];
      await Promise.all(rowCats.map((cid) => ensurePlannedCategoryItems(cid)));
      setPlannedRows(
        lastItems.map((it, idx) => ({
          key: `plan-${Date.now()}-${idx}`,
          categoryId: it.categoryId ? String(it.categoryId) : "",
          itemId: it.itemId ? String(it.itemId) : "",
          quantity: it.quantity != null ? String(it.quantity) : "",
          unitId: it.unitId ? String(it.unitId) : "",
        })),
      );
    } catch (e) {
      setPlannedError(e.message || "Unable to load last stock-out items.");
    } finally {
      setPlannedLoading(false);
    }
  };

  const submitPlannedStockOut = async (confirmThresholdWarning = false, keepOpen = false) => {
    if (!plannedRecipe?.name) return;
    setPlannedError("");
    const nonEmptyRows = plannedRows.filter(
      (r) => r.itemId || (r.quantity !== "" && Number(r.quantity) > 0),
    );
    const invalidRow = nonEmptyRows.find(
      (r) =>
        !r.itemId ||
        r.quantity === "" ||
        !Number.isFinite(Number(r.quantity)) ||
        Number(r.quantity) <= 0,
    );
    if (invalidRow) {
      setPlannedError("Each row must have an item and a quantity greater than 0.");
      return;
    }

    setPlannedSaving(true);
    try {
      const res = await api("/inventory", {
        method: "POST",
        body: JSON.stringify({
          action: "save-recipe-planned-stock-out",
          recipeName: plannedRecipe.name,
          confirmThresholdWarning: Boolean(confirmThresholdWarning),
          items: nonEmptyRows.map((r) => ({
            itemId: Number(r.itemId),
            categoryId: r.categoryId ? Number(r.categoryId) : null,
            quantity: Number(r.quantity),
            unitId: r.unitId ? Number(r.unitId) : null,
          })),
        }),
      });
      const reportList = Array.isArray(res?.report)
        ? res.report
        : Array.isArray(res?.warnings)
          ? res.warnings
          : [];
      if (res?.requiresConfirmation && reportList.length > 0) {
        setPlannedThresholdWarning({
          recipeName: res.recipeName || plannedRecipe.name,
          hasOutOfRange: Boolean(res?.hasOutOfRange || (res?.warnings || []).length > 0),
          report: reportList,
          keepOpen: Boolean(keepOpen),
        });
        return;
      }
      const hasPlanned = Number(res?.count || 0) > 0;
      const targetName = String(plannedRecipe.name || "")
        .trim()
        .toLowerCase();
      setRecipes((prev) =>
        (Array.isArray(prev) ? prev : []).map((r) =>
          String(r?.name || "")
            .trim()
            .toLowerCase() === targetName
            ? {
                ...r,
                hasPlannedStockOut: hasPlanned,
                approxRecipePrice: r.hasRecentStockOut
                  ? r.approxRecipePrice
                  : hasPlanned
                    ? (res?.approxRecipePrice ?? null)
                    : null,
              }
            : r,
        ),
      );
      showToast(
        hasPlanned
          ? `Saved ${res.count} planned stock-out item(s) for "${plannedRecipe.name}".`
          : `Cleared planned stock-out items for "${plannedRecipe.name}".`,
      );
      setPlannedThresholdWarning(null);
      if (keepOpen) {
        setPlannedPrefillDate("");
      } else {
        setPlannedRecipe(null);
        setPlannedRows([]);
      }
    } catch (err) {
      setPlannedError(err.message || "Unable to save planned stock-out items.");
    } finally {
      setPlannedSaving(false);
    }
  };

  const savePlannedStockOut = (e) => {
    e.preventDefault();
    void submitPlannedStockOut(false);
  };

  const openLastStockOut = (recipe) => {
    const name = String(recipe?.name || "").trim();
    if (!name) return;
    setStockOutModalRecipe(name);
    setStockOutModalData(null);
    setStockOutModalOpen(true);
  };

  const closeLastStockOut = () => {
    setStockOutModalOpen(false);
    setStockOutModalRecipe("");
    setStockOutModalData(null);
  };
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
                {filtered.length} {filtered.length === 1 ? "recipe" : "recipes"}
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
                <strong>{filtered.length}</strong> {filtered.length === 1 ? "recipe" : "recipes"}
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
                Loading more recipes ({visibleRecipes.length} of {filtered.length})…
              </span>
              <button
                type="button"
                className="diet-secondary"
                onClick={() => setVisibleCount((prev) => Math.min(prev + 30, filtered.length))}
              >
                Load more ({filtered.length - visibleRecipes.length} remaining)
              </button>
            </div>
          )}
          {!hasMore && filtered.length > 30 && (
            <div className="diet-scroll-end">All {filtered.length} recipes loaded</div>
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
      />
      <Modal
        open={Boolean(plannedRecipe)}
        title={`Planned Stock Out — ${plannedRecipe?.name || "Recipe"}`}
        onClose={() => {
          if (!plannedSaving) {
            setPlannedRecipe(null);
            setPlannedRows([]);
            setPlannedError("");
          }
        }}
        footer={
          <>
            {plannedRecipe?.hasRecentStockOut && (
              <button
                type="button"
                className="secondary"
                disabled={plannedLoading || plannedSaving}
                onClick={() => void prefillPlannedFromLastStockOut()}
              >
                Load Last Stock Out
              </button>
            )}
            <button
              type="button"
              className="secondary"
              disabled={plannedSaving}
              onClick={() => {
                setPlannedRecipe(null);
                setPlannedRows([]);
                setPlannedError("");
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="secondary"
              disabled={plannedLoading || plannedSaving}
              title="Save current planned items without closing this popup"
              onClick={() => void submitPlannedStockOut(false, true)}
            >
              {plannedSaving ? "Saving…" : "Save & Keep Open"}
            </button>
            <button
              type="submit"
              form="rm-planned-stock-out-form"
              className="primary"
              disabled={plannedLoading || plannedSaving}
            >
              {plannedSaving ? "Saving…" : "Save Planned Stock Out"}
            </button>
          </>
        }
      >
        {plannedLoading ? (
          <p className="muted" style={{ margin: 0 }}>
            Loading planned stock-out items…
          </p>
        ) : (
          <form
            id="rm-planned-stock-out-form"
            className="fc-batch-inv-form"
            onSubmit={savePlannedStockOut}
          >
            <p
              className="muted"
              style={{ margin: "0 0 6px", fontSize: "0.78rem", lineHeight: 1.25 }}
            >
              {plannedPrefillDate ? (
                <>
                  No planned list saved yet — pre-filled from last Stock Out on{" "}
                  <strong>{formatDateKolkata(plannedPrefillDate)}</strong>. Edit and save below.
                </>
              ) : (
                "Register items below to pre-fill by default when registering Stock Out from Diet Chart. Edit, add, or remove items anytime."
              )}
            </p>
            {plannedError && (
              <p className="error" style={{ margin: "0 0 6px", fontSize: "0.82rem" }}>
                {plannedError}
              </p>
            )}
            {!plannedRows.some((r) => Boolean(r.itemId)) && copyableRecipeGroups.total > 0 ? (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "6px",
                  flexWrap: "wrap",
                  marginBottom: "8px",
                  padding: "6px 8px",
                  borderRadius: "8px",
                  border: "1px solid var(--line)",
                  background: "var(--soft, rgba(148, 163, 184, 0.08))",
                }}
              >
                <select
                  aria-label="Copy items from similar recipe"
                  value={copySourceRecipe}
                  disabled={plannedSaving || copyingFromRecipe}
                  onChange={(ev) => setCopySourceRecipe(ev.target.value)}
                  style={{ flex: "1 1 220px", minWidth: 0 }}
                >
                  <option value="">Copy items from similar recipe…</option>
                  {copyableRecipeGroups.similar.length > 0 ? (
                    <optgroup label="Similar Recipes">
                      {copyableRecipeGroups.similar.map((r) => (
                        <option key={r.name} value={r.name}>
                          {r.name} ({r.hasPlannedStockOut ? "Planned" : "Stock Out"})
                        </option>
                      ))}
                    </optgroup>
                  ) : null}
                  {copyableRecipeGroups.others.length > 0 ? (
                    <optgroup label="Other Recipes with Stock Out">
                      {copyableRecipeGroups.others.map((r) => (
                        <option key={r.name} value={r.name}>
                          {r.name} ({r.hasPlannedStockOut ? "Planned" : "Stock Out"})
                        </option>
                      ))}
                    </optgroup>
                  ) : null}
                </select>
                <button
                  type="button"
                  className="secondary"
                  disabled={!copySourceRecipe || plannedSaving || copyingFromRecipe}
                  onClick={() => void copyPlannedFromRecipe()}
                >
                  <Copy size={14} /> {copyingFromRecipe ? "Copying…" : "Copy Items"}
                </button>
              </div>
            ) : null}
            <div className="table-scroll">
              <table className="data-table fc-batch-inv-table">
                <thead>
                  <tr>
                    <th>
                      Item <RequiredStar show={plannedRows.some((r) => Boolean(r.itemId))} />
                    </th>
                    <th style={{ width: "74px" }}>
                      Qty <RequiredStar show={plannedRows.some((r) => Boolean(r.itemId))} />
                    </th>
                    <th style={{ width: "92px" }}>Unit</th>
                    <th style={{ width: "30px" }} />
                  </tr>
                </thead>
                <tbody>
                  {plannedRows.map((row) => {
                    const invCats = plannedCategories.filter((c) => c.show_in_inventory !== false);
                    const recipeMarked = invCats.filter((c) => c.is_recipe_category === true);
                    const baseCats = recipeMarked.length > 0 ? recipeMarked : invCats;
                    const extraCatIds = new Set(
                      plannedRows.map((r) => String(r.categoryId || "")).filter(Boolean),
                    );
                    const visibleCats = invCats.filter(
                      (c) =>
                        baseCats.some((b) => String(b.id) === String(c.id)) ||
                        extraCatIds.has(String(c.id)),
                    );
                    return (
                      <tr key={row.key}>
                        <td>
                          <select
                            ref={(el) => {
                              if (el) plannedItemSelectRefs.current[row.key] = el;
                              else delete plannedItemSelectRefs.current[row.key];
                            }}
                            required={Boolean(row.quantity)}
                            aria-label="Item"
                            value={row.itemId}
                            onChange={(ev) => {
                              const nextItemId = ev.target.value;
                              const matchedCat = visibleCats.find((c) =>
                                (plannedItemsByCat[String(c.id)] || []).some(
                                  (it) => String(it.id) === String(nextItemId),
                                ),
                              );
                              const catItems = matchedCat
                                ? plannedItemsByCat[String(matchedCat.id)] || []
                                : Object.values(plannedItemsByCat).flat();
                              const matched = catItems.find(
                                (it) => String(it.id) === String(nextItemId),
                              );
                              const statusBal = nextItemId
                                ? stockStatusByItemId?.[String(nextItemId)]
                                : null;
                              let autoUnitId = "";
                              if (
                                statusBal?.unitId &&
                                plannedUnits.some((u) => String(u.id) === String(statusBal.unitId))
                              ) {
                                autoUnitId = String(statusBal.unitId);
                              } else if (statusBal?.unitName) {
                                const normName = String(statusBal.unitName).trim().toLowerCase();
                                const foundUnit = plannedUnits.find(
                                  (u) =>
                                    String(u.name || "")
                                      .trim()
                                      .toLowerCase() === normName,
                                );
                                if (foundUnit) autoUnitId = String(foundUnit.id);
                              }
                              if (!autoUnitId && matched?.unit_id) {
                                autoUnitId = String(matched.unit_id);
                              }
                              setPlannedRows((prev) =>
                                prev.map((r) =>
                                  r.key === row.key
                                    ? {
                                        ...r,
                                        itemId: nextItemId,
                                        categoryId: matchedCat
                                          ? String(matchedCat.id)
                                          : matched?.category_id
                                            ? String(matched.category_id)
                                            : r.categoryId,
                                        unitId: nextItemId ? autoUnitId || r.unitId : "",
                                      }
                                    : r,
                                ),
                              );
                            }}
                          >
                            <option value="">Select item</option>
                            {visibleCats.map((cat) => {
                              const catItems = plannedItemsByCat[String(cat.id)] || [];
                              if (!catItems.length) return null;
                              return (
                                <optgroup key={cat.id} label={cat.name}>
                                  {catItems.map((it) => (
                                    <option key={it.id} value={it.id}>
                                      {it.name}
                                    </option>
                                  ))}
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
                            required={Boolean(row.itemId)}
                            aria-label="Quantity"
                            value={row.quantity}
                            onChange={(ev) => {
                              const val = ev.target.value;
                              setPlannedRows((prev) =>
                                prev.map((r) => (r.key === row.key ? { ...r, quantity: val } : r)),
                              );
                            }}
                          />
                        </td>
                        <td>
                          <select
                            aria-label="Unit"
                            value={row.unitId}
                            onChange={(ev) => {
                              const val = ev.target.value;
                              setPlannedRows((prev) =>
                                prev.map((r) => (r.key === row.key ? { ...r, unitId: val } : r)),
                              );
                            }}
                          >
                            <option value="">Unit</option>
                            {plannedUnits.map((u) => (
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
                            title="Remove row"
                            aria-label="Remove row"
                            onClick={() =>
                              setPlannedRows((prev) =>
                                prev.length <= 1
                                  ? [
                                      {
                                        ...prev[0],
                                        categoryId: "",
                                        itemId: "",
                                        quantity: "",
                                        unitId: "",
                                      },
                                    ]
                                  : prev.filter((r) => r.key !== row.key),
                              )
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
                  const newKey = `plan-${Date.now()}-${plannedRows.length}`;
                  flushSync(() => {
                    setPlannedRows((prev) => [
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
                  const sel = plannedItemSelectRefs.current[newKey];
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
          </form>
        )}
      </Modal>
      <Modal
        open={Boolean(plannedThresholdWarning)}
        title={
          plannedThresholdWarning?.hasOutOfRange ? (
            <span
              style={{ display: "inline-flex", alignItems: "center", gap: "8px", color: "#d97706" }}
            >
              <AlertTriangle size={18} />
              Review Planned Stock Out (Out of Threshold)
            </span>
          ) : (
            `Review Planned Stock Out — ${plannedThresholdWarning?.recipeName || ""}`
          )
        }
        onClose={() => {
          if (!plannedSaving) setPlannedThresholdWarning(null);
        }}
        footer={
          <>
            <button
              type="button"
              className="secondary"
              disabled={plannedSaving}
              onClick={() => setPlannedThresholdWarning(null)}
            >
              Back &amp; Edit
            </button>
            <button
              type="button"
              className="primary"
              disabled={plannedSaving}
              onClick={() =>
                void submitPlannedStockOut(true, Boolean(plannedThresholdWarning?.keepOpen))
              }
            >
              {plannedSaving ? "Saving…" : "Confirm & Save"}
            </button>
          </>
        }
      >
        <p style={{ marginTop: 0, fontSize: "0.85rem" }}>
          Review planned quantities vs. threshold (−20% of min to +20% of max across all recipes’
          actual stock-outs) for <strong>{plannedThresholdWarning?.recipeName}</strong>:
        </p>
        <div className="table-scroll">
          <table className="data-table recipe-last-stockout-table">
            <thead>
              <tr>
                <th>Item</th>
                <th>Planned</th>
                <th>Threshold (−20% Min – +20% Max)</th>
              </tr>
            </thead>
            <tbody>
              {(plannedThresholdWarning?.report || []).map((row) => {
                const showBase =
                  row.plannedBaseQty != null &&
                  row.baseUnit &&
                  String(row.plannedUnit || "")
                    .trim()
                    .toLowerCase() !==
                    String(row.baseUnit || "")
                      .trim()
                      .toLowerCase();
                return (
                  <tr
                    key={row.itemId}
                    style={!row.inRange ? { background: "rgba(217, 119, 6, 0.12)" } : undefined}
                  >
                    <td>
                      <strong>{row.itemName}</strong>
                      {!row.inRange && (
                        <div style={{ fontSize: "0.74rem", color: "#b45309", fontWeight: 600 }}>
                          Outside threshold
                        </div>
                      )}
                    </td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      <strong>
                        {row.plannedQty} {row.plannedUnit}
                      </strong>
                      {showBase && (
                        <div className="muted" style={{ fontSize: "0.74rem" }}>
                          ({row.plannedBaseQty} {row.baseUnit})
                        </div>
                      )}
                    </td>
                    <td style={{ whiteSpace: "nowrap", textAlign: "left" }}>
                      {row.hasHistory ? (
                        <>
                          <strong>
                            {row.minThresholdQty}–{row.maxThresholdQty} {row.unit}
                          </strong>
                          <div className="muted" style={{ fontSize: "0.74rem" }}>
                            Used: {row.minQty}–{row.maxQty} {row.unit} ({row.batchCount})
                          </div>
                        </>
                      ) : (
                        <span className="muted">No actual stock-out history</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Modal>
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
