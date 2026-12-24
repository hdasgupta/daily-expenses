/**
 * @file backend/src/services/dashboardExcelService.js
 * @description Backend business-logic service for Dashboard Excel Service.
 * @exports buildDashboardDetailXlsx
 */

import { runDashboardReport } from "./dashboardReportService.js";
import { isStorageConfigured, signedObjectUrl } from "./storageService.js";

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

function formatInrDisplaySample(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return String(val ?? "");
  try {
    return `₹${new Intl.NumberFormat("en-IN", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(num)}`;
  } catch {
    return `₹${num.toFixed(2)}`;
  }
}

function computeColWidth(
  header,
  rows,
  getter,
  { isCurrency = false, minWidth = 12, maxWidth = 40 } = {},
) {
  let maxLen = String(header || "").length;
  const sample = rows.slice(0, 300);
  for (const row of sample) {
    const raw = getter(row);
    const text =
      isCurrency &&
      raw !== null &&
      raw !== undefined &&
      raw !== "" &&
      raw !== "—" &&
      Number.isFinite(Number(raw))
        ? formatInrDisplaySample(raw)
        : String(raw ?? "");
    if (text.length > maxLen) maxLen = text.length;
  }
  return Math.min(maxWidth, Math.max(minWidth, maxLen + 3));
}

function stableValueKey(value) {
  return value == null || value === "" ? "__null__" : String(value);
}

function compareGroupValues(a, b, column) {
  const left = a?.[column];
  const right = b?.[column];
  if (left == null && right == null) return 0;
  if (left == null) return 1;
  if (right == null) return -1;
  return String(left).localeCompare(String(right), undefined, { numeric: true });
}

function isDateGroup(column) {
  return ["date", "week", "month", "year"].includes(column);
}

