/**
 * @file frontend/src/pages/MarketingVsRecipe/MvrStockComparisonSection.jsx
 * @description Stock vs Planned Weekly Recipes shortfall comparison table.
 */

import React from "react";
import { ChevronRight, Utensils } from "lucide-react";
import { formatBaseAmount } from "./mvrHelpers";

export default function MvrStockComparisonSection({
  comparePanelCollapsed,
  loading,
  setComparePanelCollapsed,
  setStockPlanShortfallOnly,
  stockPlanShortfallOnly,
  stockVsPlannedComparison,
  visibleStockVsPlannedRows,
}) {
  return (
        <section
          className="card mvr-panel"
          aria-label="Stock plus to purchase versus recipe planned stock-out"
        >
          <div
            className="mvr-panel-header"
            role="button"
            tabIndex={0}
            aria-expanded={!comparePanelCollapsed}
            style={{ cursor: "pointer" }}
            onClick={() => setComparePanelCollapsed((prev) => !prev)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                setComparePanelCollapsed((prev) => !prev);
              }
            }}
          >
            <div className="mvr-panel-title">
              <ChevronRight
                size={16}
                className={`sec-chevron${!comparePanelCollapsed ? " is-open" : ""}`}
              />
              <Utensils size={18} />
              <h2>Stock + To Purchase vs. Planned Stock-Out</h2>
            </div>
            <div
              style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap", alignItems: "center" }}
              onClick={(e) => e.stopPropagation()}
            >
              <span className="mvr-count-pill">{stockVsPlannedComparison.summary.total} items</span>
              <button
                type="button"
                className={stockPlanShortfallOnly ? "primary" : "secondary"}
                style={{ padding: "0.28rem 0.65rem", fontSize: "0.78rem" }}
                onClick={() => setStockPlanShortfallOnly((prev) => !prev)}
              >
                {stockPlanShortfallOnly ? "Showing Shortfall Only" : "Shortfall Only"}
              </button>
            </div>
          </div>
          <div
            className={`sec-collapse${!comparePanelCollapsed ? " is-open" : ""}`}
            aria-hidden={comparePanelCollapsed}
          >
            <div className="sec-collapse-inner">
              <div
                style={{
                  display: "flex",
                  gap: "0.5rem",
                  flexWrap: "wrap",
                  marginBottom: "0.65rem",
                  fontSize: "0.8rem",
                }}
              >
                <span className="mvr-status-pill is-purchased">
                  Enough in Stock: {stockVsPlannedComparison.summary.inStock}
                </span>
                <span
                  className="mvr-status-pill"
                  style={{
                    background: "var(--covered-bg, rgba(217,119,6,0.14))",
                    color: "var(--covered-fg, #b45309)",
                  }}
                >
                  Covered w/ Purchase: {stockVsPlannedComparison.summary.covered}
                </span>
                <span className="mvr-status-pill is-insufficient">
                  Shortfall: {stockVsPlannedComparison.summary.shortfall}
                </span>
                {stockVsPlannedComparison.summary.mismatch > 0 ? (
                  <span
                    className="mvr-status-pill"
                    style={{ background: "rgba(100,116,139,0.15)", color: "#475569" }}
                  >
                    Unit Mismatch: {stockVsPlannedComparison.summary.mismatch}
                  </span>
                ) : null}
              </div>

              {loading ? (
                <p className="muted">Calculating stock vs. planned stock-out…</p>
              ) : visibleStockVsPlannedRows.length === 0 ? (
                <p className="muted" style={{ margin: 0 }}>
                  {stockPlanShortfallOnly
                    ? "No shortfalls found for the selected week and location."
                    : "No planned recipe stock-outs or pending marketing items found for this week."}
                </p>
              ) : (
                <div className="mvr-table-wrap">
                  <table className="mvr-table">
                    <thead>
                      <tr>
                        <th>Item</th>
                        <th>In Stock</th>
                        <th>To Purchase</th>
                        <th>Available (Stock + Purchase)</th>
                        <th>Planned Stock-Out</th>
                        <th>Gap</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleStockVsPlannedRows.map((row) => {
                        const inStockText =
                          row.stockRawQty > 0
                            ? formatBaseAmount(row.stockBaseQty, row.stockBaseLabel)
                            : "0";
                        const purchaseText =
                          row.toPurchaseBaseQty > 0
                            ? formatBaseAmount(row.toPurchaseBaseQty, row.toPurchaseBaseLabel)
                            : "—";
                        const availText = row.hasMismatch
                          ? "Check units"
                          : formatBaseAmount(row.totalAvail, row.activeFamily);
                        const plannedText =
                          row.plannedBaseQty > 0
                            ? formatBaseAmount(row.plannedBaseQty, row.plannedBaseLabel)
                            : "—";
                        const gapText = row.hasMismatch
                          ? "—"
                          : row.plannedBaseQty <= 0
                            ? "—"
                            : row.gap >= 0
                              ? `+${formatBaseAmount(row.gap, row.activeFamily)}`
                              : `-${formatBaseAmount(Math.abs(row.gap), row.activeFamily)}`;
                        const nameColor =
                          row.status === "shortfall"
                            ? "var(--danger)"
                            : row.status === "covered"
                              ? "var(--covered-fg, #b45309)"
                              : row.status === "in_stock"
                                ? "#15803d"
                                : undefined;
                        return (
                          <tr key={row.key}>
                            <td>
                              <strong style={nameColor ? { color: nameColor } : undefined}>
                                {row.itemName}
                              </strong>
                            </td>
                            <td style={{ whiteSpace: "nowrap" }}>{inStockText}</td>
                            <td style={{ whiteSpace: "nowrap" }}>{purchaseText}</td>
                            <td style={{ whiteSpace: "nowrap" }}>
                              <strong>{availText}</strong>
                            </td>
                            <td style={{ whiteSpace: "nowrap" }}>{plannedText}</td>
                            <td
                              style={{
                                whiteSpace: "nowrap",
                                fontWeight: 600,
                                color:
                                  row.status === "shortfall"
                                    ? "var(--danger)"
                                    : row.gap >= 0 && row.plannedBaseQty > 0 && !row.hasMismatch
                                      ? "#15803d"
                                      : undefined,
                              }}
                            >
                              {gapText}
                            </td>
                            <td>
                              <span
                                className={`mvr-status-pill ${
                                  row.status === "shortfall"
                                    ? "is-insufficient"
                                    : row.status === "in_stock"
                                      ? "is-purchased"
                                      : ""
                                }`.trim()}
                                style={
                                  row.status === "covered"
                                    ? {
                                        background: "var(--covered-bg, rgba(217,119,6,0.14))",
                                        color: "var(--covered-fg, #b45309)",
                                      }
                                    : row.status === "mismatch" || row.status === "no_plan"
                                      ? { background: "rgba(100,116,139,0.15)", color: "#475569" }
                                      : undefined
                                }
                              >
                                {row.statusLabel}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </section>
  );
}
