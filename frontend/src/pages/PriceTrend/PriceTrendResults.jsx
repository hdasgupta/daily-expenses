/**
 * @file frontend/src/pages/PriceTrend/PriceTrendResults.jsx
 * @description KPI cards, line chart, and price history table for Price Trend.
 */

import React from "react";
import { TrendingUp } from "lucide-react";
import {
  CartesianGrid,
  LabelList,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { money } from "../../lib/formatters";
import { formatLongDateWithWeekday } from "../../utils/dates";

export default function PriceTrendResults({ trend, stats, chartData }) {
  return (
        <>
          {stats ? (
            <div className="price-trend-kpis">
              <div className="summary-card dashboard-summary-card">
                <span>Latest 1 {trend.unitName} approx. price</span>
                <strong>{money(stats.latest)}</strong>
              </div>
              <div className="summary-card dashboard-summary-card">
                <span>Average (last {chartData.length})</span>
                <strong>{money(stats.avg)}</strong>
              </div>
              <div className="summary-card dashboard-summary-card">
                <span>Min / Max</span>
                <strong>
                  {money(stats.min)} / {money(stats.max)}
                </strong>
              </div>
              <div className="summary-card dashboard-summary-card">
                <span>Change vs oldest shown</span>
                <strong
                  style={{
                    color:
                      stats.diff > 0
                        ? "var(--danger)"
                        : stats.diff < 0
                          ? "var(--success)"
                          : "var(--text)",
                  }}
                >
                  {stats.diff > 0 ? "+" : ""}
                  {money(stats.diff)}
                </strong>
              </div>
            </div>
          ) : null}

          <div className="card dashboard-detail-chart">
            <div className="card-title">
              <strong>
                <TrendingUp size={17} />1 {trend.unitName} Price Trend — {trend.itemName} (
                {trend.locationName})
              </strong>
              <span>Up to 5 latest prices in date descending order</span>
            </div>

            <div className="dashboard-detail-chart-scroll">
              <div className="dashboard-detail-chart-inner" style={{ minWidth: "560px" }}>
                <ResponsiveContainer width="100%" height={340}>
                  <LineChart data={chartData} margin={{ top: 24, right: 30, left: 12, bottom: 24 }}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="xLabel" tick={{ fontSize: 11 }} />
                    <YAxis
                      tick={{ fontSize: 11 }}
                      tickFormatter={(v) => `₹${Number(v).toFixed(0)}`}
                    />
                    <Tooltip
                      formatter={(value) => [
                        `${money(value)} / ${trend.unitName}`,
                        "1 unit approx. price",
                      ]}
                      labelFormatter={(_, payload) => {
                        const pt = payload?.[0]?.payload;
                        if (!pt) return "";
                        return `${formatLongDateWithWeekday(pt.date)} · ${pt.locationName} (${pt.quantity} ${pt.unitName} = ${money(pt.totalPrice)})`;
                      }}
                    />
                    <Line
                      type="monotone"
                      dataKey="unitPrice"
                      name={`Approx. price per 1 ${trend.unitName}`}
                      stroke="var(--primary)"
                      strokeWidth={3}
                      dot={{ r: 5, fill: "var(--primary)", strokeWidth: 2, stroke: "var(--card)" }}
                      activeDot={{ r: 7 }}
                    >
                      <LabelList
                        dataKey="unitPrice"
                        position="top"
                        offset={10}
                        fill="var(--text)"
                        fontSize={11}
                        formatter={(v) => `₹${Number(v).toFixed(2)}`}
                      />
                    </Line>
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-title">
              <strong>Latest {chartData.length} Price Records (Date Descending)</strong>
              <span>Normalized to 1 {trend.unitName}</span>
            </div>
            <div className="table-scroll">
              <table className="data-table price-trend-sticky-table">
                <thead>
                  <tr>
                    <th className="price-trend-sticky-col">Date</th>
                    <th>Location</th>
                    <th className="number-cell">Quantity</th>
                    <th className="number-cell">Approx. Price</th>
                    <th className="number-cell">1 {trend.unitName} Approx. Price</th>
                    <th>Source</th>
                  </tr>
                </thead>
                <tbody>
                  {chartData.map((row) => (
                    <tr key={row.id}>
                      <td className="price-trend-sticky-col">
                        <span className="price-trend-date-vertical">{formatLongDateWithWeekday(row.date)}</span>
                      </td>
                      <td>{row.locationName}</td>
                      <td className="number-cell">
                        {row.quantity} {row.unitName}
                      </td>
                      <td className="number-cell">{money(row.totalPrice)}</td>
                      <td className="number-cell">
                        <strong>{money(row.unitPrice)}</strong>
                      </td>
                      <td>{row.source}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
  );
}
