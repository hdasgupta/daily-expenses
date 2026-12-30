/**
 * @file backend/src/services/report/reportQueryHelpers.js
 * @description Config sanitization, SQL filter/order builders, and row hydration helpers for reports.
 */

import { reportSql } from "../../../scripts/sql/reportSql.js";
import { signedObjectUrl } from "../storageService.js";

export const groupable = new Set(Object.keys(reportSql.groupExpr));
export const rawSortable = new Set(["date", "location", "category", "item", "survivor"]);
export const groupedSortable = new Set(["date", "location", "survivor", "category", "item", "price", ...groupable]);

export function cleanConfig(config = {}) {
  const filters = config.filters || {};
  const groupBy = Array.isArray(config.groupBy)
    ? config.groupBy.filter((x) => groupable.has(x))
    : [];
  const uniqueGroupBy = [...new Set(groupBy)];
  const allowedSort = uniqueGroupBy.length ? groupedSortable : rawSortable;

  const sortColumns = (Array.isArray(config.sortColumns) ? config.sortColumns : [])
    .filter((x) => allowedSort.has(x?.column))
    .map((x) => ({
      column: x.column,
      direction: x.direction === "desc" ? "desc" : "asc",
    }))
    .filter((x, i, a) => a.findIndex((y) => y.column === x.column) === i);

  return {
    dateFilterType: ["none", "date", "range", "month", "year"].includes(config.dateFilterType)
      ? config.dateFilterType
      : "none",
    filters: {
      date: filters.date || "",
      dateFrom: filters.dateFrom || "",
      dateTo: filters.dateTo || "",
      month: filters.month || "",
      year: filters.year || "",
      hasProof: ["true", "false"].includes(filters.hasProof) ? filters.hasProof : "",
      categoryItems: Array.isArray(filters.categoryItems)
        ? [...new Set(filters.categoryItems.map(String))]
        : [],
      categories: Array.isArray(filters.categories)
        ? [...new Set(filters.categories.map(String))]
        : [],
      locations: Array.isArray(filters.locations)
        ? [...new Set(filters.locations.map(String))]
        : [],
      survivors: Array.isArray(filters.survivors)
        ? [...new Set(filters.survivors.map(String))]
        : [],
    },
    sortColumns,
    groupBy: uniqueGroupBy,
    summarise: Boolean(config.summarise),
  };
}

export function addFilter(where, params, filters, alias) {
  if (filters.date) {
    params.push(filters.date);
    where.push(reportSql.filterDate(alias, params.length));
  } else if (filters.dateFrom || filters.dateTo) {
    if (filters.dateFrom) {
      params.push(filters.dateFrom);
      where.push(reportSql.filterFrom(alias, params.length));
    }
    if (filters.dateTo) {
      params.push(filters.dateTo);
      where.push(reportSql.filterTo(alias, params.length));
    }
  } else if (filters.month) {
    params.push(`${filters.month}-01`);
    where.push(reportSql.filterMonthFrom(alias, params.length));
    where.push(reportSql.filterMonthTo(alias, params.length));
  } else if (filters.year) {
    params.push(Number(filters.year));
    where.push(reportSql.filterYear(alias, params.length));
  }

  if (filters.hasProof) {
    where.push(reportSql.filterProof(alias, filters.hasProof === "true"));
  }

  if (filters.categoryItems.length) {
    const clauses = [];
    for (const key of filters.categoryItems) {
      const [categoryId, kind, itemId] = String(key).split(":");
      params.push(categoryId);
      const categoryIndex = params.length;

      if (kind === "item") {
        params.push(itemId);
        clauses.push(reportSql.filterCategoryItem(alias, categoryIndex, params.length));
      } else if (kind === "other") {
        clauses.push(reportSql.filterOther(alias, categoryIndex));
      } else {
        clauses.push(reportSql.filterTotal(alias, categoryIndex));
      }
    }
    where.push(reportSql.or(clauses));
  }

  if (filters.categories.length) {
    params.push(filters.categories);
    where.push(reportSql.filterCategories(alias, params.length));
  }

  if (filters.locations.length) {
    params.push(filters.locations);
    where.push(reportSql.filterLocations(alias, params.length));
  }

  if (filters.survivors.length) {
    params.push(filters.survivors);
    where.push(reportSql.filterSurvivors(alias, params.length));
  }

  return reportSql.where(where);
}

