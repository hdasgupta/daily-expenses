/**
 * @file frontend/src/pages/AuditPack/auditPackHelpers.js
 * @description Month formatting, location slugging, and persisted filter helpers for Audit Pack.
 */

export function formatMonthLabel(ym) {
  if (!/^\d{4}-\d{2}$/.test(String(ym || ""))) return ym || "";
  const [y, m] = ym.split("-").map(Number);
  return new Intl.DateTimeFormat("en-IN", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, 15, 12)));
}

export function cleanLocationSlug(name) {
  const s = String(name || "")
    .toLowerCase()
    .trim();
  if (!s || s === "all locations") return "";
  return s
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 24);
}

export const AUDIT_FILTERS_KEY = "daily-expenses:audit-pack-filters";

export function readSavedAuditFilters() {
  try {
    const raw = JSON.parse(localStorage.getItem(AUDIT_FILTERS_KEY) || "null");
    return raw && typeof raw === "object" ? raw : {};
  } catch {
    return {};
  }
}

