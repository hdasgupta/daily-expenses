/**
 * @file frontend/src/pages/PeriodicalDietCostDrilldown/DrilldownTabsCard.jsx
 * @description Tabbed table card (Recipes & Diet Timing vs Daily Breakdown) for Periodical Diet Cost Drilldown.
 */

import React from "react";
import { CalendarDays } from "lucide-react";
import Pagination from "../../components/Pagination/Pagination";
import { formatDateKolkata } from "../../utils/dates";

export default function DrilldownTabsCard({
  activeTab,
  setActiveTab,
  filteredAndSortedRecipes,
  pagedRecipes,
  recipePage,
  setRecipePage,
  recipesPagination,
  recipeSortOptions,
  filteredAndSortedDays,
  pagedDays,
  dailyPage,
  setDailyPage,
  dailyPagination,
  dailySortOptions,
  formatInr,
  recipeSwipeProps,
  dailySwipeProps,
}) {
  return (
          <div className="card">
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: "10px",
                alignItems: "center",
                justifyContent: "space-between",
                marginBottom: "12px",
              }}
            >
              <div className="section-title" style={{ marginBottom: 0 }}>
                <CalendarDays size={17} />
                {activeTab === "recipes" ? "Cost per Recipe & Diet Timing" : "Daily Breakdown"}
              </div>
              <div className="inventory-tab-bar" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "recipes"}
                  className={`inventory-tab-btn${activeTab === "recipes" ? " is-active" : ""}`}
                  onClick={() => setActiveTab("recipes")}
                >
                  Cost per Recipe &amp; Diet Timing
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "daily"}
                  className={`inventory-tab-btn${activeTab === "daily" ? " is-active" : ""}`}
                  onClick={() => setActiveTab("daily")}
                >
                  Daily Breakdown
                </button>
              </div>
            </div>

            {activeTab === "recipes" ? (
              <>
                <Pagination
                  page={safeRecipesPage}
                  setPage={setRecipesPage}
                  total={filteredAndSortedRecipes.length}
                  {...recipesPagination}
                  sortOptions={recipesSortOptions}
                />
                {visibleRecipes.length ? (
                  <div className="table-scroll">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Recipe</th>
                          <th className="number-cell">Planned</th>
                          <th className="number-cell">Cost / Meal</th>
                          <th className="number-cell">Week Total</th>
                          <th className="number-cell">Avg / Day</th>
                        </tr>
                      </thead>
                      <tbody ref={swipeProps.rowsRef}>
                        {visibleRecipes.map((item, idx) => (
                          <tr key={`${item.meal}-${item.recipeName}-${idx}`}>
                            <td>
                              <strong>{item.recipeName}</strong>
                              {(item.meals && item.meals.length
                                ? item.meals
                                : item.meal
                                  ? [item.meal]
                                  : []
                              ).map((mealLabel) => (
                                <span
                                  key={mealLabel}
                                  className="chip"
                                  style={{
                                    marginLeft: "6px",
                                    fontSize: "0.75rem",
                                    padding: "2px 8px",
                                    verticalAlign: "middle",
                                  }}
                                >
                                  {mealLabel}
                                </span>
                              ))}
                            </td>
                            <td className="number-cell">{item.occurrences}×</td>
                            <td className="number-cell">
                              {item.priced && item.unitCost != null
                                ? `₹${Number(item.unitCost).toFixed(2)}`
                                : "Unpriced"}
                            </td>
                            <td className="number-cell">
                              <strong>₹{Number(item.totalCost || 0).toFixed(2)}</strong>
                            </td>
                            <td className="number-cell">
                              <strong style={{ color: "var(--primary, #1769aa)" }}>
                                ₹
                                {(Number(item.occurrences || 0) > 0
                                  ? Number(item.totalCost || 0) / Number(item.occurrences)
                                  : 0
                                ).toFixed(2)}
                              </strong>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="empty-card">No recipes planned for this week.</div>
                )}
                <Pagination
                  page={safeRecipesPage}
                  setPage={setRecipesPage}
                  total={filteredAndSortedRecipes.length}
                  {...recipesPagination}
                  sortOptions={recipesSortOptions}
                />
              </>
            ) : (
              <>
                <Pagination
                  page={safeDailyPage}
                  setPage={setDailyPage}
                  total={filteredAndSortedDays.length}
                  {...dailyPagination}
                  sortOptions={dailySortOptions}
                />
                {visibleDays.length ? (
                  <div className="table-scroll">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Date</th>
                          <th className="number-cell">Breakfast</th>
                          <th className="number-cell">Lunch</th>
                          <th className="number-cell">Evening Snacks</th>
                          <th className="number-cell">Dinner</th>
                          <th className="number-cell">Priced / Planned</th>
                          <th className="number-cell">Day Total</th>
                        </tr>
                      </thead>
                      <tbody ref={swipeProps.rowsRef}>
                        {visibleDays.map((d) => (
                          <tr key={d.date}>
                            <td>{formatDateKolkata(d.date)}</td>
                            <td className="number-cell">
                              <strong style={{ color: "var(--dashboard-series-1, #2563eb)" }}>
                                ₹{Number(d.breakfastCost || 0).toFixed(2)}
                              </strong>
                            </td>
                            <td className="number-cell">
                              <strong style={{ color: "var(--dashboard-series-2, #16a34a)" }}>
                                ₹{Number(d.lunchCost || 0).toFixed(2)}
                              </strong>
                            </td>
                            <td className="number-cell">
                              <strong style={{ color: "var(--dashboard-series-3, #d97706)" }}>
                                ₹{Number(d.eveningSnacksCost || 0).toFixed(2)}
                              </strong>
                            </td>
                            <td className="number-cell">
                              <strong style={{ color: "var(--dashboard-series-4, #9333ea)" }}>
                                ₹{Number(d.dinnerCost || 0).toFixed(2)}
                              </strong>
                            </td>
                            <td className="number-cell">
                              {d.pricedRecipes} / {d.totalRecipes}
                            </td>
                            <td className="number-cell">
                              <strong style={{ color: "var(--primary, #1769aa)" }}>
                                ₹{Number(d.totalCost || 0).toFixed(2)}
                              </strong>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="empty-card">No daily entries match your search.</div>
                )}
                <Pagination
                  page={safeDailyPage}
                  setPage={setDailyPage}
                  total={filteredAndSortedDays.length}
                  {...dailyPagination}
                  sortOptions={dailySortOptions}
                />
              </>
            )}
          </div>
  );
}
