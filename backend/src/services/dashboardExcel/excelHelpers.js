/**
 * @file backend/src/services/dashboardExcel/excelHelpers.js
 * @description Cell formatting, column-width calculation, pivot fallback, and proof-link resolution for Excel exports.
 */

import { isStorageConfigured, signedObjectUrl } from "../storageService.js";

export const PROOF_LINK_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

export function sanitizeSheetName(name, fallback = "Sheet") {
  const cleaned = String(name || fallback)
    .replace(/[\\/?*[\]:]/g, " ")
    .trim();
  return (cleaned || fallback).slice(0, 31);
}

export function isCurrencyColumn(label) {
  const s = String(label || "").toLowerCase();
  return /(cost|amount|price|total|spend|expense|value|avg|average|balance|rate)/.test(s);
}

export function toSafeCellValue(val) {
  if (val === null || val === undefined) return "";
  if (typeof val === "number") return Number.isFinite(val) ? val : "";
  if (typeof val === "boolean") return val ? "Yes" : "No";
  if (typeof val === "object") return JSON.stringify(val);
  return String(val);
}

export function formatInrDisplaySample(val) {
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

export function computeColWidth(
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

export function stableValueKey(value) {
  return value == null || value === "" ? "__null__" : String(value);
}

export function compareGroupValues(a, b, column) {
  const left = a?.[column];
  const right = b?.[column];
  if (left == null && right == null) return 0;
  if (left == null) return 1;
  if (right == null) return -1;
  return String(left).localeCompare(String(right), undefined, { numeric: true });
}

export function isDateGroup(column) {
  return ["date", "week", "month", "year"].includes(column);
}

export function prettyGroupValue(value, column) {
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

export function buildPivotSummaryFallback(rows, groupBy) {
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

export function colIndexToLetter(index1Based) {
  let n = index1Based;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

export async function resolveProofUrlMap(rows) {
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

export const THIN_BORDER = {
  top: { style: "thin", color: { argb: "FFCBD5E1" } },
  bottom: { style: "thin", color: { argb: "FFCBD5E1" } },
  left: { style: "thin", color: { argb: "FFCBD5E1" } },
  right: { style: "thin", color: { argb: "FFCBD5E1" } },
};

