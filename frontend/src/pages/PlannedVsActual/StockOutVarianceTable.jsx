/**
 * @file frontend/src/pages/StockOutVariance/StockOutVarianceTable.jsx
 * @description Expandable recipe-level Planned vs Actual variance breakdown table.
 */

import React from "react";
import {
  AlertTriangle,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  GitCompareArrows,
} from "lucide-react";
import {
  DEFAULT_THRESHOLD_PCT,
  STATUS_LABELS,
  formatQty,
  formatRs,
  formatSignedQty,
  formatSignedRs,
} from "./stockOutVarianceHelpers";

export default function StockOutVarianceTable({
  activePeriodLabel,
  allVisibleExpanded,
  breakdownCollapsed,
  data,
  error,
  expandedKeys,
  filteredRecipes,
  loading,
  setBreakdownCollapsed,
  setStatusFilter,
  statusFilter,
  thresholdPct,
  toggleAllExpanded,
  toggleExpanded,
}) {
  return (
      <section className="card">
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            flexWrap: "wrap",
          }}
        >
          <button
            type="button"
            className="sov-section-toggle"
            style={{ width: "auto", flex: 1 }}
            aria-expanded={!breakdownCollapsed}
            onClick={() => setBreakdownCollapsed((prev) => !prev)}
          >
            <span className="sov-section-toggle-title">
              <ChevronRight
                size={16}
                className={`sov-chevron${!breakdownCollapsed ? " is-open" : ""}`}
              />
              <GitCompareArrows size={18} />
              <span>Recipe Variance Breakdown ({filteredRecipes.length})</span>
            </span>
          </button>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            {filteredRecipes.length > 0 ? (
              <button
                type="button"
                className="icon-button collapse-all-btn"
                title={allVisibleExpanded ? "Collapse all recipes" : "Expand all recipes"}
                aria-label={allVisibleExpanded ? "Collapse all recipes" : "Expand all recipes"}
                onClick={toggleAllExpanded}
              >
                {allVisibleExpanded ? <ChevronsDownUp size={16} /> : <ChevronsUpDown size={16} />}
              </button>
            ) : null}
            {statusFilter === "attention" &&
            !loading &&
            !filteredRecipes.length &&
            (data?.recipes || []).length > 0 ? (
              <button type="button" className="secondary" onClick={() => setStatusFilter("all")}>
                Show All Recipes ({data.recipes.length})
              </button>
            ) : null}
          </div>
        </div>

        <div
          className={`sov-collapse${!breakdownCollapsed ? " is-open" : ""}`}
          aria-hidden={breakdownCollapsed}
        >
          <div className="sov-collapse-inner" style={{ paddingTop: breakdownCollapsed ? 0 : 12 }}>
            {error ? <div className="error-banner">{error}</div> : null}

            {loading && !data ? (
              <p className="muted" style={{ margin: 0 }}>
                Loading variance insights…
              </p>
            ) : !filteredRecipes.length ? (
              <p className="muted" style={{ margin: 0 }}>
                {statusFilter === "attention"
                  ? `No recipes crossed the ±${thresholdPct || DEFAULT_THRESHOLD_PCT}% drift threshold in ${activePeriodLabel.toLowerCase()}.`
                  : "No matching planned or cooked recipes found for the selected filters."}
              </p>
            ) : (
              <div className="sov-recipe-list">
                {filteredRecipes.map((rec) => {
                  const isOpen = expandedKeys.has(rec.recipeKey);
                  return (
                    <div className={`sov-recipe-card is-${rec.overallStatus}`} key={rec.recipeKey}>
                      <button
                        type="button"
                        className="sov-recipe-head"
                        aria-expanded={isOpen}
                        onClick={() => toggleExpanded(rec.recipeKey)}
                      >
                        <div className="sov-recipe-title-group">
                          <ChevronRight
                            size={16}
                            className={`sov-chevron${isOpen ? " is-open" : ""}`}
                          />
                          <div>
                            <div className="sov-recipe-name">{rec.recipeName}</div>
                            <div className="sov-recipe-meta">
                              <span>
                                {rec.batchCount > 0
                                  ? `${rec.batchCount} cooked batch${rec.batchCount === 1 ? "" : "es"}`
                                  : "0 cooked batches"}
                              </span>
                              {rec.lastActualDate ? (
                                <span>Last cooked: {rec.lastActualDate}</span>
                              ) : null}
                              <span>{rec.counts?.totalItems || 0} ingredients</span>
                              {rec.counts?.over > 0 ? <span>{rec.counts.over} over</span> : null}
                              {rec.counts?.under > 0 ? <span>{rec.counts.under} under</span> : null}
                              {rec.counts?.unplanned > 0 ? (
                                <span>{rec.counts.unplanned} unplanned</span>
                              ) : null}
                              {rec.counts?.unused > 0 ? (
                                <span>{rec.counts.unused} unused</span>
                              ) : null}
                            </div>
                          </div>
                        </div>

                        <div className="sov-recipe-metrics">
                          {rec.plannedCost != null ? (
                            <div className="sov-metric-pill">
                              <small>Planned</small>
                              <strong>{formatRs(rec.plannedCost)}</strong>
                            </div>
                          ) : null}
                          {rec.avgActualCost != null ? (
                            <div className="sov-metric-pill">
                              <small>Avg Actual</small>
                              <strong>{formatRs(rec.avgActualCost)}</strong>
                            </div>
                          ) : null}
                          {rec.costDelta != null ? (
                            <div className="sov-metric-pill">
                              <small>Delta</small>
                              <strong
                                className={
                                  rec.costDelta > 0
                                    ? "sov-delta-pos"
                                    : rec.costDelta < 0
                                      ? "sov-delta-neg"
                                      : ""
                                }
                              >
                                {formatSignedRs(rec.costDelta)}
                                {rec.costVariancePct != null
                                  ? ` (${rec.costVariancePct > 0 ? "+" : ""}${rec.costVariancePct.toFixed(1)}%)`
                                  : ""}
                              </strong>
                            </div>
                          ) : null}
                          <span className={`sov-badge is-${rec.overallStatus}`}>
                            {rec.overallStatus === "over" ? <AlertTriangle size={12} /> : null}
                            {STATUS_LABELS[rec.overallStatus] || rec.overallStatus}
                          </span>
                        </div>
                      </button>

                      <div
                        className={`sov-collapse${isOpen ? " is-open" : ""}`}
                        aria-hidden={!isOpen}
                      >
                        <div className="sov-collapse-inner">
                          <div className="sov-recipe-body">
                            <div className="table-scroll" style={{ marginTop: 10 }}>
                              <table className="data-table sov-sticky-table">
                                <thead>
                                  <tr>
                                    <th className="sov-sticky-col">Ingredient</th>
                                    <th>Planned</th>
                                    <th>Avg Actual</th>
                                    <th>Variance</th>
                                    <th>Cost Delta</th>
                                    <th>Status</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {(rec.items || []).map((it) => (
                                    <tr key={`${rec.recipeKey}-${it.itemId}`}>
                                      <td className="sov-sticky-col">
                                        <strong>{it.itemName}</strong>
                                        {it.categoryName ? (
                                          <div className="muted" style={{ fontSize: "0.74rem" }}>
                                            {it.categoryName}
                                          </div>
                                        ) : null}
                                      </td>
                                      <td>
                                        {it.plannedQty != null
                                          ? formatQty(it.plannedQty, it.plannedUnit)
                                          : "—"}
                                      </td>
                                      <td>
                                        {it.avgActualQty != null
                                          ? formatQty(it.avgActualQty, it.avgActualUnit)
                                          : "—"}
                                      </td>
                                      <td
                                        className={
                                          it.status === "over" || it.status === "unplanned"
                                            ? "sov-delta-pos"
                                            : it.status === "under" || it.status === "unused"
                                              ? "sov-delta-neg"
                                              : ""
                                        }
                                      >
                                        {it.varianceQty != null
                                          ? formatSignedQty(it.varianceQty, it.varianceUnit)
                                          : it.status === "unplanned"
                                            ? `+${formatQty(it.avgActualQty, it.avgActualUnit)}`
                                            : "—"}
                                        {it.variancePct != null
                                          ? ` (${it.variancePct > 0 ? "+" : ""}${it.variancePct.toFixed(1)}%)`
                                          : ""}
                                      </td>
                                      <td
                                        className={
                                          Number(it.costDelta || 0) > 0
                                            ? "sov-delta-pos"
                                            : Number(it.costDelta || 0) < 0
                                              ? "sov-delta-neg"
                                              : ""
                                        }
                                      >
                                        {formatSignedRs(it.costDelta)}
                                      </td>
                                      <td>
                                        <span className={`sov-badge is-${it.status}`}>
                                          {STATUS_LABELS[it.status] || it.status}
                                        </span>
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </section>
  );
}
