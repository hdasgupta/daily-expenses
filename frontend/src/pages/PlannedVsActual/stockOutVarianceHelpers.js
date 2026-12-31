/**
 * @file frontend/src/pages/StockOutVariance/stockOutVarianceHelpers.js
 * @description Period options, date range helpers, currency/quantity formatters, and status labels.
 */

export const PERIOD_OPTIONS = [
  { key: "daily", label: "Daily (7 days)", unit: "day", count: 7 },
  { key: "weekly", label: "Weekly (4 weeks)", unit: "week", count: 4 },
  { key: "monthly", label: "Monthly (3 months)", unit: "month", count: 3 },
  { key: "yearly", label: "Yearly (2 years)", unit: "year", count: 2 },
];

export const DEFAULT_THRESHOLD_PCT = 20;

export function toLocalIso(dt) {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, "0");
  const d = String(dt.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getDateRangeForPeriod(periodKey) {
  const end = new Date();
  const start = new Date(end);
  if (periodKey === "daily") {
    start.setDate(end.getDate() - 6);
  } else if (periodKey === "weekly") {
    start.setDate(end.getDate() - 27);
  } else if (periodKey === "monthly") {
    start.setMonth(end.getMonth() - 3);
    start.setDate(start.getDate() + 1);
  } else if (periodKey === "yearly") {
    start.setFullYear(end.getFullYear() - 2);
    start.setDate(start.getDate() + 1);
  } else {
    start.setDate(end.getDate() - 6);
  }
  return {
    startDate: toLocalIso(start),
    endDate: toLocalIso(end),
  };
}

export function formatRs(val) {
  if (val == null || !Number.isFinite(Number(val))) return "—";
  const num = Number(val);
  const sign = num < 0 ? "-" : "";
  return `${sign}₹${Math.abs(num).toFixed(2)}`;
}

export function formatSignedRs(val) {
  if (val == null || !Number.isFinite(Number(val))) return "—";
  const num = Number(val);
  const sign = num > 0 ? "+" : num < 0 ? "-" : "";
  return `${sign}₹${Math.abs(num).toFixed(2)}`;
}

export function formatQty(val, unit) {
  if (val == null || !Number.isFinite(Number(val))) return "—";
  const num = Number(val);
  return `${num}${unit ? ` ${unit}` : ""}`;
}

export function formatSignedQty(val, unit) {
  if (val == null || !Number.isFinite(Number(val))) return "—";
  const num = Number(val);
  const sign = num > 0 ? "+" : "";
  return `${sign}${num}${unit ? ` ${unit}` : ""}`;
}

export const STATUS_LABELS = {
  over: "Over Used",
  under: "Under Used",
  unplanned: "Unplanned",
  unused: "Unused Planned",
  unit_mismatch: "Unit Mismatch",
  ok: "On Target",
  not_cooked: "Not Cooked",
  no_plan: "No Plan",
};

