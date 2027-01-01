/**
 * @file frontend/src/config/routes.js
 * @description Frontend application configuration for Routes.
 * @exports routes, routeForPath, isAuthenticatedRoute
 */

import { lazy } from "react";
import { normalizePath } from "../lib/navigationHistory";

const CHUNK_RELOAD_KEY = "daily-expenses:chunk-reload-at";

function isChunkLoadError(error) {
  const msg = String(error?.message || error || "").toLowerCase();
  return (
    msg.includes("failed to fetch dynamically imported module") ||
    msg.includes("importing a module script failed") ||
    msg.includes("error loading dynamically imported module") ||
    msg.includes("loading chunk")
  );
}

function lazyWithRetry(importer) {
  return lazy(async () => {
    try {
      const mod = await importer();
      if (!mod || !mod.default) {
        throw new Error("Failed to fetch dynamically imported module: empty module");
      }
      return mod;
    } catch (error) {
      if (isChunkLoadError(error) && typeof window !== "undefined") {
        try {
          const lastReload = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) || 0);
          if (!lastReload || Date.now() - lastReload > 60000) {
            sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
            const url = new URL(window.location.href);
            url.searchParams.set("_v", String(Date.now()));
            window.location.replace(url.toString());
            return await new Promise((_, reject) => {
              setTimeout(() => reject(error), 8000);
            });
          }
        } catch {
          // Fall through and let RouteErrorBoundary display Reload button
        }
      }
      throw error;
    }
  });
}

import Expense from "../pages/Expense/Expense";
import Inventory from "../pages/Inventory/Inventory";
const StockMovements = lazyWithRetry(() => import("../pages/StockMovements/StockMovements"));
import Survivors from "../pages/Survivors/Survivors";
import CategoriesItems from "../pages/CategoriesItems/CategoriesItems";
import IngredientMappings from "../pages/IngredientMappings/IngredientMappings";
import SimilarItems from "../pages/SimilarItems/SimilarItems";
import Units from "../pages/Units/Units";
import BulkUpload from "../pages/BulkUpload/BulkUpload";
import Reports from "../pages/Reports/Reports";
import ReportDrilldown from "../pages/ReportDrilldown/ReportDrilldown";
import SurvivorMonthlyReport from "../pages/SurvivorMonthlyReport/SurvivorMonthlyReport";
import Dashboard from "../pages/Dashboard/Dashboard";
import PriceTrend from "../pages/PriceTrend/PriceTrend";
import OrderFrequency from "../pages/OrderUsage/OrderUsage";
import RecipeFrequency from "../pages/IngredientUsage/IngredientUsage";
import RecipeCostHub from "../pages/DietCost/DietCost";
import PeriodicalDietCost from "../pages/PeriodicalDietCost/PeriodicalDietCost";
import PeriodicalDietCostDrilldown from "../pages/PeriodicalDietCostDrilldown/PeriodicalDietCostDrilldown";
import DashboardDetail from "../pages/DashboardDetail/DashboardDetail";
import DashboardDrilldown from "../pages/DashboardDrilldown/DashboardDrilldown";
import Users from "../pages/Users/Users";
import PageAccess from "../pages/PageAccess/PageAccess";
import MinimalPages from "../pages/MinimalPages/MinimalPages";
const Roles = lazyWithRetry(() => import("../pages/Roles/Roles"));
import JobStatus from "../pages/JobStatus/JobStatus";
import MarketingList from "../pages/MarketingList/MarketingList";
import MarketingLocations from "../pages/MarketingLocations/MarketingLocations";
import ReminderTimes from "../pages/ReminderTimes/ReminderTimes";
import DietChart from "../pages/DailyDiet/DailyDiet";
import RecipeList from "../pages/DietChart/DietChart";
import MarketingVsRecipe from "../pages/DietAndStock/DietAndStock";
import StockCoverage from "../pages/StockCoverage/StockCoverage";
import RecipeMaster from "../pages/RecipeMaster/RecipeMaster";
import RecipeRequest from "../pages/RequestRecipe/RequestRecipe";
import StockOutVariance from "../pages/PlannedVsActual/PlannedVsActual";
import AuditPack from "../pages/AuditPack/AuditPack";
import ApprovalQueue from "../pages/ApprovalQueue/ApprovalQueue";
import Holidays from "../pages/Holidays/Holidays";
import DatabaseBackup from "../pages/BackupAndRestore/BackupAndRestore";
import Events from "../pages/Activities/Activities";
import Faq from "../pages/Faq/Faq";

