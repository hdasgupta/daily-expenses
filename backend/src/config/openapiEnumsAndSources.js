/**
 * @file backend/src/config/openapiEnumsAndSources.js
 * @description Fixed enum lists, dynamic API option source descriptors, and enriched
 *              request body schemas for OpenAPI / Swagger UI dropdowns.
 * @exports FIXED_ENUMS, DYNAMIC_OPTION_SOURCES, REQUEST_BODY_SCHEMAS
 */

export const FIXED_ENUMS = {
  paginationModules: [
    "dashboard_drilldown",
    "events",
    "expenses",
    "holidays",
    "ingredient-mappings",
    "items",
    "job-status",
    "marketing-list",
    "marketing-locations",
    "marketing_vs_recipe",
    "seven_day_stock_coverage",
    "survivors",
    "units",
    "users",
    "weekly-recipe-cost-drilldown-daily",
    "weekly-recipe-cost-drilldown-recipes-v2",
  ],
  dashboardReportKeys: ["daily", "weekly", "monthly", "yearly"],
  schedulerJobNames: [
    "daily-planned-recipe-email",
    "daily-email-report",
    "weekly-email-report",
    "monthly-email-report",
    "yearly-email-report",
    "marketing-list-email",
  ],
  meals: ["Breakfast", "Lunch", "Evening Snacks", "Dinner"],
  periods: ["daily", "weekly", "monthly", "yearly"],
  sortDirs: ["asc", "desc"],
  inventoryModes: [
    "balances",
    "transactions",
    "diet-chart-stock-outs",
    "food-chart-stock-outs",
    "recipe-last-stock-out",
    "diet-chart-stock-coverage",
    "past-7-days-missing-stock-out",
    "recipe-planned-stock-out",
    "stock-out-variance",
    "stock-out-reminder-schedules",
    "today-stock-out-reminder",
    "weekly-recipe-stock-projection",
  ],
  inventoryStatusTabs: ["all", "in_stock", "low_stock", "out_of_stock", "pinned"],
  txnTypes: ["stock_in", "stock_out", "adjustment"],
  approvalTypes: ["all", "high_value_expense", "bulk_edit", "price_override"],
  eventActions: ["ADD", "MODIFY", "DELETE"],
  recipeRequestStatuses: ["all", "pending", "acknowledged", "rejected"],
  ingredientMappingStatuses: ["all", "mapped", "auto", "manual", "unmapped", "skipped"],
  pageAccessScopes: ["roles", "users", "all"],
  rolesFallback: ["admin", "manager", "editor", "guest", "reviewer"],
  managedRoles: ["manager", "editor", "guest", "reviewer"],
  expenseTypes: ["cash", "online"],
  shareTypes: ["fixed", "average", "remaining"],
  decisions: ["approve", "reject"],
  feedbackValues: ["like", "dislike", "none"],
  expenseSortColumns: [
    "id",
    "expense_date",
    "total_cost",
    "category",
    "item",
    "expense_type",
    "created_at",
  ],
  inventorySortCols: ["item_name", "category_name", "quantity_on_hand", "reorder_level", "status"],
  txnSortCols: ["txn_date", "item_name", "txn_type", "quantity", "created_at"],
  survivorSortColumns: ["full_name", "created_at"],
  userSortColumns: ["full_name", "email", "role", "created_at"],
  itemSortColumns: ["name", "category"],
  unitSortColumns: ["name", "created_at"],
  ingredientMappingSortColumns: ["ingredient_name", "mapping_status", "item_name", "updated_at"],
  booleanFlag01: ["1", "0"],
};

export const DYNAMIC_OPTION_SOURCES = {
  locations: {
    endpoint: "/api/marketing-locations",
    valueField: "id",
    labelField: "name",
    label: "Marketing Locations",
  },
  categories: {
    endpoint: "/api/meta/categories",
    valueField: "id",
    labelField: "name",
    label: "Categories",
  },
  units: {
    endpoint: "/api/meta/units",
    valueField: "id",
    labelField: "name",
    label: "Units",
  },
  survivors: {
    endpoint: "/api/meta/survivors",
    valueField: "id",
    labelField: "full_name",
    label: "Survivors",
  },
  items: {
    endpoint: "/api/items?page=1&pageSize=500",
    listField: "rows",
    valueField: "id",
    labelField: "name",
    secondaryField: "category_name",
    label: "Items",
  },
  roles: {
    endpoint: "/api/roles",
    valueField: "name",
    labelField: "name",
    label: "Roles",
  },
  roleIds: {
    endpoint: "/api/roles/manage",
    listField: "roles",
    valueField: "id",
    labelField: "name",
    label: "Managed Role IDs",
  },
  users: {
    endpoint: "/api/users?page=1&pageSize=200",
    listField: "rows",
    valueField: "id",
    labelField: "full_name",
    secondaryField: "email",
    label: "Users",
  },
  recipes: {
    endpoint: "/api/recipes",
    valueField: "name",
    labelField: "name",
    label: "Recipes",
  },
  recipeIds: {
    endpoint: "/api/recipes",
    valueField: "id",
    labelField: "name",
    label: "Recipe IDs",
  },
  holidays: {
    endpoint: "/api/meta/holidays",
    valueField: "id",
    labelField: "name",
    secondaryField: "holiday_date",
    label: "Holidays",
  },
};

export const REQUEST_BODY_SCHEMAS = {
  "POST /diet-chart": {
    required: true,
    content: {
      "application/json": {
        schema: {
          type: "object",
          required: ["date", "meal", "recipe"],
          properties: {
            date: { type: "string", format: "date" },
            meal: { type: "string", enum: FIXED_ENUMS.meals },
            locationId: { type: "string" },
            servings: { type: "number", default: 2 },
            recipe: { type: "object", additionalProperties: true },
          },
        },
      },
    },
  },
  "POST /inventory/transactions": {
    required: true,
    content: {
      "application/json": {
        schema: {
          type: "object",
          required: ["itemId", "txnType", "quantity"],
          properties: {
            locationId: { type: "string" },
            itemId: { type: "string" },
            txnType: { type: "string", enum: FIXED_ENUMS.txnTypes },
            quantity: { type: "number" },
            unitId: { type: "string" },
            txnDate: { type: "string", format: "date" },
            foodTiming: { type: "string", enum: FIXED_ENUMS.meals },
            notes: { type: "string" },
          },
        },
      },
    },
  },
  "POST /approvals/decide": {
    required: true,
    content: {
      "application/json": {
        schema: {
          type: "object",
          required: ["entityType", "entityId", "decision"],
          properties: {
            entityType: {
              type: "string",
              enum: ["high_value_expense", "bulk_edit", "price_override"],
            },
            entityId: { type: "string" },
            decision: { type: "string", enum: FIXED_ENUMS.decisions },
            reason: { type: "string" },
            biometricVerified: { type: "boolean" },
          },
        },
      },
    },
  },
  "PUT /recipes/feedback": {
    required: true,
    content: {
      "application/json": {
        schema: {
          type: "object",
          required: ["recipeName", "feedback"],
          properties: {
            recipeName: { type: "string" },
            feedback: { type: "string", enum: FIXED_ENUMS.feedbackValues },
          },
        },
      },
    },
  },
  "PUT /job-status/scheduler/jobs/{jobName}": {
    required: true,
    content: {
      "application/json": {
        schema: {
          type: "object",
          required: ["active"],
          properties: { active: { type: "boolean" } },
        },
      },
    },
  },
};
