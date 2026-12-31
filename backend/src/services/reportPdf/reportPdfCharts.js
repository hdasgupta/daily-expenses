/**
 * @file backend/src/services/reportPdf/reportPdfCharts.js
 * @description Intelligent grouped/stacked bar chart model and PDF chart rendering.
 */

import {
  CHART_ROWS_PER_PAGE,
  CHART_SERIES_PER_PAGE,
  displayValue,
  formatCell,
  money,
  sortRows,
} from "./reportPdfHelpers.js";
import { drawSectionTitle, ensureSpace, usableWidthFor } from "./reportPdfTables.js";

function drawChartAxes(doc, x, baseline, width, height) {
  doc
    .strokeColor("#9aa8b8")
    .moveTo(x, baseline - height)
    .lineTo(x, baseline)
    .lineTo(x + width, baseline)
    .stroke();
}

function drawBarValueLabel(doc, value, x, barTop, width, minY) {
  const label = money(value);
  const labelWidth = Math.max(width + 12, 34);
  const labelX = x - (labelWidth - width) / 2;
  const labelY = Math.max(barTop - 8, minY);

  doc.fillColor("#1f2937").font("Helvetica").fontSize(5.2).text(label, labelX, labelY, {
    width: labelWidth,
    height: 8,
    align: "center",
    ellipsis: true,
  });
}

function chartDimensionLabel(value, column) {
  return formatCell(value, column);
}

function drawBarSegmentLabel(doc, value, x, y, width, height) {
  if (!value || height < 9 || width < 10) return;
  const label = money(value);
  doc
    .fillColor("#ffffff")
    .font("Helvetica-Bold")
    .fontSize(Math.max(4.5, Math.min(6.5, Math.min(width / 5, height / 2.2))))
    .text(label, x + 1, y + Math.max(1, (height - 7) / 2), {
      width: Math.max(width - 2, 1),
      height: Math.max(height - 2, 7),
      align: "center",
      ellipsis: true,
    });
}

function buildIntelligentChartModel(rows, groupBy) {
  const groups = Array.isArray(groupBy) ? groupBy : [];
  const period = groups.find((column) => ["date", "week", "month", "year"].includes(column));
  const category = groups.includes("category") ? "category" : null;
  const survivor = groups.includes("survivor") ? "survivor" : null;
  const xColumn =
    period || groups.find((column) => column !== category && column !== survivor) || groups[0];

  if (groups.length <= 1) {
    const items = [];
    const seen = new Set();
    for (const row of rows || []) {
      const key = String(row[xColumn] ?? "—");
      if (!seen.has(key)) {
        seen.add(key);
        items.push({ key, label: chartDimensionLabel(row[xColumn], xColumn), total: 0 });
      }
      items[items.length - 1].total += Number(row.total || 0);
    }
    return { type: "simple", xColumn, items };
  }

  if (category && survivor) {
    const xItems = [];
    const xSeen = new Set();
    const categoryItems = [];
    const categorySeen = new Set();
    const survivorItems = [];
    const survivorSeen = new Set();
    const values = new Map();

    for (const row of rows || []) {
      const xKey = String(row[xColumn] ?? "—");
      const categoryKey = String(row[category] ?? "—");
      const survivorKey = String(row[survivor] ?? "—");
      if (!xSeen.has(xKey)) {
        xSeen.add(xKey);
        xItems.push({ key: xKey, label: chartDimensionLabel(row[xColumn], xColumn) });
      }
      if (!categorySeen.has(categoryKey)) {
        categorySeen.add(categoryKey);
        categoryItems.push({
          key: categoryKey,
          label: chartDimensionLabel(row[category], category),
        });
      }
      if (!survivorSeen.has(survivorKey)) {
        survivorSeen.add(survivorKey);
        survivorItems.push({
          key: survivorKey,
          label: chartDimensionLabel(row[survivor], survivor),
        });
      }
      const key = `${xKey}\u0002${categoryKey}\u0002${survivorKey}`;
      values.set(key, (values.get(key) || 0) + Number(row.total || 0));
    }

    return { type: "category-survivor", xColumn, xItems, categoryItems, survivorItems, values };
  }

  const seriesColumn = groups.find((column) => column !== xColumn) || groups[1];
  const xItems = [];
  const xSeen = new Set();
  const seriesItems = [];
  const seriesSeen = new Set();
  const values = new Map();
  for (const row of rows || []) {
    const xKey = String(row[xColumn] ?? "—");
    const seriesKey = String(row[seriesColumn] ?? "—");
    if (!xSeen.has(xKey)) {
      xSeen.add(xKey);
      xItems.push({ key: xKey, label: chartDimensionLabel(row[xColumn], xColumn) });
    }
    if (!seriesSeen.has(seriesKey)) {
      seriesSeen.add(seriesKey);
      seriesItems.push({
        key: seriesKey,
        label: chartDimensionLabel(row[seriesColumn], seriesColumn),
      });
    }
    const key = `${xKey}\u0002${seriesKey}`;
    values.set(key, (values.get(key) || 0) + Number(row.total || 0));
  }
  return { type: "grouped", xColumn, seriesColumn, xItems, seriesItems, values };
}

