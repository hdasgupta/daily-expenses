/**
 * @file frontend/src/pages/RecipeMaster/recipeMasterIngredients.js
 * @description Pure helpers for normalizing ingredient lists and checking stock overlap.
 */

export function normalizeIngredientNames(ingredients = []) {
  if (!Array.isArray(ingredients)) return [];
  return ingredients
    .map((ing) => (typeof ing === "string" ? ing : ing?.name || ing?.ingredient_name || ""))
    .map((s) => String(s).trim())
    .filter(Boolean);
}

export function countMatchedIngredients(ingredients = [], inStockSet = new Set()) {
  const names = normalizeIngredientNames(ingredients);
  let matched = 0;
  for (const n of names) {
    if (inStockSet.has(n.toLowerCase())) matched += 1;
  }
  return { total: names.length, matched };
}
