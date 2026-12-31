/**
 * @file frontend/src/pages/OrderFrequency/OrderFrequencyResults.jsx
 * @description KPI summary cards, weekly bar chart, and order breakdown table for Order Frequency.
 */

import React from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatAmount } from "./orderFrequencyHelpers";

export default function OrderFrequencyResults({
  data,
  summary,
  chartData,
  primaryColor,
}) {
  return (
        <>
          {summary ? (
            <div className="price-trend-kpis">
              <div className="summary-card dashboard-summary-card">
                <span>Weekly frequency</span>
                <strong>{formatAmount(summary.avgPerWeek, data.unitName)}</strong>
                {summary.totalDays > 0 ? (
                  <small className="muted" style={{ fontSize: "0.76rem", marginTop: 2 }}>
                    {summary.totalDays} continuous {summary.totalDays === 1 ? "day" : "days"} (
                    {Math.round(summary.totalDays / 7)}{" "}
                    {Math.round(summary.totalDays / 7) === 1 ? "week" : "weeks"})
                  </small>
                ) : null}
              </div>
              <div className="summary-card dashboard-summary-card">
                <span>Latest week ordered</span>
                <strong>{formatAmount(summary.latestWeekAmount, data.unitName)}</strong>
              </div>
              <div className="summary-card dashboard-summary-card">
                <span>Total ({summary.totalOrders} orders)</span>
                <strong>{formatAmount(summary.totalOrdered, data.unitName)}</strong>
              </div>
              <div className="summary-card dashboard-summary-card">
                <span>Min / Max week</span>
                <strong>
                  {formatAmount(summary.minWeekAmount, data.unitName)} /{" "}
                  {formatAmount(summary.maxWeekAmount, data.unitName)}
                </strong>
              </div>
            </div>
          ) : null}

          <section className="card">
            <h2 style={{ marginTop: 0, marginBottom: 4 }}>
              {data.itemName} — Weekly Ordered Amount ({data.unitName})
            </h2>
            <p className="muted" style={{ marginTop: 0, marginBottom: 16 }}>
              {data.locationName} · {data.categoryName} · Showing latest {chartData.length}{" "}
              {chartData.length === 1 ? "week" : "weeks"}
            </p>
            <div style={{ width: "100%", height: 320 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 24, right: 16, left: 0, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                  <XAxis dataKey="weekLabel" />
                  <YAxis />
                  <Tooltip
                    formatter={(val) => [formatAmount(val, data.unitName), "Ordered"]}
                    labelFormatter={(_, payload) =>
                      payload?.[0]?.payload?.weekRange
                        ? `Week: ${payload[0].payload.weekRange}`
                        : ""
                    }
                  />
                  <Bar dataKey="totalQuantity" fill="var(--primary, #1769aa)" radius={[6, 6, 0, 0]}>
                    <LabelList
                      dataKey="totalQuantity"
                      position="top"
                      formatter={(val) => formatAmount(val, data.unitName)}
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>

          <section className="card">
            <h3 style={{ marginTop: 0 }}>Weekly Breakdown</h3>
            <div className="table-scroll">
              <table className="data-table order-freq-sticky-table">
                <thead>
                  <tr>
                    <th className="order-freq-sticky-col">Week</th>
                    <th>Orders</th>
                    <th>Total Ordered ({data.unitName})</th>
                  </tr>
                </thead>
                <tbody>
                  {data.weeks.map((w) => (
                    <tr key={w.weekStart}>
                      <td className="order-freq-sticky-col">
                        <span className="order-freq-week-vertical">{w.weekRange}</span>
                      </td>
                      <td>{w.orderCount}</td>
                      <td>
                        <strong>{formatAmount(w.totalQuantity, data.unitName)}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
  );
}
