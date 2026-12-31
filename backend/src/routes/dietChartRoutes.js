/**
 * @file backend/src/routes/dietChartRoutes.js
 * @description Express route definitions for Diet Chart Routes.
 * @exports createDietChartRouter
 */

import { Router } from "express";
import * as masterDataController from "../controllers/masterDataController.js";
import * as dietChartController from "../controllers/dietChartController.js";
import * as recipeRequestController from "../controllers/recipeRequestController.js";
import { auth, requireManagerOrAdmin } from "../middleware/auth.js";

export function createDietChartRouter() {
  const router = Router();

  router.get("/meta/categories", auth, masterDataController.metaCategories);
  router.get("/recipe-master/preferences", auth, dietChartController.getRecipeMasterPreferences);
  router.put("/recipe-master/preferences", auth, dietChartController.saveRecipeMasterPreferences);
  router.get("/recipes", auth, dietChartController.listRecipes);
  router.get("/recipes/youtube-search", auth, dietChartController.searchRecipeYouTube);
  router.post("/recipes/youtube-unmatch", auth, dietChartController.unmatchRecipeYouTube);
  router.put(
    "/recipes/feedback",
    auth,
    requireManagerOrAdmin,
    dietChartController.updateRecipeFeedback,
  );
  router.post("/recipes", auth, dietChartController.createRecipe);
  router.put("/recipes/:id", auth, dietChartController.updateRecipe);
  router.delete("/recipes/:id", auth, dietChartController.deleteRecipe);
  router.get("/diet-chart", auth, dietChartController.listDietChart);
  router.post("/diet-chart", auth, dietChartController.addDietChartEntry);
  router.post("/diet-chart/auto-add", auth, dietChartController.autoAddDietChartRecipes);
  router.get("/diet-chart/week-status", auth, dietChartController.getDietChartWeekStatus);
  router.post("/diet-chart/auto-add-week", auth, dietChartController.autoAddWeeklyDietChartRecipes);
  router.post("/diet-chart/zero-waste-preview", auth, dietChartController.previewZeroWasteWeeklyMenu);
  router.post("/diet-chart/zero-waste-apply", auth, dietChartController.applyZeroWasteWeeklyMenu);
  router.post("/diet-chart/weekly-pdf", auth, dietChartController.exportWeeklyDietChartPdf);
  router.post("/diet-chart/weekly-html", auth, dietChartController.exportWeeklyDietChartHtml);
  router.post(
    "/diet-chart/recipes-excel",
    auth,
    requireManagerOrAdmin,
    dietChartController.exportDietChartRecipeExcel,
  );
  router.post(
    "/diet-chart/recipes-html",
    auth,
    requireManagerOrAdmin,
    dietChartController.exportDietChartRecipeHtml,
  );
  router.put("/diet-chart/:id", auth, dietChartController.updateDietChartEntry);
  router.delete("/diet-chart", auth, dietChartController.resetDietChartEntries);
  router.delete("/diet-chart/:id", auth, dietChartController.removeDietChartEntry);
  router.post("/diet-chart/restore-bulk", auth, dietChartController.restoreDietChartEntriesBulk);
  router.post("/diet-chart/:id/restore", auth, dietChartController.restoreDietChartEntry);
  router.get("/food-chart", auth, dietChartController.listDietChart);
  router.post("/food-chart", auth, dietChartController.addDietChartEntry);
  router.post("/food-chart/auto-add", auth, dietChartController.autoAddDietChartRecipes);
  router.get("/food-chart/week-status", auth, dietChartController.getDietChartWeekStatus);
  router.post("/food-chart/auto-add-week", auth, dietChartController.autoAddWeeklyDietChartRecipes);
  router.post("/food-chart/zero-waste-preview", auth, dietChartController.previewZeroWasteWeeklyMenu);
  router.post("/food-chart/zero-waste-apply", auth, dietChartController.applyZeroWasteWeeklyMenu);
  router.post("/food-chart/weekly-pdf", auth, dietChartController.exportWeeklyDietChartPdf);
  router.post("/food-chart/weekly-html", auth, dietChartController.exportWeeklyDietChartHtml);
  router.post(
    "/food-chart/recipes-excel",
    auth,
    requireManagerOrAdmin,
    dietChartController.exportDietChartRecipeExcel,
  );
  router.post(
    "/food-chart/recipes-html",
    auth,
    requireManagerOrAdmin,
    dietChartController.exportDietChartRecipeHtml,
  );
  router.put("/food-chart/:id", auth, dietChartController.updateDietChartEntry);
  router.delete("/food-chart", auth, dietChartController.resetDietChartEntries);
  router.delete("/food-chart/:id", auth, dietChartController.removeDietChartEntry);
  router.post("/food-chart/restore-bulk", auth, dietChartController.restoreDietChartEntriesBulk);
  router.post("/food-chart/:id/restore", auth, dietChartController.restoreDietChartEntry);

  router.get("/recipe-requests", auth, recipeRequestController.listRecipeRequests);
  router.get(
    "/recipe-requests/pending-alerts",
    auth,
    requireManagerOrAdmin,
    recipeRequestController.getPendingRecipeRequestAlerts,
  );
  router.get(
    "/recipe-requests/today-availability",
    auth,
    recipeRequestController.getTodayDietTimingAvailability,
  );
  router.post("/recipe-requests", auth, recipeRequestController.createRecipeRequest);
  router.patch(
    "/recipe-requests/:id/acknowledge",
    auth,
    requireManagerOrAdmin,
    recipeRequestController.acknowledgeRecipeRequest,
  );
  router.patch(
    "/recipe-requests/:id/reject",
    auth,
    requireManagerOrAdmin,
    recipeRequestController.rejectRecipeRequest,
  );
  router.delete("/recipe-requests/:id", auth, recipeRequestController.deleteRecipeRequest);

  return router;
}
