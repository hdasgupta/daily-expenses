/**
 * @file backend/src/services/dashboardReportService.js
 * @description Generates dashboard report definitions dynamically across PERIOD_SPECS and DIMENSION_SPECS.
 * @exports getDashboardReportKeys, getDashboardDefinition, runDashboardReport
 */

import { runReport } from "./reportService.js";
import { todayIso } from "../utils/dates.js";

const PERIOD_SPECS = [
  {
    key: "daily",
    baseLabel: "Daily report",
    prefix: "Daily",
    unit: "day",
    groupCol: "date",
    count: 7,
  },
  {
    key: "weekly",
    baseLabel: "Weekly Report",
    prefix: "Weekly",
    unit: "week",
    groupCol: "week",
    count: 4,
  },
  {
    key: "monthly",
    baseLabel: "Monthly Report",
    prefix: "Monthly",
    unit: "month",
    groupCol: "month",
    count: 3,
  },
  {
    key: "yearly",
    baseLabel: "Yearly Report",
    prefix: "Yearly",
    unit: "year",
    groupCol: "year",
    count: 2,
  },
];

const DIMENSION_SPECS = [
  { suffix: "", labelSuffix: null, dims: [] },
  { suffix: "-category", labelSuffix: "by Category", dims: ["category"] },
  { suffix: "-survivor", labelSuffix: "by Survivor", dims: ["survivor"] },
  {
    suffix: "-survivor-category",
    labelSuffix: "Survivor vs Category",
    dims: ["survivor", "category"],
  },
];

const definitions = Object.fromEntries(
  DIMENSION_SPECS.flatMap(({ suffix, labelSuffix, dims }) =>
    PERIOD_SPECS.map(({ key, baseLabel, prefix, unit, groupCol, count }) => [
      `${key}${suffix}`,
      {
        label: labelSuffix ? `${prefix} report ${labelSuffix}` : baseLabel,
        unit,
        groupBy: [groupCol, ...dims],
        count,
      },
    ]),
  ),
);

function dateFromParts(year, month, day) {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function normalizeIsoDate(value, label = "date") {
  const text = String(value ?? "").trim();

  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|[T\s])/);

  if (!match) {
    throw new Error(`Invalid ${label}: ${text || "empty value"}`);
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  const date = new Date(Date.UTC(year, month - 1, day));

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new Error(`Invalid ${label}: ${text}`);
  }

  return date;
}

function addDays(value, amount) {
  const date = normalizeIsoDate(value);

  date.setUTCDate(date.getUTCDate() + Number(amount || 0));

  return date.toISOString().slice(0, 10);
}

function shiftMonthStart(value, amount) {
  const date = normalizeIsoDate(`${String(value).slice(0, 7)}-01`, "month");

  date.setUTCMonth(date.getUTCMonth() + Number(amount || 0), 1);

  return date.toISOString().slice(0, 10);
}

function shiftYearStart(value, amount) {
  const [year] = value.split("-").map(Number);

  return dateFromParts(year + amount, 1, 1);
}

function monthEnd(value) {
  return addDays(shiftMonthStart(value, 1), -1);
}

function yearEnd(value) {
  return addDays(shiftYearStart(value, 1), -1);
}

function weekStart(value) {
  const date = normalizeIsoDate(value);

  const mondayOffset = (date.getUTCDay() + 6) % 7;

  return addDays(value, -mondayOffset);
}

function rangeFor(unit, count, today = todayIso()) {
  if (unit === "day") {
    return {
      dateFrom: addDays(today, -(count - 1)),
      dateTo: today,
      label: `${count} days`,
    };
  }

  if (unit === "week") {
    const yesterday = addDays(today, -1);
    const start = addDays(yesterday, -(count * 7 - 1));

    return {
      dateFrom: start,
      dateTo: yesterday,
      label: `${count} weeks`,
    };
  }

  if (unit === "month") {
    const yesterday = addDays(today, -1);
    const start = shiftMonthStart(`${yesterday.slice(0, 7)}-01`, -(count - 1));

    return {
      dateFrom: start,
      dateTo: yesterday,
      label: `${count} months`,
    };
  }

  const yesterday = addDays(today, -1);
  const current = `${yesterday.slice(0, 4)}-01-01`;

  return {
    dateFrom: shiftYearStart(current, -(count - 1)),
    dateTo: yesterday,
    label: `${count} years`,
  };
}

function shiftDays(value, amount) {
  return addDays(value, amount);
}

