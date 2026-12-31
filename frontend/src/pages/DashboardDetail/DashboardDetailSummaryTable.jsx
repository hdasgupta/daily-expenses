/**
 * @file frontend/src/pages/DashboardDetail/DashboardDetailSummaryTable.jsx
 * @description Summary/pivot table card with clickable drilldown rows.
 */

import React from "react";
import { money } from "../../lib/formatters.js";
import { buildMergedCells, openDrilldown, prettyValue, rowLabel } from "./dashboardDetailHelpers";
import { PivotSummaryTable } from "./dashboardChartModel";

export default function DashboardDetailSummaryTable({
  activeFilters,
  filteredData,
  navigate,
  report,
}) {
  return (
          <div className="card dashboard-summary-table-card">
            <div className="card-title">
              <strong>Summarise report</strong>

              <span>Grouped by {data.groupBy?.join(", ")} · sum of expenses</span>
            </div>

            {filteredData.rows?.length ? (
              <div className="table-scroll">
                {filteredData.groupBy?.length > 1 ? (
                  <PivotSummaryTable
                    data={filteredData}
                    report={report}
                    navigate={navigate}
                    activeFilters={activeFilters}
                  />
                ) : (
                  <table className="data-table dashboard-summary-table">
                    <thead>
                      <tr>
                        {(filteredData.groupBy || []).map((column) => (
                          <th key={column}>{column}</th>
                        ))}

                        <th className="number-cell">Sum of expenses</th>
                      </tr>
                    </thead>

                    <tbody>
                      {buildMergedCells(filteredData.rows, filteredData.groupBy || []).map(
                        ({ row, rowIndex, cells }) => (
                          <tr key={`${rowIndex}-${rowLabel(row, filteredData.groupBy || [])}`}>
                            {(filteredData.groupBy || []).map((column, columnIndex) => {
                              const cell = cells[columnIndex];

                              if (cell.hidden) {
                                return null;
                              }

                              return (
                                <td
                                  key={column}
                                  rowSpan={cell.rowSpan > 1 ? cell.rowSpan : undefined}
                                  className={
                                    cell.rowSpan > 1 ? "dashboard-summary-merged-cell" : undefined
                                  }
                                >
                                  {prettyValue(row[column], column)}
                                </td>
                              );
                            })}

                            <td className="number-cell">
                              <button
                                type="button"
                                className="table-link-button"
                                onClick={() =>
                                  openDrilldown(
                                    navigate,
                                    report.key,
                                    filteredData.groupBy,
                                    row,
                                    activeFilters,
                                  )
                                }
                              >
                                {money(row.total)}
                              </button>
                            </td>
                          </tr>
                        ),
                      )}
                    </tbody>
                  </table>
                )}
              </div>
            ) : (
              <div className="empty-card">No summary rows match the selected filters.</div>
            )}
          </div>
  );
}