function prettyGroupValue(value, column) {
  if (value == null || value === "") return "—";
  if (column === "year") return String(value);
  if (["date", "week", "month"].includes(column)) {
    const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
    if (Number.isNaN(date.getTime())) return String(value);
    return new Intl.DateTimeFormat("en-IN", {
      ...(column === "date" ? { weekday: "short" } : {}),
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(date);
  }
  return String(value);
}

function buildPivotSummaryFallback(rows, groupBy) {
  const groups = Array.isArray(groupBy) ? groupBy : [];
  if (groups.length <= 1) return null;

  const rowColumns = groups.slice(0, -1);
  const columnColumn = groups[groups.length - 1];
  const columnValues = [];
  const columnKeys = new Map();
  const rowMap = new Map();

  (rows || []).forEach((row) => {
    const columnValue = row?.[columnColumn];
    const columnKey = stableValueKey(columnValue);
    if (!columnKeys.has(columnKey)) {
      columnKeys.set(columnKey, columnValues.length);
      columnValues.push({ key: columnKey, value: columnValue });
    }
    const rowKey = rowColumns.map((column) => stableValueKey(row?.[column])).join("\u001f");
    if (!rowMap.has(rowKey)) {
      rowMap.set(rowKey, {
        values: rowColumns.reduce((acc, col) => ({ ...acc, [col]: row?.[col] }), {}),
        cells: {},
        total: 0,
      });
    }
    const target = rowMap.get(rowKey);
    const amount = Number(row?.total || 0);
    const existing = target.cells[columnKey];
    target.cells[columnKey] = existing ? { total: existing.total + amount } : { total: amount };
    target.total += amount;
  });

  const pivotRows = Array.from(rowMap.values()).sort((a, b) => {
    for (let i = 0; i < rowColumns.length; i += 1) {
      const col = rowColumns[i];
      const result = compareGroupValues(a.values, b.values, col);
      if (result) return isDateGroup(col) ? -result : result;
    }
    return 0;
  });

  columnValues.sort((a, b) =>
    compareGroupValues({ [columnColumn]: a.value }, { [columnColumn]: b.value }, columnColumn),
  );

  return {
    rowColumns,
    columnColumn,
    columnValues,
    rows: pivotRows,
  };
}

function colIndexToLetter(index1Based) {
  let n = index1Based;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

async function resolveProofUrlMap(rows) {
  const urlCache = new Map();
  if (!isStorageConfigured()) return urlCache;
  const uniqueKeys = [
    ...new Set(
      (rows || []).map((r) => String(r?.proof_key || r?.proofKey || "").trim()).filter(Boolean),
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
  summaryMode = "",
  summaryGroupKeys = [],
  summaryRowColumnCount = null,
  summaryHeaders = [],
  summaryRows = [],
  chartLabels = [],
  chartMultiLevelLabels = [],
  chartLevelHeaders = [],
  chartSeries = [],
  chartStacked = false,
  survivorCharts = [],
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
        ? new Set(
            selection.categories
              .map((v) =>
                String(v || "")
                  .trim()
                  .toLowerCase(),
              )
              .filter(Boolean),
          )
        : new Set();
      const activeSurvs = Array.isArray(selection?.survivors)
        ? new Set(
            selection.survivors
              .map((v) =>
                String(v || "")
                  .trim()
                  .toLowerCase(),
              )
              .filter(Boolean),
          )
        : new Set();
      if (activeCats.size > 0) {
        rawRows = rawRows.filter((r) => {
          const catVal = String(r?.category || r?.category_name || "")
            .trim()
            .toLowerCase();
          return !catVal || activeCats.has(catVal);
        });
      }
      if (activeSurvs.size > 0) {
        rawRows = rawRows.filter((r) => {
          const sVal = String(r?.survivor || r?.survivor_name || "")
            .trim()
            .toLowerCase();
          return !sVal || activeSurvs.has(sVal);
        });
      }
      proofUrlMap = await resolveProofUrlMap(rawRows);
    } catch (err) {
      console.error("Failed to fetch dashboard drilldown rows for Excel export", err);
    }
  }

  // Resolve summary table structure: mirror DashboardDetail.jsx exactly
  // When groupBy.length > 1, use PivotSummaryTable (rowColumns merged vertically, last group as horizontal columns)
  const groupKeys = Array.isArray(summaryGroupKeys) ? summaryGroupKeys : [];
  let isPivot = summaryMode === "pivot";
  let sHeaders = Array.isArray(summaryHeaders) ? summaryHeaders : [];
  let sRows = Array.isArray(summaryRows) ? summaryRows : [];
  let rowColCount =
    Number.isFinite(summaryRowColumnCount) && summaryRowColumnCount >= 0
      ? Number(summaryRowColumnCount)
      : 0;

  if (!summaryMode && groupKeys.length > 1 && Array.isArray(rows) && rows.length > 0) {
    const pivot = buildPivotSummaryFallback(rows, groupKeys);
    if (pivot) {
      isPivot = true;
      rowColCount = pivot.rowColumns.length;
      sHeaders = [
        ...pivot.rowColumns,
        ...pivot.columnValues.map(({ value }) => prettyGroupValue(value, pivot.columnColumn)),
        "Total",
      ];
      sRows = pivot.rows.map((pivotRow) => [
        ...pivot.rowColumns.map((col) => prettyGroupValue(pivotRow.values[col], col)),
        ...pivot.columnValues.map(({ key }) => {
          const entry = pivotRow.cells[key];
          if (!entry) return null;
          const num = Number(entry.total || 0);
          return Number.isFinite(num) ? Number(num.toFixed(2)) : 0;
        }),
        Number(Number(pivotRow.total || 0).toFixed(2)),
      ]);
    }
  } else {
    if (!sHeaders.length) {
      sHeaders = [...groupKeys, isPivot ? "Total" : "Sum of expenses"];
    }
    if (!Number.isFinite(summaryRowColumnCount) || summaryRowColumnCount < 0) {
      rowColCount = isPivot
        ? Math.max(0, Math.min(Math.max(1, groupKeys.length - 1), sHeaders.length - 2))
        : Math.max(0, Math.min(groupKeys.length, sHeaders.length - 1));
    }
  }

  // Single merged native chart matching Dashboard Details page
  const chartBlockEndRow = 21;

  const mergeColsCount = Math.max(0, Math.min(rowColCount, sHeaders.length - 1));
  const bannerEndCol = Math.max(10, sHeaders.length);
  const bannerEndLetter = colIndexToLetter(bannerEndCol);

  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Daily Expenses Tracker";
  workbook.created = new Date();

  // ---- Sheet 1: Summary & Chart (exact Dashboard Details summary/pivot table + merged cells) ----
  const summarySheetName = sanitizeSheetName("Summary & Chart");
  const summarySheet = workbook.addWorksheet(summarySheetName);
  summarySheet.views = [{ showGridLines: true }];

  const titleCell = summarySheet.getCell("A1");
  titleCell.value = String(title || "Dashboard Details");
  titleCell.font = { size: 15, bold: true, color: { argb: "FFFFFFFF" } };
  titleCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E3A8A" } };
  titleCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  summarySheet.mergeCells(`A1:${bannerEndLetter}1`);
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
  metaCell.alignment = { vertical: "middle", horizontal: "left", wrapText: true };
  summarySheet.mergeCells(`A2:${bannerEndLetter}2`);
  summarySheet.getRow(2).height = 18;

  // Main Summary Table starts cleanly below all native charts
  const sumStartRow = chartBlockEndRow + 3;

  if (sRows.length > 0 && sHeaders.length > 0) {
    const labelRow = summarySheet.getRow(sumStartRow - 1);
    labelRow.getCell(1).value = "Summarise report";
    labelRow.getCell(1).font = { size: 12, bold: true, color: { argb: "FF0F172A" } };
    if (groupKeys.length > 0) {
      const subCell = labelRow.getCell(Math.min(2, sHeaders.length));
      subCell.value = `Grouped by ${groupKeys.join(", ")} · sum of expenses`;
      subCell.font = { size: 9.5, italic: true, color: { argb: "FF64748B" } };
    }

    const hdrRow = summarySheet.getRow(sumStartRow);
    let hasLongHeader = false;
    sHeaders.forEach((h, idx) => {
      const text = String(h ?? "");
      if (text.length > 16) hasLongHeader = true;
      const c = hdrRow.getCell(idx + 1);
      c.value = text;
      c.font = { bold: true, color: { argb: "FFFFFFFF" } };
      c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E3A8A" } };
      const isRowCol = idx < mergeColsCount;
      const horizontal = isRowCol ? "left" : isPivot ? "center" : "right";
      c.alignment = { vertical: "middle", horizontal, wrapText: true };
      c.border = THIN_BORDER;
    });
    hdrRow.height = hasLongHeader ? 30 : 24;

    sRows.forEach((rObj, rIdx) => {
      const xlRow = summarySheet.getRow(sumStartRow + 1 + rIdx);
      const cells = Array.isArray(rObj) ? rObj : [];
      for (let cIdx = 0; cIdx < sHeaders.length; cIdx += 1) {
        const val = cells[cIdx];
        const c = xlRow.getCell(cIdx + 1);
        const isRowCol = cIdx < mergeColsCount;
        const isTotalCol = cIdx === sHeaders.length - 1;

        if (isRowCol) {
          const textVal = val === null || val === undefined || val === "" ? "—" : String(val);
          c.value = textVal;
          c.font = { color: { argb: "FF0F172A" } };
          c.alignment = { vertical: "middle", horizontal: "left", wrapText: true };
        } else if (isTotalCol) {
          const num = Number(val ?? 0);
          c.value = Number.isFinite(num) ? Number(num.toFixed(2)) : 0;
          c.numFmt = "₹#,##0.00";
          c.font = isPivot
            ? { bold: true, color: { argb: "FF0F172A" } }
            : { color: { argb: "FF1D4ED8" } };
          if (isPivot) {
            c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF8FAFC" } };
          }
          c.alignment = { vertical: "middle", horizontal: "right" };
        } else {
          // Pivot value column cell: render "—" when missing (matching PivotSummaryTable)
          if (val === null || val === undefined || val === "" || val === "—") {
            c.value = "—";
            c.font = { color: { argb: "FF64748B" } };
            c.alignment = { vertical: "middle", horizontal: "right" };
          } else {
            const num = Number(val);
            if (Number.isFinite(num)) {
              c.value = Number(num.toFixed(2));
              c.numFmt = "₹#,##0.00";
              c.font = { color: { argb: "FF1D4ED8" } };
            } else {
              c.value = String(val);
              c.font = { color: { argb: "FF0F172A" } };
            }
            c.alignment = { vertical: "middle", horizontal: "right" };
          }
        }
        c.border = THIN_BORDER;
      }
      xlRow.height = 20;
    });

    // Vertically merge consecutive matching prefix cells for rowColumns ONLY
    // Mirrors DashboardDetail.jsx buildMergedCells() + .dashboard-summary-merged-cell styling
    for (let colIdx = 0; colIdx < mergeColsCount; colIdx += 1) {
      let rowIdx = 0;
      while (rowIdx < sRows.length) {
        let span = 1;
        while (rowIdx + span < sRows.length) {
          let samePrefix = true;
          for (let p = 0; p <= colIdx; p += 1) {
            const a = String(sRows[rowIdx + span]?.[p] ?? "—");
            const b = String(sRows[rowIdx]?.[p] ?? "—");
            if (a !== b) {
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
          topCell.font = { bold: true, color: { argb: "FF0F172A" } };
          topCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F5F9" } };
          topCell.alignment = { vertical: "middle", horizontal: "left", wrapText: true };
          for (let r = startExcelRow; r <= endExcelRow; r += 1) {
            summarySheet.getCell(r, colIdx + 1).border = THIN_BORDER;
          }
        }
        rowIdx += span;
      }
    }

    sHeaders.forEach((h, cIdx) => {
      const isRowCol = cIdx < mergeColsCount;
      summarySheet.getColumn(cIdx + 1).width = computeColWidth(
        h,
        sRows,
        (r) => (Array.isArray(r) ? r[cIdx] : ""),
        {
          isCurrency: !isRowCol,
          minWidth: isRowCol ? 16 : 13,
          maxWidth: isRowCol ? 32 : 24,
        },
      );
    });
  }

  // ---- Sheet 2: Chart Data (clean unmerged table backing the single merged native bar chart) ----
  const dataSheetName = sanitizeSheetName("Chart Data");
  const dataSheet = workbook.addWorksheet(dataSheetName);
  let safeLabels = Array.isArray(chartLabels) ? chartLabels : [];
  let safeMulti = Array.isArray(chartMultiLevelLabels) ? chartMultiLevelLabels : [];
  let safeSeries = Array.isArray(chartSeries) ? chartSeries : [];
  let safeLevelHeaders = Array.isArray(chartLevelHeaders) ? chartLevelHeaders : [];
  let safeStacked = Boolean(chartStacked);

  // Backend fallback: if Survivor vs Category rows are provided without multi-level payload, build it here
  const hasSurvAndCat =
    groupKeys.includes("survivor") &&
    groupKeys.includes("category") &&
    Array.isArray(rows) &&
    rows.length > 0;
  const needsFallbackMultiLevel =
    hasSurvAndCat &&
    !(
      safeMulti.length === safeLabels.length &&
      safeMulti.length > 0 &&
      Array.isArray(safeMulti[0]) &&
      safeMulti[0].length > 1
    );

  if (needsFallbackMultiLevel) {
    const periodCol = groupKeys.find((col) => isDateGroup(col)) || groupKeys[0];
    if (periodCol && periodCol !== "survivor" && periodCol !== "category") {
      const palette = [
        "2563EB",
        "16A34A",
        "F59E0B",
        "DC2626",
        "7C3AED",
        "0891B2",
        "EA580C",
        "DB2777",
        "65A30D",
        "4F46E5",
      ];
      const pers = Array.from(
        new Map(rows.map((r) => [stableValueKey(r[periodCol]), r[periodCol]])).entries(),
      )
        .map(([key, value]) => ({ key, value, label: prettyGroupValue(value, periodCol) }))
        .sort((a, b) =>
          compareGroupValues({ [periodCol]: a.value }, { [periodCol]: b.value }, periodCol),
        );
      const cats = Array.from(
        new Map(rows.map((r) => [stableValueKey(r.category), r.category])).entries(),
      )
        .map(([key, value]) => ({ key, value, label: prettyGroupValue(value, "category") }))
        .sort((a, b) =>
          compareGroupValues({ category: a.value }, { category: b.value }, "category"),
        );
      const survs = Array.from(
        new Map(rows.map((r) => [stableValueKey(r.survivor), r.survivor])).entries(),
      )
        .map(([key, value]) => ({ key, value, label: prettyGroupValue(value, "survivor") }))
        .sort((a, b) =>
          compareGroupValues({ survivor: a.value }, { survivor: b.value }, "survivor"),
        );

      const totals = new Map();
      rows.forEach((r) => {
        const k = `${stableValueKey(r[periodCol])}\u001f${stableValueKey(r.category)}\u001f${stableValueKey(r.survivor)}`;
        totals.set(k, (totals.get(k) || 0) + Number(r.total || 0));
      });
      const combos = [];
      pers.forEach((per) => {
        cats.forEach((cat) => {
          if (
            survs.some(
              (surv) => (totals.get(`${per.key}\u001f${cat.key}\u001f${surv.key}`) || 0) > 0,
            )
          ) {
            combos.push({ per, cat });
          }
        });
      });
      if (combos.length > 0 && survs.length > 0) {
        safeLevelHeaders = [periodCol, "category"];
        safeLabels = combos.map(({ per, cat }) => `${per.label} - ${cat.label}`);
        safeMulti = combos.map(({ per, cat }) => [per.label, cat.label]);
        safeSeries = survs.map((surv, sIdx) => ({
          name: surv.label,
          color: palette[sIdx % palette.length],
          values: combos.map(({ per, cat }) =>
            Number((totals.get(`${per.key}\u001f${cat.key}\u001f${surv.key}`) || 0).toFixed(2)),
          ),
        }));
        safeStacked = true;
      }
    }
  }

  const useMultiLevel =
    safeMulti.length === safeLabels.length &&
    safeMulti.length > 0 &&
    Array.isArray(safeMulti[0]) &&
    safeMulti[0].length > 1;
  const catColsCount = useMultiLevel ? safeMulti[0].length : 1;
  const chartSpecsToInject = [];

  if (safeLabels.length > 0 && safeSeries.length > 0) {
    const hdrRow = dataSheet.getRow(1);
    if (useMultiLevel) {
      for (let i = 0; i < catColsCount; i += 1) {
        hdrRow.getCell(i + 1).value = String(safeLevelHeaders[i] || `Level ${i + 1}`);
        hdrRow.getCell(i + 1).font = { bold: true };
      }
    } else {
      hdrRow.getCell(1).value = String(safeLevelHeaders[0] || "Label");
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

    const chartAnchorToCol = Math.min(
      Math.max(10, sHeaders.length),
      Math.max(10, Math.min(16, Math.ceil(safeLabels.length * 0.7) + 4)),
    );
    chartSpecsToInject.push({
      title: String(title || "Summary Bar Chart"),
      dataSheetName,
      catColsCount,
      headerRow: 1,
      dataStartRow: 2,
      dataEndRow: 1 + safeLabels.length,
      seriesList: safeSeries,
      stacked: safeStacked,
      anchorFromCol: 0,
      anchorToCol: chartAnchorToCol,
      anchorFromRow: 3,
      anchorToRow: 21,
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

  const hasAnyProofKey = rawRows.some((r) =>
    Boolean(String(r?.proof_key || r?.proofKey || "").trim()),
  );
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
          : computeColWidth(
              col.label,
              rawRows,
              (row) => (Array.isArray(row) ? row[cIdx] : row?.[col.key]),
              { isCurrency: isCurrencyColumn(col.label), minWidth: 12, maxWidth: 44 },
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
  if (chartSpecsToInject.length > 0) {
    const { injectNativeBarCharts } = await import("./excelNativeChart.js");
    return injectNativeBarCharts(baseBuffer, chartSpecsToInject);
  }
  return baseBuffer;
}
