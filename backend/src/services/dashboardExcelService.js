import ExcelJS from "exceljs";
import { runDashboardReport } from "./dashboardReportService.js";
import { isStorageConfigured, signedObjectUrl } from "./storageService.js";
import { injectNativeBarChart } from "./excelNativeChart.js";

const PROOF_LINK_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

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

async function resolveProofUrlMap(rows) {
  const urlCache = new Map();
  if (!isStorageConfigured()) return urlCache;
  const uniqueKeys = [
    ...new Set(
      (rows || [])
        .map((r) => String(r?.proof_key || r?.proofKey || "").trim())
        .filter(Boolean),
    ),
  ];
  const batchSize = 8;
  for (let i = 0; i < uniqueKeys.length; i += batchSize) {
    const slice = uniqueKeys.slice(i, i + batchSize);
    const pairs = await Promise.all(
      slice.map(async (key) => {
        try {
          const url = await signedObjectUrl(key, { expiresIn: PROOF_LINK_TTL_SECONDS });
          return [key, url || null];
        } catch {
          return [key, null];
        }
      }),
    );
    for (const [key, url] of pairs) {
      urlCache.set(key, url);
    }
  }
  return urlCache;
}

export async function buildDashboardDetailXlsx({
  title = "Dashboard Details",
  description = "",
  reportKey = "",
  selection = {},
  activeFilterSummary = "",
  columns = [],
  rows = [],
  chartLabels = [],
  chartSeries = [],
  chartStacked = false,
}) {
  // Fetch true dashboard drilldown raw rows when reportKey is supplied
  let rawColumns = Array.isArray(columns) ? columns : [];
  let rawRows = Array.isArray(rows) ? rows : [];
  let proofUrlMap = new Map();

  if (reportKey) {
    try {
      const drill = await runDashboardReport(reportKey, "drilldown", selection || {});
      if (Array.isArray(drill?.rows) && drill.rows.length > 0) {
        rawRows = drill.rows;
        rawColumns =
          Array.isArray(drill.columns) && drill.columns.length > 0
            ? drill.columns
            : Object.keys(drill.rows[0] || {});
      }
      const activeCats = Array.isArray(selection?.categories)
        ? new Set(selection.categories.map((v) => String(v || "").trim().toLowerCase()).filter(Boolean))
        : new Set();
      const activeSurvs = Array.isArray(selection?.survivors)
        ? new Set(selection.survivors.map((v) => String(v || "").trim().toLowerCase()).filter(Boolean))
        : new Set();
      if (activeCats.size > 0) {
        rawRows = rawRows.filter((r) => {
          const catVal = String(r?.category || r?.category_name || "").trim().toLowerCase();
          return !catVal || activeCats.has(catVal);
        });
      }
      if (activeSurvs.size > 0) {
        rawRows = rawRows.filter((r) => {
          const sVal = String(r?.survivor || r?.survivor_name || "").trim().toLowerCase();
          return !sVal || activeSurvs.has(sVal);
        });
      }
      proofUrlMap = await resolveProofUrlMap(rawRows);
    } catch (err) {
      console.error("Failed to fetch dashboard drilldown rows for Excel export", err);
    }
  }

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Daily Expenses Tracker";
  workbook.created = new Date();

  const summarySheetName = sanitizeSheetName("Summary & Chart");
  const summarySheet = workbook.addWorksheet(summarySheetName);
  summarySheet.views = [{ showGridLines: true }];

  // Style title & metadata rows WITHOUT merged cells so Excel table structure stays clean
  const titleRow = summarySheet.getRow(1);
  titleRow.height = 30;
  for (let col = 1; col <= 10; col += 1) {
    const c = titleRow.getCell(col);
    c.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF1E3A8A" },
    };
    c.font = { size: 16, bold: true, color: { argb: "FFFFFFFF" } };
    c.alignment = { vertical: "middle", horizontal: "left" };
  }
  titleRow.getCell(1).value = String(title || "Dashboard Details");

  const metaLine = [
    description ? String(description) : null,
    activeFilterSummary ? `Filters: ${activeFilterSummary}` : null,
    `Exported: ${new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST`,
    `Raw Drilldown Rows: ${rawRows.length}`,
  ]
    .filter(Boolean)
    .join("  |  ");
  const metaRow = summarySheet.getRow(2);
  metaRow.height = 20;
  metaRow.getCell(1).value = metaLine;
  metaRow.getCell(1).font = { size: 10, italic: true, color: { argb: "FF334155" } };

  // Leave rows 4..22 reserved for the native Excel bar chart
  const chartHeaderRow = 24;
  const chartDataStartRow = 25;
  const safeLabels = Array.isArray(chartLabels) ? chartLabels : [];
  const safeSeries = Array.isArray(chartSeries) ? chartSeries : [];
  let chartDataEndRow = chartDataStartRow - 1;

  if (safeLabels.length > 0 && safeSeries.length > 0) {
    const headingRow = summarySheet.getRow(chartHeaderRow - 1);
    headingRow.getCell(1).value = "Summary Table (Linked to Native Excel Bar Chart)";
    headingRow.getCell(1).font = { size: 12, bold: true, color: { argb: "FF0F172A" } };

    const headerRow = summarySheet.getRow(chartHeaderRow);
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

    safeLabels.forEach((label, rowIdx) => {
      const r = summarySheet.getRow(chartDataStartRow + rowIdx);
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

    chartDataEndRow = chartDataStartRow + safeLabels.length - 1;
    summarySheet.getColumn(1).width = computeColWidth("Label", safeLabels, (v) => v);
    safeSeries.forEach((series, sIdx) => {
      summarySheet.getColumn(sIdx + 2).width = Math.max(
        16,
        String(series?.name || "Value").length + 4,
      );
    });
  }

  // ---- Sheet 2: Raw Data (Dashboard Drilldown with clickable Proof Links) ----
  const rawSheet = workbook.addWorksheet(sanitizeSheetName("Raw Data"));
  rawSheet.views = [{ state: "frozen", ySplit: 1 }];

  const baseCols = rawColumns
    .map((col) =>
      typeof col === "string"
        ? { key: col, label: col.replace(/_/g, " ").replace(/\b\w/g, (m) => m.toUpperCase()) }
        : {
            key: String(col?.key || col?.field || col?.label || ""),
            label: String(col?.label || col?.key || ""),
          },
    )
    .filter((col) => col.key && col.key !== "proof_key" && col.key !== "has_proof");

  const hasAnyProofKey = rawRows.some((r) => Boolean(String(r?.proof_key || r?.proofKey || "").trim()));
  const safeCols = hasAnyProofKey
    ? [...baseCols, { key: "__proof_link__", label: "Proof Link" }]
    : baseCols;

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

    rawRows.forEach((row, rIdx) => {
      const xlRow = rawSheet.getRow(rIdx + 2);
      safeCols.forEach((col, cIdx) => {
        const cell = xlRow.getCell(cIdx + 1);
        if (col.key === "__proof_link__") {
          const proofKey = String(row?.proof_key || row?.proofKey || "").trim();
          const url = proofKey ? proofUrlMap.get(proofKey) : null;
          if (url) {
            cell.value = { text: "Open Proof", hyperlink: url };
            cell.font = { color: { argb: "FF2563EB" }, underline: true };
          } else if (proofKey) {
            cell.value = proofKey;
          } else {
            cell.value = "—";
          }
        } else {
          const rawVal = Array.isArray(row) ? row[cIdx] : row?.[col.key];
          const val = toSafeCellValue(rawVal);
          cell.value = val;
          if (typeof val === "number" && isCurrencyColumn(col.label)) {
            cell.numFmt = "₹#,##0.00";
          }
        }
        if (rIdx % 2 === 1) {
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF8FAFC" } };
        }
      });
    });

    safeCols.forEach((col, cIdx) => {
      rawSheet.getColumn(cIdx + 1).width =
        col.key === "__proof_link__"
          ? 16
          : computeColWidth(col.label, rawRows, (row) =>
              Array.isArray(row) ? row[cIdx] : row?.[col.key],
            );
    });

    rawSheet.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: Math.max(1, rawRows.length + 1), column: safeCols.length },
    };
  } else {
    rawSheet.getCell("A1").value = "No drilldown rows available for export.";
  }

  const baseBuffer = await workbook.xlsx.writeBuffer();
  if (safeLabels.length > 0 && safeSeries.length > 0 && chartDataEndRow >= chartDataStartRow) {
    return injectNativeBarChart(baseBuffer, {
      title: String(title || "Summary Bar Chart"),
      sheetName: summarySheetName,
      headerRow: chartHeaderRow,
      dataStartRow: chartDataStartRow,
      dataEndRow: chartDataEndRow,
      seriesList: safeSeries,
      stacked: Boolean(chartStacked),
      anchorFromRow: 3,
      anchorToRow: 21,
      anchorToCol: Math.min(20, Math.max(10, Math.ceil(safeLabels.length * 0.85) + 4, safeSeries.length + 4)),
    });
  }
  return baseBuffer;
}
