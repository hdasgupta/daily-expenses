/**
 * @file frontend/src/pages/RecipeMaster/recipeMasterUsage.js
 * @description Normalizes recipe usage count maps and resolves per-recipe counts.
 */

export function normalizeUsageCounts(raw) {
  if (!raw || typeof raw !== "object") return {};
  const out = {};
  for (const [key, val] of Object.entries(raw)) {
    const num = Number(val);
    if (key && Number.isFinite(num) && num > 0) out[String(key)] = Math.floor(num);
  }
  return out;
}

export function getRecipeUsageCountFromMap(countsMap, recipeId) {
  if (!countsMap || recipeId == null) return 0;
  return Number(countsMap[String(recipeId)] || 0);
}
