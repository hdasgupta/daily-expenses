import { Router } from "express";
import multer from "multer";
import * as authController from "../controllers/authController.js";
import * as survivorController from "../controllers/survivorController.js";
import * as masterDataController from "../controllers/masterDataController.js";
import * as ingredientMappingController from "../controllers/ingredientMappingController.js";
import * as itemEquivalenceController from "../controllers/itemEquivalenceController.js";
import * as expenseController from "../controllers/expenseController.js";
import * as paginationController from "../controllers/paginationController.js";
import * as userController from "../controllers/userController.js";
import * as reportController from "../controllers/reportController.js";
import * as dashboardController from "../controllers/dashboardController.js";
import * as priceTrendController from "../controllers/priceTrendController.js";
import * as orderFrequencyController from "../controllers/orderFrequencyController.js";
import * as recipeFrequencyController from "../controllers/recipeFrequencyController.js";
import * as weeklyRecipeCostController from "../controllers/weeklyRecipeCostController.js";
import * as inventoryController from "../controllers/inventoryController.js";
import * as survivorMonthlyReportController from "../controllers/survivorMonthlyReportController.js";
import * as bulkUploadController from "../controllers/bulkUploadController.js";
import * as jobStatusController from "../controllers/jobStatusController.js";
import * as scheduledReportController from "../controllers/scheduledReportController.js";
import * as marketingController from "../controllers/marketingController.js";
import * as dietChartController from "../controllers/dietChartController.js";
import { auth, permit, permitAny, indiaTimezoneOnly } from "../middleware/auth.js";
import { checkDbConnection } from "../db/index.js";

