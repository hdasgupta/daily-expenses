/**
 * @file backend/src/config/openapiParamsCatalog.js
 * @description Path and query parameter definitions for OpenAPI / Swagger UI dropdowns.
 * @exports buildPathParamSpec, getRouteQueryParams
 */

import { DYNAMIC_OPTION_SOURCES, FIXED_ENUMS } from "./openapiEnumsAndSources.js";

const PATH_ID_SOURCE_BY_PREFIX = [
  { prefix: "/marketing-locations/{id}", source: "locations" },
  { prefix: "/categories/{id}", source: "categories" },
  { prefix: "/units/{id}", source: "units" },
  { prefix: "/survivors/{id}", source: "survivors" },
  { prefix: "/items/{id}", source: "items" },
  { prefix: "/users/{id}", source: "users" },
  { prefix: "/roles/manage/{id}", source: "roleIds" },
  { prefix: "/recipes/{id}", source: "recipeIds" },
  { prefix: "/holidays/{id}", source: "holidays" },
];

export function buildPathParamSpec(paramName, openApiPath) {
  const base = {
    name: paramName,
    in: "path",
    required: true,
    schema: { type: "string" },
  };
  if (paramName === "module") {
    return {
      ...base,
      description: "Pagination module key",
      schema: { type: "string", enum: FIXED_ENUMS.paginationModules },
    };
  }
  if (paramName === "reportKey") {
    return {
      ...base,
      description: "Dashboard report period key",
      schema: { type: "string", enum: FIXED_ENUMS.dashboardReportKeys },
    };
  }
  if (paramName === "jobName") {
    return {
      ...base,
      description: "Scheduled job identifier",
      schema: { type: "string", enum: FIXED_ENUMS.schedulerJobNames },
    };
  }
  if (paramName === "categoryId") {
    return {
      ...base,
      description: "Category ID (loaded dynamically from GET /api/meta/categories after login)",
      "x-options-source": "categories",
    };
  }
  if (paramName === "id") {
    const match = PATH_ID_SOURCE_BY_PREFIX.find((r) => openApiPath.startsWith(r.prefix));
    if (match) {
      const src = DYNAMIC_OPTION_SOURCES[match.source];
      return {
        ...base,
        description: `${src.label} ID (loaded dynamically from ${src.endpoint} after login)`,
        "x-options-source": match.source,
      };
    }
  }
  return base;
}

const qEnum = (name, values, description = "") => ({
  name,
  in: "query",
  required: false,
  description,
  schema: { type: "string", enum: values },
});

const qBool = (name, description = "") => ({
  name,
  in: "query",
  required: false,
  description,
  schema: { type: "boolean" },
});

const qStr = (name, description = "") => ({
  name,
  in: "query",
  required: false,
  description,
  schema: { type: "string" },
});

const qDyn = (name, source, description = "", fallbackEnum = null) => {
  const src = DYNAMIC_OPTION_SOURCES[source];
  const schema = fallbackEnum ? { type: "string", enum: fallbackEnum } : { type: "string" };
  return {
    name,
    in: "query",
    required: false,
    description:
      description ||
      `${src?.label || source} (loaded dynamically from ${src?.endpoint || "API"} after login)`,
    "x-options-source": source,
    schema,
  };
};

const PAGING_PARAMS = [qStr("search"), qStr("page"), qStr("pageSize")];

const DIET_CHART_LIST_PARAMS = [
  qStr("date", "Single chart date (YYYY-MM-DD)"),
  qStr("startDate", "Range start date (YYYY-MM-DD)"),
  qStr("endDate", "Range end date (YYYY-MM-DD)"),
  qDyn("locationId", "locations"),
  qBool("strictLocation", "Disable fallback to all locations when selected location is empty"),
];

const DIET_WEEK_STATUS_PARAMS = [
  qStr("date", "Reference date (YYYY-MM-DD)"),
  qDyn("locationId", "locations"),
];

const ANALYTICS_ITEM_PARAMS = [
  qDyn("locationId", "locations"),
  qDyn("categoryId", "categories"),
  qDyn("itemId", "items"),
  qDyn("unitId", "units"),
];

const PAGE_ACCESS_PARAMS = [
  qEnum("scope", FIXED_ENUMS.pageAccessScopes, "Target scope"),
  qDyn("role", "roles", "Target role", FIXED_ENUMS.managedRoles),
  qDyn("userId", "users"),
];

