/**
 * @file frontend/src/pages/Inventory/inventoryTxnTypes.js
 * @description Transaction type constants and validation helpers for Inventory.
 */

export const INVENTORY_TXN_TYPES = Object.freeze({
  stockOut: "stock_out",
  adjustment: "adjustment",
  purchase: "purchase",
});

export function normalizeInventoryTxnType(value) {
  return value === INVENTORY_TXN_TYPES.adjustment
    ? INVENTORY_TXN_TYPES.adjustment
    : INVENTORY_TXN_TYPES.stockOut;
}
