/**
 * @file frontend/src/pages/Inventory/inventoryShareHelpers.js
 * @description Formats low-stock inventory items into shareable WhatsApp summaries.
 */

export function formatLowStockShareText(rows = [], locationLabel = "") {
  const list = Array.isArray(rows) ? rows : [];
  const header = locationLabel ? `Low Stock Alert (${locationLabel})` : "Low Stock Alert";
  if (!list.length) return `${header}: All tracked items are within thresholds.`;
  const lines = list.map((r) => {
    const name = r.item_name || r.name || "Item";
    const qty = r.quantity ?? r.balance ?? 0;
    const unit = r.unit || "";
    return `- ${name}: ${qty}${unit ? ` ${unit}` : ""}`;
  });
  return `${header}\n${lines.join("\n")}`;
}