export const routes = {
  "/add-expense": {
    component: Expense,
    permission: "add-expense",
  },
  "/inventory": {
    component: Inventory,
    permission: "add-expense",
    managerOrAdminOnly: true,
  },
  "/stock-movements": {
    component: StockMovements,
    permission: "add-expense",
    managerOrAdminOnly: true,
  },
  "/add-survivor": {
    component: Survivors,
    permission: "add-survivor",
  },
  "/add-item": {
    component: CategoriesItems,
    permission: "add-item",
  },
  "/ingredient-mappings": {
    component: IngredientMappings,
    permission: "add-item",
    adminOnly: true,
  },
  "/similar-items": {
    component: SimilarItems,
    permission: "add-item",
    adminOnly: true,
  },
  "/add-unit": {
    component: Units,
    permission: "add-unit",
  },
  "/bulk-upload-expenses": {
    component: BulkUpload,
    permission: "bulk-upload-expenses",
    type: "expenses",
  },
  "/bulk-upload-categories-items": {
    component: BulkUpload,
    permission: "bulk-upload-categories-items",
    type: "categories-items",
  },
  "/report": {
    component: Reports,
    permission: "report",
  },
  "/report/drilldown": {
    component: ReportDrilldown,
    permission: "report",
  },
  "/survivor-monthly-report": {
    component: SurvivorMonthlyReport,
    permission: "report",
  },
  "/dashboard": {
    component: Dashboard,
    permission: "dashboard",
  },
  "/price-trend": {
    component: PriceTrend,
    permission: "dashboard",
  },
  "/order-frequency": {
    component: OrderFrequency,
    permission: "dashboard",
  },
  "/ingredient-frequency": {
    component: RecipeFrequency,
    permission: "dashboard",
  },
  "/recipe-frequency": {
    component: RecipeFrequency,
    permission: "dashboard",
  },
  "/recipe-cost": {
    component: RecipeCostHub,
    permission: "dashboard",
  },
  "/recipe-cost/daily": {
    component: PeriodicalDietCost,
    permission: "dashboard",
    period: "daily",
  },
  "/recipe-cost/weekly": {
    component: PeriodicalDietCost,
    permission: "dashboard",
    period: "weekly",
  },
  "/recipe-cost/monthly": {
    component: PeriodicalDietCost,
    permission: "dashboard",
    period: "monthly",
  },
  "/recipe-cost/yearly": {
    component: PeriodicalDietCost,
    permission: "dashboard",
    period: "yearly",
  },
  "/recipe-cost/drilldown": {
    component: PeriodicalDietCostDrilldown,
    permission: "dashboard",
  },
  "/weekly-recipe-cost": {
    component: PeriodicalDietCost,
    permission: "dashboard",
    period: "weekly",
  },
  "/weekly-recipe-cost/drilldown": {
    component: PeriodicalDietCostDrilldown,
    permission: "dashboard",
    period: "weekly",
  },
  "/add-user": {
    component: Users,
    permission: "add-user",
  },
  "/roles": {
    component: Roles,
    permission: "add-user",
    adminOnly: true,
  },
  "/page-access": {
    component: PageAccess,
    permission: "add-user",
    adminOnly: true,
  },
  "/minimal-pages": {
    component: MinimalPages,
    permission: "add-user",
    adminOnly: true,
  },
  "/job-status": {
    component: JobStatus,
    permission: "job-status",
  },
  "/marketing-list": { component: MarketingList, permission: "add-expense" },
  "/marketing-locations": {
    component: MarketingLocations,
    permission: "add-expense",
    managerOrAdminOnly: true,
  },
  "/stock-out-reminder-times": {
    component: ReminderTimes,
    permission: "add-expense",
    adminOnly: true,
  },
  "/diet-chart": { component: DietChart, permission: "add-expense" },
  "/food-chart": { component: DietChart, permission: "add-expense" },
  "/diet-chart-excel": {
    component: RecipeList,
    permission: "add-expense",
    managerOrAdminOnly: true,
  },
  "/recipe-vs-stock": {
    component: MarketingVsRecipe,
    permission: "add-expense",
    managerOrAdminOnly: true,
  },
  "/marketing-vs-recipe": {
    component: MarketingVsRecipe,
    permission: "add-expense",
    managerOrAdminOnly: true,
  },
  "/recipe-master": { component: RecipeMaster, permission: "add-expense" },
  "/recipe-request": { component: RecipeRequest, permission: "recipe-request", guestOnly: true },
  "/stock-out-variance": {
    component: StockOutVariance,
    permission: "add-expense",
    managerOrAdminOnly: true,
  },
  "/seven-day-stock-coverage": {
    component: StockCoverage,
    permission: "add-expense",
    managerOrAdminOnly: true,
  },
  "/audit-pack": { component: AuditPack, permission: "report" },
  "/approval-queue": {
    component: ApprovalQueue,
    permission: "report",
    managerOrAdminOnly: true,
  },
  "/holidays": { component: Holidays, permission: "add-item", adminOnly: true },
  "/database-backup": { component: DatabaseBackup, permission: "add-user", adminOnly: true },
  "/activities": { component: Events, permission: "add-user", adminOnly: true },
  "/events": { component: Events, permission: "add-user", adminOnly: true },
  "/faq": { component: Faq, permission: null, alwaysAllowed: true },
};

export function routeForPath(path) {
  if (routes[path]) {
    return routes[path];
  }

  if (path.startsWith("/dashboard/report/")) {
    return {
      component: DashboardDetail,
      permission: "dashboard",
    };
  }

  if (path.startsWith("/dashboard/drilldown/")) {
    return {
      component: DashboardDrilldown,
      permission: "dashboard",
    };
  }

  return null;
}

export function isAuthenticatedRoute(path) {
  return Boolean(routeForPath(normalizePath(path)));
}
