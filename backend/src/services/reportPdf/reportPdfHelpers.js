/**
 * @file backend/src/services/reportPdf/reportPdfHelpers.js
 * @description Formatting, sorting, UI share rows, and raw dump column helpers for report PDFs.
 */

export const PIVOT_LEAVES_PER_PAGE = 8;
export const CHART_ROWS_PER_PAGE = 12;
export const CHART_SERIES_PER_PAGE = 8;

export function money(value) {
  return `₹${Number(value || 0).toFixed(2)}`;
}

export function formatDate(value) {
  if (!value) return "—";

  const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);

  if (Number.isNaN(date.getTime())) return String(value);

  return `${String(date.getDate()).padStart(2, "0")}, ${date.toLocaleString("en-IN", {
    month: "short",
  })}, ${String(date.getFullYear()).slice(-2)}`;
}

export function formatDimensionDate(value) {
  if (!value) return "—";
  return formatDate(value);
}

export function displayValue(value) {
  return value === null || value === undefined || value === "" ? "—" : String(value);
}

export function formatCell(value, column) {
  if (value === null || value === undefined || value === "") return "—";

  if (["total", "total_cost", "report_amount", "share_price", "price"].includes(column)) {
    return money(value);
  }

  if (column === "expense_date") return formatDate(value);
  if (["date", "week", "month"].includes(column)) return formatDimensionDate(value);
  if (column === "year") return String(value);
  if (column === "share") {
    return String(value).replace(/,\s*(?=[^,\n]+:\s*₹)/g, "\n");
  }

  return String(value);
}

export function rawDimensionValue(row, column) {
  if (column === "date") return row.expense_date;

  if (column === "week") {
    const raw = String(row.expense_date || "").slice(0, 10);
    const date = new Date(`${raw}T00:00:00Z`);

    if (Number.isNaN(date.getTime())) return null;

    const day = date.getUTCDay() || 7;
    date.setUTCDate(date.getUTCDate() - day + 1);
    return date.toISOString().slice(0, 10);
  }

  if (column === "month") {
    const raw = String(row.expense_date || "").slice(0, 7);
    return raw ? `${raw}-01` : null;
  }

  if (column === "year") {
    const raw = String(row.expense_date || "").slice(0, 4);
    return raw ? Number(raw) : null;
  }

  return row[column];
}

export function rawGroupKey(row, groupBy) {
  return groupBy.map((column) => String(rawDimensionValue(row, column) ?? "—")).join("\u0001");
}

export function rawGroupValues(row, groupBy) {
  return Object.fromEntries(groupBy.map((column) => [column, rawDimensionValue(row, column)]));
}

export function valueForSort(row, column, isSummary = false) {
  if (column === "price") {
    return Number(
      isSummary
        ? row.total
        : (row.total_cost ?? row.expense_amount ?? row.report_amount ?? row.share_price ?? 0),
    );
  }

  if (isSummary) return row[column];

  return rawDimensionValue(row, column);
}

export function compareSortValues(left, right) {
  if (left === null || left === undefined || left === "") return -1;
  if (right === null || right === undefined || right === "") return 1;

  if (typeof left === "number" && typeof right === "number") {
    return left === right ? 0 : left < right ? -1 : 1;
  }

  const leftText = String(left).toLowerCase();
  const rightText = String(right).toLowerCase();

  if (leftText < rightText) return -1;
  if (leftText > rightText) return 1;
  return 0;
}

export function sortRows(rows, config = {}, isSummary = false) {
  const sortColumns = Array.isArray(config.sortColumns) ? config.sortColumns : [];
  const groupBy = Array.isArray(config.groupBy) ? config.groupBy : [];

  const active = [
    ...sortColumns,
    ...groupBy
      .filter((column) => !sortColumns.some((sort) => sort.column === column))
      .map((column) => ({ column, direction: "asc" })),
  ];

  if (!active.length) return [...rows];

  return [...rows].sort((a, b) => {
    for (const sort of active) {
      const left = valueForSort(a, sort.column, isSummary);
      const right = valueForSort(b, sort.column, isSummary);
      const comparison = compareSortValues(left, right);

      if (comparison !== 0) {
        return comparison * (sort.direction === "desc" ? -1 : 1);
      }
    }

    return 0;
  });
}

export function buildUiShareRows(rows) {
  const map = new Map();

  for (const row of rows || []) {
    const key =
      row.expense_id ??
      `${row.expense_date}|${row.category}|${row.item}|${row.comment}|${row.proof_key}`;

    if (!map.has(key)) {
      map.set(key, {
        ...row,
        survivorShares: [],
      });
    }

    const target = map.get(key);

    if (row.survivor && row.survivor !== "—") {
      target.survivorShares.push({
        name: row.survivor,
        amount: Number(row.share_price ?? row.expense_amount ?? row.report_amount ?? 0),
      });
    }

    if (target.total_cost == null && row.total_cost != null) {
      target.total_cost = Number(row.total_cost);
    }

    if (!target.proof_url && row.proof_url) {
      target.proof_url = row.proof_url;
    }
  }

  return [...map.values()].map((row) => {
    const shares = row.survivorShares;
    const total = Number(row.total_cost || shares.reduce((sum, item) => sum + item.amount, 0));

    const share = shares.length
      ? shares
          .map((item) => {
            const percentage = total ? ` (${((item.amount / total) * 100).toFixed(2)}%)` : "";
            return `${item.name}: ${money(item.amount)}${percentage}`;
          })
          .join("\n")
      : "No survivor share recorded";

    const { survivorShares, survivor, ...clean } = row;

    return {
      ...clean,
      share,
    };
  });
}

export function mergeRowsForRawDump(rows) {
  // Report rows are already split to one row per survivor share. Never merge
  // them back into one expense row in the PDF, or a survivor would receive
  // the original expense total instead of the recalculated share amount.
  return [...rows];
}

export function getRawDumpColumns(rows) {
  const first = rows[0] || {};
  const preferred = [
    "expense_date",
    "category",
    "item",
    "quantity",
    "unit",
    "survivor",
    "share",
    "expense_amount",
    "total_cost",
    "comment",
    "proof_url",
  ];
  const excluded = new Set([
    "survivorShares",
    "proof_key",
    "report_amount",
    "share_price",
    "id",
    "expense_id",
  ]);

  const columns = preferred.filter((column) => Object.prototype.hasOwnProperty.call(first, column));

  const extras = Object.keys(first).filter(
    (column) => !columns.includes(column) && !excluded.has(column),
  );

  return [...columns, ...extras];
}