export function createRouter(maxUploadBytes) {
  const router = Router();
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxUploadBytes },
  });

  router.get("/health", (req, res) =>
    res.json({
      ok: true,
      status: "alive",
      uptimeSeconds: Math.round(process.uptime()),
      pid: process.pid,
    }),
  );

  router.get("/health/ready", async (req, res) => {
    const startedAt = Date.now();

    if (!req.app.locals.ready) {
      return res.status(503).json({
        ok: false,
        status: req.app.locals.starting ? "starting" : "unavailable",
        error: req.app.locals.startupError || "Backend is still starting",
        uptimeSeconds: Math.round(process.uptime()),
      });
    }

    const db = await checkDbConnection();
    if (!db.ok) {
      return res.status(503).json({
        ok: false,
        status: "database-unavailable",
        error: "Database is temporarily unavailable",
        dbDurationMs: db.durationMs,
        durationMs: Date.now() - startedAt,
      });
    }

    return res.json({
      ok: true,
      status: "ready",
      uptimeSeconds: Math.round(process.uptime()),
      dbDurationMs: db.durationMs,
      durationMs: Date.now() - startedAt,
    });
  });

  // Allow both Vercel Cron (GET) and the frontend background heartbeat (POST)
  // to trigger due scheduled jobs regardless of active page or caller timezone header.
  router.get("/scheduler/tick", jobStatusController.tick);
  router.post("/scheduler/tick", jobStatusController.tick);

  router.use(indiaTimezoneOnly);

  router.post("/auth/login", authController.loginController);
  router.post("/auth/request-reset", authController.requestResetController);
  router.post("/auth/reset-password", authController.resetPasswordController);
  router.get("/me", auth, authController.meController);
  router.put("/me/last-page", auth, authController.updateLastPageController);
  router.get("/me/ui-preferences", auth, authController.getUiPreferencesController);
  router.put("/me/ui-preferences", auth, authController.updateUiPreferencesController);

  router.get("/pagination/:module", auth, paginationController.get);
  router.put("/pagination/:module", auth, paginationController.save);

  router.get("/meta/categories", auth, masterDataController.metaCategories);
  router.get("/recipe-master/preferences", auth, dietChartController.getRecipeMasterPreferences);
  router.put("/recipe-master/preferences", auth, dietChartController.saveRecipeMasterPreferences);
  router.get("/recipes", auth, dietChartController.listRecipes);
  router.get("/recipes/youtube-search", auth, dietChartController.searchRecipeYouTube);
  router.post("/recipes/youtube-unmatch", auth, dietChartController.unmatchRecipeYouTube);
  router.put("/recipes/feedback", auth, dietChartController.updateRecipeFeedback);
  router.post("/recipes", auth, dietChartController.createRecipe);
  router.put("/recipes/:id", auth, dietChartController.updateRecipe);
  router.delete("/recipes/:id", auth, dietChartController.deleteRecipe);
  router.get("/food-chart", auth, dietChartController.listFoodChart);
  router.post("/food-chart", auth, dietChartController.addFoodChartEntry);
  router.post("/food-chart/auto-add", auth, dietChartController.autoAddFoodChartRecipes);
  router.get("/food-chart/week-status", auth, dietChartController.getFoodChartWeekStatus);
  router.post("/food-chart/auto-add-week", auth, dietChartController.autoAddWeeklyFoodChartRecipes);
  router.post("/food-chart/weekly-pdf", auth, dietChartController.exportWeeklyFoodChartPdf);
  router.put("/food-chart/:id", auth, dietChartController.updateFoodChartEntry);
  router.delete("/food-chart", auth, dietChartController.resetFoodChartEntries);
  router.delete("/food-chart/:id", auth, dietChartController.removeFoodChartEntry);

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
  router.post("/marketing-list/:id/purchased", auth, marketingController.markPurchased);
  router.post("/marketing-list/purchased-bulk", auth, marketingController.markPurchasedBulk);
  router.post("/marketing-list/remove-bulk", auth, marketingController.removeItemsBulk);
  router.post("/marketing-list/change-date-bulk", auth, marketingController.changeDateBulk);

  router.get("/inventory", auth, permit("add-expense"), inventoryController.listBalances);
  router.post("/inventory", auth, permit("add-expense"), inventoryController.handleInventoryAction);
  router.get(
    "/inventory/transactions",
    auth,
    permit("add-expense"),
    inventoryController.listTransactions,
  );
  router.post(
    "/inventory/transactions",
    auth,
    permit("add-expense"),
    inventoryController.addTransaction,
  );
  router.delete(
    "/inventory/transactions/:id",
    auth,
    permit("add-expense"),
    inventoryController.deleteStockOut,
  );
  router.put(
    "/inventory/reorder-level",
    auth,
    permit("add-expense"),
    inventoryController.saveReorderLevel,
  );
  router.post(
    "/inventory/sync-purchases",
    auth,
    permit("add-expense"),
    inventoryController.syncPurchases,
  );
  router.post(
    "/inventory/deduct-food-chart",
    auth,
    permit("add-expense"),
    inventoryController.deductFoodChart,
  );
  router.put(
    "/inventory/category-visibility",
    auth,
    permit("add-expense"),
    inventoryController.updateCategoryVisibility,
  );
  router.get(
    "/inventory/item-visibility",
    auth,
    permit("add-expense"),
    inventoryController.getItemVisibilityList,
  );
  router.put(
    "/inventory/item-visibility",
    auth,
    permit("add-expense"),
    inventoryController.updateItemVisibility,
  );
  router.get(
    "/inventory/preferences",
    auth,
    permit("add-expense"),
    inventoryController.getPreferences,
  );
  router.put(
    "/inventory/preferences",
    auth,
    permit("add-expense"),
    inventoryController.updatePreferences,
  );
  router.put("/inventory/pin", auth, permit("add-expense"), inventoryController.togglePin);
  router.get("/inventory/recipe-categories", auth, permit("add-expense"), inventoryController.getRecipeCategories);
  router.put("/inventory/recipe-categories", auth, permit("add-expense"), inventoryController.updateRecipeCategoryFlag);
  router.get("/inventory/today-recipes", auth, permit("add-expense"), inventoryController.getTodayFoodChartRecipes);
  router.get("/inventory/recipe-last-stock-out", auth, permit("add-expense"), inventoryController.getRecipeLastStockOut);
  router.get("/inventory/food-chart-stock-outs", auth, permit("add-expense"), inventoryController.getFoodChartStockOuts);
  router.post("/inventory/recipe-stock-out-batch", auth, permit("add-expense"), inventoryController.batchRecipeStockOut);
  router.get("/marketing-locations", auth, marketingController.listLocations);
  router.post("/marketing-locations", auth, marketingController.createLocation);
  router.post(
    "/marketing-locations/track-selection",
    auth,
    marketingController.trackLocationSelection,
  );
  router.put("/marketing-locations/:id", auth, marketingController.updateLocation);
  router.delete("/marketing-locations/:id", auth, marketingController.deleteLocation);
  router.post("/marketing-list/send-email", marketingController.sendScheduledEmail);
  router.get("/meta/units", auth, masterDataController.metaUnits);
  router.get("/meta/items/:categoryId", auth, masterDataController.metaItems);
  router.get("/meta/survivors", auth, survivorController.meta);
  router.get("/pincode/:pincode", auth, survivorController.pincode);

  router.get("/survivors", auth, permit("add-survivor"), survivorController.list);
  router.post("/survivors", auth, permit("add-survivor"), survivorController.create);
  router.put("/survivors/:id", auth, permit("add-survivor"), survivorController.update);
  router.delete("/survivors/:id", auth, permit("add-survivor"), survivorController.remove);

  router.get("/categories", auth, permit("add-item"), masterDataController.categories);
  router.post("/categories", auth, permit("add-item"), masterDataController.addCategory);
  router.put("/categories/:id", auth, permit("add-item"), masterDataController.updateCategory);
  router.delete("/categories/:id", auth, permit("add-item"), masterDataController.removeCategory);
  router.get("/items", auth, permit("add-item"), masterDataController.items);
  router.post("/items", auth, permit("add-item"), masterDataController.addItem);
  router.put("/items/:id", auth, permit("add-item"), masterDataController.updateItem);
  router.delete("/items/:id", auth, permit("add-item"), masterDataController.removeItem);
  router.get(
    "/ingredient-mappings",
    auth,
    permit("add-item"),
    ingredientMappingController.getIngredientMappings,
  );
  router.get(
    "/ingredient-mappings/skipped",
    auth,
    ingredientMappingController.listSkippedIngredients,
  );
  router.post(
    "/ingredient-mappings/auto-map",
    auth,
    permit("add-item"),
    ingredientMappingController.autoMapIngredients,
  );
  router.put(
    "/ingredient-mappings/category-visibility",
    auth,
    permit("add-item"),
    ingredientMappingController.updateCategoryVisibility,
  );
  router.put(
    "/ingredient-mappings",
    auth,
    permit("add-item"),
    ingredientMappingController.saveIngredientMapping,
  );
  router.put(
    "/ingredient-mappings/:ingredientKey",
    auth,
    permit("add-item"),
    ingredientMappingController.saveIngredientMapping,
  );
  router.get("/similar-items", auth, permit("add-item"), itemEquivalenceController.getSimilarItems);
  router.post(
    "/similar-items",
    auth,
    permit("add-item"),
    itemEquivalenceController.createSimilarItemGroup,
  );
  router.put(
    "/similar-items/:id",
    auth,
    permit("add-item"),
    itemEquivalenceController.updateSimilarItemGroup,
  );
  router.delete(
    "/similar-items/:id",
    auth,
    permit("add-item"),
    itemEquivalenceController.removeSimilarItemGroup,
  );
  router.get("/units", auth, permit("add-unit"), masterDataController.units);
  router.post("/units", auth, permit("add-unit"), masterDataController.addUnit);
  router.put("/units/:id", auth, permit("add-unit"), masterDataController.updateUnit);
  router.delete("/units/:id", auth, permit("add-unit"), masterDataController.removeUnit);

  router.get("/expenses", auth, permit("add-expense"), expenseController.list);
  router.post("/expenses", auth, permit("add-expense"), expenseController.create);
  router.put("/expenses/:id", auth, permit("add-expense"), expenseController.update);
  router.delete("/expenses/:id", auth, permit("add-expense"), expenseController.remove);
  router.post(
    "/expenses/:id/proof",
    auth,
    permit("add-expense"),
    upload.single("proof"),
    expenseController.uploadProof,
  );
  router.get(
    "/expenses/proofs/duplicate-pdfs",
    auth,
    permit("add-expense"),
    expenseController.listDuplicatePdfProofs,
  );
  router.post(
    "/expenses/proofs/deduplicate-pdfs",
    auth,
    permit("add-expense"),
    expenseController.removeDuplicatePdfProofs,
  );
  router.get("/expenses/:id/proof-url", auth, permit("add-expense"), expenseController.proofUrl);
  router.get(
    "/expenses/:id/proof-file",
    auth,
    permitAny(["add-expense", "report", "dashboard", "marketing-list"]),
    expenseController.proofFile,
  );

  router.post(
    "/bulk-upload/expenses",
    auth,
    permit("bulk-upload-expenses"),
    upload.single("file"),
    bulkUploadController.expenses,
  );
  router.post(
    "/bulk-upload/categories-items",
    auth,
    permit("bulk-upload-categories-items"),
    upload.single("file"),
    bulkUploadController.categoriesItems,
  );

  router.post("/reports/query", auth, permit("report"), reportController.query);
  router.post("/reports/drilldown", auth, permit("report"), reportController.drilldown);
  router.get("/reports/preferences", auth, permit("report"), reportController.getPreference);
  router.put("/reports/preferences", auth, permit("report"), reportController.savePreference);
  router.post("/reports/export-pdf", auth, permit("report"), reportController.exportPdf);
  router.get(
    "/survivor-monthly-report",
    auth,
    permit("report"),
    survivorMonthlyReportController.getMonthlyReport,
  );
  router.post(
    "/survivor-monthly-report/pdf",
    auth,
    permit("report"),
    survivorMonthlyReportController.exportMonthlyReportPdf,
  );
  router.post("/reports/email-pdf", auth, permit("report"), reportController.emailReport);
  router.post("/reports/schedule-email", auth, permit("report"), reportController.scheduleEmail);
  router.delete(
    "/reports/schedule-email/:id",
    auth,
    permit("job-status"),
    reportController.removeScheduledEmail,
  );
  router.get("/report-selections", auth, permit("report"), reportController.selections);
  router.post("/report-selections", auth, permit("report"), reportController.save);
  router.delete("/report-selections/:id", auth, permit("report"), reportController.remove);
  router.get(
    "/report-selections/:id/shareable-users",
    auth,
    permit("report"),
    reportController.shareableUsers,
  );
  router.put("/report-selections/:id/share", auth, permit("report"), reportController.share);
  router.delete(
    "/report-selections/:id/share/me",
    auth,
    permit("report"),
    reportController.unshareMe,
  );

  router.get("/dashboard/overview", auth, permit("dashboard"), dashboardController.overview);
  router.get("/price-trend", auth, permit("dashboard"), priceTrendController.getPriceTrend);
  router.get(
    "/price-trend/items",
    auth,
    permit("dashboard"),
    priceTrendController.getItemsWithData,
  );
  router.get(
    "/price-trend/smart-unit",
    auth,
    permit("dashboard"),
    priceTrendController.getSmartUnit,
  );
  router.get(
    "/price-trend/preferences",
    auth,
    permit("dashboard"),
    priceTrendController.getPreferences,
  );
  router.put(
    "/price-trend/preferences",
    auth,
    permit("dashboard"),
    priceTrendController.savePreferences,
  );
  router.get(
    "/order-frequency",
    auth,
    permit("dashboard"),
    orderFrequencyController.getOrderFrequency,
  );
  router.get(
    "/order-frequency/items",
    auth,
    permit("dashboard"),
    orderFrequencyController.getItemsWithData,
  );
  router.get(
    "/order-frequency/preferences",
    auth,
    permit("dashboard"),
    orderFrequencyController.getPreferences,
  );
  router.put(
    "/order-frequency/preferences",
    auth,
    permit("dashboard"),
    orderFrequencyController.savePreferences,
  );
  router.get(
    "/recipe-frequency",
    auth,
    permit("dashboard"),
    recipeFrequencyController.getRecipeFrequency,
  );
  router.get(
    "/recipe-frequency/items",
    auth,
    permit("dashboard"),
    recipeFrequencyController.getItemsWithData,
  );
  router.get(
    "/recipe-frequency/preferences",
    auth,
    permit("dashboard"),
    recipeFrequencyController.getPreferences,
  );
  router.put(
    "/recipe-frequency/preferences",
    auth,
    permit("dashboard"),
    recipeFrequencyController.savePreferences,
  );
  router.get(
    "/weekly-recipe-cost",
    auth,
    permit("dashboard"),
    weeklyRecipeCostController.getWeeklyRecipeCostReport,
  );
  router.get(
    "/weekly-recipe-cost/special-mapping",
    auth,
    permit("dashboard"),
    weeklyRecipeCostController.getSpecialMapping,
  );
  router.put(
    "/weekly-recipe-cost/special-mapping",
    auth,
    permit("dashboard"),
    weeklyRecipeCostController.saveSpecialMapping,
  );
  router.post("/dashboard/query", auth, permit("dashboard"), dashboardController.queryReport);
  router.get(
    "/dashboard/filters/:reportKey",
    auth,
    permit("dashboard"),
    dashboardController.getFilters,
  );
  router.put(
    "/dashboard/filters/:reportKey",
    auth,
    permit("dashboard"),
    dashboardController.saveFilters,
  );
  router.get(
    "/dashboard/filter-presets",
    auth,
    permit("dashboard"),
    dashboardController.listFilterPresets,
  );
  router.post(
    "/dashboard/filter-presets",
    auth,
    permit("dashboard"),
    dashboardController.saveFilterPreset,
  );
  router.delete(
    "/dashboard/filter-presets/:id",
    auth,
    permit("dashboard"),
    dashboardController.deleteFilterPreset,
  );

  router.get("/job-status", auth, permit("job-status"), jobStatusController.status);
  router.get("/scheduled-reports", auth, permit("job-status"), scheduledReportController.list);
  router.get(
    "/scheduled-reports/recipients",
    auth,
    permit("job-status"),
    scheduledReportController.recipients,
  );
  router.post("/scheduled-reports", auth, permit("job-status"), scheduledReportController.create);
  router.put(
    "/scheduled-reports/:id",
    auth,
    permit("job-status"),
    scheduledReportController.update,
  );
  router.delete(
    "/scheduled-reports/:id",
    auth,
    permit("job-status"),
    scheduledReportController.remove,
  );

  router.get("/roles", auth, permit("add-user"), userController.roles);
  router.get("/users", auth, permit("add-user"), userController.list);
  router.post("/users", auth, permit("add-user"), userController.create);
  router.put("/users/:id", auth, permit("add-user"), userController.update);
  router.delete("/users/:id", auth, permit("add-user"), userController.remove);

  return router;
}
