/**
 * @file frontend/src/pages/Events/eventsHelpers.js
 * @description Table-to-page name mapping, action badge styles, and timestamp formatting for Activities.
 */

export const TABLE_PAGE_NAMES = {
  marketing_list_items: "Marketing List",
  expenses: "Add Expenses",
  inventory_transactions: "Inventory",
  food_chart_entries: "Diet Chart",
};

export const ACTION_BADGE_STYLE = {
  ADD: { background: "rgba(34, 197, 94, 0.16)", color: "#4ade80", border: "1px solid rgba(34, 197, 94, 0.35)" },
  MODIFY: { background: "rgba(250, 204, 21, 0.16)", color: "#facc15", border: "1px solid rgba(250, 204, 21, 0.35)" },
  DELETE: { background: "rgba(248, 113, 113, 0.16)", color: "#f87171", border: "1px solid rgba(248, 113, 113, 0.35)" },
};

export function formatDateTime(value) {
  if (!value) return "—";
  try {
    return new Date(value).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      fractionalSecondDigits: 3,
      hour12: true,
    });
  } catch {
    return String(value);
  }
}

