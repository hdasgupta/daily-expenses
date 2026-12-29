/**
 * @file backend/src/routes/marketingInventoryRoutes.js
 * @description Express route definitions for Marketing Inventory Routes.
 * @exports createMarketingInventoryRouter
 */

import { Router } from "express";
import * as inventoryController from "../controllers/inventoryController.js";
import * as marketingController from "../controllers/marketingController.js";
import { auth, permit, requireManagerOrAdmin } from "../middleware/auth.js";

export function createMarketingInventoryRouter() {
  const router = Router();

  router.get("/marketing-list", auth, marketingController.listItems);
  router.get(
    "/marketing-list/weekly-acceptances",
    auth,
    marketingController.listWeeklyAlertAcceptances,
  );
  router.post("/marketing-list/weekly-acceptances", auth, marketingController.acceptWeeklyAlert);
  router.post("/marketing-list", auth, marketingController.createItem);
  router.put("/marketing-list/:id", auth, marketingController.updateItem);
  router.delete("/marketing-list/:id", auth, marketingController.removeItem);
  router.post("/marketing-list/:id/restore", auth, marketingController.restoreItem);
  router.post("/marketing-list/:id/purchased", auth, marketingController.markPurchased);
  router.post("/marketing-list/purchased-bulk", auth, marketingController.markPurchasedBulk);
  router.post("/marketing-list/remove-bulk", auth, marketingController.removeItemsBulk);
  router.post("/marketing-list/restore-bulk", auth, marketingController.restoreItemsBulk);
  router.post("/marketing-list/change-date-bulk", auth, marketingController.changeDateBulk);

  router.get(
    "/inventory",
    auth,
    requireManagerOrAdmin,
    permit("add-expense"),
    inventoryController.listBalances,
  );
  router.post(
    "/inventory",
    auth,
    requireManagerOrAdmin,
    permit("add-expense"),
    inventoryController.handleInventoryAction,
  );
  router.get(
    "/inventory/transactions",
    auth,
    requireManagerOrAdmin,
    permit("add-expense"),
    inventoryController.listTransactions,
  );
  router.post(
    "/inventory/transactions",
    auth,
    requireManagerOrAdmin,
    permit("add-expense"),
    inventoryController.addTransaction,
  );
  router.delete(
    "/inventory/transactions/:id",
    auth,
    requireManagerOrAdmin,
    permit("add-expense"),
    inventoryController.deleteStockOut,
  );
  router.post(
    "/inventory/transactions/:id/restore",
    auth,
    requireManagerOrAdmin,
    permit("add-expense"),
    inventoryController.restoreStockOut,
  );
  router.put(
    "/inventory/reorder-level",
    auth,
    requireManagerOrAdmin,
    permit("add-expense"),
    inventoryController.saveReorderLevel,
  );
  router.post(
    "/inventory/sync-purchases",
    auth,
    requireManagerOrAdmin,
    permit("add-expense"),
    inventoryController.syncPurchases,
  );
  router.post(
    "/inventory/deduct-diet-chart",
    auth,
    requireManagerOrAdmin,
    permit("add-expense"),
    inventoryController.deductDietChart,
  );
  router.post(
    "/inventory/deduct-food-chart",
    auth,
    requireManagerOrAdmin,
    permit("add-expense"),
    inventoryController.deductDietChart,
  );
  router.put(
    "/inventory/category-visibility",
    auth,
    requireManagerOrAdmin,
    permit("add-expense"),
    inventoryController.updateCategoryVisibility,
  );
  router.get(
    "/inventory/item-visibility",
    auth,
    requireManagerOrAdmin,
    permit("add-expense"),
    inventoryController.getItemVisibilityList,
  );
  router.put(
    "/inventory/item-visibility",
    auth,
    requireManagerOrAdmin,
    permit("add-expense"),
    inventoryController.updateItemVisibility,
  );
  router.get(
    "/inventory/preferences",
    auth,
    requireManagerOrAdmin,
    permit("add-expense"),
    inventoryController.getPreferences,
  );
  router.put(
    "/inventory/preferences",
    auth,
    requireManagerOrAdmin,
    permit("add-expense"),
    inventoryController.updatePreferences,
  );
  router.put(
    "/inventory/pin",
    auth,
    requireManagerOrAdmin,
    permit("add-expense"),
    inventoryController.togglePin,
  );
  router.get(
    "/inventory/recipe-categories",
    auth,
    requireManagerOrAdmin,
    permit("add-expense"),
    inventoryController.getRecipeCategories,
  );
  router.put(
    "/inventory/recipe-categories",
    auth,
    requireManagerOrAdmin,
    permit("add-expense"),
    inventoryController.updateRecipeCategoryFlag,
  );
  router.get(
    "/inventory/today-recipes",
    auth,
    requireManagerOrAdmin,
    permit("add-expense"),
    inventoryController.getTodayDietChartRecipes,
  );
  router.get(
    "/inventory/recipe-last-stock-out",
    auth,
    requireManagerOrAdmin,
    permit("add-expense"),
    inventoryController.getRecipeLastStockOut,
  );
  router.get(
    "/inventory/diet-chart-stock-outs",
    auth,
    requireManagerOrAdmin,
    permit("add-expense"),
    inventoryController.getDietChartStockOuts,
  );
  router.get(
    "/inventory/food-chart-stock-outs",
    auth,
    requireManagerOrAdmin,
    permit("add-expense"),
    inventoryController.getDietChartStockOuts,
  );
  router.post(
    "/inventory/recipe-stock-out-batch",
    auth,
    requireManagerOrAdmin,
    permit("add-expense"),
    inventoryController.batchRecipeStockOut,
  );
  router.get("/marketing-locations", auth, marketingController.listLocations);
  router.post(
    "/marketing-locations",
    auth,
    requireManagerOrAdmin,
    marketingController.createLocation,
  );
  router.post(
    "/marketing-locations/track-selection",
    auth,
    marketingController.trackLocationSelection,
  );
  router.put(
    "/marketing-locations/:id",
    auth,
    requireManagerOrAdmin,
    marketingController.updateLocation,
  );
  router.put(
    "/marketing-locations/:id/marketing-weekdays",
    auth,
    marketingController.updateLocationMarketingWeekdays,
  );
  router.delete(
    "/marketing-locations/:id",
    auth,
    requireManagerOrAdmin,
    marketingController.deleteLocation,
  );
  router.post("/marketing-list/send-email", marketingController.sendScheduledEmail);

  return router;
}
