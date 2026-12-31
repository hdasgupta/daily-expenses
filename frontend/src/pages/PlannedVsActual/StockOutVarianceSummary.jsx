/**
 * @file frontend/src/pages/StockOutVariance/StockOutVarianceSummary.jsx
 * @description Collapsible KPI summary cards for Planned vs Actual Stock-Out Variance.
 */

import React from "react";
import { ChevronRight } from "lucide-react";
import { DEFAULT_THRESHOLD_PCT, formatRs, formatSignedRs } from "./stockOutVarianceHelpers";

export default function StockOutVarianceSummary({
  activePeriodLabel,
  kpisCollapsed,
  setKpisCollapsed,
  summary,
  thresholdPct,
}) {
  return (
      <section className="card" style={{ marginBottom: 16 }}>
        <button
          type="button"
          className="sov-section-toggle"
          aria-expanded={!kpisCollapsed}
          onClick={() => setKpisCollapsed((prev) => !prev)}
        >
          <span className="sov-section-toggle-title">
            <ChevronRight size={16} className={`sov-chevron${!kpisCollapsed ? " is-open" : ""}`} />
            <span>Summary KPIs</span>
          </span>
          {kpisCollapsed ? (
            <span className="muted sov-section-summary">
              {summary.comparedRecipes || 0} compared · {summary.flaggedRecipes || 0} flagged
            </span>
          ) : null}
        </button>
        <div
          className={`sov-collapse${!kpisCollapsed ? " is-open" : ""}`}
          aria-hidden={kpisCollapsed}
        >
          <div className="sov-collapse-inner">
            <div className="sov-kpi-grid" style={{ marginTop: 10, marginBottom: 0 }}>
              <div className="card sov-kpi-card">
                <span className="sov-kpi-label">Recipes Compared</span>
                <span className="sov-kpi-value">{summary.comparedRecipes || 0}</span>
                <span className="sov-kpi-sub">
                  {activePeriodLabel} · {summary.totalRecipes || 0} total tracked
                </span>
              </div>
              <div className="card sov-kpi-card">
                <span className="sov-kpi-label">Needs Recalibration</span>
                <span className={`sov-kpi-value ${summary.flaggedRecipes ? "is-over" : "is-ok"}`}>
                  {summary.flaggedRecipes || 0}
                </span>
                <span className="sov-kpi-sub">
                  {summary.overItems || 0} over · {summary.underItems || 0} under ·{" "}
                  {summary.unplannedItems || 0} unplanned
                </span>
              </div>
              <div className="card sov-kpi-card">
                <span className="sov-kpi-label">Avg Cost Variance</span>
                <span
                  className={`sov-kpi-value ${
                    Number(summary.avgCostVariancePct || 0) >
                    Number(thresholdPct || DEFAULT_THRESHOLD_PCT)
                      ? "is-over"
                      : Number(summary.avgCostVariancePct || 0) <
                          -Number(thresholdPct || DEFAULT_THRESHOLD_PCT)
                        ? "is-under"
                        : "is-ok"
                  }`}
                >
                  {Number(summary.avgCostVariancePct || 0) > 0 ? "+" : ""}
                  {Number(summary.avgCostVariancePct || 0).toFixed(1)}%
                </span>
                <span className="sov-kpi-sub">Actual vs. planned cost</span>
              </div>
              <div className="card sov-kpi-card">
                <span className="sov-kpi-label">Est. Over-Usage Cost</span>
                <span className="sov-kpi-value is-over">
                  {formatRs(summary.totalOverCost || 0)}
                </span>
                <span className="sov-kpi-sub">Across cooked batches in range</span>
              </div>
              <div className="card sov-kpi-card">
                <span className="sov-kpi-label">Est. Under-Usage Cost</span>
                <span className="sov-kpi-value is-under">
                  {formatRs(summary.totalUnderCost || 0)}
                </span>
                <span className="sov-kpi-sub">Potential over-budgeted amount</span>
              </div>
            </div>
          </div>
        </div>
      </section>
  );
}
