/**
 * @file frontend/src/lib/formatters.js
 * @description Shared currency (INR) and expense-type formatting helpers reused across frontend pages.
 * @exports money, moneyInr, formatExpenseType
 */

export function money(value) {
  return `₹${Number(value || 0).toFixed(2)}`;
}

export function moneyInr(value) {
  return `₹${Number(value || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatExpenseType(value) {
  const normalized = String(value || "")
    .trim()
    .toLowerCase();
  if (normalized === "online") return "Online";
  if (normalized === "cash") return "Cash";
  return value ? String(value) : "—";
}

export function formatInventoryAmount(qty, unitName = "") {
  const n = Number(qty);
  const formatted = Number.isFinite(n) ? (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.00$/, "")) : "0";
  const unit = String(unitName || "").trim();
  return unit ? `${formatted} ${unit}` : formatted;
}