function baseFilters(range) {
  return {
    date: "",
    dateFrom: range.dateFrom,
    dateTo: range.dateTo,
    month: "",
    year: "",
    hasProof: "",
    categoryItems: [],
    categories: [],
    survivors: [],
    locations: [],
  };
}

function addSelectionFilters(filters, selection, groupBy) {
  const next = {
    ...filters,
    categories: [...filters.categories],
    survivors: [...filters.survivors],
    locations: [...(filters.locations || [])],
  };

  if (groupBy.includes("date") && selection.date) {
    next.date = String(selection.date);
    next.dateFrom = "";
    next.dateTo = "";
  }

  if (groupBy.includes("week") && selection.week) {
    next.dateFrom = String(selection.week);

    next.dateTo = addDays(String(selection.week), 6);
  }

  if (groupBy.includes("month") && selection.month) {
    next.month = String(selection.month).slice(0, 7);

    next.dateFrom = "";
    next.dateTo = "";
  }

  if (groupBy.includes("year") && selection.year) {
    next.year = Number(selection.year);

    next.dateFrom = "";
    next.dateTo = "";
  }

  if (Array.isArray(selection.categories) && selection.categories.length) {
    next.categories = selection.categories.map(String).filter(Boolean);
  } else if (selection.category_id != null && selection.category_id !== "") {
    next.categories = [String(selection.category_id)];
  }

  if (Array.isArray(selection.survivors) && selection.survivors.length) {
    next.survivors = selection.survivors.map(String).filter(Boolean);
  } else if (selection.survivor_id != null && selection.survivor_id !== "") {
    next.survivors = [String(selection.survivor_id)];
  }

  if (Array.isArray(selection.locations) && selection.locations.length) {
    next.locations = selection.locations.map(String).filter(Boolean);
  } else if (selection.location_id != null && selection.location_id !== "") {
    next.locations = [String(selection.location_id)];
  }

  return next;
}

function drilldownTitle(definition, selection) {
  const parts = definition.groupBy
    .map((column) => selection[column])
    .filter((value) => value != null && value !== "")
    .map(String);

  return parts.length
    ? `${definition.label} · ${parts.join(" · ")}`
    : `${definition.label} · Drilldown`;
}

export function getDashboardReportKeys() {
  return Object.keys(definitions);
}

export function getDashboardDefinition(reportKey) {
  return definitions[reportKey] || null;
}

export async function runDashboardReport(reportKey, mode = "summary", selection = {}) {
  const definition = getDashboardDefinition(reportKey);

  if (!definition) {
    throw new Error("Unknown dashboard report.");
  }

  const range = rangeFor(definition.unit, definition.count);

  const filters = addSelectionFilters(baseFilters(range), selection || {}, definition.groupBy);

  /*
   * Drilldown is a true raw/detail report.
   *
   * Always show newest expense dates
   * first.
   */
  if (mode === "drilldown") {
    const result = await runReport({
      dateFilterType: "range",

      filters,

      sortColumns: [
        {
          column: "date",
          direction: "desc",
        },
      ],

      groupBy: [],

      summarise: false,
    });

    return {
      mode: "raw",
      title: drilldownTitle(definition, selection),
      rangeLabel: `${range.dateFrom} to ${range.dateTo}`,
      ...result,
    };
  }

  /*
   * Dashboard summary:
   *
   * The first grouping dimension is
   * always the date/time period for all
   * predefined dashboard reports.
   *
   * Therefore:
   *
   *   date/week/month/year -> DESC
   *
   * Remaining dimensions remain ASC.
   */
  const sortColumns = definition.groupBy.map((column, index) => ({
    column,
    direction: index === 0 ? "desc" : "asc",
  }));

  const periodColumn = definition.groupBy[0];
  const breakdownGroupBy = [periodColumn, "survivor", "category"];
  const breakdownSortColumns = breakdownGroupBy.map((column, index) => ({
    column,
    direction: index === 0 ? "desc" : "asc",
  }));

  const [result, breakdownResult] = await Promise.all([
    runReport({
      dateFilterType: "range",
      filters,
      sortColumns,
      groupBy: definition.groupBy,
      summarise: true,
    }),
    definition.groupBy.length === 3
      ? Promise.resolve(null)
      : runReport({
          dateFilterType: "range",
          filters,
          sortColumns: breakdownSortColumns,
          groupBy: breakdownGroupBy,
          summarise: true,
        }),
  ]);

  return {
    ...result,
    breakdownRows: breakdownResult ? breakdownResult.rows : result.rows,
    reportKey,
    title: definition.label,
    groupBy: definition.groupBy,
    rangeLabel: `${range.dateFrom} to ${range.dateTo}`,
  };
}
