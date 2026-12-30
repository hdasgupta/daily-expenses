/**
 * @file frontend/src/pages/RecipeList/RecipeListModals.jsx
 * @description Recipe detail modal (ingredients, instructions, YouTube) and stock-out breakdown modal.
 */

import React from "react";
import { PackageMinus, X } from "lucide-react";
import RecipeYouTubeVideo from "../../components/RecipeYouTubeVideo/RecipeYouTubeVideo";
import { resolveIngredientStockStatus } from "../../lib/ingredientStockStatus";
import { formatDateLabel } from "./recipeListHelpers";

export default function RecipeListModals({
  activeRecipeModal,
  ingredientMeta,
  recipeModalClosing,
  recipeModalMounted,
  setRecipeDetailModal,
  setShowStockOutModal,
  showStockOutModal,
  stockOutState,
}) {
  return (
    <>
      {recipeModalMounted && activeRecipeModal
        ? (() => {
            const closingClass = recipeModalClosing ? " is-closing" : "";
            const { recipeName, loading: rLoading, recipe, error: rError } = activeRecipeModal;
            const title = recipe?.name || recipeName || "Recipe Details";
            const ingredients = Array.isArray(recipe?.ingredients) ? recipe.ingredients : [];
            const steps = Array.isArray(recipe?.steps) ? recipe.steps : [];
            return (
              <div
                className={`diet-modal-backdrop${closingClass}`}
                role="dialog"
                aria-modal="true"
                aria-label={`${title} details`}
                style={{ zIndex: 1300 }}
                onMouseDown={(e) => {
                  if (!recipeModalClosing && e.target === e.currentTarget) {
                    setShowStockOutModal(false);
                    setRecipeDetailModal(null);
                  }
                }}
              >
                <section className={`diet-modal${closingClass}`}>
                  <header>
                    <h2 style={{ flex: 1, minWidth: 0 }}>{title}</h2>
                    <div
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "6px",
                        flexShrink: 0,
                      }}
                    >
                      <button
                        type="button"
                        className="icon-button"
                        disabled={stockOutState.loading || !stockOutState.data}
                        onClick={() => setShowStockOutModal(true)}
                        title={
                          stockOutState.loading
                            ? "Checking stock-out…"
                            : stockOutState.data?.source === "actual"
                              ? "View Actual Stock Out"
                              : stockOutState.data?.source === "planned"
                                ? "View Planned Stock Out"
                                : "No actual or planned stock-out available"
                        }
                        aria-label={
                          stockOutState.loading
                            ? "Checking stock-out"
                            : stockOutState.data?.source === "actual"
                              ? "View Actual Stock Out"
                              : stockOutState.data?.source === "planned"
                                ? "View Planned Stock Out"
                                : "No actual or planned stock-out available"
                        }
                        style={{
                          opacity: stockOutState.loading || !stockOutState.data ? 0.45 : 1,
                          cursor:
                            stockOutState.loading || !stockOutState.data
                              ? "not-allowed"
                              : "pointer",
                        }}
                      >
                        <PackageMinus size={18} />
                      </button>
                      <button
                        type="button"
                        className="icon-button"
                        onClick={() => {
                          setShowStockOutModal(false);
                          setRecipeDetailModal(null);
                        }}
                        aria-label="Close"
                      >
                        <X size={18} />
                      </button>
                    </div>
                  </header>

                  {rLoading ? (
                    <p className="diet-muted">Loading recipe details…</p>
                  ) : rError ? (
                    <p className="diet-muted">{rError}</p>
                  ) : recipe ? (
                    <>
                      <p className="diet-muted">
                        {recipe.category} · {recipe.region} · Prep {recipe.prepMinutes || 0} min ·
                        Cook {recipe.cookMinutes || 0} min · Serves {recipe.servings || 2}
                        {recipe.approxRecipePrice != null
                          ? ` · ₹${Number(recipe.approxRecipePrice).toFixed(2)}`
                          : ""}
                      </p>
                      <h3>Ingredients</h3>
                      <div className="diet-ingredients">
                        {ingredients.map((ingredient, i) => {
                          const ingName =
                            typeof ingredient === "string" ? ingredient : ingredient.name;
                          const ingKey = String(ingName || "")
                            .trim()
                            .toLowerCase()
                            .replace(/\s+/g, " ");
                          const mapped = ingredientMeta.mappedItems?.[ingKey];
                          const stockStatus = resolveIngredientStockStatus({
                            ingredient:
                              typeof ingredient === "string" ? { name: ingredient } : ingredient,
                            mapped,
                            ingKey,
                            stockStatusByItemId: ingredientMeta.stockStatusByItemId,
                            stockStatusByItemName: ingredientMeta.stockStatusByItemName,
                            inStockItemIdSet: ingredientMeta.inStockItemIdSet,
                            inStockItemNameSet: ingredientMeta.inStockItemNameSet,
                          });
                          return (
                            <div className="diet-view-ingredient" key={i}>
                              <span>
                                {ingName}
                                {mapped?.itemName ? (
                                  <span className="diet-mapped-item-tag">→ {mapped.itemName}</span>
                                ) : null}
                                {stockStatus === "in_stock" ? (
                                  <span className="diet-stock-badge in-stock">In Stock</span>
                                ) : stockStatus === "low_stock" ? (
                                  <span className="diet-stock-badge low-stock">Low Stock</span>
                                ) : stockStatus ? (
                                  <span className="diet-stock-badge out-of-stock">
                                    Out of Stock
                                  </span>
                                ) : null}
                              </span>
                              <strong>
                                {typeof ingredient === "string"
                                  ? "As needed"
                                  : [ingredient.quantity, ingredient.unit]
                                      .filter(Boolean)
                                      .join(" ") || "As needed"}
                              </strong>
                            </div>
                          );
                        })}
                      </div>
                      <h3>Preparation</h3>
                      <ol className="diet-steps">
                        {steps.map((step, i) => {
                          const isObj = step && typeof step === "object";
                          return (
                            <li key={i}>
                              <strong>{(isObj && step.section) || `Step ${i + 1}`}</strong>
                              <span className="diet-time">{(isObj && step.minutes) || 0} min</span>
                              <p>{isObj ? step.text : String(step || "")}</p>
                            </li>
                          );
                        })}
                      </ol>
                      {recipe.notes ? (
                        <>
                          <h3>Notes</h3>
                          <p>{recipe.notes}</p>
                        </>
                      ) : null}
                      <RecipeYouTubeVideo recipeName={recipe.name} />
                    </>
                  ) : null}
                </section>
              </div>
            );
          })()
        : null}

      {showStockOutModal && stockOutState.data && activeRecipeModal
        ? (() => {
            const isActual = stockOutState.data.source === "actual";
            const items = Array.isArray(stockOutState.data.items) ? stockOutState.data.items : [];
            const dateLabel = stockOutState.data.date
              ? formatDateLabel(stockOutState.data.date).dateText
              : "";
            return (
              <div
                className="diet-modal-backdrop"
                role="dialog"
                aria-modal="true"
                aria-label={`${isActual ? "Actual" : "Planned"} stock-out for ${activeRecipeModal.recipe?.name || activeRecipeModal.recipeName}`}
                style={{ zIndex: 1310 }}
                onMouseDown={(e) => e.target === e.currentTarget && setShowStockOutModal(false)}
              >
                <section className="diet-modal" style={{ maxWidth: "460px", width: "94vw" }}>
                  <header>
                    <div>
                      <h2 style={{ margin: 0 }}>
                        {isActual ? "Actual Stock Out" : "Planned Stock Out"}
                      </h2>
                      <p className="diet-muted" style={{ margin: "2px 0 0" }}>
                        {activeRecipeModal.recipe?.name || activeRecipeModal.recipeName}
                        {isActual && dateLabel ? ` · ${dateLabel}` : ""}
                        {isActual && stockOutState.data.foodTiming
                          ? ` · ${stockOutState.data.foodTiming}`
                          : ""}
                        {!isActual ? " · Saved planned template" : ""}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="icon-button"
                      onClick={() => setShowStockOutModal(false)}
                      aria-label="Close"
                    >
                      <X size={18} />
                    </button>
                  </header>
                  <div className="diet-ingredients">
                    {items.map((it, i) => (
                      <div
                        className="diet-view-ingredient"
                        key={`${it.itemId || it.itemName}-${i}`}
                      >
                        <span>
                          {it.itemName || "Item"}
                          {it.categoryName ? (
                            <span className="diet-mapped-item-tag">{it.categoryName}</span>
                          ) : null}
                        </span>
                        <strong>
                          {[it.quantity, it.unitName || it.unit]
                            .filter((v) => v != null && v !== "")
                            .join(" ") || "—"}
                        </strong>
                      </div>
                    ))}
                  </div>
                </section>
              </div>
            );
          })()
        : null}
    </>
  );
}
