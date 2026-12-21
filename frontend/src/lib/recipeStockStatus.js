/**
 * @file frontend/src/lib/recipeStockStatus.js
 * @description Frontend helper library for Recipe Stock Status.
 * @exports resolveIngredientStockStatus
 */

export function resolveIngredientStockStatus({
  mapped,
  ingKey,
  stockStatusByItemId = {},
  stockStatusByItemName = {},
  inStockItemIdSet = null,
  inStockItemNameSet = null,
}) {
  const mappedIdKey = mapped?.itemId ? String(mapped.itemId) : "";
  const mappedNameKey = String(mapped?.itemName || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
  const statusInfo =
    (mappedIdKey && stockStatusByItemId?.[mappedIdKey]) ||
    (mappedNameKey && stockStatusByItemName?.[mappedNameKey]) ||
    stockStatusByItemName?.[ingKey] ||
    null;

  if (statusInfo) {
    if (statusInfo.status === "low_stock") return "low_stock";
    if (statusInfo.status === "out_of_stock") return "out_of_stock";
    if (statusInfo.status === "in_stock") return "in_stock";
    return Number(statusInfo.totalQty || 0) > 0 ? "in_stock" : "out_of_stock";
  }

  if (
    (mapped?.itemId && inStockItemIdSet?.has(Number(mapped.itemId))) ||
    (mappedNameKey && inStockItemNameSet?.has(mappedNameKey)) ||
    inStockItemNameSet?.has(ingKey)
  ) {
    return "in_stock";
  }

  return mapped?.itemName ? "out_of_stock" : null;
}
