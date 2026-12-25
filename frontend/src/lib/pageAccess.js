/**
 * @file frontend/src/lib/pageAccess.js
 * @description Local cache, strict role eligibility limits, and evaluation helpers for admin-configured per-role page access rules.
 * @exports PAGE_ACCESS_STORAGE_KEY, PAGE_ACCESS_CHANGED_EVENT, MANAGED_ROLES, EDITOR_STATIC_PAGES, MANIPULATION_PAGES, BULK_UPLOAD_PAGES, ADMINISTRATION_PAGES, ADMIN_ONLY_PATHS, isPageEligibleForRole, getCachedPageAccessRules, setCachedPageAccessRules, resolveRolePageOverride
 */

export const PAGE_ACCESS_STORAGE_KEY = "ui:page_access_rules";
export const PAGE_ACCESS_CHANGED_EVENT = "app:page-access-changed";
export const MANAGED_ROLES = ["manager", "editor", "guest", "reviewer"];

export const EDITOR_STATIC_PAGES = new Set([
  "/marketing-list",
  "/add-expense",
  "/report",
  "/dashboard",
]);

export const MANIPULATION_PAGES = new Set([
  "/report",
  "/survivor-monthly-report",
  "/audit-pack",
  "/dashboard",
  "/price-trend",
  "/order-frequency",
  "/ingredient-frequency",
  "/recipe-cost",
]);

export const BULK_UPLOAD_PAGES = new Set([
  "/bulk-upload-categories-items",
  "/bulk-upload-expenses",
]);

export const ADMINISTRATION_PAGES = new Set([
  "/add-user",
  "/page-access",
  "/database-backup",
]);

export const ADMIN_ONLY_PATHS = new Set([
  "/holidays",
  "/ingredient-mappings",
  "/similar-items",
  "/stock-out-reminder-times",
  "/page-access",
  "/database-backup",
]);

export const GUEST_ONLY_PAGES = new Set(["/recipe-request"]);
export const ALWAYS_ALLOWED_PAGES = new Set(["/faq"]);

export function isPageEligibleForRole(pagePath, role) {
  const roleLower = String(role || "")
    .trim()
    .toLowerCase();
  const cleanPath = String(pagePath || "").trim();
  if (!cleanPath.startsWith("/")) return false;
  if (ALWAYS_ALLOWED_PAGES.has(cleanPath)) return true;
  if (GUEST_ONLY_PAGES.has(cleanPath)) return roleLower === "guest";
  if (roleLower === "admin") return true;
  if (ADMIN_ONLY_PATHS.has(cleanPath)) return false;
  if (roleLower === "manager") {
    return !BULK_UPLOAD_PAGES.has(cleanPath) && !ADMINISTRATION_PAGES.has(cleanPath);
  }
  if (roleLower === "editor") {
    return EDITOR_STATIC_PAGES.has(cleanPath);
  }
  if (roleLower === "guest") {
    return false;
  }
  if (roleLower === "reviewer") {
    return MANIPULATION_PAGES.has(cleanPath);
  }
  return false;
}

const EMPTY_RULES = {
  manager: {},
  editor: {},
  guest: {},
  reviewer: {},
};

export function normalizePageAccessRules(raw) {
  const out = {
    manager: {},
    editor: {},
    guest: {},
    reviewer: {},
  };
  if (!raw || typeof raw !== "object") return out;
  for (const role of MANAGED_ROLES) {
    const map = raw[role];
    if (!map || typeof map !== "object") continue;
    for (const [k, v] of Object.entries(map)) {
      if (k.startsWith("/") && typeof v === "boolean") {
        // Clamp strictly to role eligibility limits so disallowed pages can never be turned on
        out[role][k] = isPageEligibleForRole(k, role) ? v : false;
      }
    }
  }
  return out;
}

export function getCachedPageAccessRules() {
  try {
    const raw = window.localStorage.getItem(PAGE_ACCESS_STORAGE_KEY);
    if (!raw) return EMPTY_RULES;
    return normalizePageAccessRules(JSON.parse(raw));
  } catch {
    return EMPTY_RULES;
  }
}

export function setCachedPageAccessRules(rules, { dispatch = true } = {}) {
  const normalized = normalizePageAccessRules(rules);
  try {
    window.localStorage.setItem(PAGE_ACCESS_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // ignore storage errors
  }
  if (dispatch) {
    try {
      window.dispatchEvent(
        new CustomEvent(PAGE_ACCESS_CHANGED_EVENT, { detail: { rules: normalized } }),
      );
    } catch {
      // ignore
    }
  }
  return normalized;
}

/**
 * Returns `true` if explicitly allowed, `false` if explicitly blocked (or ineligible for role),
 * or `null` to use default permission check.
 */
export function resolveRolePageOverride(pagePath, role, rules) {
  const roleLower = String(role || "")
    .trim()
    .toLowerCase();
  const cleanPath = String(pagePath || "").trim();
  if (ALWAYS_ALLOWED_PAGES.has(cleanPath)) return true;
  if (GUEST_ONLY_PAGES.has(cleanPath)) return roleLower === "guest";
  if (roleLower === "admin") return true;
  if (!isPageEligibleForRole(cleanPath, roleLower)) return false;
  if (!MANAGED_ROLES.includes(roleLower)) return null;
  const activeRules = rules || getCachedPageAccessRules();
  const map = activeRules?.[roleLower];
  if (!map || typeof map !== "object") return null;
  if (Object.prototype.hasOwnProperty.call(map, cleanPath)) {
    return Boolean(map[cleanPath]);
  }
  return null;
}
