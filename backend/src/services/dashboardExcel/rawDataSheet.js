/**
 * @file backend/src/services/dashboardExcel/rawDataSheet.js
 * @description Builds Sheet 3 (Raw Data with clickable proof links) for Dashboard Detail Excel exports.
 */

import {
  THIN_BORDER,
  computeColWidth,
  isCurrencyColumn,
  sanitizeSheetName,
  toSafeCellValue,
} from "./excelHelpers.js";

export function appendRawDataSheet({ workbook, rawColumns = [], rawRows, proofUrlMap }) {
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

}
