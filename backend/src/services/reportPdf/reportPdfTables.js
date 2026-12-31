/**
 * @file backend/src/services/reportPdf/reportPdfTables.js
 * @description Table drawing, filter summary, and grouped-raw rendering helpers for report PDFs.
 */

import {
  buildUiShareRows,
  compareSortValues,
  displayValue,
  formatCell,
  formatDate,
  getRawDumpColumns,
  mergeRowsForRawDump,
  money,
  rawDimensionValue,
  rawGroupKey,
  rawGroupValues,
  sortRows,
} from "./reportPdfHelpers.js";

export function drawCell(doc, value, column, x, y, width, height, textColor, fontSize) {
  const isProof = column === "proof_url" && value;
  const text = isProof ? "Open proof" : formatCell(value, column);

  doc
    .fillColor(isProof ? "#2563eb" : textColor)
    .fontSize(fontSize)
    .font(isProof ? "Helvetica-Bold" : "Helvetica")
    .text(text, x + 3, y + 5, {
      width: Math.max(width - 6, 4),
      lineBreak: true,
      link: isProof ? String(value) : undefined,
      underline: Boolean(isProof),
    });
}

export function ensureSpace(doc, height = 40) {
  if (
    doc.y + height > doc.page.height - doc.page.margins.bottom &&
    doc.y > doc.page.margins.top + 1
  ) {
    doc.addPage();
  }
}

export function usableWidthFor(doc) {
  return doc.page.width - doc.page.margins.left - doc.page.margins.right;
}

export function defaultColumnWidthsFor(columns, usableWidth) {
  const weights = columns.map((column) => {
    if (column === "comment") return 2.3;
    if (column === "share") return 1.65;
    if (column === "item" || column === "category" || column === "survivor") return 1.05;
    if (column === "quantity" || column === "unit") return 0.55;
    if (column === "proof_url" || column === "proof") return 0.7;
    if (["expense_date", "total_cost", "expense_amount", "price", "total"].includes(column))
      return 0.78;
    return 1.0;
  });
  const totalWeight = weights.reduce((sum, w) => sum + w, 0) || 1;
  return weights.map((w) => (w / totalWeight) * usableWidth);
}

export function drawSectionTitle(doc, title, subtitle = "") {
  ensureSpace(doc, subtitle ? 48 : 30);

  // Always anchor section labels to the page's left margin. Other PDF
  // drawing helpers (tables, legends, charts) may change the current X.
  const x = doc.page.margins.left;

  doc.fontSize(13).font("Helvetica-Bold").fillColor("#000000").text(title, x, doc.y);

  if (subtitle) {
    doc.moveDown(0.15).fontSize(8).font("Helvetica").fillColor("#555555").text(subtitle, x, doc.y);
  }

  doc.moveDown(0.45);
}

export function drawTable(doc, columns, rows, widths = null, options = {}) {
  if (!columns.length) return;

  const usableWidth = usableWidthFor(doc);
  const usablePageHeight = doc.page.height - doc.page.margins.top - doc.page.margins.bottom;
  const columnWidths = widths || defaultColumnWidthsFor(columns, usableWidth);
  const headerHeight = options.headerHeight || 25;
  const rowHeight = options.rowHeight || 28;
  const cellFontSize = options.fontSize || 6;

  const measureRowHeight = (values) => {
    let maxTextHeight = 0;
    columns.forEach((column, columnIndex) => {
      const width = columnWidths[columnIndex];
      const isProof = column === "proof_url" && values[column];
      const text = isProof ? "Open proof" : formatCell(values[column], column);
      doc.font(isProof ? "Helvetica-Bold" : "Helvetica").fontSize(cellFontSize);
      const h = doc.heightOfString(String(text ?? "—"), {
        width: Math.max(width - 6, 4),
      });
      if (h > maxTextHeight) maxTextHeight = h;
    });
    return Math.min(usablePageHeight, Math.max(rowHeight, Math.ceil(maxTextHeight + 12)));
  };

  const drawRow = (values, header = false, index = 0) => {
    const height = header ? headerHeight : measureRowHeight(values);
    ensureSpace(doc, height);

    const y = doc.y;
    let x = doc.page.margins.left;

    columns.forEach((column, columnIndex) => {
      const width = columnWidths[columnIndex];

      doc
        .save()
        .fillColor(header ? "#315f9f" : index % 2 ? "#ffffff" : "#eef4fb")
        .rect(x, y, width, height)
        .fill()
        .restore();

      doc.strokeColor("#b8c7da").rect(x, y, width, height).stroke();

      if (header) {
        doc
          .fillColor("#ffffff")
          .fontSize(7)
          .font("Helvetica-Bold")
          .text(String(column).replace(/_/g, " ").toUpperCase(), x + 3, y + 5, {
            width: Math.max(width - 6, 4),
            height: height - 7,
            ellipsis: true,
          });
      } else {
        drawCell(doc, values[column], column, x, y, width, height, "#1f2937", cellFontSize);
      }

      x += width;
    });

    doc.x = doc.page.margins.left;
    doc.y = y + height;
  };

  drawRow(null, true);
  rows.forEach((row, index) => drawRow(row, false, index));
}

