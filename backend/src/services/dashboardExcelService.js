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
  return Math.min(44, Math.max(12, maxLen + 3));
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

const THIN_BORDER = {
  top: { style: "thin", color: { argb: "FFCBD5E1" } },
  bottom: { style: "thin", color: { argb: "FFCBD5E1" } },
  left: { style: "thin", color: { argb: "FFCBD5E1" } },
  right: { style: "thin", color: { argb: "FFCBD5E1" } },
};

export async function buildDashboardDetailXlsx({
  title = "Dashboard Details",
  description = "",
  reportKey = "",
  selection = {},
  activeFilterSummary = "",
  columns = [],
  rows = [],
  summaryGroupKeys = [],
  summaryHeaders = [],
  summaryRows = [],
  chartLabels = [],
  chartMultiLevelLabels = [],
  chartSeries = [],
  chartStacked = false,
}) {
  // Fetch true dashboard drilldown raw rows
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

  // ---- Sheet 1: Summary & Chart (with vertically merged cells matching Dashboard Details page) ----
  const summarySheetName = sanitizeSheetName("Summary & Chart");
  const summarySheet = workbook.addWorksheet(summarySheetName);
  summarySheet.views = [{ showGridLines: true }];

  const titleCell = summarySheet.getCell("A1");
  titleCell.value = String(title || "Dashboard Details");
  titleCell.font = { size: 15, bold: true, color: { argb: "FFFFFFFF" } };
  titleCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E3A8A" } };
  titleCell.alignment = { vertical: "middle", horizontal: "left" };
  summarySheet.mergeCells("A1:I1");
  summarySheet.getRow(1).height = 28;

  const metaLine = [
    description ? String(description) : null,
    activeFilterSummary ? `Filters: ${activeFilterSummary}` : null,
    `Exported: ${new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST`,
    `Raw Rows: ${rawRows.length}`,
  ]
    .filter(Boolean)
    .join("  |  ");
  const metaCell = summarySheet.getCell("A2");
  metaCell.value = metaLine;
  metaCell.font = { size: 9.5, italic: true, color: { argb: "FF334155" } };
  summarySheet.mergeCells("A2:I2");
  summarySheet.getRow(2).height = 18;

  // Main Summary Table starts below the native chart (row 24)
  const sumStartRow = 24;
  const groupKeys = Array.isArray(summaryGroupKeys) ? summaryGroupKeys : [];
  const sHeaders = Array.isArray(summaryHeaders) && summaryHeaders.length
    ? summaryHeaders
    : [...groupKeys.map((k) => String(k).replace(/_/g, " ")), "Total (₹)"];
  const sRows = Array.isArray(summaryRows) ? summaryRows : [];

  if (sRows.length > 0 && sHeaders.length > 0) {
    const labelRow = summarySheet.getRow(sumStartRow - 1);
    labelRow.getCell(1).value = "Main Summary Table";
    labelRow.getCell(1).font = { size: 12, bold: true, color: { argb: "FF0F172A" } };

    const hdrRow = summarySheet.getRow(sumStartRow);
    sHeaders.forEach((h, idx) => {
      const c = hdrRow.getCell(idx + 1);
      c.value = String(h);
      c.font = { bold: true, color: { argb: "FFFFFFFF" } };
      c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E3A8A" } };
      c.alignment = {
        vertical: "middle",
        horizontal: idx === sHeaders.length - 1 ? "right" : "left",
      };
      c.border = THIN_BORDER;
    });
    hdrRow.height = 22;

    sRows.forEach((rObj, rIdx) => {
      const xlRow = summarySheet.getRow(sumStartRow + 1 + rIdx);
      const cells = Array.isArray(rObj) ? rObj : [];
      cells.forEach((val, cIdx) => {
        const c = xlRow.getCell(cIdx + 1);
        const isAmountCol = cIdx === cells.length - 1;
        if (isAmountCol) {
          const num = Number(val ?? 0);
          c.value = Number.isFinite(num) ? Number(num.toFixed(2)) : 0;
          c.numFmt = "₹#,##0.00";
          c.alignment = { vertical: "middle", horizontal: "right" };
        } else {
          c.value = String(val ?? "—");
          c.alignment = { vertical: "middle", horizontal: "left" };
        }
        c.border = THIN_BORDER;
      });
    });

    // Vertically merge consecutive matching prefix cells for every group-by column (exact Dashboard Details rowSpan logic!)
    const mergeColsCount = Math.max(0, Math.min(groupKeys.length, sHeaders.length - 1));
    for (let colIdx = 0; colIdx < mergeColsCount; colIdx += 1) {
      let rowIdx = 0;
      while (rowIdx < sRows.length) {
        let span = 1;
        while (rowIdx + span < sRows.length) {
          let samePrefix = true;
          for (let p = 0; p <= colIdx; p += 1) {
            if (String(sRows[rowIdx + span]?.[p] ?? "") !== String(sRows[rowIdx]?.[p] ?? "")) {
              samePrefix = false;
              break;
            }
          }
          if (!samePrefix) break;
          span += 1;
        }
        if (span > 1) {
          const startExcelRow = sumStartRow + 1 + rowIdx;
          const endExcelRow = startExcelRow + span - 1;
          summarySheet.mergeCells(startExcelRow, colIdx + 1, endExcelRow, colIdx + 1);
          const topCell = summarySheet.getCell(startExcelRow, colIdx + 1);
          topCell.alignment = { vertical: "middle", horizontal: "left" };
          topCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF8FAFC" } };
        }
        rowIdx += span;
      }
    }

    sHeaders.forEach((h, cIdx) => {
      summarySheet.getColumn(cIdx + 1).width = computeColWidth(
        h,
        sRows,
        (r) => (Array.isArray(r) ? r[cIdx] : ""),
      );
    });
  }

  // ---- Sheet 2: Chart Data (clean unmerged table backing the native multi-level bar chart) ----
  const dataSheetName = sanitizeSheetName("Chart Data");
  const dataSheet = workbook.addWorksheet(dataSheetName);
  const safeLabels = Array.isArray(chartLabels) ? chartLabels : [];
  const safeMulti = Array.isArray(chartMultiLevelLabels) ? chartMultiLevelLabels : [];
  const safeSeries = Array.isArray(chartSeries) ? chartSeries : [];
  const useMultiLevel =
    safeMulti.length === safeLabels.length &&
    safeMulti.length > 0 &&
    Array.isArray(safeMulti[0]) &&
    safeMulti[0].length > 1;
  const catColsCount = useMultiLevel ? safeMulti[0].length : 1;

  if (safeLabels.length > 0 && safeSeries.length > 0) {
    const hdrRow = dataSheet.getRow(1);
    if (useMultiLevel) {
      for (let i = 0; i < catColsCount; i += 1) {
        hdrRow.getCell(i + 1).value = i === 0 ? "Level 1" : `Level ${i + 1}`;
        hdrRow.getCell(i + 1).font = { bold: true };
      }
    } else {
      hdrRow.getCell(1).value = "Label";
      hdrRow.getCell(1).font = { bold: true };
    }
    safeSeries.forEach((s, sIdx) => {
      const c = hdrRow.getCell(catColsCount + sIdx + 1);
      c.value = String(s?.name || `Series ${sIdx + 1}`);
      c.font = { bold: true };
    });

    safeLabels.forEach((lbl, rIdx) => {
      const r = dataSheet.getRow(2 + rIdx);
      if (useMultiLevel) {
        safeMulti[rIdx].forEach((part, i) => {
          r.getCell(i + 1).value = String(part ?? "");
        });
      } else {
        r.getCell(1).value = String(lbl ?? "");
      }
      safeSeries.forEach((s, sIdx) => {
        const val = Number(Array.isArray(s?.values) ? s.values[rIdx] : 0);
        const c = r.getCell(catColsCount + sIdx + 1);
        c.value = Number.isFinite(val) ? Number(val.toFixed(2)) : 0;
        c.numFmt = "₹#,##0.00";
      });
    });

    dataSheet.getColumn(1).width = 18;
    if (useMultiLevel) {
      for (let i = 2; i <= catColsCount; i += 1) dataSheet.getColumn(i).width = 18;
    }
    safeSeries.forEach((s, sIdx) => {
      dataSheet.getColumn(catColsCount + sIdx + 1).width = Math.max(
        14,
        String(s?.name || "").length + 4,
      );
    });
  }

  // ---- Sheet 3: Raw Data (Dashboard Drilldown with clickable Proof Links) ----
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
      c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F172A" } };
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
  if (safeLabels.length > 0 && safeSeries.length > 0) {
    return injectNativeBarChart(baseBuffer, {
      title: String(title || "Summary Bar Chart"),
      dataSheetName,
      catColsCount,
      headerRow: 1,
      dataStartRow: 2,
      dataEndRow: 1 + safeLabels.length,
      seriesList: safeSeries,
      stacked: Boolean(chartStacked),
      anchorFromRow: 3,
      anchorToRow: 21,
      anchorToCol: 9,
    });
  }
  return baseBuffer;
}
