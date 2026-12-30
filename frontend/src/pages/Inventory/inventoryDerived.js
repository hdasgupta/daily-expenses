/**
 * @file frontend/src/pages/Inventory/inventoryDerived.js
 * @description Pure memoization helpers for Inventory categories, stock lookups, and offline transaction rows.
 */

export function buildRecipeCategoryIdSet(recipeCategories = []) {
  return new Set((recipeCategories || []).map((c) => String(c.id)));
}

export function buildStockMaps(allBalances = []) {
  const byItemId = new Map();
  const locationCounts = new Map();
  for (const row of allBalances || []) {
    const key = String(row.item_id ?? row.itemId ?? "");
    if (key) byItemId.set(key, row);
    const locKey = String(row.location_id ?? row.locationId ?? "global");
    locationCounts.set(locKey, (locationCounts.get(locKey) || 0) + 1);
  }
  return { stockByItemId: byItemId, stockLocationCounts: locationCounts };
}
