/**
 * @file frontend/src/pages/RecipeMaster/recipeMasterSummary.js
 * @description Formats active filter summary labels for RecipeMaster.
 */

export function formatRecipeFilterSummary({ query = "", category = "", region = "", meal = "", ingredients = [] } = {}) {
  const parts = [];
  if (String(query).trim()) parts.push(`Search: "${String(query).trim()}"`);
  if (category) parts.push(`Category: ${category}`);
  if (region) parts.push(`Region: ${region}`);
  if (meal) parts.push(`Meal: ${meal}`);
  if (Array.isArray(ingredients) && ingredients.length) parts.push(`Ingredients: ${ingredients.length}`);
  return parts.join(" · ");
}
