/**
 * @file frontend/src/pages/SurvivorMonthlyReport/SurvivorMonthlyReportTables.jsx
 * @description Survivor-vs-category matrix, breakdown table, and monthly diet plan cards.
 */

import React from "react";
import { Filter, RotateCcw } from "lucide-react";
import { money } from "../../lib/formatters";

export default function SurvivorMonthlyReportTables({
  report,
  month,
  loading,
  matrixCategories,
  matrixColumnTotals,
  selectedMealFilter,
  setSelectedMealFilter,
  fallbackRecipesByMeal,
}) {
  return (
    <>
        <section className="card">
          <h2 style={{ marginTop: 0 }}>
            Survivor vs Category Total Cost ({report?.monthLabel || month})
          </h2>
          {report?.survivors?.length && matrixCategories.length ? (
            <div className="inventory-table-wrap">
              <table className="inventory-table smr-matrix-table">
                <thead>
                  <tr>
                    <th>Survivor</th>
                    {matrixCategories.map((cat) => (
                      <th key={cat} className="num">
                        {cat}
                      </th>
                    ))}
                    <th className="num">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {report.survivors.map((s) => (
                    <tr key={s.survivorId}>
                      <td>
                        <strong>{s.survivorName}</strong>
                      </td>
                      {matrixCategories.map((cat) => {
                        const val = Number(s.categoryMap?.[cat] || 0);
                        return (
                          <td
                            key={cat}
                            className="num"
                            style={{ color: val > 0 ? "inherit" : "var(--muted)" }}
                          >
                            {val > 0 ? money(val) : "—"}
                          </td>
                        );
                      })}
                      <td className="num">
                        <strong>{money(s.totalAmount)}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <th>Total</th>
                    {matrixCategories.map((cat) => (
                      <th key={cat} className="num">
                        {money(matrixColumnTotals[cat] || 0)}
                      </th>
                    ))}
                    <th className="num">{money(report?.totalSpend || 0)}</th>
                  </tr>
                </tfoot>
              </table>
            </div>
          ) : (
            <p style={{ color: "var(--muted)", margin: 0 }}>
              {loading
                ? "Loading…"
                : "No survivor vs category expenses recorded for this selection."}
            </p>
          )}
        </section>

        <section className="card">
          <h2 style={{ marginTop: 0 }}>
            Per-Survivor Cost Breakdown ({report?.monthLabel || month})
          </h2>
          {report?.survivors?.length ? (
            <div className="inventory-table-wrap">
              <table className="inventory-table smr-matrix-table smr-breakdown-table">
                <thead>
                  <tr>
                    <th>Survivor</th>
                    <th className="num">Total Share</th>
                    <th className="num">% Share</th>
                    <th className="num">Expenses</th>
                    <th>Top Category</th>
                    <th>Category Breakdown</th>
                  </tr>
                </thead>
                <tbody>
                  {report.survivors.map((s) => (
                    <tr key={s.survivorId}>
                      <td>
                        <strong>{s.survivorName}</strong>
                      </td>
                      <td className="num">
                        <strong>{money(s.totalAmount)}</strong>
                      </td>
                      <td className="num">{s.sharePct}%</td>
                      <td className="num">{s.expenseCount}</td>
                      <td>{s.topCategory}</td>
                      <td>
                        <div className="smr-cat-chips">
                          {s.categories.map((c) => (
                            <span className="smr-cat-chip" key={c.categoryName}>
                              <span>{c.categoryName}:</span>
                              <strong>{money(c.amount)}</strong>
                            </span>
                          ))}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p style={{ color: "var(--muted)", margin: 0 }}>
              {loading ? "Loading…" : "No survivor expenses recorded for this month."}
            </p>
          )}
        </section>

        <section className="card">
          <div className="smr-meal-header">
            <h2 style={{ margin: 0 }}>
              Monthly Meal Summary{selectedMealFilter ? ` · ${selectedMealFilter}` : ""}
            </h2>
            {selectedMealFilter ? (
              <button
                type="button"
                className="secondary smr-meal-reset-btn"
                onClick={() => setSelectedMealFilter("")}
              >
                <RotateCcw size={14} />
                Reset
              </button>
            ) : null}
          </div>
          <div className="smr-meal-grid">
            {Object.entries(report?.meals?.byMeal || {}).map(([meal, cnt]) => {
              const isActive = selectedMealFilter === meal;
              return (
                <button
                  type="button"
                  key={meal}
                  className={`smr-meal-stat is-clickable${isActive ? " is-active" : ""}`}
                  aria-pressed={isActive}
                  onClick={() => setSelectedMealFilter((prev) => (prev === meal ? "" : meal))}
                  title={isActive ? `Clear ${meal} filter` : `Filter recipes by ${meal}`}
                >
                  <span>{meal}</span>
                  <strong>{cnt} recipes</strong>
                </button>
              );
            })}
          </div>
          {(() => {
            const byMealMap = report?.meals?.topRecipesByMeal || fallbackRecipesByMeal || {};
            const displayedRecipes = selectedMealFilter
              ? byMealMap[selectedMealFilter] || []
              : report?.meals?.topRecipes || [];
            if (displayedRecipes.length) {
              return (
                <div className="smr-recipe-pills">
                  {displayedRecipes.map((r) => (
                    <span className="smr-recipe-pill" key={r.name}>
                      {r.name} ({r.count}x)
                    </span>
                  ))}
                </div>
              );
            }
            return (
              <p style={{ color: "var(--muted)", margin: 0 }}>
                {selectedMealFilter
                  ? `No ${selectedMealFilter} recipes planned in Diet Chart for this month.`
                  : "No meals planned in Diet Chart for this month."}
              </p>
            );
          })()}
        </section>
    </>
  );
}
