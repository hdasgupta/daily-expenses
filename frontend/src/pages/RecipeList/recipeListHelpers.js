/**
 * @file frontend/src/pages/RecipeList/recipeListHelpers.js
 * @description Meal timing constants, IST date/range helpers, and toast emitter for Recipe List.
 */

export const MEAL_TIMINGS = ["Breakfast", "Lunch", "Evening Snacks", "Dinner"];

export function todayKolkataIso() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const map = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${map.year}-${map.month}-${map.day}`;
}

export function addDaysIso(iso, deltaDays) {
  const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export function getWeekBounds(iso) {
  const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = dt.getUTCDay(); // 0 = Sun
  const start = addDaysIso(iso, -dow);
  const end = addDaysIso(start, 6);
  return { start, end };
}

export function getMonthBounds(iso) {
  const [y, m] = String(iso).slice(0, 10).split("-").map(Number);
  const start = `${y}-${String(m).padStart(2, "0")}-01`;
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const end = `${y}-${String(m).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
  return { start, end };
}

export function enumerateDates(startDate, endDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) return [];
  if (startDate > endDate) return [];
  const dates = [];
  let cursor = startDate;
  while (cursor <= endDate && dates.length <= 366) {
    dates.push(cursor);
    cursor = addDaysIso(cursor, 1);
  }
  return dates;
}

export function formatDateLabel(iso) {
  const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (Number.isNaN(dt.getTime())) return { dateText: iso, dayText: "" };
  const dateText = new Intl.DateTimeFormat("en-IN", {
    timeZone: "UTC",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(dt);
  const dayText = new Intl.DateTimeFormat("en-IN", {
    timeZone: "UTC",
    weekday: "short",
  }).format(dt);
  return { dateText, dayText };
}

export function showToast(type, message) {
  window.dispatchEvent(new CustomEvent("app:toast", { detail: { type, message } }));
}

