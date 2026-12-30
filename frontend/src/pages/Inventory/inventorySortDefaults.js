/**
 * @file frontend/src/pages/Inventory/inventorySortDefaults.js
 * @description Default sort keys and directions for Inventory balances and transactions.
 */

export const INVENTORY_SORT_DEFAULTS = Object.freeze({
  balances: { sortBy: "item_name", sortDir: "asc" },
  transactions: { sortBy: "txn_date", sortDir: "desc" },
});
