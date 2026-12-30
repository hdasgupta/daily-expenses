/**
 * @file frontend/src/pages/StockCoverage/StockCoverageCellAndRecipeModals.jsx
 * @description Day-cell stock breakdown modal and Recipe Master detail modal for Stock Coverage.
 */

import React from "react";
import { X } from "lucide-react";
import RecipeYouTubeVideo from "../../components/RecipeYouTubeVideo/RecipeYouTubeVideo";
import { resolveIngredientStockStatus } from "../../lib/ingredientStockStatus";
import { fmtLongDate, fmtQty } from "./stockCoverageHelpers";

export default function StockCoverageCellAndRecipeModals({
  cellModal,
  ingredientMeta,
  openRecipeDetail,
  recipeDetailModal,
  selectedLocationName,
  setCellModal,
  setRecipeDetailModal,
}) {
  return (
    <>
      {cellModal
        ? (() => {
            const { itemName, hasMismatch, cell } = cellModal;
            const details = Array.isArray(cell?.recipeDetails) ? cell.recipeDetails : [];
            const dateLabel = fmtLongDate(cell?.date);
            return (
              <div
                className="diet-modal-backdrop"
                role="dialog"
                aria-modal="true"
                aria-label={`${itemName} recipe breakdown for ${dateLabel}`}
                onClick={() => setCellModal(null)}
              >
                <div
                  className="diet-modal"
                  style={{ maxWidth: "560px", width: "94vw" }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <header>
                    <div>
                      <h3 style={{ margin: 0 }}>{itemName}</h3>
                      <div className="diet-muted" style={{ fontSize: "0.82rem", marginTop: "2px" }}>
                        {dateLabel} · {selectedLocationName}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="icon-button"
                      aria-label="Close"
                      onClick={() => setCellModal(null)}
                    >
                      <X size={18} />
                    </button>
                  </header>
                  <div style={{ display: "grid", gap: "10px" }}>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(105px, 1fr))",
                        gap: "6px",
                        fontSize: "0.8rem",
                      }}
                    >
                      <div
                        style={{
                          padding: "6px 8px",
                          borderRadius: "8px",
                          border: "1px solid var(--line)",
                        }}
                      >
                        <div className="diet-muted" style={{ fontSize: "0.7rem" }}>
                          Opening
                        </div>
                        <strong>{fmtQty(cell.opening)}</strong>
                      </div>
                      <div
                        style={{
                          padding: "6px 8px",
                          borderRadius: "8px",
                          border: "1px solid var(--line)",
                        }}
                      >
                        <div className="diet-muted" style={{ fontSize: "0.7rem" }}>
                          To Purchase
                        </div>
                        <strong className="cov-text-buy">
                          {Number(cell.toPurchase?.value) > 0 ? `+${fmtQty(cell.toPurchase)}` : "—"}
                        </strong>
                      </div>
                      <div
                        style={{
                          padding: "6px 8px",
                          borderRadius: "8px",
                          border: "1px solid var(--line)",
                        }}
                      >
                        <div className="diet-muted" style={{ fontSize: "0.7rem" }}>
                          Planned Out
                        </div>
                        <strong>
                          {Number(cell.planned?.value) > 0 ? `−${fmtQty(cell.planned)}` : "—"}
                        </strong>
                      </div>
                      <div
                        style={{
                          padding: "6px 8px",
                          borderRadius: "8px",
                          border: "1px solid var(--line)",
                        }}
                      >
                        <div className="diet-muted" style={{ fontSize: "0.7rem" }}>
                          Closing
                        </div>
                        <strong
                          className={
                            cell.status === "shortfall"
                              ? "cov-text-shortfall"
                              : cell.status === "covered"
                                ? "cov-text-covered"
                                : cell.status === "in_stock"
                                  ? "cov-text-in-stock"
                                  : undefined
                          }
                        >
                          {hasMismatch ? "Unit mismatch" : fmtQty(cell.closing)}
                        </strong>
                      </div>
                    </div>

                    {details.length === 0 ? (
                      <p className="diet-muted" style={{ margin: 0, fontSize: "0.86rem" }}>
                        No recipes have planned stock-out for <strong>{itemName}</strong> on{" "}
                        {dateLabel}.
                      </p>
                    ) : (
                      <div style={{ overflowX: "auto" }}>
                        <table
                          className="data-table"
                          style={{ width: "100%", minWidth: 0, fontSize: "0.84rem" }}
                        >
                          <thead>
                            <tr>
                              <th>Meal</th>
                              <th>Recipe</th>
                              <th style={{ textAlign: "right" }}>Planned Stock-Out</th>
                            </tr>
                          </thead>
                          <tbody>
                            {details.map((rd, idx) => (
                              <tr key={`${rd.meal}-${rd.recipeName}-${idx}`}>
                                <td style={{ whiteSpace: "nowrap" }}>{rd.meal}</td>
                                <td>
                                  <button
                                    type="button"
                                    onClick={() => void openRecipeDetail(rd)}
                                    title="View recipe details"
                                    style={{
                                      background: "none",
                                      border: "none",
                                      padding: 0,
                                      margin: 0,
                                      color: "var(--primary)",
                                      font: "inherit",
                                      fontWeight: 600,
                                      textAlign: "left",
                                      textDecoration: "underline",
                                      cursor: "pointer",
                                    }}
                                  >
                                    {rd.recipeName}
                                  </button>
                                </td>
                                <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                                  <strong>{fmtQty(rd.planned)}</strong>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                          <tfoot>
                            <tr>
                              <th colSpan={2} style={{ textAlign: "left" }}>
                                Total Planned Stock-Out
                              </th>
                              <th style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                                {fmtQty(cell.planned)}
                              </th>
                            </tr>
                          </tfoot>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })()
        : null}

      {recipeDetailModal
        ? (() => {
            const { recipeName, loading: rLoading, recipe, error: rError } = recipeDetailModal;
            const title = recipe?.name || recipeName;
            const ingredients = Array.isArray(recipe?.ingredients) ? recipe.ingredients : [];
            const steps = Array.isArray(recipe?.steps) ? recipe.steps : [];
            return (
              <div
                className="diet-modal-backdrop"
                role="dialog"
                aria-modal="true"
                aria-label={`${title} details`}
                style={{ zIndex: 1300 }}
                onMouseDown={(e) => e.target === e.currentTarget && setRecipeDetailModal(null)}
              >
                <section className="diet-modal">
                  <header>
                    <h2>{title}</h2>
                    <button
                      type="button"
                      className="icon-button"
                      onClick={() => setRecipeDetailModal(null)}
                      aria-label="Close"
                    >
                      <X size={18} />
                    </button>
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
    </>
  );
}
