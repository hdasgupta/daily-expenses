/**
 * @file frontend/src/pages/DashboardDrilldown/drilldownHelpers.js
 * @description Route parsing, date formatting, and proof filename helpers for Dashboard Drilldown.
 */

import { formatDateKolkata } from "../../utils/dates.js";

export function dateValue(value) {
  if (!value) return "—";

  const raw = String(value);

  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);

  if (!match) return raw;

  const [, year, month, day] = match;

  const numericYear = Number(year);

  const numericMonth = Number(month);

  const numericDay = Number(day);

  if (numericMonth < 1 || numericMonth > 12 || numericDay < 1 || numericDay > 31) {
    return raw;
  }

  const date = new Date(Date.UTC(numericYear, numericMonth - 1, numericDay, 12));

  if (Number.isNaN(date.getTime())) {
    return raw;
  }

  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

export function readRoute() {
  const parts = window.location.pathname.split("/").filter(Boolean);

  return {
    reportKey: parts[2],

    selection: new URLSearchParams(window.location.search).get("selection"),
  };
}

export function proofFileName(row) {
  const date = row.expense_date ? String(row.expense_date).slice(0, 10) : "expense";

  const item = String(row.item || "proof")
    .trim()
    .replace(/[^a-z0-9]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();

  return `expense-proof-${date}-${item || "proof"}.pdf`;
}

