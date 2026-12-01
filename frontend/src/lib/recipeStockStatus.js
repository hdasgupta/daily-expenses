export function resolveIngredientStockStatus({
  mapped,
  ingKey,
  stockStatusByItemId = {},
  stockStatusByItemName = {},
  inStockItemIdSet = null,
  inStockItemNameSet = null,
}) {
  const mappedIdKey = mapped?.itemId ? String(mapped.itemId) : "";
  const statusInfo =
    (mappedIdKey && stockStatusByItemId?.[mappedIdKey]) ||
    stockStatusByItemName?.[ingKey] ||
    null;

  if (statusInfo) {
    return Number(statusInfo.totalQty || 0) > 0 ||
      statusInfo.status === "in_stock" ||
      statusInfo.status === "low_stock"
      ? "in_stock"
      : "out_of_stock";
  }

  if (
    (mapped?.itemId && inStockItemIdSet?.has(Number(mapped.itemId))) ||
    inStockItemNameSet?.has(ingKey)
  ) {
    return "in_stock";
  }

  return mapped?.itemName ? "out_of_stock" : null;
}
