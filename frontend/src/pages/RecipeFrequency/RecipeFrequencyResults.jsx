/**
 * @file frontend/src/pages/RecipeFrequency/RecipeFrequencyResults.jsx
 * @description KPI cards, stacked 4-week bar chart, and recipe breakdown table for Recipe Frequency.
 */

import React from "react";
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
import { STACK_COLORS, formatAmount } from "./recipeFrequencyHelpers";
import { formatDateKolkata } from "../../utils/dates";

export default function RecipeFrequencyResults({
  data,
  summary,
  chartData,
  recipeKeys,
  recipeSummaryRows,
}) {
  return (
        <>
          {summary ? (
            <div className="price-trend-kpis">
              <div className="summary-card dashboard-summary-card">
                <span>4-Week Total Quantity</span>
                <strong>{formatAmount(summary.totalQuantity, data.unitName)}</strong>
              </div>
              <div className="summary-card dashboard-summary-card">
                <span>Weekly Average</span>
                <strong>{formatAmount(summary.avgPerWeek, data.unitName)}</strong>
              </div>
              <div className="summary-card dashboard-summary-card">
                <span>Total Recipe Uses</span>
                <strong>{summary.totalUses}</strong>
              </div>
              <div className="summary-card dashboard-summary-card">
                <span>Unique Recipes</span>
                <strong>{summary.uniqueRecipes}</strong>
              </div>
            </div>
          ) : null}

          <section className="card">
            <h2 style={{ marginTop: 0, marginBottom: 4 }}>
              {data.itemName} — Last 4 Weeks Usage ({data.unitName})
            </h2>
            <p className="muted" style={{ marginTop: 0, marginBottom: 16 }}>
              {data.locationName} · {data.categoryName} · {formatDateKolkata(data.rangeStart)} –{" "}
              {formatDateKolkata(data.rangeEnd)} (Sunday – Saturday)
            </p>
            <div className="dashboard-detail-chart-scroll">
              <div style={{ width: "100%", minWidth: 320, height: 320 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 20, right: 16, left: 0, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                    <XAxis dataKey="weekLabel" tick={{ fontSize: 12 }} />
                    <YAxis width={48} tick={{ fontSize: 11 }} />
                    <Tooltip
                      formatter={(val, name) =>
                        Number(val) > 0 ? [formatAmount(val, data.unitName), name] : [null, null]
                      }
                      labelFormatter={(_, payload) => {
                        const p = payload?.[0]?.payload;
                        if (!p) return "";
                        return `Week (Sun–Sat): ${p.weekRange} · Total: ${formatAmount(
                          p.totalQuantity,
                          data.unitName,
                        )}`;
                      }}
                    />
                    {recipes.length ? (
                      recipes.map((r, idx) => (
                        <Bar
                          key={r.recipeName}
                          dataKey={`r_${idx}`}
                          name={r.recipeName}
                          stackId="recipes"
                          fill={STACK_COLORS[idx % STACK_COLORS.length]}
                          maxBarSize={64}
                        />
                      ))
                    ) : (
                      <Bar
                        dataKey="totalQuantity"
                        fill="var(--primary, #1769aa)"
                        radius={[6, 6, 0, 0]}
                        maxBarSize={64}
                      >
                        <LabelList
                          dataKey="totalQuantity"
                          position="top"
                          formatter={(val) => formatAmount(val, data.unitName)}
                        />
                      </Bar>
                    )}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
            {recipes.length ? (
              <div
                className="recipe-freq-legend"
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  gap: "6px 12px",
                  marginTop: 10,
                  maxHeight: 110,
                  overflowY: "auto",
                  fontSize: "0.78rem",
                  color: "var(--text)",
                }}
              >
                {recipes.map((r, idx) => (
                  <span
                    key={r.recipeName}
                    style={{ display: "inline-flex", alignItems: "center", gap: 5 }}
                  >
                    <span
                      style={{
                        width: 10,
                        height: 10,
                        borderRadius: 2,
                        backgroundColor: STACK_COLORS[idx % STACK_COLORS.length],
                        flexShrink: 0,
                      }}
                    />
                    <span>{r.recipeName}</span>
                  </span>
                ))}
              </div>
            ) : null}
          </section>

          <section className="card">
            <h3 style={{ marginTop: 0 }}>Recipes Using {data.itemName} (Last 4 Weeks)</h3>
            {recipes.length ? (
              <div className="table-scroll">
                <table className="data-table recipe-freq-sticky-table">
                  <thead>
                    <tr>
                      <th className="recipe-freq-sticky-col">Recipe</th>
                      <th>Frequency</th>
                      <th>Total Qty ({data.unitName})</th>
                      {chartData.map((w) => (
                        <th key={w.weekStart}>{w.weekLabel}</th>
                      ))}
                      <th>Last Used</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recipes.map((r) => (
                      <tr key={r.recipeName}>
                        <td className="recipe-freq-sticky-col">
                          <strong>{r.recipeName}</strong>
                        </td>
                        <td>{r.frequency}</td>
                        <td>
                          <strong>{formatAmount(r.totalQuantity, data.unitName)}</strong>
                        </td>
                        {chartData.map((w) => (
                          <td key={w.weekStart}>
                            {r.weeklyQuantities?.[w.weekStart]
                              ? formatAmount(r.weeklyQuantities[w.weekStart], data.unitName)
                              : "—"}
                          </td>
                        ))}
                        <td>{r.lastUsedDate ? formatDateKolkata(r.lastUsedDate) : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="muted" style={{ margin: 0 }}>
                No recipe stock-out movements recorded for {data.itemName} in the last 4 weeks.
              </p>
            )}
          </section>
        </>
  );
}
