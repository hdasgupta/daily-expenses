/**
 * @file frontend/src/pages/PeriodicalDietCost/PeriodicalDietCostChart.jsx
 * @description Stacked meal-cost bar chart card for Periodical Diet Cost.
 */

import React from "react";
import { ArrowUpRight, IndianRupee } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

export default function PeriodicalDietCostChart({
  cfg,
  chartData,
  openWeekDrilldown,
}) {
  return (
        <div className="card" style={{ marginBottom: 14 }}>
          <div className="section-title">
            <IndianRupee size={17} />
            Average Daily Diet Cost per Week (Sun–Sat)
          </div>
          <div style={{ width: "100%", height: 280 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 10, right: 16, left: 4, bottom: 16 }}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => `₹${v}`} />
                <Tooltip
                  wrapperStyle={{ pointerEvents: "auto", zIndex: 30 }}
                  content={({ active, payload }) => {
                    if (!active || !Array.isArray(payload) || !payload.length) return null;
                    const wk = payload[0]?.payload || {};
                    return (
                      <div
                        style={{
                          background: "var(--card)",
                          color: "var(--text)",
                          border: "1px solid var(--line)",
                          borderRadius: "10px",
                          padding: "10px 12px",
                          boxShadow: "var(--shadow, 0 8px 24px rgba(0, 0, 0, 0.2))",
                          fontSize: "12px",
                          minWidth: "220px",
                          pointerEvents: "auto",
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: "8px",
                            fontWeight: 700,
                            marginBottom: "6px",
                            paddingBottom: "4px",
                            borderBottom: "1px solid var(--line)",
                          }}
                        >
                          <span>
                            {cfg.periodFilterLabel}: {wk.weekLabel || wk.label}
                          </span>
                          <button
                            type="button"
                            className="icon-button"
                            title="Open full drilldown"
                            aria-label="Open full drilldown"
                            onMouseDown={(e) => e.stopPropagation()}
                            onTouchStart={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              openWeekDrilldown(wk, "");
                            }}
                            style={{
                              width: "26px",
                              height: "26px",
                              minWidth: "26px",
                              minHeight: "26px",
                              padding: 0,
                            }}
                          >
                            <ArrowUpRight size={14} />
                          </button>
                        </div>
                        <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                          {payload.map((entry) => (
                            <div
                              key={entry.dataKey}
                              style={{
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "space-between",
                                gap: "8px",
                              }}
                            >
                              <span
                                style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
                              >
                                <span
                                  style={{
                                    width: "8px",
                                    height: "8px",
                                    borderRadius: "50%",
                                    background: entry.color || "var(--primary)",
                                  }}
                                />
                                <span>{entry.name}</span>
                              </span>
                              <span
                                style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
                              >
                                <strong>₹{Number(entry.value || 0).toFixed(2)}</strong>
                                <button
                                  type="button"
                                  className="icon-button"
                                  title={`Open ${entry.name} drilldown`}
                                  aria-label={`Open ${entry.name} drilldown`}
                                  onMouseDown={(e) => e.stopPropagation()}
                                  onTouchStart={(e) => e.stopPropagation()}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openWeekDrilldown(wk, entry.name);
                                  }}
                                  style={{
                                    width: "24px",
                                    height: "24px",
                                    minWidth: "24px",
                                    minHeight: "24px",
                                    padding: 0,
                                  }}
                                >
                                  <ArrowUpRight size={13} />
                                </button>
                              </span>
                            </div>
                          ))}
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: "12px",
                              marginTop: "4px",
                              paddingTop: "4px",
                              borderTop: "1px solid var(--line)",
                            }}
                          >
                            <span>
                              Stacked Total (÷ {wk.weekDayDivisor || 7}{" "}
                              {(wk.weekDayDivisor || 7) === 1 ? "day" : "days"})
                            </span>
                            <strong>
                              ₹
                              {(
                                Number(wk.avgBreakfastCost || 0) +
                                Number(wk.avgLunchCost || 0) +
                                Number(wk.avgEveningSnacksCost || 0) +
                                Number(wk.avgDinnerCost || 0)
                              ).toFixed(2)}
                            </strong>
                          </div>
                        </div>
                      </div>
                    );
                  }}
                />
                <Legend />
                <Bar
                  dataKey="avgBreakfastCost"
                  name="Breakfast"
                  stackId="dietTiming"
                  fill="var(--dashboard-series-1, #2563eb)"
                />
                <Bar
                  dataKey="avgLunchCost"
                  name="Lunch"
                  stackId="dietTiming"
                  fill="var(--dashboard-series-2, #16a34a)"
                />
                <Bar
                  dataKey="avgEveningSnacksCost"
                  name="Evening Snacks"
                  stackId="dietTiming"
                  fill="var(--dashboard-series-3, #d97706)"
                />
                <Bar
                  dataKey="avgDinnerCost"
                  name="Dinner"
                  stackId="dietTiming"
                  fill="var(--dashboard-series-4, #9333ea)"
                  radius={[6, 6, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
  );
}
