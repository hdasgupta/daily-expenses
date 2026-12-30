/**
 * @file backend/src/services/reportService.js
 * @description Core report execution and drilldown service.
 * @exports runReport, runReportDrilldown, buildReportPdfData, cleanConfig, +6 more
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
import {
  addFilter,
  calculateDetailTotal,
  chartData,
  cleanConfig,
  detailOrderSql,
  groupable,
  groupedDetailOrderSql,
  hydrateRows,
  numericValue,
  reportRow,
  summaryOrderSql,
} from "./report/reportQueryHelpers.js";
import { buildReportPdfData } from "./report/reportPdfData.js";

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

export {
  buildReportPdfData,
  cleanConfig,
  deleteSelection,
  getShareableUsers,
  listSelections,
  saveSelection,
  shareSelection,
  unshareSelection,
};
