/**
 * @file frontend/src/utils/dates.js
 * @description Frontend utility helpers for Dates.
 * @exports APP_TIMEZONE, INDIA_TIMEZONES, getBrowserTimezone, isIndiaTimezone, todayKolkata, formatDateKolkata, +4 more
 */

export const APP_TIMEZONE = "Asia/Kolkata";

// Some browsers/older Android builds report the historical IANA alias
// Asia/Calcutta even though it represents the same India Standard Time zone.
export const INDIA_TIMEZONES = new Set(["Asia/Kolkata", "Asia/Calcutta"]);

export function getBrowserTimezone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "";
}

export function isIndiaTimezone(timeZone = getBrowserTimezone()) {
  return INDIA_TIMEZONES.has(timeZone);
}

export function todayKolkata() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: APP_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

export function formatDateKolkata(value) {
  if (!value) return "—";
  const match = String(value).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return String(value);
  const [, year, month, day] = match;
  const monthName = new Intl.DateTimeFormat("en-IN", {
    month: "short",
    timeZone: APP_TIMEZONE,
  }).format(new Date(Date.UTC(Number(year), Number(month) - 1, Number(day), 12)));
  return `${day}, ${monthName}, ${year.slice(-2)}`;
}

export function formatLongDateWithWeekday(value) {
  if (!value) return "";
  const match = String(value).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return String(value);
  const [, year, month, day] = match;
  const iso = `${year}-${month}-${day}`;
  const formatted = new Intl.DateTimeFormat("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: APP_TIMEZONE,
  }).format(new Date(Date.UTC(Number(year), Number(month) - 1, Number(day), 12)));

  const today = todayKolkata();
  const yesterday = shiftIsoDate(today, -1);
  const tomorrow = shiftIsoDate(today, 1);

  if (iso === today) return `${formatted} (Today)`;
  if (iso === yesterday) return `${formatted} (Yesterday)`;
  if (iso === tomorrow) return `${formatted} (Tomorrow)`;
  return formatted;
}

export function shiftIsoDate(value, deltaDays) {
  const match = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  const base = match
    ? new Date(
        Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + Number(deltaDays || 0)),
      )
    : new Date();
  return base.toISOString().slice(0, 10);
}

export function oneWeekCutoffKolkata() {
  return shiftIsoDate(todayKolkata(), -7);
}

export function isOneWeekOldOrOlder(value) {
  if (value == null || value === "") return false;
  const text = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    return text <= oneWeekCutoffKolkata();
  }
  const parsed = value instanceof Date ? value : new Date(text);
  if (!Number.isNaN(parsed.getTime())) {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(parsed);
    const vals = Object.fromEntries(parts.map(({ type, value: v }) => [type, v]));
    return `${vals.year}-${vals.month}-${vals.day}` <= oneWeekCutoffKolkata();
  }
  const match = text.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] <= oneWeekCutoffKolkata() : false;
}

export function isSundayDate(isoDate) {
  const s = String(isoDate || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.getUTCDay() === 0;
}
