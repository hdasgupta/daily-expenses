/**
 * @file backend/src/services/inventoryService.js
 * @description Barrel re-exporting modularized inventory, stock-out, projection, coverage, and reminder services.
 */

export { ensureInventorySchema } from "./inventory/inventoryUnitsAndSchema.js";

export {
  listInventoryBalances,
  updateReorderLevel,
} from "./inventory/inventoryBalances.js";

export { listInventoryTransactions } from "./inventory/inventoryTransactionsList.js";

export {
  recordInventoryTransaction,
  autoRecordPurchaseStockIn,
  syncRecentPurchasesToInventory,
} from "./inventory/inventoryTransactionsWrite.js";

export {
  deductDietChartDayFromInventory,
  setCategoryInventoryVisibility,
  listItemsVisibility,
  setItemInventoryVisibility,
  deleteTodayStockOutTransaction,
  restoreStockOutTransaction,
} from "./inventory/inventoryVisibilityAndDelete.js";

export {
  getInventoryUserPreferences,
  saveInventoryUserPreferences,
  setInventoryBalancePin,
  listRecipeCategories,
  setCategoryRecipeFlag,
  listDietChartRecipesForDate,
} from "./inventory/inventoryPreferences.js";

export {
  getPlannedStockOutForRecipe,
  savePlannedStockOutForRecipe,
} from "./inventory/recipePlannedStockOut.js";

export { getLastStockOutForRecipe } from "./inventory/recipeLastStockOut.js";

export {
  listDietChartStockOuts,
  getPastSevenDaysMissingStockOutRecipes,
} from "./inventory/dietChartStockOuts.js";

export { getWeeklyRecipeStockProjection } from "./inventory/weeklyRecipeProjection.js";

export {
  listStockOutReminderSchedules,
  saveStockOutReminderSchedules,
  deleteStockOutReminderSchedules,
  getTodayStockOutReminder,
} from "./inventory/stockOutReminders.js";

export { getDietChartStockCoverage } from "./inventory/dietChartStockCoverage.js";
