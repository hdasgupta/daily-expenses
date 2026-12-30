/**
 * @file backend/src/services/scheduledReport/scheduledReportPdfCharts.js
 * @description Value formatting, pivot aggregation, and bar chart drawing helpers for scheduled report PDFs.
 */

export const PIVOT_COLUMNS_PER_PAGE = 8;

export function money(value) {
  return `₹${Number(value || 0).toFixed(2)}`;
}

export function normalizeIsoDateText(value) {
  if (value == null || value === "") return "";
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return "";
    return value.toISOString().slice(0, 10);
  }
  const text = String(value).trim();
  const match = text.match(/^(\d{4}-\d{2}-\d{2})/);
  if (match) return match[1];
  const parsed = new Date(text);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }
  return text.slice(0, 10);
}

export function dateLabel(value) {
  const text = normalizeIsoDateText(value);
  const date = new Date(`${text}T00:00:00Z`);
  if (!text || Number.isNaN(date.getTime())) return String(value ?? "—");
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "UTC",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

export function prettyValue(value, column) {
  if (value == null || value === "") return "—";
  if (column === "year") return String(value);
  if (["date", "week", "month"].includes(column)) return dateLabel(value);
  return String(value);
}

export function rowLabel(row, groupBy) {
  return groupBy.map((column) => prettyValue(row[column], column)).join(" · ");
}

export function pivotSummary(rows, groupBy, periods = []) {
  if (!Array.isArray(groupBy) || groupBy.length <= 1) return null;
  const rowColumns = groupBy.slice(0, -1);
  const columnColumn = groupBy[groupBy.length - 1];
  const columnValues = [];
  const columnKeys = new Set();
  const rowMap = new Map();

  if (rowColumns.length === 1 && Array.isArray(periods) && periods.length) {
    const periodCol = rowColumns[0];
    for (const periodVal of periods) {
      const rowKey = JSON.stringify(periodVal ?? null);
      if (!rowMap.has(rowKey)) {
        rowMap.set(rowKey, {
          values: { [periodCol]: periodVal },
          cells: {},
          total: 0,
        });
      }
    }
  }

  for (const row of rows || []) {
    const columnValue = row[columnColumn];
    const columnKey = JSON.stringify(columnValue ?? null);
    if (!columnKeys.has(columnKey)) {
      columnKeys.add(columnKey);
      columnValues.push({ key: columnKey, value: columnValue });
    }
    const rowKey = rowColumns.map((column) => JSON.stringify(row[column] ?? null)).join("\u001f");
    if (!rowMap.has(rowKey)) {
      rowMap.set(rowKey, {
        values: Object.fromEntries(rowColumns.map((column) => [column, row[column]])),
        cells: {},
        total: 0,
      });
    }
    const target = rowMap.get(rowKey);
    const amount = Number(row.total || 0);
    target.cells[columnKey] = Number(target.cells[columnKey] || 0) + amount;
    target.total += amount;
  }

  const compare = (a, b, column) =>
    String(a?.[column] ?? "").localeCompare(String(b?.[column] ?? ""), undefined, {
      numeric: true,
      sensitivity: "base",
    });

  const pivotRows = [...rowMap.values()].sort((a, b) => {
    for (const column of rowColumns) {
      const result = compare(a.values, b.values, column);
      if (result) return result;
    }
    return 0;
  });
  columnValues.sort((a, b) =>
    compare({ [columnColumn]: a.value }, { [columnColumn]: b.value }, columnColumn),
  );

  return { rowColumns, columnColumn, columnValues, rows: pivotRows };
}

export function drawSimpleBarChart(doc, title, rows, groupBy) {
  const left = doc.page.margins.left;
  doc.x = left;
  doc.fontSize(13).text(title, left, doc.y);
  doc.moveDown(0.35);
  if (!rows.length) {
    doc.fontSize(10).text("No summary data for this period.", left, doc.y);
    doc.moveDown();
    return;
  }

  const usableWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const chartHeight = 170;
  if (doc.y + chartHeight + 40 > doc.page.height - doc.page.margins.bottom) {
    doc.addPage();
  }
  const baseline = doc.y + chartHeight;
  const startX = doc.page.margins.left + 15;
  const max = Math.max(...rows.map((row) => Number(row.total) || 0), 1);
  const barWidth = Math.max(24, Math.min(68, (usableWidth - 30) / rows.length - 10));

  rows.forEach((row, index) => {
    const height = (Number(row.total || 0) / max) * (chartHeight - 35);
    const x = startX + index * (barWidth + 10);
    const y = baseline - height;
    doc.save();
    doc.fillColor("#315f9f");
    doc.rect(x, y, barWidth, height).fill();
    doc.restore();
    doc
      .fillColor("black")
      .fontSize(6.5)
      .text(rowLabel(row, groupBy), x - 8, baseline + 5, {
        width: barWidth + 16,
        align: "center",
      });
    doc.fontSize(7).text(money(row.total), x - 8, y - 12, {
      width: barWidth + 16,
      align: "center",
    });
  });
  doc.x = left;
  doc.y = baseline + 30;
}

export function drawPivotBarChart(doc, title, rows, groupBy, periods = []) {
  const left = doc.page.margins.left;
  const groups = Array.isArray(groupBy) ? groupBy : [];
  const period = groups.find((column) => ["date", "week", "month", "year"].includes(column));
  const category = groups.includes("category") ? "category" : null;
  const survivor = groups.includes("survivor") ? "survivor" : null;
  const xColumn =
    period || groups.find((column) => column !== category && column !== survivor) || groups[0];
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
  doc.x = left;
  doc.fontSize(13).text(title, left, doc.y);
  doc.moveDown(0.35);
  if (!rows.length && !periods.length) {
    doc.fontSize(10).text("No summary data for this period.", left, doc.y);
    doc.moveDown();
    return;
  }

  const usableWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const chartHeight = 170;
  if (doc.y + chartHeight + 60 > doc.page.height - doc.page.margins.bottom) {
    doc.addPage();
  }
  const baseline = doc.y + chartHeight;
  const startX = doc.page.margins.left + 12;
  const xMap = new Map();
  if (Array.isArray(periods) && periods.length) {
    for (const p of periods) {
      const xKey = String(p ?? "—");
      if (!xMap.has(xKey)) {
        xMap.set(xKey, { key: xKey, label: prettyValue(p, xColumn) });
      }
    }
  }
  const categoryMap = new Map();
  const survivorMap = new Map();
  const seriesColumn = groups.find((column) => column !== xColumn) || groups[1];
  const values = new Map();

  rows.forEach((row) => {
    const xKey = String(row[xColumn] ?? "—");
    if (!xMap.has(xKey)) xMap.set(xKey, { key: xKey, label: prettyValue(row[xColumn], xColumn) });
    if (category && survivor) {
      const categoryKey = String(row[category] ?? "—");
      const survivorKey = String(row[survivor] ?? "—");
      if (!categoryMap.has(categoryKey))
        categoryMap.set(categoryKey, {
          key: categoryKey,
          label: prettyValue(row[category], category),
        });
      if (!survivorMap.has(survivorKey))
        survivorMap.set(survivorKey, {
          key: survivorKey,
          label: prettyValue(row[survivor], survivor),
        });
      const key = `${xKey}\u0002${categoryKey}\u0002${survivorKey}`;
      values.set(key, (values.get(key) || 0) + Number(row.total || 0));
    } else {
      const seriesKey = String(row[seriesColumn] ?? "—");
      if (!categoryMap.has(seriesKey))
        categoryMap.set(seriesKey, {
          key: seriesKey,
          label: prettyValue(row[seriesColumn], seriesColumn),
        });
      const key = `${xKey}\u0002${seriesKey}`;
      values.set(key, (values.get(key) || 0) + Number(row.total || 0));
    }
  });

  const xItems = [...xMap.values()];
  const outerItems = [...categoryMap.values()];
  const innerItems = [...survivorMap.values()];
  const isCategoryOnlyStack = Boolean((category && !survivor) || (survivor && !category));
  const max = Math.max(
    ...xItems.flatMap((xItem) =>
      category && survivor
        ? outerItems.map((outer) =>
            innerItems.reduce(
              (s, inner) =>
                s + (values.get(`${xItem.key}\u0002${outer.key}\u0002${inner.key}`) || 0),
              0,
            ),
          )
        : isCategoryOnlyStack
          ? [
              outerItems.reduce(
                (s, outer) => s + (values.get(`${xItem.key}\u0002${outer.key}`) || 0),
                0,
              ),
            ]
          : outerItems.map((outer) => values.get(`${xItem.key}\u0002${outer.key}`) || 0),
    ),
    1,
  );
  const slot = usableWidth / Math.max(xItems.length, 1);
  const stackWidth = isCategoryOnlyStack
    ? Math.max(14, Math.min(36, slot * 0.55))
    : Math.max(6, Math.min(24, (slot - 10) / Math.max(outerItems.length, 1) - 2));

  xItems.forEach((xItem, xIndex) => {
    if (isCategoryOnlyStack) {
      const bx = startX + xIndex * slot + Math.max((slot - stackWidth) / 2, 0);
      let y = baseline;
      let total = 0;
      outerItems.forEach((outer, outerIndex) => {
        const value = Number(values.get(`${xItem.key}\u0002${outer.key}`) || 0);
        if (!value) return;
        const height = (value / max) * (chartHeight - 40);
        y -= height;
        total += value;
        doc
          .save()
          .fillColor(palette[outerIndex % palette.length])
          .rect(bx, y, stackWidth, height)
          .fill()
          .restore();
      });
      if (total) {
        doc
          .fontSize(5.5)
          .fillColor("black")
          .text(money(total), bx - 8, y - 10, {
            width: stackWidth + 16,
            align: "center",
            ellipsis: true,
          });
      }
    } else {
      const groupWidth = Math.max(outerItems.length, 1) * (stackWidth + 2) - 2;
      const groupStart = startX + xIndex * slot + Math.max((slot - groupWidth) / 2, 0);
      outerItems.forEach((outer, outerIndex) => {
        const bx = groupStart + outerIndex * (stackWidth + 2);
        let y = baseline;
        let total = 0;
        if (category && survivor) {
          innerItems.forEach((inner) => {
            const value = Number(
              values.get(`${xItem.key}\u0002${outer.key}\u0002${inner.key}`) || 0,
            );
            if (!value) return;
            const height = (value / max) * (chartHeight - 40);
            y -= height;
            total += value;
            doc
              .save()
              .fillColor(palette[outerIndex % palette.length])
              .rect(bx, y, stackWidth, height)
              .fill()
              .restore();
          });
        } else {
          total = Number(values.get(`${xItem.key}\u0002${outer.key}`) || 0);
          const height = (total / max) * (chartHeight - 40);
          y -= height;
          doc
            .save()
            .fillColor(palette[outerIndex % palette.length])
            .rect(bx, y, stackWidth, height)
            .fill()
            .restore();
        }
        if (total) {
          doc
            .fontSize(5.5)
            .fillColor("black")
            .text(money(total), bx - 8, y - 10, {
              width: stackWidth + 16,
              align: "center",
              ellipsis: true,
            });
        }
      });
    }
    doc
      .fontSize(5.8)
      .fillColor("black")
      .text(xItem.label, startX + xIndex * slot, baseline + 5, {
        width: Math.max(slot - 2, 12),
        align: "center",
        ellipsis: true,
      });
  });

  let legendX = startX;
  let legendY = baseline + 28;
  outerItems.forEach((item, index) => {
    const labelWidth = Math.min(
      115,
      Math.max(48, doc.widthOfString(item.label, { fontSize: 7 }) + 16),
    );
    if (legendX + labelWidth > doc.page.width - doc.page.margins.right) {
      legendX = startX;
      legendY += 13;
    }
    if (legendY + 14 > doc.page.height - doc.page.margins.bottom) {
      doc.addPage();
      legendX = startX;
      legendY = doc.page.margins.top;
    }
    doc
      .save()
      .fillColor(palette[index % palette.length])
      .rect(legendX, legendY, 8, 8)
      .fill()
      .restore();
    doc
      .fillColor("black")
      .fontSize(7)
      .text(item.label, legendX + 11, legendY - 1, {
        width: labelWidth - 11,
        ellipsis: true,
      });
    legendX += labelWidth;
  });
  doc.x = left;
  doc.y = legendY + 19;
}

