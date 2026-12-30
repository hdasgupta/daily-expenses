/**
 * @file backend/src/services/scheduledReportPdfService.js
 * @description Backend business-logic service for Scheduled Report Pdf Service.
 * @exports buildScheduledReportPdfInProcess, buildScheduledReportPdf
 */

import PDFDocument from "pdfkit";
import { runPdfInWorker } from "./pdfWorkerPool.js";
import {
  PIVOT_COLUMNS_PER_PAGE,
  dateLabel,
  drawPivotBarChart,
  drawSimpleBarChart,
  money,
  pivotSummary,
  prettyValue,
} from "./scheduledReport/scheduledReportPdfCharts.js";

function drawTable(doc, columns, rows, widths = null) {
  const usableWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const usablePageHeight = doc.page.height - doc.page.margins.top - doc.page.margins.bottom;
  const columnWidths = widths || columns.map(() => usableWidth / Math.max(columns.length, 1));

  const measureRowHeight = (values) => {
    let maxTextHeight = 0;
    columns.forEach((column, columnIndex) => {
      const width = columnWidths[columnIndex];
      const value = values[column];
      const isProof = column === "proof" && value;
      const cellText = isProof ? "Download Proof" : String(value ?? "—");
      doc.font(isProof ? "Helvetica-Bold" : "Helvetica").fontSize(6);
      const h = doc.heightOfString(cellText, { width: Math.max(width - 6, 4) });
      if (h > maxTextHeight) maxTextHeight = h;
    });
    return Math.min(usablePageHeight, Math.max(29, Math.ceil(maxTextHeight + 12)));
  };

  const drawRow = (values, header = false, index = 0) => {
    const height = header ? 25 : measureRowHeight(values);
    if (
      doc.y + height > doc.page.height - doc.page.margins.bottom &&
      doc.y > doc.page.margins.top + 1
    ) {
      doc.addPage();
    }
    const y = doc.y;
    let x = doc.page.margins.left;
    columns.forEach((column, columnIndex) => {
      const width = columnWidths[columnIndex];
      doc.save();
      doc.fillColor(header ? "#315f9f" : index % 2 ? "#ffffff" : "#eef4fb");
      doc.rect(x, y, width, height).fill();
      doc.restore();
      doc.strokeColor("#b8c7da").rect(x, y, width, height).stroke();
      const value = values[column];
      const isProof = !header && column === "proof" && value;
      const cellText = isProof ? "Download Proof" : String(value ?? "—");
      const textOptions = header
        ? {
            width: Math.max(width - 6, 4),
            height: height - 7,
            ellipsis: true,
          }
        : {
            width: Math.max(width - 6, 4),
            lineBreak: true,
            link: isProof ? String(value) : undefined,
            underline: Boolean(isProof),
          };
      doc
        .fillColor(header ? "#ffffff" : isProof ? "#2563eb" : "#1f2937")
        .fontSize(header ? 7 : 6)
        .font(header ? "Helvetica-Bold" : "Helvetica")
        .text(cellText, x + 3, y + 5, textOptions);
      x += width;
    });
    doc.x = doc.page.margins.left;
    doc.y = y + height;
  };

  drawRow(
    Object.fromEntries(columns.map((column) => [column, column.replace(/_/g, " ").toUpperCase()])),
    true,
  );
  rows.forEach((row, index) => drawRow(row, false, index));
}

