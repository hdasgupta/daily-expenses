/**
 * @file frontend/src/pages/DashboardDetail/dashboardChartModel.jsx
 * @description Chart model builder, custom axis tick, interactive tooltip, and multi-level pivot summary table.
 */

import React from "react";
import { money } from "../../lib/formatters.js";
import {
  buildMergedCells,
  buildPivotSummary,
  isDateGroup,
  openDrilldown,
  prettyValue,
  rowLabel,
  stableValueKey,
} from "./dashboardDetailHelpers";

export function PivotChartTick({ x, y, payload, viewBox, chartData, groupBy }) {
  const index = payload?.index ?? 0;
  const current = chartData?.[index];
  const periodColumn = groupBy?.[0];
  const survivorColumn = groupBy?.[1];

  if (!current || !periodColumn || !survivorColumn) {
    return null;
  }

  const periodKey = stableValueKey(current[periodColumn]);
  const previous = chartData[index - 1];
  const showPeriod = !previous || stableValueKey(previous[periodColumn]) !== periodKey;

  let periodCenterX = x;
  let periodStartX = x;
  let periodEndX = x;
  let periodGroupSize = 1;

  if (showPeriod && chartData.length) {
    const firstIndex = index;
    let lastIndex = index;

    while (
      lastIndex + 1 < chartData.length &&
      stableValueKey(chartData[lastIndex + 1]?.[periodColumn]) === periodKey
    ) {
      lastIndex += 1;
    }

    /*
     * Recharts exposes the half-band offset on the tick payload. Using it
     * is important here: the SVG viewBox is not guaranteed to be present on
     * a custom tick, and using viewBox.width caused the merged period label
     * to fall back to the first survivor position on deployed builds.
     *
     * A category tick is centered inside its band, so two payload offsets
     * equal one complete category step. This lets the merged period span
     * use the same coordinates as the actual survivor ticks.
     */
    const payloadOffset = Number(payload?.offset);
    const viewBoxStep =
      viewBox?.width && chartData.length ? Number(viewBox.width) / chartData.length : 0;
    const tickStep =
      Number.isFinite(payloadOffset) && payloadOffset > 0
        ? payloadOffset * 2
        : viewBoxStep > 0
          ? viewBoxStep
          : 0;

    periodGroupSize = lastIndex - firstIndex + 1;

    if (tickStep > 0) {
      periodStartX = x - tickStep / 2;
      periodEndX = x + (periodGroupSize - 0.5) * tickStep;
      periodCenterX = (periodStartX + periodEndX) / 2;
    }
  }

  return (
    <g transform={`translate(${x},${y})`}>
      <text x={0} y={0} textAnchor="middle" className="dashboard-pivot-chart-survivor-label">
        {prettyValue(current[survivorColumn], survivorColumn)}
      </text>

      {showPeriod ? (
        <>
          {index > 0 ? (
            <line
              x1={periodStartX - x}
              y1={-8}
              x2={periodStartX - x}
              y2={48}
              className="dashboard-pivot-chart-period-boundary"
            />
          ) : null}
          <text
            x={periodCenterX - x}
            y={42}
            textAnchor="middle"
            className="dashboard-pivot-chart-period-label"
          >
            {prettyValue(current[periodColumn], periodColumn)}
          </text>
        </>
      ) : null}
    </g>
  );
}


