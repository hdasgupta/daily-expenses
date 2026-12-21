/**
 * @file frontend/src/utils/marketingDates.js
 * @description Frontend utility helpers for Marketing Dates.
 * @exports WEEKDAY_OPTIONS, normalizeMarketingWeekdays, formatMarketingWeekdays, addDaysIso, getNearestMarketingDate, getNextMarketingDate, +1 more
 */

export const WEEKDAY_OPTIONS = [
  { value: 0, short: "Sun", label: "Sunday" },
  { value: 1, short: "Mon", label: "Monday" },
  { value: 2, short: "Tue", label: "Tuesday" },
  { value: 3, short: "Wed", label: "Wednesday" },
  { value: 4, short: "Thu", label: "Thursday" },
  { value: 5, short: "Fri", label: "Friday" },
  { value: 6, short: "Sat", label: "Saturday" },
];

export function normalizeMarketingWeekdays(raw) {
  if (raw === null || raw === undefined || raw === "") return [];
  const list = Array.isArray(raw)
    ? raw
    : String(raw)
        .split(",")
        .map((v) => v.trim())
        .filter(Boolean);
  const valid = new Set();
  for (const item of list) {
    const n = Number(item);
    if (Number.isInteger(n) && n >= 0 && n <= 6) valid.add(n);
  }
  return [...valid].sort((a, b) => a - b);
}

export function formatMarketingWeekdays(raw) {
  const days = normalizeMarketingWeekdays(raw);
  if (!days.length) return "Not set";
  return days
    .map((d) => WEEKDAY_OPTIONS.find((opt) => opt.value === d)?.short)
    .filter(Boolean)
    .join(", ");
}

function parseIsoUtc(iso) {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12));
}

function formatIsoUtc(dt) {
  const y = dt.getUTCFullYear();
  const mo = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${mo}-${d}`;
}

export function addDaysIso(iso, deltaDays) {
  const dt = parseIsoUtc(iso);
  if (!dt) return String(iso || "");
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return formatIsoUtc(dt);
}

/**
 * Returns the nearest past (or same-day) date <= baseIso matching any weekday in `rawWeekdays`.
 * Falls back to `baseIso` when no weekdays are configured.
 */
export function getNearestMarketingDate(baseIso, rawWeekdays) {
  const dt = parseIsoUtc(baseIso);
  if (!dt) return String(baseIso || "");
  const days = normalizeMarketingWeekdays(rawWeekdays);
  if (!days.length) return formatIsoUtc(dt);
  const daySet = new Set(days);
  for (let offset = 0; offset < 7; offset += 1) {
    const candidate = new Date(dt.getTime());
    candidate.setUTCDate(candidate.getUTCDate() - offset);
    if (daySet.has(candidate.getUTCDay())) {
      return formatIsoUtc(candidate);
    }
  }
  return formatIsoUtc(dt);
}

/**
 * Returns the next date strictly after `currentIso` matching any weekday in `rawWeekdays`.
 * Falls back to `currentIso + 1 day` when no weekdays are configured.
 */
export function getNextMarketingDate(currentIso, rawWeekdays) {
  const dt = parseIsoUtc(currentIso);
  if (!dt) return String(currentIso || "");
  const days = normalizeMarketingWeekdays(rawWeekdays);
  if (!days.length) return addDaysIso(currentIso, 1);
  const daySet = new Set(days);
  for (let offset = 1; offset <= 7; offset += 1) {
    const candidate = new Date(dt.getTime());
    candidate.setUTCDate(candidate.getUTCDate() + offset);
    if (daySet.has(candidate.getUTCDay())) {
      return formatIsoUtc(candidate);
    }
  }
  return addDaysIso(currentIso, 1);
}

/**
 * Returns the previous date strictly before `currentIso` matching any weekday in `rawWeekdays`.
 * If `minIso` is provided and the resulting date is earlier than `minIso`, returns `null`.
 */
export function getPrevMarketingDate(currentIso, rawWeekdays, minIso = null) {
  const dt = parseIsoUtc(currentIso);
  if (!dt) return null;
  const days = normalizeMarketingWeekdays(rawWeekdays);
  let found = null;
  if (!days.length) {
    found = addDaysIso(currentIso, -1);
  } else {
    const daySet = new Set(days);
    for (let offset = 1; offset <= 7; offset += 1) {
      const candidate = new Date(dt.getTime());
      candidate.setUTCDate(candidate.getUTCDate() - offset);
      if (daySet.has(candidate.getUTCDay())) {
        found = formatIsoUtc(candidate);
        break;
      }
    }
    if (!found) found = addDaysIso(currentIso, -1);
  }
  if (minIso && found < minIso) return null;
  return found;
}