function drawPivotTableChunk(doc, pivot, chunkValues, includeTotal) {
  const valueColumns = chunkValues.map((_, index) => `pivot_${index}`);
  const columns = [...pivot.rowColumns, ...valueColumns, ...(includeTotal ? ["total"] : [])];
  const usableWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const rowColumnWidths = pivot.rowColumns.map((_, index) =>
    index === 0
      ? Math.min(130, Math.max(80, usableWidth * 0.14))
      : Math.min(110, Math.max(75, usableWidth * 0.12)),
  );
  const totalRowColumnsWidth = rowColumnWidths.reduce((sum, w) => sum + w, 0);
  const dataColumnCount = valueColumns.length + (includeTotal ? 1 : 0);
  const dataWidth = Math.max(
    36,
    (usableWidth - totalRowColumnsWidth) / Math.max(dataColumnCount, 1),
  );
  const widths = [...rowColumnWidths, ...Array.from({ length: dataColumnCount }, () => dataWidth)];

  const tableRows = pivot.rows.map((row) => {
    const result = Object.fromEntries(
      pivot.rowColumns.map((column) => [column, prettyValue(row.values[column], column)]),
    );
    chunkValues.forEach(({ key }, index) => {
      result[`pivot_${index}`] = money(row.cells[key] || 0);
    });
    if (includeTotal) {
      result.total = money(row.total);
    }
    return result;
  });

  const headerLabels = [
    ...pivot.rowColumns.map((column) => column.replace(/_/g, " ").toUpperCase()),
    ...chunkValues.map(({ value }) => prettyValue(value, pivot.columnColumn)),
    ...(includeTotal ? ["TOTAL"] : []),
  ];
  const drawRow = (values, header = false, index = 0) => {
    const height = header ? 25 : 29;
    if (doc.y + height > doc.page.height - doc.page.margins.bottom) doc.addPage();
    const y = doc.y;
    let x = doc.page.margins.left;
    columns.forEach((column, columnIndex) => {
      const width = widths[columnIndex];
      doc.save();
      doc.fillColor(header ? "#315f9f" : index % 2 ? "#ffffff" : "#eef4fb");
      doc.rect(x, y, width, height).fill();
      doc.restore();
      doc.strokeColor("#b8c7da").rect(x, y, width, height).stroke();
      const value = header ? headerLabels[columnIndex] : values[column];
      doc
        .fillColor(header ? "#ffffff" : "#1f2937")
        .fontSize(header ? 7 : 6)
        .font(header ? "Helvetica-Bold" : "Helvetica")
        .text(String(value ?? "—"), x + 3, y + 5, {
          width: Math.max(width - 6, 4),
          height: height - 7,
          ellipsis: true,
        });
      x += width;
    });
    doc.x = doc.page.margins.left;
    doc.y = y + height;
  };

  drawRow(null, true);
  tableRows.forEach((row, index) => drawRow(row, false, index));
}

function drawPivotTable(doc, pivot) {
  if (!pivot.columnValues.length) {
    drawPivotTableChunk(doc, pivot, [], true);
    return;
  }

  for (let start = 0; start < pivot.columnValues.length; start += PIVOT_COLUMNS_PER_PAGE) {
    const chunk = pivot.columnValues.slice(start, start + PIVOT_COLUMNS_PER_PAGE);
    const isLastChunk = start + PIVOT_COLUMNS_PER_PAGE >= pivot.columnValues.length;
    if (start > 0) {
      doc.addPage();
      doc.x = doc.page.margins.left;
      doc.fontSize(12).text("2. Pivot summary table (continued)", doc.page.margins.left, doc.y);
      doc.moveDown(0.4);
    }
    drawPivotTableChunk(doc, pivot, chunk, isLastChunk);
  }
}

function normaliseRawRows(rows) {
  const byExpense = new Map();
  for (const row of rows || []) {
    const key = row.expense_id ?? `${row.expense_date}|${row.category}|${row.item}|${row.comment}`;
    if (!byExpense.has(key)) {
      byExpense.set(key, {
        date: dateLabel(row.expense_date),
        category: row.category || "—",
        item: row.item || "—",
        totalCost: Number(row.total_cost || 0),
        comment: row.comment || "—",
        proof: row.proof_url || null,
        shares: [],
      });
    }
    const target = byExpense.get(key);
    if (row.survivor && row.survivor !== "—") {
      target.shares.push({ name: row.survivor, amount: Number(row.share_price || 0) });
    }
    if (!target.proof && row.proof_url) target.proof = row.proof_url;
  }

  return [...byExpense.values()].map((row) => ({
    date: row.date,
    category: row.category,
    item: row.item,
    share: row.shares.length
      ? row.shares
          .map(
            (share) =>
              `${share.name}: ${money(share.amount)}${row.totalCost ? ` (${((share.amount / row.totalCost) * 100).toFixed(2)}%)` : ""}`,
          )
          .join("\n")
      : "No survivor share recorded",
    total: money(row.totalCost),
    comment: row.comment,
    proof: row.proof,
  }));
}

