/**
 * @file frontend/src/pages/RecipeMaster/recipeMasterCache.jsx
 * @description Local cache helpers, stock badge renderer, RecipeDetails modal, and prefs storage for RecipeMaster.
 */

import React from "react";
import {
  CalendarClock,
  CheckCircle2,
  Clock,
  PackageMinus,
  Plus,
  X,
} from "lucide-react";
import RecipeYouTubeVideo from "../../components/RecipeYouTubeVideo/RecipeYouTubeVideo";
import { resolveIngredientStockStatus } from "../../lib/ingredientStockStatus";
import { useAnimatedPresence } from "../../hooks/useAnimatedPresence";
import { formatDateKolkata } from "../../utils/dates";

export const LOCAL_RECIPE_USAGE_KEY = "recipe-master-usage-counts-v1";
export const RECIPES_CACHE_KEY = "de_recipes_catalogue_cache_v1";
export const RECIPES_PAGE_CACHE_KEY = "de_recipes_page1_cache_v2";
export const ING_META_CACHE_KEY = "daily-expenses:ing-meta-cache-v1";

export function readCachedRecipesList() {
  try {
    const raw = sessionStorage.getItem(RECIPES_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function readCachedRecipesPage() {
  try {
    const raw = sessionStorage.getItem(RECIPES_PAGE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.items)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeCachedRecipesPage(payload) {
  try {
    if (!payload || !Array.isArray(payload.items)) return;
    sessionStorage.setItem(
      RECIPES_PAGE_CACHE_KEY,
      JSON.stringify({
        items: payload.items.slice(0, 30),
        total: Number(payload.total || payload.items.length),
        hasMore: Boolean(payload.hasMore),
        categories: Array.isArray(payload.categories) ? payload.categories : ["All"],
        regions: Array.isArray(payload.regions) ? payload.regions : ["All"],
      }),
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function clearCachedRecipesPage() {
  try {
    sessionStorage.removeItem(RECIPES_PAGE_CACHE_KEY);
    sessionStorage.removeItem(RECIPES_CACHE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function readCachedIngMeta() {
  try {
    const raw = sessionStorage.getItem(ING_META_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

export function readLocalRecipeUsage() {
  try {
    const raw = localStorage.getItem(LOCAL_RECIPE_USAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function incrementLocalRecipeUsage(recipeId) {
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

export function renderMainStockBadge({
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

export function RecipeDetails({
  recipe,
  onClose,
  onAddIngredient,
  onAddToDietChart,
  mappedItemsByIngredient = {},
  inStockItemIdSet = new Set(),
  inStockItemNameSet = new Set(),
  stockStatusByItemId = {},
  stockStatusByItemName = {},
  canEditIngredientImportance = false,
  ingredientImportanceBusyKey = "",
  onToggleIngredientImportance = null,
}) {
  const { mounted, closing, value: activeRecipe } = useAnimatedPresence(recipe, 190);
  if (!mounted || !activeRecipe) return null;
  const closingClass = closing ? " is-closing" : "";
  const ingredientRoles = activeRecipe.ingredientRoles || {};
  let mainCount = 0;
  let optionalCount = 0;
  for (const ing of activeRecipe.ingredients || []) {
    const k = String(ing?.name || "")
      .trim()
      .toLowerCase()
      .replace(/\s+/g, " ");
    const mappedInfo = mappedItemsByIngredient?.[k];
    if (!mappedInfo?.itemId && !mappedInfo?.itemName) continue;
    const imp = ingredientRoles[k] || ing?.importance || "";
    if (imp === "main") mainCount += 1;
    else if (imp === "optional") optionalCount += 1;
  }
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
        <div className="diet-ingredients-heading-row">
          <h3>Ingredients</h3>
          {(mainCount > 0 || optionalCount > 0) && (
            <div className="diet-ing-summary-pills">
              {mainCount > 0 && (
                <span className="diet-ing-role-badge is-main">{mainCount} Main</span>
              )}
              {optionalCount > 0 && (
                <span className="diet-ing-role-badge is-optional">{optionalCount} Optional</span>
              )}
            </div>
          )}
        </div>
        <p className="diet-muted" style={{ margin: "-6px 0 8px", fontSize: "0.84rem" }}>
          {canEditIngredientImportance
            ? "Required items, quantities, stock availability, and Main / Optional tags for mapped items"
            : "Required items, quantities, and stock availability"}
        </p>
        <div className="diet-ingredients">
          {(activeRecipe.ingredients || []).map((ingredient, i) => {
            const ingKey = String(ingredient.name || "")
              .trim()
              .toLowerCase()
              .replace(/\s+/g, " ");
            const mapped = mappedItemsByIngredient?.[ingKey];
            const isMapped = Boolean(mapped && (mapped.itemId || mapped.itemName));
            const importance = isMapped
              ? String(ingredientRoles[ingKey] || ingredient.importance || "").toLowerCase()
              : "";
            const isBusy = ingredientImportanceBusyKey === `${activeRecipe.id}:${ingKey}`;
            return (
              <div className="diet-view-ingredient" key={i}>
                <div className="diet-view-ingredient-info">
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
                  {isMapped ? (
                    canEditIngredientImportance && typeof onToggleIngredientImportance === "function" ? (
                      <div
                        className="diet-ing-role-group"
                        role="group"
                        aria-label={`Mark ${ingredient.name} as main or optional`}
                      >
                        <button
                          type="button"
                          className={`diet-ing-role-btn is-main${importance === "main" ? " is-active" : ""}`}
                          aria-pressed={importance === "main"}
                          disabled={isBusy}
                          title={
                            importance === "main"
                              ? "Marked as Main ingredient — click to clear"
                              : "Mark as Main ingredient"
                          }
                          onClick={() =>
                            onToggleIngredientImportance(
                              activeRecipe,
                              ingredient,
                              ingKey,
                              mapped,
                              importance === "main" ? "none" : "main",
                            )
                          }
                        >
                          Main
                        </button>
                        <button
                          type="button"
                          className={`diet-ing-role-btn is-optional${importance === "optional" ? " is-active" : ""}`}
                          aria-pressed={importance === "optional"}
                          disabled={isBusy}
                          title={
                            importance === "optional"
                              ? "Marked as Optional ingredient — click to clear"
                              : "Mark as Optional ingredient"
                          }
                          onClick={() =>
                            onToggleIngredientImportance(
                              activeRecipe,
                              ingredient,
                              ingKey,
                              mapped,
                              importance === "optional" ? "none" : "optional",
                            )
                          }
                        >
                          Optional
                        </button>
                      </div>
                    ) : importance === "main" || importance === "optional" ? (
                      <div className="diet-ingredient-badges">
                        <span className={`diet-ing-role-badge is-${importance}`}>
                          {importance === "main" ? "Main" : "Optional"}
                        </span>
                      </div>
                    ) : null
                  ) : null}
                </div>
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


export const RECIPE_MASTER_PREFS_KEY = "recipe-master-user-prefs-v1";

export function readLocalRecipeMasterPrefs(userId) {
  try {
    const raw = localStorage.getItem(`${RECIPE_MASTER_PREFS_KEY}:${userId || "anon"}`);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

export function writeLocalRecipeMasterPrefs(userId, prefs) {
  try {
    localStorage.setItem(`${RECIPE_MASTER_PREFS_KEY}:${userId || "anon"}`, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

