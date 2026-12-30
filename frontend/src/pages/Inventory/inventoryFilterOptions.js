/**
 * @file frontend/src/pages/Inventory/inventoryFilterOptions.js
 * @description Source labels, transaction labels, and stock filter option metadata for Inventory.
 */

export const INVENTORY_SOURCE_LABELS = Object.freeze({
  marketing: "Marketing",
  purchase: "Purchase",
  adjustment: "Adjustment",
  stock_out: "Stock Out",
});

export const INVENTORY_TXN_LABELS = Object.freeze({
  in: "Stock In",
  out: "Stock Out",
  adjustment: "Adjustment",
});
