/**
 * @file frontend/src/pages/RecipeMaster/recipeMasterUiDefaults.js
 * @description Default page size and visible recipe batch limits for RecipeMaster.
 */

export const RECIPE_MASTER_LIMITS = Object.freeze({
  initialVisibleCount: 24,
  visibleStepCount: 24,
  defaultPrefs: { sortBy: "name_asc", region: "", category: "", meal: "" },
});
