import ExcelJS from "exceljs";

function sanitizeSheetName(name, fallback = "Sheet") {
  const cleaned = String(name || fallback)
    .replace(/[\\/?*[\]:]/g, " ")
    .trim();
  return (cleaned || fallback).slice(0, 31);
}

function isCurrencyColumn(label) {
  const s = String(label || "").toLowerCase();
  return /(cost|amount|price|total|spend|expense|value|avg|average|balance|rate)/.test(s);
}

function toSafeCellValue(val) {
  if (val === null || val === undefined) return "";
  if (typeof val === "number") return Number.isFinite(val) ? val : "";
  if (typeof val === "boolean") return val ? "Yes" : "No";
  if (typeof val === "object") return JSON.stringify(val);
  return String(val);
}

function computeColWidth(header, rows, getter) {
  let maxLen = String(header || "").length;
  const sample = rows.slice(0, 200);
  for (const row of sample) {
    const len = String(getter(row) ?? "").length;
    if (len > maxLen) maxLen = len;
  }
  return Math.min(48, Math.max(12, maxLen + 3));
}

export async function buildDashboardDetailXlsx({
  title = "Dashboard Details",
  description = "",
  columns = [],
  rows = [],
  chartLabels = [],
  chartSeries = [],
  chartImageBase64 = "",
  chartWidth = 960,
  chartHeight = 420,
}) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Daily Expenses Tracker";
  workbook.created = new Date();

  // ---- Sheet 1: Summary & Chart ----
  const summarySheet = workbook.addWorksheet(sanitizeSheetName("Summary & Chart"));
  summarySheet.views = [{ showGridLines: true }];

  const titleCell = summarySheet.getCell("A1");
  titleCell.value = String(title || "Dashboard Details");
  titleCell.font = { size: 16, bold: true, color: { argb: "FFFFFFFF" } };
  titleCell.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF1E3A8A" },
  };
  titleCell.alignment = { vertical: "middle", horizontal: "left" };
  summarySheet.mergeCells("A1:H1");
  summarySheet.getRow(1).height = 30;

  const metaLine = [
    description ? String(description) : null,
    `Exported: ${new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST`,
    `Rows: ${rows.length}`,
  ]
    .filter(Boolean)
    .join("  |  ");
  const metaCell = summarySheet.getCell("A2");
  metaCell.value = metaLine;
  metaCell.font = { size: 10, italic: true, color: { argb: "FF334155" } };
  summarySheet.mergeCells("A2:H2");
  summarySheet.getRow(2).height = 20;

  let nextRow = 4;

  // Embed Bar Chart PNG if provided by frontend
  const cleanB64 = String(chartImageBase64 || "").replace(/^data:image\/png;base64,/, "").trim();
  if (cleanB64) {
    try {
      const imgBuffer = Buffer.from(cleanB64, "base64");
      if (imgBuffer.length > 0) {
        const imageId = workbook.addImage({
          buffer: imgBuffer,
          extension: "png",
        });
        const targetW = Math.min(920, Math.max(480, Number(chartWidth) || 880));
        const targetH = Math.min(480, Math.max(240, Number(chartHeight) || 380));
        summarySheet.addImage(imageId, {
          tl: { col: 0, row: nextRow - 1 },
          ext: { width: targetW, height: targetH },
        });
        nextRow += Math.ceil(targetH / 20) + 2;
      }
    } catch (err) {
      console.error("Failed to embed dashboard chart PNG in Excel", err);
    }
  }

  // Chart summary table
  const safeLabels = Array.isArray(chartLabels) ? chartLabels : [];
  const safeSeries = Array.isArray(chartSeries) ? chartSeries : [];
  if (safeLabels.length > 0 && safeSeries.length > 0) {
    const headingRow = summarySheet.getRow(nextRow);
    headingRow.getCell(1).value = "Bar Chart Summary Data";
    headingRow.getCell(1).font = { size: 12, bold: true, color: { argb: "FF0F172A" } };
    nextRow += 1;

    const headerRow = summarySheet.getRow(nextRow);
    const chartHeaders = ["Label", ...safeSeries.map((s) => String(s?.name || "Value"))];
    chartHeaders.forEach((h, idx) => {
      const c = headerRow.getCell(idx + 1);
      c.value = h;
      c.font = { bold: true, color: { argb: "FFFFFFFF" } };
      c.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FF2563EB" },
      };
      c.alignment = { vertical: "middle", horizontal: idx === 0 ? "left" : "right" };
      c.border = {
        top: { style: "thin", color: { argb: "FFCBD5E1" } },
        bottom: { style: "thin", color: { argb: "FFCBD5E1" } },
        left: { style: "thin", color: { argb: "FFCBD5E1" } },
        right: { style: "thin", color: { argb: "FFCBD5E1" } },
      };
    });
    headerRow.height = 22;
    nextRow += 1;

    safeLabels.forEach((label, rowIdx) => {
      const r = summarySheet.getRow(nextRow + rowIdx);
      const labelCell = r.getCell(1);
      labelCell.value = String(label ?? "");
      labelCell.alignment = { horizontal: "left" };
      if (rowIdx % 2 === 1) {
        labelCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F5F9" } };
      }
      safeSeries.forEach((series, sIdx) => {
        const rawVal = Array.isArray(series?.values) ? series.values[rowIdx] : 0;
        const num = Number(rawVal ?? 0);
        const c = r.getCell(sIdx + 2);
        c.value = Number.isFinite(num) ? Number(num.toFixed(2)) : 0;
        c.numFmt = "₹#,##0.00";
        c.alignment = { horizontal: "right" };
        if (rowIdx % 2 === 1) {
          c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F5F9" } };
        }
      });
    });

    summarySheet.getColumn(1).width = computeColWidth("Label", safeLabels, (v) => v);
    safeSeries.forEach((series, sIdx) => {
      summarySheet.getColumn(sIdx + 2).width = Math.max(
        16,
        String(series?.name || "Value").length + 4,
      );
    });
  }

  // ---- Sheet 2: Raw Data ----
  const rawSheet = workbook.addWorksheet(sanitizeSheetName("Raw Data"));
  rawSheet.views = [{ state: "frozen", ySplit: 1 }];

  const safeCols = (Array.isArray(columns) ? columns : []).map((col) =>
    typeof col === "string"
      ? { key: col, label: col }
      : { key: String(col?.key || col?.field || col?.label || ""), label: String(col?.label || col?.key || "") },
  );
  const safeRows = Array.isArray(rows) ? rows : [];

  if (safeCols.length > 0) {
    const headerRow = rawSheet.getRow(1);
    safeCols.forEach((col, idx) => {
      const c = headerRow.getCell(idx + 1);
      c.value = col.label;
      c.font = { bold: true, color: { argb: "FFFFFFFF" } };
      c.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FF0F172A" },
      };
      c.alignment = { vertical: "middle", horizontal: "left" };
    });
    headerRow.height = 24;

    safeRows.forEach((row, rIdx) => {
      const xlRow = rawSheet.getRow(rIdx + 2);
      safeCols.forEach((col, cIdx) => {
        const rawVal = Array.isArray(row) ? row[cIdx] : row?.[col.key];
        const val = toSafeCellValue(rawVal);
        const cell = xlRow.getCell(cIdx + 1);
        cell.value = val;
        if (typeof val === "number" && isCurrencyColumn(col.label)) {
          cell.numFmt = "₹#,##0.00";
        }
        if (rIdx % 2 === 1) {
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF8FAFC" } };
        }
      });
    });

    safeCols.forEach((col, cIdx) => {
      rawSheet.getColumn(cIdx + 1).width = computeColWidth(col.label, safeRows, (row) =>
        Array.isArray(row) ? row[cIdx] : row?.[col.key],
      );
    });

    rawSheet.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: Math.max(1, safeRows.length + 1), column: safeCols.length },
    };
  } else {
    rawSheet.getCell("A1").value = "No rows available for export.";
  }

  return workbook.xlsx.writeBuffer();
}