export function summarizeFilter(config = {}) {
  const filters = config.filters || {};
  const parts = [];

  if (filters.date) parts.push(`Date = ${formatDate(filters.date)}`);
  if (filters.dateFrom || filters.dateTo) {
    parts.push(`Date range = ${filters.dateFrom || "—"} to ${filters.dateTo || "—"}`);
  }
  if (filters.month) parts.push(`Month = ${filters.month}`);
  if (filters.year) parts.push(`Year = ${filters.year}`);
  if (filters.hasProof === "true") parts.push("Has proof = Yes");
  if (filters.hasProof === "false") parts.push("Has proof = No");

  if (filters.categoryItems?.length) {
    const labels = Array.isArray(filters.categoryItemLabels)
      ? filters.categoryItemLabels
      : filters.categoryItems;
    parts.push(`Category/item filters = ${labels.join(", ")}`);
  }
  if (filters.categories?.length) parts.push(`Categories = ${filters.categories.join(", ")}`);
  if (filters.survivors?.length) parts.push(`Survivors = ${filters.survivors.join(", ")}`);

  return parts.length
    ? parts.join(" | ")
    : "No filters selected; all expense records are included.";
}

export function drawReportFilters(doc, config) {
  const groupBy = Array.isArray(config.groupBy) ? config.groupBy : [];
  const sortColumns = Array.isArray(config.sortColumns) ? config.sortColumns : [];

  if (groupBy.length) {
    doc
      .fontSize(9)
      .font("Helvetica")
      .text(`Group by: ${groupBy.join(", ")}`);
  }

  if (sortColumns.length) {
    doc
      .fontSize(9)
      .font("Helvetica")
      .text(`Sort: ${sortColumns.map((item) => `${item.column} ${item.direction}`).join(", ")}`);
  }

  doc
    .fontSize(9)
    .font("Helvetica")
    .text(`Summarise: ${config.summarise ? "Yes" : "No"}`);
  doc
    .fontSize(8)
    .fillColor("#555555")
    .text(`Filters: ${summarizeFilter(config)}`);
  doc.fillColor("#000000").moveDown(0.7);
}

export function groupDetailRows(rawRows, groupBy, config) {
  const sortedSource = sortRows(rawRows || [], config, false);
  const groups = new Map();

  for (const row of sortedSource) {
    if (!groupBy.length) continue;

    const key = rawGroupKey(row, groupBy);

    if (!groups.has(key)) {
      groups.set(key, {
        values: rawGroupValues(row, groupBy),
        rows: [],
      });
    }

    groups.get(key).rows.push(row);
  }

  const grouped = [...groups.values()].map((group) => ({
    ...group,
    rows: mergeRowsForRawDump(group.rows),
  }));

  const sortColumns = Array.isArray(config.sortColumns) ? config.sortColumns : [];

  return grouped.sort((left, right) => {
    const leftSample = left.rows[0] || {};
    const rightSample = right.rows[0] || {};

    for (const sort of sortColumns) {
      let leftValue;
      let rightValue;

      if (sort.column === "price") {
        leftValue = left.rows.reduce(
          (sum, row) => sum + Number(row.total_cost ?? row.report_amount ?? row.share_price ?? 0),
          0,
        );
        rightValue = right.rows.reduce(
          (sum, row) => sum + Number(row.total_cost ?? row.report_amount ?? row.share_price ?? 0),
          0,
        );
      } else if (groupBy.includes(sort.column)) {
        leftValue = left.values[sort.column];
        rightValue = right.values[sort.column];
      } else {
        leftValue = rawDimensionValue(leftSample, sort.column);
        rightValue = rawDimensionValue(rightSample, sort.column);
      }

      const comparison = compareSortValues(leftValue, rightValue);
      if (comparison !== 0) return comparison * (sort.direction === "desc" ? -1 : 1);
    }

    for (const column of groupBy) {
      const comparison = compareSortValues(left.values[column], right.values[column]);
      if (comparison !== 0) return comparison;
    }

    return 0;
  });
}

export function drawGroupIdentity(doc, groupBy, group) {
  const x = doc.page.margins.left;
  const width = usableWidthFor(doc);
  const lineHeight = 15;
  const height = Math.max(34, groupBy.length * lineHeight + 12);

  ensureSpace(doc, height + 8);

  const y = doc.y;

  doc.save().fillColor("#e8f1fb").roundedRect(x, y, width, height, 5).fill().restore();
  doc.strokeColor("#b8c7da").roundedRect(x, y, width, height, 5).stroke();

  doc
    .fillColor("#315f9f")
    .font("Helvetica-Bold")
    .fontSize(8)
    .text("GROUP", x + 8, y + 5);

  groupBy.forEach((column, index) => {
    doc
      .fillColor("#1f2937")
      .font("Helvetica-Bold")
      .fontSize(8)
      .text(`${column.replace(/_/g, " ")}:`, x + 58, y + 5 + index * lineHeight, {
        width: 90,
      });

    doc
      .font("Helvetica")
      .text(formatCell(group[column], column), x + 145, y + 5 + index * lineHeight, {
        width: width - 153,
        ellipsis: true,
      });
  });

  doc.y = y + height + 6;
}

export function drawGroupedRaw(doc, rawRows, groupBy, config, subtitle) {
  drawSectionTitle(doc, "Group-by detail tables", subtitle);

  const groups = groupDetailRows(rawRows, groupBy, config);

  if (!groups.length) {
    doc.fontSize(10).font("Helvetica").text("No records match the selected filters.");
    return;
  }

  groups.forEach((group, index) => {
    if (index > 0) doc.moveDown(0.8);

    drawGroupIdentity(doc, groupBy, group.values);

    drawTable(doc, getRawDumpColumns(group.rows), group.rows, null, {
      rowHeight: 30,
      fontSize: 5.8,
    });
  });
}

