/**
 * @file frontend/src/pages/RecipeMaster/recipeMasterKeys.js
 * @description Normalizes recipe identifiers and ingredient filter keys for RecipeMaster.
 */

export function normalizeRecipeKey(recipe) {
  if (!recipe || typeof recipe !== "object") return "";
  return String(recipe.id ?? recipe.slug ?? recipe.title ?? "").trim();
}

export function normalizeIngredientKey(name) {
  return String(name || "").trim().toLowerCase();
}