export function DashboardChartTooltip({
  active,
  payload,
  label,
  onSelectRow,
  onOpenFullDrilldown,
}) {
  if (!active || !Array.isArray(payload) || !payload.length) return null;

  const items = payload.filter((entry) => Number(entry?.value || 0) > 0);
  if (!items.length) return null;

  const resolveRow = (entry) => entry?.payload?._groupRows?.[entry?.dataKey] || entry?.payload;

  const triggerDrilldown = (entry, e) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    const targetEntry = entry || items[0];
    const row =
      resolveRow(targetEntry) || {
        chartLabel: label,
        category: targetEntry?.name,
        value: targetEntry?.value,
      };
    if (row && typeof onSelectRow === "function") {
      onSelectRow(row);
    }
  };

  const triggerHeaderDrilldown = (e) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    const bucketRow = items.length === 1 ? resolveRow(items[0]) : items[0]?.payload;
    const targetRow = bucketRow || resolveRow(items[0]) || { chartLabel: label };
    if (typeof onOpenFullDrilldown === "function") {
      onOpenFullDrilldown(targetRow);
    } else if (typeof onSelectRow === "function") {
      onSelectRow(targetRow);
    }
  };

  const stopRechartsTouch = (e) => {
    e.stopPropagation();
  };

  return (
    <div
      className={`dashboard-chart-tooltip-card${items.length === 1 ? " is-single" : ""}`}
      onMouseDown={stopRechartsTouch}
      onPointerDown={stopRechartsTouch}
      onTouchStart={stopRechartsTouch}
      onTouchEnd={stopRechartsTouch}
      onClick={(e) => {
        if (items.length === 1) triggerDrilldown(items[0], e);
      }}
    >
      <div className="dashboard-chart-tooltip-head">
        <strong>{label}</strong>
        <button
          type="button"
          className="text-link dashboard-chart-tooltip-link"
          onMouseDown={stopRechartsTouch}
          onPointerDown={stopRechartsTouch}
          onTouchStart={stopRechartsTouch}
          onTouchEnd={triggerHeaderDrilldown}
          onClick={triggerHeaderDrilldown}
        >
          Click to drill down
        </button>
      </div>
      <div className="dashboard-chart-tooltip-list">
        {items.map((entry, idx) => {
          return (
            <button
              key={`${entry.dataKey || entry.name || idx}`}
              type="button"
              className="dashboard-chart-tooltip-item"
              onMouseDown={stopRechartsTouch}
              onPointerDown={stopRechartsTouch}
              onTouchStart={stopRechartsTouch}
              onTouchEnd={(e) => triggerDrilldown(entry, e)}
              onClick={(e) => triggerDrilldown(entry, e)}
            >
              <span
                className="dashboard-chart-tooltip-dot"
                style={{ background: entry.color || entry.fill || "var(--primary)" }}
              />
              <span className="dashboard-chart-tooltip-name">{entry.name}</span>
              <strong className="dashboard-chart-tooltip-value">{money(entry.value)}</strong>
              <span className="dashboard-chart-tooltip-arrow" aria-hidden="true">
                →
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function PivotSummaryTable({ data, report, navigate, activeFilters, onSelectRow }) {
  const pivot = buildPivotSummary(data.rows, data.groupBy);

  if (!pivot) return null;

  const merged = buildMergedCells(
    pivot.rows.map((item) => item.values),
    pivot.rowColumns,
  );

  return (
    <table className="data-table dashboard-summary-table dashboard-pivot-table">
      <thead>
        <tr>
          {pivot.rowColumns.map((column) => (
            <th key={column}>{column}</th>
          ))}

          {pivot.columnValues.map(({ key, value }) => (
            <th key={key} className="number-cell">
              {prettyValue(value, pivot.columnColumn)}
            </th>
          ))}

          <th className="number-cell">Total</th>
        </tr>
      </thead>

      <tbody>
        {pivot.rows.map((pivotRow, rowIndex) => {
          const cells = merged[rowIndex].cells;

          return (
            <tr key={`${rowIndex}-${pivot.rowColumns.map((c) => pivotRow.values[c]).join("-")}`}>
              {pivot.rowColumns.map((column, columnIndex) => {
                const cell = cells[columnIndex];

                if (cell.hidden) {
                  return null;
                }

                return (
                  <td
                    key={column}
                    rowSpan={cell.rowSpan > 1 ? cell.rowSpan : undefined}
                    className={cell.rowSpan > 1 ? "dashboard-summary-merged-cell" : undefined}
                  >
                    {prettyValue(pivotRow.values[column], column)}
                  </td>
                );
              })}

              {pivot.columnValues.map(({ key }) => {
                const entry = pivotRow.cells[key];

                return (
                  <td key={key} className="number-cell">
                    {entry ? (
                      <button
                        type="button"
                        className="table-link-button"
                        onClick={() =>
                          typeof onSelectRow === "function"
                            ? onSelectRow(entry.row)
                            : openDrilldown(
                                navigate,
                                report.key,
                                data.groupBy,
                                entry.row,
                                activeFilters,
                              )
                        }
                      >
                        {money(entry.total)}
                      </button>
                    ) : (
                      "—"
                    )}
                  </td>
                );
              })}

              <td className="number-cell">
                <strong>{money(pivotRow.total)}</strong>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function buildChartModel(data) {
  const rows = data?.rows || [];
  const groupBy = data?.groupBy || [];

  if (groupBy.length <= 1) {
    const grouped = new Map();
    rows.forEach((row) => {
      const key = stableValueKey(row[groupBy[0]]);
      const amount = Number(row.total || 0);
      const existing = grouped.get(key);
      grouped.set(
        key,
        existing ? { ...existing, total: Number(existing.total || 0) + amount } : row,
      );
    });
    const chartRows = Array.from(grouped.values());
    return {
      multiSeries: false,
      stackedCategory: false,
      minWidth: Math.max(720, chartRows.length * 72 + 120),
      description: "Each bar represents one summary-table row.",
      data: chartRows.map((row, index) => ({
        ...row,
        chartLabel: rowLabel(row, groupBy),
        chartValue: Number(row.total || 0),
        index,
      })),
      series: [{ dataKey: "chartValue", label: "Sum of expenses", fill: "var(--accent)" }],
    };
  }

  const period = groupBy.find((column) => isDateGroup(column));
  const category = groupBy.includes("category") ? "category" : null;
  const survivor = groupBy.includes("survivor") ? "survivor" : null;
  const xColumn =
    period || groupBy.find((column) => column !== survivor && column !== category) || groupBy[0];

  if (category && survivor) {
    const categoryValues = [
      ...new Map(rows.map((row) => [String(row[category] ?? "—"), row[category]])).entries(),
    ];
    const survivorValues = [
      ...new Map(rows.map((row) => [String(row[survivor] ?? "—"), row[survivor]])).entries(),
    ];
    const palette = Array.from({ length: 8 }, (_, i) => `var(--dashboard-series-${i + 1})`);
    const survivorCount = Math.max(survivorValues.length, 1);
    const shadeFor = (categoryIndex, survivorIndex) =>
      `color-mix(in srgb, ${palette[categoryIndex % palette.length]} ${Math.round(35 + ((survivorIndex + 1) / survivorCount) * 65)}%, white)`;
    const series = [];
    categoryValues.forEach(([categoryKey, categoryValue], categoryIndex) => {
      survivorValues.forEach(([survivorKey, survivorValue]) => {
        series.push({
          dataKey: `cat_${categoryIndex}_surv_${survivorKey.replace(/[^a-zA-Z0-9_-]/g, "_")}`,
          label: prettyValue(categoryValue, category),
          category: String(categoryValue ?? "—"),
          survivor: prettyValue(survivorValue, survivor),
          stackId: `category_${categoryIndex}`,
          fill: shadeFor(
            categoryIndex,
            survivorValues.findIndex(([key]) => key === survivorKey),
          ),
          legendType: "none",
        });
      });
    });
    const chartRows = new Map();
    rows.forEach((row) => {
      const xKey = stableValueKey(row[xColumn]);
      if (!chartRows.has(xKey))
        chartRows.set(xKey, {
          chartLabel: prettyValue(row[xColumn], xColumn),
          [xColumn]: row[xColumn],
          _groupRows: {},
        });
      const target = chartRows.get(xKey);
      const categoryIndex = categoryValues.findIndex(
        ([key]) => key === String(row[category] ?? "—"),
      );
      const dataKey = `cat_${categoryIndex}_surv_${String(row[survivor] ?? "—").replace(/[^a-zA-Z0-9_-]/g, "_")}`;
      target[dataKey] = Number(target[dataKey] || 0) + Number(row.total || 0);
      target._groupRows[dataKey] = row;
    });
    return {
      multiSeries: true,
      stackedCategory: true,
      pivotGrouping: false,
      minWidth: Math.max(720, chartRows.size * Math.max(categoryValues.length, 1) * 74 + 160),
      description: `${xColumn} on the X-axis; categories are the legend and survivors are stacked within each category. Click any segment to drill down.`,
      data: Array.from(chartRows.values()),
      series,
      categories: categoryValues.map(([, value], index) => ({
        label: prettyValue(value, category),
        fill: palette[index % palette.length],
        shades: survivorValues.map(([, survivorValue], survivorIndex) => ({
          label: prettyValue(survivorValue, survivor),
          fill: shadeFor(index, survivorIndex),
        })),
      })),
    };
  }

  const seriesColumn = groupBy.find((column) => column !== xColumn) || groupBy[1];
  const isPeriodStacked = seriesColumn === "category" || seriesColumn === "survivor";
  const seriesPlural = seriesColumn === "category" ? "categories" : `${seriesColumn}s`;
  const seriesMap = new Map();
  const chartRows = new Map();
  rows.forEach((row) => {
    const seriesKey = stableValueKey(row[seriesColumn]);
    if (!seriesMap.has(seriesKey)) {
      const index = seriesMap.size;
      seriesMap.set(seriesKey, {
        dataKey: `series_${index}`,
        label: prettyValue(row[seriesColumn], seriesColumn),
        fill: `var(--dashboard-series-${(index % 8) + 1})`,
        stackId: isPeriodStacked ? `${seriesColumn}_stack` : undefined,
      });
    }
    const xKey = stableValueKey(row[xColumn]);
    if (!chartRows.has(xKey))
      chartRows.set(xKey, {
        chartLabel: prettyValue(row[xColumn], xColumn),
        [xColumn]: row[xColumn],
        _groupRows: {},
      });
    const target = chartRows.get(xKey);
    const series = seriesMap.get(seriesKey);
    target[series.dataKey] = Number(target[series.dataKey] || 0) + Number(row.total || 0);
    target._groupRows[series.dataKey] = row;
  });
  return {
    multiSeries: true,
    stackedCategory: false,
    stackedPeriodCategory: isPeriodStacked,
    pivotGrouping: false,
    minWidth: isPeriodStacked
      ? Math.max(720, chartRows.size * 96 + 140)
      : Math.max(720, chartRows.size * Math.max(seriesMap.size, 1) * 60 + 140),
    description: isPeriodStacked
      ? `${xColumn} on the X-axis with ${seriesPlural} stacked by ${xColumn}. Click any segment to drill down.`
      : `${xColumn} on the X-axis with ${seriesColumn} as the legend. Click any bar to drill down.`,
    data: Array.from(chartRows.values()),
    series: Array.from(seriesMap.values()),
  };
}

