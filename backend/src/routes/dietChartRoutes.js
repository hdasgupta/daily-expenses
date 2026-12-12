import { Router } from "express";
import * as masterDataController from "../controllers/masterDataController.js";
import * as dietChartController from "../controllers/dietChartController.js";
import { auth } from "../middleware/auth.js";

export function createDietChartRouter() {
  const router = Router();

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

  return router;
}