function shadeColor(hex, mixWithWhite) {
  const value = String(hex || "#000000").replace("#", "");
  const rgb =
    value.length === 3
      ? value.split("").map((c) => parseInt(c + c, 16))
      : [
          parseInt(value.slice(0, 2), 16),
          parseInt(value.slice(2, 4), 16),
          parseInt(value.slice(4, 6), 16),
        ];
  const amount = Math.max(0, Math.min(1, Number(mixWithWhite) || 0));
  const mixed = rgb.map((channel) => Math.round(channel + (255 - channel) * amount));
  return `#${mixed.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
}

function drawGroupedChartPage(doc, model, title) {
  const usableWidth = usableWidthFor(doc);
  const x = doc.page.margins.left;
  const chartHeight = 165;
  const palette = [
    "#315f9f",
    "#d97706",
    "#059669",
    "#7c3aed",
    "#dc2626",
    "#0891b2",
    "#be185d",
    "#65a30d",
  ];
  ensureSpace(doc, chartHeight + 125);
  drawSectionTitle(doc, title);
  const baseline = doc.y + chartHeight;
  drawChartAxes(doc, x, baseline, usableWidth, chartHeight - 20);

  if (model.type === "simple") {
    const max = Math.max(...model.items.map((item) => item.total), 1);
    const slot = usableWidth / Math.max(model.items.length, 1);
    const barWidth = Math.max(10, Math.min(36, slot - 12));
    model.items.forEach((item, index) => {
      const height = (item.total / max) * (chartHeight - 35);
      const bx = x + index * slot + (slot - barWidth) / 2;
      const by = baseline - height;
      doc
        .save()
        .fillColor(palette[0])
        .strokeColor("#ffffff")
        .lineWidth(1.25)
        .rect(bx, by, barWidth, height)
        .fillAndStroke()
        .restore();
      drawBarValueLabel(doc, item.total, bx, by, barWidth, baseline - chartHeight + 2);
      doc
        .fillColor("#1f2937")
        .font("Helvetica")
        .fontSize(5.2)
        .text(item.label, bx - 10, baseline + 4, {
          width: barWidth + 20,
          height: 24,
          align: "center",
          ellipsis: true,
        });
    });
    doc.y = baseline + 24;
    return;
  }

  if (model.type === "category-survivor") {
    const max = Math.max(
      ...model.xItems.map((xItem) =>
        model.categoryItems.reduce(
          (sum, category) =>
            sum +
            model.survivorItems.reduce(
              (inner, survivor) =>
                inner +
                (model.values.get(`${xItem.key}\u0002${category.key}\u0002${survivor.key}`) || 0),
              0,
            ),
          0,
        ),
      ),
      1,
    );
    const slot = usableWidth / Math.max(model.xItems.length, 1);
    const categoryGap = 3;
    const stackWidth = Math.max(
      8,
      Math.min(24, (slot - 12) / Math.max(model.categoryItems.length, 1) - categoryGap),
    );
    model.xItems.forEach((xItem, xIndex) => {
      const groupWidth = model.categoryItems.length * (stackWidth + categoryGap) - categoryGap;
      const start = x + xIndex * slot + Math.max((slot - groupWidth) / 2, 0);
      model.categoryItems.forEach((category, categoryIndex) => {
        let y = baseline;
        let total = 0;
        model.survivorItems.forEach((survivor) => {
          const value = Number(
            model.values.get(`${xItem.key}\u0002${category.key}\u0002${survivor.key}`) || 0,
          );
          if (!value) return;
          const height = (value / max) * (chartHeight - 35);
          y -= height;
          total += value;
          const segmentX = start + categoryIndex * (stackWidth + categoryGap);
          doc
            .save()
            .fillColor(
              shadeColor(
                palette[categoryIndex % palette.length],
                0.65 -
                  (model.survivorItems.indexOf(survivor) /
                    Math.max(model.survivorItems.length - 1, 1)) *
                    0.55,
              ),
            )
            .strokeColor("#ffffff")
            .lineWidth(1.25)
            .rect(segmentX, y, stackWidth, height)
            .fillAndStroke()
            .restore();
          drawBarSegmentLabel(doc, value, segmentX, y, stackWidth, height);
        });
        if (total)
          drawBarValueLabel(
            doc,
            total,
            start + categoryIndex * (stackWidth + categoryGap),
            y,
            stackWidth,
            baseline - chartHeight + 2,
          );
      });
      doc
        .fillColor("#1f2937")
        .font("Helvetica")
        .fontSize(5.2)
        .text(xItem.label, x + xIndex * slot, baseline + 4, {
          width: slot - 2,
          height: 24,
          align: "center",
          ellipsis: true,
        });
    });

    let legendX = x;
    let legendY = baseline + 32;
    model.categoryItems.forEach((category, categoryIndex) => {
      model.survivorItems.forEach((survivor, survivorIndex) => {
        const label = `${category.label} • ${survivor.label}`;
        const width = Math.min(150, Math.max(58, doc.widthOfString(label, { fontSize: 7 }) + 18));
        if (legendX + width > doc.page.width - doc.page.margins.right) {
          legendX = x;
          legendY += 13;
        }
        const shade = shadeColor(
          palette[categoryIndex % palette.length],
          0.65 - (survivorIndex / Math.max(model.survivorItems.length - 1, 1)) * 0.55,
        );
        doc.save().fillColor(shade).rect(legendX, legendY, 8, 8).fill().restore();
        doc
          .fillColor("black")
          .font("Helvetica")
          .fontSize(7)
          .text(label, legendX + 11, legendY - 1, { width: width - 11, ellipsis: true });
        legendX += width;
      });
    });
    doc.y = legendY + 18;
    return;
  }

  const max = Math.max(
    ...model.xItems.flatMap((xItem) =>
      model.seriesItems.map((series) => model.values.get(`${xItem.key}\u0002${series.key}`) || 0),
    ),
    1,
  );
  const slot = usableWidth / Math.max(model.xItems.length, 1);
  const barWidth = Math.max(7, Math.min(20, (slot - 8) / Math.max(model.seriesItems.length, 1)));
  model.xItems.forEach((xItem, xIndex) => {
    const groupWidth = model.seriesItems.length * (barWidth + 2) - 2;
    const start = x + xIndex * slot + Math.max((slot - groupWidth) / 2, 0);
    model.seriesItems.forEach((series, seriesIndex) => {
      const value = Number(model.values.get(`${xItem.key}\u0002${series.key}`) || 0);
      const height = (value / max) * (chartHeight - 35);
      const bx = start + seriesIndex * (barWidth + 2);
      const by = baseline - height;
      doc
        .save()
        .fillColor(palette[seriesIndex % palette.length])
        .strokeColor("#ffffff")
        .lineWidth(1.25)
        .rect(bx, by, barWidth, height)
        .fillAndStroke()
        .restore();
      if (value) drawBarValueLabel(doc, value, bx, by, barWidth, baseline - chartHeight + 2);
    });
    doc
      .fillColor("#1f2937")
      .font("Helvetica")
      .fontSize(5.2)
      .text(xItem.label, x + xIndex * slot, baseline + 4, {
        width: slot - 2,
        height: 24,
        align: "center",
        ellipsis: true,
      });
  });

  let legendX = x;
  let legendY = baseline + 32;
  model.seriesItems.forEach((series, index) => {
    const width = Math.min(
      120,
      Math.max(48, doc.widthOfString(series.label, { fontSize: 7 }) + 18),
    );
    if (legendX + width > doc.page.width - doc.page.margins.right) {
      legendX = x;
      legendY += 13;
    }
    doc
      .save()
      .fillColor(palette[index % palette.length])
      .rect(legendX, legendY, 8, 8)
      .fill()
      .restore();
    doc
      .fillColor("black")
      .font("Helvetica")
      .fontSize(7)
      .text(series.label, legendX + 11, legendY - 1, { width: width - 11, ellipsis: true });
    legendX += width;
  });
  doc.y = legendY + 18;
}

export function drawGroupedBarChart(doc, report, config) {
  const groupBy = Array.isArray(config.groupBy)
    ? config.groupBy
    : Array.isArray(report.groupBy)
      ? report.groupBy
      : [];
  const rows = Array.isArray(report.rows) ? report.rows : [];
  if (!groupBy.length || !rows.length) return;
  const model = buildIntelligentChartModel(sortRows(rows, config, true), groupBy);
  const chunkSize = 18;
  const xItems = Array.isArray(model.xItems) ? model.xItems : model.items || [];
  if (xItems.length <= chunkSize) {
    drawGroupedChartPage(doc, model, "Intelligent grouped bar chart");
    return;
  }
  for (let start = 0; start < xItems.length; start += chunkSize) {
    if (start) doc.addPage();
    drawGroupedChartPage(
      doc,
      {
        ...model,
        xItems: xItems.slice(start, start + chunkSize),
        items: xItems.slice(start, start + chunkSize),
      },
      "Intelligent grouped bar chart",
    );
  }
}

