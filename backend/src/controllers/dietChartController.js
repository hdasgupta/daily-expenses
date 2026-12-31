/**
 * @file backend/src/controllers/dietChartController.js
 * @description Barrel re-exporting modularized diet chart, recipe catalog, auto-add, and export controllers.
 */

export {
  listRecipes,
  createRecipe,
  updateRecipe,
  deleteRecipe,
} from "./dietChart/recipeCatalog.js";

export {
  listDietChart,
  addDietChartEntry,
  updateDietChartEntry,
  removeDietChartEntry,
  resetDietChartEntries,
} from "./dietChart/dietChartCrud.js";

export {
  restoreDietChartEntry,
  restoreDietChartEntriesBulk,
  getRecipeMasterPreferences,
  saveRecipeMasterPreferences,
  searchRecipeYouTube,
  unmatchRecipeYouTube,
  updateRecipeFeedback,
} from "./dietChart/dietChartRestoreAndMeta.js";

export {
  autoAddDietChartRecipes,
  getDietChartWeekStatus,
  autoAddWeeklyDietChartRecipes,
} from "./dietChart/dietChartAutoAdd.js";

export {
  previewZeroWasteWeeklyMenu,
  applyZeroWasteWeeklyMenu,
} from "./dietChart/zeroWasteAutoMenu.js";

export {
  exportWeeklyDietChartPdf,
  exportDietChartRecipeExcel,
  exportDietChartRecipeHtml,
  exportWeeklyDietChartHtml,
} from "./dietChart/dietChartExports.js";