export function buildScheduledReportPdfInProcess({ summary, raw, generatedAt }) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 36, layout: "landscape" });
    const chunks = [];
    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const left = doc.page.margins.left;
    const groupBy = summary.groupBy || [];
    const periods = Array.isArray(summary.periods) ? summary.periods : [];
    const filterParts = [];
    if (summary.filters?.categoryLabels?.length) {
      filterParts.push(`Categories: ${summary.filters.categoryLabels.join(", ")}`);
    } else if (summary.filters?.categories?.length) {
      filterParts.push(`Categories: ${summary.filters.categories.join(", ")}`);
    }
    if (summary.filters?.survivorLabels?.length) {
      filterParts.push(`Survivors: ${summary.filters.survivorLabels.join(", ")}`);
    } else if (summary.filters?.survivors?.length) {
      filterParts.push(`Survivors: ${summary.filters.survivors.join(", ")}`);
    }
    const filterLine =
      summary.filterSummaryText ||
      (filterParts.length ? filterParts.join(" · ") : "All categories and survivors");

    doc.fontSize(20).text(`Expense Report - ${summary.title}`, left, doc.y);
    doc.fontSize(9).fillColor("#555").text(`Generated: ${generatedAt}`, left, doc.y);
    doc.fontSize(9).text(`Report range: ${summary.rangeLabel}`, left, doc.y);
    doc.fontSize(9).text(`Filters applied: ${filterLine}`, left, doc.y);
    doc.fillColor("black").moveDown();

    if (groupBy.length > 1) {
      drawPivotBarChart(doc, "1. Pivot bar chart", summary.rows || [], groupBy, periods);
      doc.moveDown(0.5);
    } else {
      drawSimpleBarChart(doc, "1. Summary bar chart", summary.rows || [], groupBy);
      doc.moveDown(0.5);
    }

    if (doc.y + 70 > doc.page.height - doc.page.margins.bottom) {
      doc.addPage();
    }
    doc.x = left;
    doc
      .fontSize(14)
      .text(groupBy.length > 1 ? "2. Pivot summary table" : "2. Summary table", left, doc.y);
    doc.moveDown(0.4);
    const pivot = pivotSummary(summary.rows || [], groupBy, periods);
    if (pivot) {
      drawPivotTable(doc, pivot);
    } else {
      drawTable(
        doc,
        [...groupBy, "total"],
        (summary.rows || []).map((row) => ({
          ...Object.fromEntries(
            groupBy.map((column) => [column, prettyValue(row[column], column)]),
          ),
          total: money(row.total),
        })),
      );
    }

    doc.addPage();
    doc.x = left;
    doc.fontSize(14).text("3. Raw expense data for the report period", left, doc.y);
    doc
      .fontSize(9)
      .fillColor("#555")
      .text(
        "Each expense is kept as one row. Survivor shares are combined into the Share column and proof links are clickable.",
        left,
        doc.y,
      );
    doc.fillColor("black").moveDown(0.4);
    drawTable(
      doc,
      ["date", "category", "item", "share", "total", "comment", "proof"],
      normaliseRawRows(raw),
      [62, 92, 105, 185, 65, 195, 65],
    );
    doc.end();
  });
}

export function buildScheduledReportPdf({ summary, raw, generatedAt }) {
  return runPdfInWorker("scheduled", { summary, raw, generatedAt });
}
