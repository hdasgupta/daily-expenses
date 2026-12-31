/**
 * @file frontend/src/pages/PeriodicalDietCost/periodicalDietCostHelpers.js
 * @description Period configuration, date/axis formatters, return state, and cached preference helpers.
 */

import { formatDateKolkata, shiftIsoDate } from "../../utils/dates";

export const WEEKLY_RECIPE_COST_DRILLDOWN_KEY = "weekly_recipe_cost_drilldown_v1";
export const WEEKLY_RECIPE_COST_RETURN_KEY = "weekly_recipe_cost_return_state_v1";
export const WEEKLY_RECIPE_COST_ACTIVE_KEY = "weekly_recipe_cost_drilldown_active_v1";

export function consumeWeeklyRecipeCostReturnState() {
  try {
    if (sessionStorage.getItem(WEEKLY_RECIPE_COST_ACTIVE_KEY) !== "1") return null;
    sessionStorage.removeItem(WEEKLY_RECIPE_COST_ACTIVE_KEY);
    const raw = sessionStorage.getItem(WEEKLY_RECIPE_COST_RETURN_KEY);
    sessionStorage.removeItem(WEEKLY_RECIPE_COST_RETURN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

export const PERIOD_CONFIG = {
  daily: {
    title: "Daily Diet Cost",
    subtitle:
      "Last 7 days analysis · Per-day recipe cost calculated from Diet Chart meal plans, recipe preparation prices, and special meal expenses.",
    chartTitle: "Daily Diet Cost per Day",
    tableTitle: "Daily Breakdown",
    periodColLabel: "Date",
    periodFilterLabel: "Date",
    latestCardLabel: "Latest Day Avg / Day",
    countCardLabel: "Days Analyzed",
    totalColLabel: "Total Day Cost",
    avgColLabel: "Day Diet Cost",
    emptyText: "No Diet Chart data for the selected range.",
  },
  weekly: {
    title: "Weekly Diet Cost",
    subtitle:
      "Current week + 4 complete past weeks analysis · Per-week average daily recipe cost calculated from Diet Chart meal plans, recipe preparation prices, and special meal expenses.",
    chartTitle: "{cfg.chartTitle}",
    tableTitle: "Weekly Breakdown",
    periodColLabel: "Week (Sun–Sat)",
    periodFilterLabel: "Week",
    latestCardLabel: "Latest Week Avg / Day",
    countCardLabel: "Weeks Analyzed",
    totalColLabel: "Total Week Cost",
    avgColLabel: "Avg Daily Diet Cost",
    emptyText: "No Diet Chart data for the selected range.",
  },
  monthly: {
    title: "Monthly Diet Cost",
    subtitle:
      "Current month + 3 complete past months analysis · Per-month average daily recipe cost calculated from Diet Chart meal plans, recipe preparation prices, and special meal expenses.",
    chartTitle: "Average Daily Diet Cost per Month",
    tableTitle: "Monthly Breakdown",
    periodColLabel: "Month",
    periodFilterLabel: "Month",
    latestCardLabel: "Latest Month Avg / Day",
    countCardLabel: "Months Analyzed",
    totalColLabel: "Total Month Cost",
    avgColLabel: "Avg Daily Diet Cost",
    emptyText: "No Diet Chart data for the selected range.",
  },
  yearly: {
    title: "Yearly Diet Cost",
    subtitle:
      "Current year + 2 complete past years analysis · Per-year average daily recipe cost calculated from Diet Chart meal plans, recipe preparation prices, and special meal expenses.",
    chartTitle: "Average Daily Diet Cost per Year",
    tableTitle: "Yearly Breakdown",
    periodColLabel: "Year",
    periodFilterLabel: "Year",
    latestCardLabel: "Latest Year Avg / Day",
    countCardLabel: "Years Analyzed",
    totalColLabel: "Total Year Cost",
    avgColLabel: "Avg Daily Diet Cost",
    emptyText: "No Diet Chart data for the selected range.",
  },
};

export function getDefaultFromForPeriod(defaultTo, period) {
  if (period === "daily") return shiftIsoDate(defaultTo, -6);
  if (period === "monthly") {
    const [y, m] = String(defaultTo).split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1 - 3, 1));
    return dt.toISOString().slice(0, 10);
  }
  if (period === "yearly") {
    const y = Number(String(defaultTo).slice(0, 4)) || new Date().getUTCFullYear();
    return `${y - 2}-01-01`;
  }
  // Weekly (Sun–Sat): current broken week + 4 complete past weeks
  const [y, m, d] = String(defaultTo).split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1, 12));
  const currentWeekStart = shiftIsoDate(defaultTo, -dt.getUTCDay());
  return shiftIsoDate(currentWeekStart, -28);
}

export function formatPeriodDisplay(row, period) {
  if (!row) return "";
  if (period === "daily") return formatDateKolkata(row.weekStart || row.periodStart);
  if (period === "monthly") {
    const iso = String(row.weekStart || row.periodStart || "");
    const [y, m] = iso.split("-").map(Number);
    if (!y || !m) return String(row.periodKey || iso);
    return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-IN", {
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    });
  }
  if (period === "yearly") {
    return String(row.periodKey || String(row.weekStart || "").slice(0, 4));
  }
  return `${formatDateKolkata(row.weekStart)} – ${formatDateKolkata(row.weekEnd)}`;
}

export function formatChartAxisLabel(row, period) {
  if (!row) return "";
  if (period === "monthly" || period === "yearly") return formatPeriodDisplay(row, period);
  return formatDateKolkata(row.weekStart);
}

function prefStorageKey(userId, period) {
  return `recipe_cost_prefs:${period}:${userId || "anon"}`;
}

export function readCachedPrefs(userId, period) {
  try {
    const raw = localStorage.getItem(prefStorageKey(userId, period));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    return {
      locationId: String(parsed.locationId || ""),
      userChoseLocation: Boolean(parsed.userChoseLocation),
      page: Number(parsed.page) || 1,
    };
  } catch {
    return null;
  }
}

export function writeCachedPrefs(userId, period, prefs) {
  try {
    localStorage.setItem(prefStorageKey(userId, period), JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

