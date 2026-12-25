/**
 * @file frontend/src/lib/pageAccess.js
 * @description Local cache and evaluation helpers for admin-configured per-role page access rules.
 * @exports PAGE_ACCESS_STORAGE_KEY, PAGE_ACCESS_CHANGED_EVENT, MANAGED_ROLES, getCachedPageAccessRules, setCachedPageAccessRules, resolveRolePageOverride
 */

export const PAGE_ACCESS_STORAGE_KEY = "ui:page_access_rules";
export const PAGE_ACCESS_CHANGED_EVENT = "app:page-access-changed";
export const MANAGED_ROLES = ["manager", "editor", "guest", "reviewer"];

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
        out[role][k] = v;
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
 * Returns `true` if explicitly allowed, `false` if explicitly blocked, or `null` to use default permission check.
 */
export function resolveRolePageOverride(pagePath, role, rules) {
  const roleLower = String(role || "")
    .trim()
    .toLowerCase();
  if (roleLower === "admin") return true;
  if (!MANAGED_ROLES.includes(roleLower)) return null;
  const activeRules = rules || getCachedPageAccessRules();
  const map = activeRules?.[roleLower];
  if (!map || typeof map !== "object") return null;
  if (Object.prototype.hasOwnProperty.call(map, pagePath)) {
    return Boolean(map[pagePath]);
  }
  return null;
}
