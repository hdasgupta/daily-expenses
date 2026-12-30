/**
 * @file backend/src/services/reportService.js
 * @description Backend business-logic service for Report Service.
 * @exports runReport, runReportDrilldown, buildReportPdfData
 */

import { q } from "../db/index.js";
import {
  deleteSelection,
  getShareableUsers,
  listSelections,
  saveSelection,
  shareSelection,
  unshareSelection,
} from "../models/reportModel.js";
import { reportSql } from "../../scripts/sql/reportSql.js";
import { signedObjectUrl } from "./storageService.js";

const groupable = new Set(Object.keys(reportSql.groupExpr));
const rawSortable = new Set(["date", "location", "category", "item", "survivor"]);
const groupedSortable = new Set(["date", "location", "survivor", "category", "item", "price", ...groupable]);

function cleanConfig(config = {}) {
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

function addFilter(where, params, filters, alias) {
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

function detailOrderSql(config) {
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

function summaryOrderSql(config) {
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

function chartData(rows, groupBy) {
  return rows.map((row) => ({
    label: groupBy.map((column) => `${column}: ${row[column]}`).join(" • "),
    value: Number(row.total || 0),
  }));
}

function numericValue(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function calculateDetailTotal(rows) {
  if (!Array.isArray(rows)) return 0;
  return rows.reduce((sum, row) => sum + (numericValue(row.expense_amount) || 0), 0);
}

async function hydrateRows(rows) {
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

function reportRow(row) {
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

function groupedDetailOrderSql(config) {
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

export async function runReport(input) {
  const config = cleanConfig(input);

  /*
   * Every report is built from one row per expense share. This means:
   * - fixed shares use their fixed amount;
   * - average shares use the already-resolved equal allocation;
   * - remaining shares use the resolved remainder.
   *
   * Consequently every visible expense row represents only that survivor's
   * share and the original total_cost is never repeated across survivors.
   */
  const params = [];
  const where = addFilter([], params, config.filters, "expense_source");

  /*
   * When no Group By is applied (whether Summarise is unchecked or checked,
   * and whether filters/sorts are applied or not), show the raw report
   * without breaking up the share of each survivor into separate rows.
   */
  if (!config.groupBy.length) {
    const hasPagination =
      (input?.page !== undefined && input?.page !== null) ||
      (input?.pageSize !== undefined && input?.pageSize !== null);

    if (!config.summarise && hasPagination) {
      const requestedPage = Math.max(1, Number.parseInt(input?.page, 10) || 1);
      const pageSize = Math.min(100000, Math.max(1, Number.parseInt(input?.pageSize, 10) || 20));
      const searchText = String(input?.search || "").trim();

      const paginatedParams = [...params];
      let paginatedWhere = where;
      if (searchText) {
        paginatedParams.push(`%${searchText}%`);
        const searchClause = reportSql.filterSearch("expense_source", paginatedParams.length);
        paginatedWhere = paginatedWhere
          ? `${paginatedWhere} AND ${searchClause}`
          : `WHERE ${searchClause}`;
      }

      const summaryResult = await q(
        reportSql.rawSummary(reportSql.sourcePerExpense, paginatedWhere),
        paginatedParams,
      );
      const totalRows = Number(summaryResult.rows[0]?.total_rows || 0);
      const grandTotal = Number(summaryResult.rows[0]?.total || 0);
      const totalPages = Math.max(1, Math.ceil(totalRows / pageSize));
      const page = Math.min(requestedPage, totalPages);
      const offset = (page - 1) * pageSize;

      const pageParams = [...paginatedParams, pageSize, offset];
      const result = await q(
        reportSql.rawPaginated(
          reportSql.sourcePerExpense,
          reportSql.rawSelectPerExpense,
          paginatedWhere,
          detailOrderSql(config),
          pageParams.length - 1,
          pageParams.length,
        ),
        pageParams,
      );
      const rows = await hydrateRows(result.rows);

      return {
        mode: "raw",
        paginated: true,
        page,
        pageSize,
        totalRows,
        totalPages,
        columns: [
          "expense_date",
          "location",
          "category",
          "item",
          "quantity",
          "unit",
          "share",
          "expense_amount",
          "comment",
          "proof_url",
          "marketing_items",
        ],
        rows,
        total: grandTotal,
        chartData: [],
      };
    }

    const result = await q(
      reportSql.raw(
        reportSql.sourcePerExpense,
        reportSql.rawSelectPerExpense,
        where,
        detailOrderSql(config),
      ),
      params,
    );
    const rows = await hydrateRows(result.rows);

    return {
      mode: "raw",
      columns: [
        "expense_date",
        "category",
        "item",
        "quantity",
        "unit",
        "share",
        "expense_amount",
        "comment",
        "proof_url",
        "marketing_items",
      ],
      rows,
      total: calculateDetailTotal(rows),
      chartData: [],
    };
  }

  const cte = reportSql.sourcePerSurvivor;

  /*
   * Grouping without summarise is intentionally a detail report. SQL keeps
   * every split-share row and orders it by the selected group/sort columns;
   * the UI then renders every raw row underneath each group.
   */
  if (!config.summarise) {
    const groupSelect = config.groupBy.map(
      (column) => `${reportSql.groupExpr[column]} AS "${column}"`,
    );
    const groupBySql = config.groupBy.map((column) => reportSql.groupExpr[column]).join(", ");

    const result = await q(
      reportSql.groupedDetail(
        cte,
        groupSelect.join(", "),
        where,
        groupBySql,
        summaryOrderSql(config),
        groupedDetailOrderSql(config),
      ),
      params,
    );

    const groups = [];
    for (const group of result.rows) {
      const detailRows = Array.isArray(group.detail_rows) ? group.detail_rows : [];
      const hydrated = await hydrateRows(detailRows.map(reportRow));
      groups.push({
        values: Object.fromEntries(config.groupBy.map((column) => [column, group[column]])),
        rows: hydrated,
      });
    }

    const rows = groups.flatMap((group) => group.rows);

    return {
      mode: "grouped-raw",
      columns: [
        ...config.groupBy,
        "expense_date",
        "category",
        "item",
        "quantity",
        "unit",
        "share",
        "expense_amount",
        "comment",
        "proof_url",
        "marketing_items",
      ],
      groupBy: config.groupBy,
      groups,
      rows,
      total: calculateDetailTotal(rows),
      chartData: [],
    };
  }

  const groupSelect = config.groupBy.map(
    (column) => `${reportSql.groupExpr[column]} AS "${column}"`,
  );

  if (config.groupBy.includes("category")) {
    groupSelect.push("MIN(category_id) AS category_id");
  }
  if (config.groupBy.includes("location")) {
    groupSelect.push("MIN(location_id) AS location_id");
  }
  if (config.groupBy.includes("survivor")) {
    groupSelect.push("MIN(survivor_id) AS survivor_id");
  }

  const groupBySql = config.groupBy.map((column) => reportSql.groupExpr[column]).join(", ");

  const result = await q(
    reportSql.grouped(
      cte,
      [...groupSelect, "SUM(report_amount) AS total"].join(", "),
      where,
      groupBySql,
      summaryOrderSql(config),
    ),
    params,
  );

  const rows = result.rows.map((row) => ({
    ...row,
    total: Number(row.total || 0),
  }));
  const total = rows.reduce((sum, row) => sum + row.total, 0);

  return {
    mode: "summary",
    columns: [...config.groupBy, "total"],
    groupBy: config.groupBy,
    rows,
    total,
    chartData: chartData(rows, config.groupBy),
  };
}

export async function runReportDrilldown(input = {}) {
  const config = cleanConfig(input.config || input);
  const rawGroupBy = Array.isArray(input.groupBy) ? input.groupBy : config.groupBy;
  const groupBy = [...new Set(rawGroupBy.filter((col) => groupable.has(col)))];
  const groupValues =
    input.groupValues && typeof input.groupValues === "object" ? input.groupValues : {};

  const cte = reportSql.sourcePerSurvivor;
  const params = [];
  const clauses = [];
  const baseWhere = addFilter([], params, config.filters, "expense_source");
  if (baseWhere) {
    clauses.push(baseWhere.replace(/^WHERE\s+/i, ""));
  }

  for (const col of groupBy) {
    const expr = reportSql.groupExpr[col];
    if (!expr) continue;
    const val = groupValues[col];
    if (val === null || val === undefined || val === "") {
      clauses.push(`${expr} IS NULL`);
    } else if (col === "date" || col === "week" || col === "month") {
      params.push(String(val).slice(0, 10));
      clauses.push(`${expr} = $${params.length}::date`);
    } else if (col === "year") {
      params.push(Number(val));
      clauses.push(`${expr} = $${params.length}::int`);
    } else {
      params.push(String(val));
      clauses.push(`${expr} = $${params.length}::text`);
    }
  }

  const finalWhere = reportSql.where(clauses);
  const result = await q(
    reportSql.raw(cte, reportSql.rawSelectPerSurvivor, finalWhere, groupedDetailOrderSql(config)),
    params,
  );
  const rows = await hydrateRows(result.rows);
  const total = rows.reduce((sum, row) => sum + (numericValue(row.expense_amount) || 0), 0);

  return {
    mode: "drilldown",
    groupBy,
    groupValues,
    rows,
    total,
  };
}

async function resolveCategoryItemFilterLabelsForPdf(config) {
  const filters = config?.filters || {};
  const keys = Array.isArray(filters.categoryItems)
    ? [...new Set(filters.categoryItems.map(String))]
    : [];

  if (!keys.length) return [];

  const categoryIds = [
    ...new Set(keys.map((key) => String(key).split(":")[0]).filter((value) => /^\d+$/.test(value))),
  ];
  if (!categoryIds.length) return keys;

  const result = await q(
    `
      SELECT c.id AS category_id,
             c.name AS category,
             i.id AS item_id,
             i.name AS item
        FROM public.categories c
        LEFT JOIN public.items i ON i.category_id = c.id
       WHERE c.id = ANY($1::bigint[])
    `,
    [categoryIds],
  );

  const categories = new Map();
  const items = new Map();
  for (const row of result.rows || []) {
    const categoryId = String(row.category_id);
    categories.set(categoryId, row.category);
    if (row.item_id != null) {
      items.set(String(row.item_id), { categoryId, name: row.item });
    }
  }

  return keys.map((key) => {
    const [categoryId, kind, itemId] = String(key).split(":");
    const categoryName = categories.get(String(categoryId)) || `Category ${categoryId}`;
    if (kind === "item") {
      const item = items.get(String(itemId));
      return `${categoryName} - ${item?.name || `Item ${itemId}`}`;
    }
    return `${categoryName} - ${kind === "other" ? "Other" : "Total"}`;
  });
}

export async function buildReportPdfData(config = {}) {
  const clean = cleanConfig(config);
  const report = await runReport(clean);
  const categoryItemLabels = await resolveCategoryItemFilterLabelsForPdf(config);

  if (!clean.groupBy.length) {
    return {
      ...report,
      rawRows: report.rows || [],
      rawColumns: report.columns || [],
      pdfConfig: {
        ...config,
        filters: {
          ...(config.filters || {}),
          categoryItemLabels,
        },
      },
    };
  }

  const rawConfig = {
    ...config,
    summarise: false,
    groupBy: ["survivor"],
    sortColumns: (Array.isArray(config.sortColumns) ? config.sortColumns : [])
      .filter((item) => ["date", "location", "category", "item", "survivor"].includes(item?.column))
      .map((item) => ({
        column: item.column,
        direction: item.direction === "desc" ? "desc" : "asc",
      })),
  };

  const rawReport = await runReport(rawConfig);

  return {
    ...report,
    rawRows: rawReport.rows || [],
    rawColumns: rawReport.columns || [],
    pdfConfig: {
      ...config,
      filters: {
        ...(config.filters || {}),
        categoryItemLabels,
      },
    },
  };
}

export {
  cleanConfig,
  deleteSelection,
  getShareableUsers,
  listSelections,
  saveSelection,
  shareSelection,
  unshareSelection,
};
