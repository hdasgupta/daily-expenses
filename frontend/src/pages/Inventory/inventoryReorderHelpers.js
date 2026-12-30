/**
 * @file frontend/src/pages/Inventory/inventoryReorderHelpers.js
 * @description Normalizes reorder threshold payloads and variance deltas for Inventory.
 */

export function normalizeReorderLevel(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round(num * 100) / 100;
}

export function computeReorderDelta(quantity, reorderLevel) {
  const qty = Number(quantity) || 0;
  const reorder = normalizeReorderLevel(reorderLevel);
  return Math.round((qty - reorder) * 100) / 100;
}
