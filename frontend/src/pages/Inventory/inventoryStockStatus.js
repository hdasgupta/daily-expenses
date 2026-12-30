/**
 * @file frontend/src/pages/Inventory/inventoryStockStatus.js
 * @description Low-stock and reorder threshold helpers for Inventory rows.
 */

export function getInventoryStockStatus(row) {
  if (!row || typeof row !== "object") return "ok";
  const qty = Number(row.quantity ?? row.balance ?? 0);
  const reorder = Number(row.reorder_level ?? row.reorderLevel ?? 0);
  if (!Number.isFinite(qty) || qty <= 0) return "out";
  if (Number.isFinite(reorder) && reorder > 0 && qty <= reorder) return "low";
  return "ok";
}
