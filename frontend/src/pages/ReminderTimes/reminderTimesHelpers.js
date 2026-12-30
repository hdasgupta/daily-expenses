/**
 * @file frontend/src/pages/ReminderTimes/reminderTimesHelpers.js
 * @description Reminder meal keys, labels, default times, and 12h time formatter.
 */

export const MEALS = [
  "Breakfast",
  "Lunch",
  "Evening Snacks",
  "Dinner",
  "Marketing List",
  "Pinned Low Stock",
  "No Recipes",
];
export const REMINDER_LABELS = {
  Breakfast: "Breakfast Stock Out",
  Lunch: "Lunch Stock Out",
  "Evening Snacks": "Evening Snacks Stock Out",
  Dinner: "Dinner Stock Out",
  "Marketing List": "Marketing List (Unpurchased)",
  "Pinned Low Stock": "Pinned Low & Out of Stock",
  "No Recipes": "No Recipes (Next 7 Days)",
};
export const DEFAULT_TIMES = {
  Breakfast: "11:00",
  Lunch: "11:00",
  "Evening Snacks": "21:00",
  Dinner: "21:00",
  "Marketing List": "21:00",
  "Pinned Low Stock": "21:00",
  "No Recipes": "21:00",
};

export function formatHm12h(hm) {
  const m = /^(\d{2}):(\d{2})$/.exec(String(hm || ""));
  if (!m) return hm || "";
  const h = Number(m[1]);
  const suffix = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${m[2]} ${suffix}`;
}

