/**
 * @file frontend/src/lib/ingredientStockStatus.js
 * @description Resolves ingredient stock status from ingredient metadata maps.
 */

export function resolveIngredientStockStatus(ingredientName, ingredientMeta = {}) {
  const key = String(ingredientName || "").trim().toLowerCase();
  if (!key) return null;
  const skipped = ingredientMeta?.skippedMap?.[key];
  if (skipped) {
    return { status: "skipped", label: "Skipped", reason: skipped.reason || "" };
  }
  const mapped = ingredientMeta?.mappedMap?.[key];
  if (mapped) {
    return {
      status: mapped.inStock ? "in_stock" : "low_stock",
      label: mapped.inStock ? "In stock" : "Check stock",
      itemName: mapped.itemName || "",
    };
  }
  return null;
}
