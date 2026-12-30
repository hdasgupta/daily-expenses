/**
 * @file frontend/src/lib/marketingSchedule.js
 * @description Marketing weekday formatting, nearest/next/prev date helpers, and approximate cost estimation.
 */

const WEEKDAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function normalizeMarketingWeekdays(raw) {
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(
      raw
        .map((d) => Number(d))
        .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6),
    ),
  ).sort((a, b) => a - b);
}

export function formatMarketingWeekdays(weekdays = []) {
  const norm = normalizeMarketingWeekdays(weekdays);
  if (!norm.length) return "Any day";
  return norm.map((d) => WEEKDAY_NAMES[d]).join(", ");
}

function shiftIso(isoDate, deltaDays) {
  const d = new Date(`${String(isoDate).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return String(isoDate || "");
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

function matchesWeekday(isoDate, weekdays) {
  if (!weekdays.length) return true;
  const d = new Date(`${String(isoDate).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return true;
  return weekdays.includes(d.getUTCDay());
}

export function getNearestMarketingDate(baseIso, weekdays = []) {
  const norm = normalizeMarketingWeekdays(weekdays);
  if (!norm.length) return String(baseIso || "").slice(0, 10);
  for (let i = 0; i < 14; i += 1) {
    const cand = shiftIso(baseIso, i);
    if (matchesWeekday(cand, norm)) return cand;
  }
  return String(baseIso || "").slice(0, 10);
}

export function getNextMarketingDate(baseIso, weekdays = []) {
  const norm = normalizeMarketingWeekdays(weekdays);
  if (!norm.length) return shiftIso(baseIso, 1);
  for (let i = 1; i <= 14; i += 1) {
    const cand = shiftIso(baseIso, i);
    if (matchesWeekday(cand, norm)) return cand;
  }
  return shiftIso(baseIso, 1);
}

export function getPrevMarketingDate(baseIso, weekdays = []) {
  const norm = normalizeMarketingWeekdays(weekdays);
  if (!norm.length) return shiftIso(baseIso, -1);
  for (let i = 1; i <= 14; i += 1) {
    const cand = shiftIso(baseIso, -i);
    if (matchesWeekday(cand, norm)) return cand;
  }
  return shiftIso(baseIso, -1);
}

export function calculateApproximateCostFromHistory(rows = [], itemId, itemName = "") {
  const targetId = itemId != null ? String(itemId) : "";
  const targetName = String(itemName || "").trim().toLowerCase();
  const match = (rows || []).find((r) => {
    if (targetId && r?.item_id != null && String(r.item_id) === targetId) return true;
    if (targetName && String(r?.item_name || "").trim().toLowerCase() === targetName) return true;
    return false;
  });
  const cost = Number(match?.approximate_cost ?? match?.total_cost ?? 0);
  return Number.isFinite(cost) && cost > 0 ? cost : null;
}
