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

import Expense from "../pages/Expense";
import Inventory from "../pages/Inventory";
import Survivors from "../pages/Survivors";
import CategoriesItems from "../pages/CategoriesItems";
import IngredientMappings from "../pages/IngredientMappings";
import SimilarItems from "../pages/SimilarItems";
import Units from "../pages/Units";
import BulkUpload from "../pages/BulkUpload";
import Reports from "../pages/Reports";
import ReportDrilldown from "../pages/ReportDrilldown";
import SurvivorMonthlyReport from "../pages/SurvivorMonthlyReport";
import Dashboard from "../pages/Dashboard";
import PriceTrend from "../pages/PriceTrend";
import OrderFrequency from "../pages/OrderFrequency";
import RecipeFrequency from "../pages/RecipeFrequency";
import RecipeCostHub from "../pages/RecipeCostHub";
import WeeklyRecipeCost from "../pages/WeeklyRecipeCost";
import WeeklyRecipeCostDrilldown from "../pages/WeeklyRecipeCostDrilldown";
import DashboardDetail from "../pages/DashboardDetail";
import DashboardDrilldown from "../pages/DashboardDrilldown";
import Users from "../pages/Users";
import JobStatus from "../pages/JobStatus";
import MarketingList from "../pages/MarketingList";
import MarketingLocations from "../pages/MarketingLocations";
import StockOutReminderSettings from "../pages/StockOutReminderSettings";
import FoodChart from "../pages/FoodChart";
import MarketingVsRecipe from "../pages/MarketingVsRecipe";
import RecipeMaster from "../pages/RecipeMaster";

export const routes = {
  "/add-expense": {
    component: Expense,
    permission: "add-expense",
  },
  "/inventory": {
    component: Inventory,
    permission: "add-expense",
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
  },
  "/similar-items": {
    component: SimilarItems,
    permission: "add-item",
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
    component: WeeklyRecipeCost,
    permission: "dashboard",
    period: "daily",
  },
  "/recipe-cost/weekly": {
    component: WeeklyRecipeCost,
    permission: "dashboard",
    period: "weekly",
  },
  "/recipe-cost/monthly": {
    component: WeeklyRecipeCost,
    permission: "dashboard",
    period: "monthly",
  },
  "/recipe-cost/yearly": {
    component: WeeklyRecipeCost,
    permission: "dashboard",
    period: "yearly",
  },
  "/recipe-cost/drilldown": {
    component: WeeklyRecipeCostDrilldown,
    permission: "dashboard",
  },
  "/weekly-recipe-cost": {
    component: WeeklyRecipeCost,
    permission: "dashboard",
    period: "weekly",
  },
  "/weekly-recipe-cost/drilldown": {
    component: WeeklyRecipeCostDrilldown,
    permission: "dashboard",
    period: "weekly",
  },
  "/add-user": {
    component: Users,
    permission: "add-user",
  },
  "/job-status": {
    component: JobStatus,
    permission: "job-status",
  },
  "/marketing-list": { component: MarketingList, permission: "add-expense" },
  "/marketing-locations": { component: MarketingLocations, permission: "add-expense" },
  "/stock-out-reminder-times": { component: StockOutReminderSettings, permission: "add-expense" },
  "/food-chart": { component: FoodChart, permission: "add-expense" },
  "/recipe-vs-stock": { component: MarketingVsRecipe, permission: "add-expense" },
  "/marketing-vs-recipe": { component: MarketingVsRecipe, permission: "add-expense" },
  "/recipe-master": { component: RecipeMaster, permission: "add-expense" },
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