export function detailOrderSql(config) {
  const expressions = {
    ...reportSql.groupExpr,
    price: "report_amount",
  };

  const parts = [];

  for (const sort of config.sortColumns) {
    const expression = expressions[sort.column];
    if (expression) {
      parts.push(reportSql.order(expression, sort.direction.toUpperCase()));
    }
  }

  for (const column of config.groupBy) {
    const expression = expressions[column];
    if (!expression || config.sortColumns.some((sort) => sort.column === column)) continue;
    parts.push(reportSql.order(expression, "ASC"));
  }

  parts.push("expense_date DESC", "id DESC");
  return parts.join(", ");
}

export function summaryOrderSql(config) {
  const expressions = {
    ...reportSql.groupExpr,
    price: "SUM(report_amount)",
  };

  const parts = [];
  for (const sort of config.sortColumns) {
    if (!expressions[sort.column]) continue;

    let expression = expressions[sort.column];
    if (sort.column !== "price" && !config.groupBy.includes(sort.column)) {
      expression = `MIN(${expression})`;
    }
    parts.push(reportSql.order(expression, sort.direction.toUpperCase()));
  }

  if (parts.length) return parts.join(", ");

  return config.groupBy
    .map((column) => expressions[column])
    .filter(Boolean)
    .map((expression) => reportSql.order(expression, "ASC"))
    .join(", ");
}

export function chartData(rows, groupBy) {
  return rows.map((row) => ({
    label: groupBy.map((column) => `${column}: ${row[column]}`).join(" • "),
    value: Number(row.total || 0),
  }));
}

export function numericValue(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function calculateDetailTotal(rows) {
  if (!Array.isArray(rows)) return 0;
  return rows.reduce((sum, row) => sum + (numericValue(row.expense_amount) || 0), 0);
}

export async function hydrateRows(rows) {
  return Promise.all(
    rows.map(async (row) => ({
      ...row,
      quantity: row.quantity == null ? null : Number(row.quantity),
      total_cost:
        row.total_cost == null
          ? row.expense_amount == null
            ? null
            : Number(row.expense_amount)
          : Number(row.total_cost),
      expense_amount: row.expense_amount == null ? null : Number(row.expense_amount),
      proof_url: row.proof_key ? await signedObjectUrl(row.proof_key) : null,
    })),
  );
}

export function reportRow(row) {
  return {
    expense_id: row.expense_id ?? row.id,
    expense_date: row.expense_date,
    location: row.location || "Unassigned",
    category: row.category,
    item: row.item,
    quantity: row.quantity,
    unit: row.unit,
    survivor: row.survivor,
    expense_type: row.expense_type || null,
    total_cost: row.total_cost == null ? null : Number(row.total_cost),
    share: `${row.survivor}: ₹${Number(row.report_amount || 0).toFixed(2)}`,
    expense_amount: row.report_amount == null ? null : Number(row.report_amount),
    comment: row.comment,
    proof_key: row.proof_key,
    marketing_items: Array.isArray(row.marketing_items) ? row.marketing_items : [],
  };
}

export function groupedDetailOrderSql(config) {
  const expressions = {
    ...reportSql.groupExpr,
    price: "report_amount",
  };

  const parts = config.sortColumns
    .map((sort) =>
      expressions[sort.column]
        ? reportSql.order(expressions[sort.column], sort.direction.toUpperCase())
        : null,
    )
    .filter(Boolean);

  parts.push("expense_date DESC", "id DESC");
  return parts.join(", ");
}