const ROUTE_QUERY_PARAM_MAP = {
  "GET /diet-chart": DIET_CHART_LIST_PARAMS,
  "GET /food-chart": DIET_CHART_LIST_PARAMS,
  "GET /diet-chart/week-status": DIET_WEEK_STATUS_PARAMS,
  "GET /food-chart/week-status": DIET_WEEK_STATUS_PARAMS,
  "GET /expenses": [
    qDyn("locationId", "locations"),
    qDyn("categoryId", "categories"),
    qStr("date", "Filter date (YYYY-MM-DD)"),
    qEnum("sortColumn", FIXED_ENUMS.expenseSortColumns, "Sort column"),
    qEnum("sortDirection", FIXED_ENUMS.sortDirs, "Sort direction"),
    ...PAGING_PARAMS,
  ],
  "GET /expenses/anomalies": [qDyn("locationId", "locations")],
  "GET /expenses/proofs/missing-proof-expenses": [qDyn("locationId", "locations")],
  "GET /expenses/proofs/expenses-by-date": [
    qStr("date", "Expense date (YYYY-MM-DD)"),
    qDyn("locationId", "locations"),
  ],
  "GET /inventory": [
    qEnum("mode", FIXED_ENUMS.inventoryModes, "Inventory query mode"),
    qDyn("locationId", "locations"),
    qDyn("stockLocationTab", "locations"),
    qDyn("categoryId", "categories"),
    qDyn("itemId", "items"),
    qEnum("statusTab", FIXED_ENUMS.inventoryStatusTabs, "Stock status filter tab"),
    qEnum("txnType", FIXED_ENUMS.txnTypes, "Transaction type (for mode=transactions)"),
    qEnum("foodTiming", FIXED_ENUMS.meals, "Meal timing"),
    qDyn("recipeName", "recipes"),
    qStr("txnDate", "Transaction date (YYYY-MM-DD)"),
    qStr("date", "Reference date (YYYY-MM-DD)"),
    qStr("startDate", "Range start date (YYYY-MM-DD)"),
    qStr("endDate", "Range end date (YYYY-MM-DD)"),
    qBool("lowStockOnly"),
    qBool("includeGlobal"),
    qBool("includePlanned"),
    qBool("includeTransactions"),
    qEnum("sortCol", FIXED_ENUMS.inventorySortCols, "Sort column"),
    qEnum("sortDir", FIXED_ENUMS.sortDirs, "Sort direction"),
    ...PAGING_PARAMS,
  ],
  "GET /inventory/transactions": [
    qDyn("locationId", "locations"),
    qDyn("categoryId", "categories"),
    qDyn("itemId", "items"),
    qEnum("txnType", FIXED_ENUMS.txnTypes, "Movement type"),
    qStr("txnDate", "Transaction date (YYYY-MM-DD)"),
    qBool("includeGlobal"),
    qEnum("sortCol", FIXED_ENUMS.txnSortCols, "Sort column"),
    qEnum("sortDir", FIXED_ENUMS.sortDirs, "Sort direction"),
    ...PAGING_PARAMS,
  ],
  "GET /inventory/item-visibility": [qDyn("categoryId", "categories")],
  "GET /inventory/today-recipes": [
    qStr("date", "Date (YYYY-MM-DD)"),
    qDyn("locationId", "locations"),
  ],
  "GET /inventory/recipe-last-stock-out": [
    qDyn("recipeName", "recipes"),
    qDyn("locationId", "locations"),
  ],
  "GET /inventory/diet-chart-stock-outs": [
    qStr("date", "Date (YYYY-MM-DD)"),
    qDyn("locationId", "locations"),
    qEnum("foodTiming", FIXED_ENUMS.meals, "Meal timing"),
  ],
  "GET /inventory/food-chart-stock-outs": [
    qStr("date", "Date (YYYY-MM-DD)"),
    qDyn("locationId", "locations"),
    qEnum("foodTiming", FIXED_ENUMS.meals, "Meal timing"),
  ],
  "GET /marketing-list": [qDyn("locationId", "locations")],
  "GET /marketing-list/weekly-acceptances": [
    qDyn("locationId", "locations"),
    qStr("weekStart", "Sunday week start (YYYY-MM-DD)"),
  ],
  "GET /approvals/queue": [
    qDyn("locationId", "locations"),
    qEnum("type", FIXED_ENUMS.approvalTypes, "Approval item type"),
    qStr("threshold", "Optional rupee threshold override"),
  ],
  "GET /approvals/audit": [qStr("limit", "Maximum rows")],
  "GET /admin/events": [
    qEnum("action", FIXED_ENUMS.eventActions, "Event action"),
    qDyn("locationId", "locations"),
    qDyn("userId", "users"),
    qStr("date", "Filter date (YYYY-MM-DD)"),
    qStr("limit", "Max events"),
  ],
  "GET /recipe-requests": [
    qEnum("status", FIXED_ENUMS.recipeRequestStatuses, "Request status"),
    qStr("limit", "Max rows"),
  ],
  "GET /recipe-requests/pending-alerts": [qStr("limit", "Max alerts")],
  "GET /recipe-requests/today-availability": [qDyn("locationId", "locations")],
  "GET /weekly-recipe-cost": [
    qEnum("period", FIXED_ENUMS.periods, "Aggregation period"),
    qStr("from", "Start date (YYYY-MM-DD)"),
    qStr("to", "End date (YYYY-MM-DD)"),
    qDyn("locationId", "locations"),
  ],
  "GET /price-trend": ANALYTICS_ITEM_PARAMS,
  "GET /order-frequency": ANALYTICS_ITEM_PARAMS,
  "GET /recipe-frequency": ANALYTICS_ITEM_PARAMS,
  "GET /price-trend/items": [qDyn("categoryId", "categories"), qDyn("locationId", "locations")],
  "GET /order-frequency/items": [qDyn("categoryId", "categories"), qDyn("locationId", "locations")],
  "GET /recipe-frequency/items": [qDyn("categoryId", "categories"), qDyn("locationId", "locations")],
  "GET /price-trend/smart-unit": [qDyn("itemId", "items"), qDyn("locationId", "locations")],
  "GET /survivor-monthly-report": [qStr("month", "YYYY-MM"), qDyn("locationId", "locations")],
  "GET /reports/audit-pack/preview": [qStr("month", "YYYY-MM"), qDyn("locationId", "locations")],
  "GET /reports/audit-pack/download": [qStr("month", "YYYY-MM"), qDyn("locationId", "locations")],
  "GET /reports/audit-pack/download-html": [
    qStr("month", "YYYY-MM"),
    qDyn("locationId", "locations"),
  ],
  "GET /job-status": [
    qEnum("jobName", FIXED_ENUMS.schedulerJobNames, "Filter by job"),
    ...PAGING_PARAMS,
  ],
  "GET /page-access": PAGE_ACCESS_PARAMS,
  "DELETE /page-access": PAGE_ACCESS_PARAMS,
  "GET /minimal-pages": PAGE_ACCESS_PARAMS,
  "DELETE /minimal-pages": PAGE_ACCESS_PARAMS,
  "GET /ingredient-mappings": [
    qEnum("status", FIXED_ENUMS.ingredientMappingStatuses, "Mapping status"),
    qEnum("includeMeta", FIXED_ENUMS.booleanFlag01, "Include metadata (1 or 0)"),
    qEnum("sortColumn", FIXED_ENUMS.ingredientMappingSortColumns, "Sort column"),
    qEnum("sortDirection", FIXED_ENUMS.sortDirs, "Sort direction"),
    ...PAGING_PARAMS,
  ],
  "GET /meta/survivors": [qDyn("locationId", "locations")],
  "GET /survivors": [
    qDyn("locationId", "locations"),
    qEnum("sortColumn", FIXED_ENUMS.survivorSortColumns, "Sort column"),
    qEnum("sortDirection", FIXED_ENUMS.sortDirs, "Sort direction"),
    ...PAGING_PARAMS,
  ],
  "GET /items": [
    qDyn("categoryId", "categories"),
    qEnum("sortColumn", FIXED_ENUMS.itemSortColumns, "Sort column"),
    qEnum("sortDirection", FIXED_ENUMS.sortDirs, "Sort direction"),
    ...PAGING_PARAMS,
  ],
  "GET /units": [
    qEnum("sortColumn", FIXED_ENUMS.unitSortColumns, "Sort column"),
    qEnum("sortDirection", FIXED_ENUMS.sortDirs, "Sort direction"),
    ...PAGING_PARAMS,
  ],
  "GET /users": [
    qEnum("sortColumn", FIXED_ENUMS.userSortColumns, "Sort column"),
    qEnum("sortDirection", FIXED_ENUMS.sortDirs, "Sort direction"),
    ...PAGING_PARAMS,
  ],
  "GET /holidays": [qStr("year", "4-digit year (YYYY)")],
  "GET /sync/delta": [qStr("since", "ISO cursor timestamp"), qStr("limit", "Max rows per table")],
};

export function getRouteQueryParams(method, openApiPath) {
  const key = `${String(method || "").toUpperCase()} ${openApiPath}`;
  return ROUTE_QUERY_PARAM_MAP[key] || [];
}
