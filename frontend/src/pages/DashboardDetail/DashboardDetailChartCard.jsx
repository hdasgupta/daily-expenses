/**
 * @file frontend/src/pages/DashboardDetail/DashboardDetailChartCard.jsx
 * @description Grouped/stacked Recharts bar chart card with drilldown click handlers.
 */

import React from "react";
import { BarChart3 } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { openDrilldown } from "./dashboardDetailHelpers";
import { DashboardChartTooltip, PivotChartTick } from "./dashboardChartModel";

export default function DashboardDetailChartCard({
  activeFilters,
  chartData,
  chartModel,
  filteredData,
  navigate,
  report,
}) {
  return (
            <div className="card dashboard-detail-chart">
              <div className="card-title">
                <strong>
                  <BarChart3 size={17} />
                  Summary bar chart
                </strong>

                <span>{chartModel.description}</span>
              </div>

              <div className="dashboard-detail-chart-scroll">
                <div
                  className="dashboard-detail-chart-inner"
                  style={{
                    minWidth: `${chartModel.minWidth}px`,
                  }}
                >
                  {chartModel.stackedCategory ? (
                    <div className="dashboard-chart-legend">
                      {chartModel.categories.map((item) => (
                        <div className="report-chart-legend-group" key={item.label}>
                          <strong>
                            <i style={{ background: item.fill }} />
                            {item.label}
                          </strong>
                          {item.shades.map((shade) => (
                            <span key={`${item.label}-${shade.label}`}>
                              <i style={{ background: shade.fill }} />
                              {shade.label}
                            </span>
                          ))}
                        </div>
                      ))}
                    </div>
                  ) : null}
                  <ResponsiveContainer width="100%" height={380}>
                    <BarChart
                      data={chartData}
                      margin={{
                        top: 8,
                        right: 18,
                        left: 10,
                        bottom: chartModel.multiSeries ? 55 : 90,
                      }}
                    >
                      <CartesianGrid strokeDasharray="3 3" />

                      <XAxis
                        dataKey="chartLabel"
                        angle={chartModel.multiSeries ? 0 : -35}
                        textAnchor={chartModel.multiSeries ? "middle" : "end"}
                        interval={0}
                        height={chartModel.multiSeries ? 72 : 100}
                        tick={
                          chartModel.pivotGrouping
                            ? (props) => (
                                <PivotChartTick
                                  {...props}
                                  chartData={chartData}
                                  groupBy={data.groupBy}
                                />
                              )
                            : {
                                fontSize: 10,
                              }
                        }
                      />

                      <YAxis />

                      <Tooltip
                        wrapperClassName="dashboard-detail-tooltip"
                        wrapperStyle={{ pointerEvents: "auto", zIndex: 1000 }}
                        content={
                          <DashboardChartTooltip
                            onSelectRow={(row) =>
                              openDrilldown(
                                navigate,
                                report.key,
                                filteredData.groupBy,
                                row,
                                activeFilters,
                              )
                            }
                          />
                        }
                      />

                      {!chartModel.stackedCategory && chartModel.multiSeries ? <Legend /> : null}

                      {chartModel.series.map((series) => (
                        <Bar
                          key={series.dataKey}
                          dataKey={series.dataKey}
                          name={
                            chartModel.stackedCategory
                              ? `${series.category} • ${series.survivor}`
                              : series.label
                          }
                          fill={series.fill}
                          stackId={series.stackId}
                          barSize={
                            chartModel.stackedCategory
                              ? 34
                              : chartModel.stackedPeriodCategory
                                ? 56
                                : 100
                          }
                          cursor="pointer"
                          stroke="var(--surface)"
                          strokeWidth={2.5}
                          legendType={chartModel.stackedCategory ? "none" : undefined}
                          onClick={(entry) => {
                            const row =
                              entry?.payload?._groupRows?.[series.dataKey] || entry?.payload;
                            if (row) {
                              openDrilldown(
                                navigate,
                                report.key,
                                filteredData.groupBy,
                                row,
                                activeFilters,
                              );
                            }
                          }}
                        >
                          <LabelList
                            dataKey={series.dataKey}
                            position="inside"
                            fill="#ffffff"
                            fontSize={9}
                            formatter={(value) =>
                              Number(value) > 0 ? `₹${Number(value).toFixed(0)}` : ""
                            }
                          />
                        </Bar>
                      ))}
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
  );
}
