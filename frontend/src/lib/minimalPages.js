/**
 * @file frontend/src/lib/minimalPages.js
 * @description Local cache and evaluation helpers for admin-configured role-wise and user-wise
 *              Minimal Pages visibility lists (used when Settings -> Page View is set to "Minimal pages").
 */

export const MINIMAL_PAGES_STORAGE_KEY = "ui:minimal_pages_rules";
export const USER_MINIMAL_PAGES_STORAGE_KEY = "ui:user_minimal_pages_rules";
export const MINIMAL_PAGES_CHANGED_EVENT = "app:minimal-pages-changed";
export const MINIMAL_MANAGED_ROLES = ["admin", "manager", "editor", "guest", "reviewer"];

export const DEFAULT_MINIMAL_PATHS = new Set([
  "/marketing-list",
  "/add-expense",
  "/report",
  "/dashboard",
  "/faq",
]);

const EMPTY_RULES = {
  admin: {},
  manager: {},
  editor: {},
  guest: {},
  reviewer: {},
};

export function normalizeMinimalPagesRules(raw) {
  const out = {
    admin: {},
    manager: {},
    editor: {},
    guest: {},
    reviewer: {},
  };
  if (!raw || typeof raw !== "object") return out;
  for (const role of MINIMAL_MANAGED_ROLES) {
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

export function normalizeUserMinimalPagesRules(raw) {
  const out = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [rawUserId, pagesMap] of Object.entries(raw)) {
    const userId = String(rawUserId || "").trim();
    if (!userId || !pagesMap || typeof pagesMap !== "object") continue;
    const cleaned = {};
    for (const [k, v] of Object.entries(pagesMap)) {
      if (k.startsWith("/") && typeof v === "boolean") {
        cleaned[k] = v;
      }
    }
    if (Object.keys(cleaned).length > 0) {
      out[userId] = cleaned;
    }
  }
  return out;
}

function dispatchMinimalPagesChanged(rules, userRules) {
  try {
    window.dispatchEvent(
      new CustomEvent(MINIMAL_PAGES_CHANGED_EVENT, {
        detail: {
          rules: rules ?? getCachedMinimalPagesRules(),
          userRules: userRules ?? getCachedUserMinimalPagesRules(),
        },
      }),
    );
  } catch {
    // ignore
  }
}

export function getCachedMinimalPagesRules() {
  try {
    const raw = window.localStorage.getItem(MINIMAL_PAGES_STORAGE_KEY);
    if (!raw) return EMPTY_RULES;
    return normalizeMinimalPagesRules(JSON.parse(raw));
  } catch {
    return EMPTY_RULES;
  }
}

export function setCachedMinimalPagesRules(rules, { dispatch = true } = {}) {
  const normalized = normalizeMinimalPagesRules(rules);
  try {
    window.localStorage.setItem(MINIMAL_PAGES_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // ignore storage errors
  }
  if (dispatch) {
    dispatchMinimalPagesChanged(normalized, undefined);
  }
  return normalized;
}

export function getCachedUserMinimalPagesRules() {
  try {
    const raw = window.localStorage.getItem(USER_MINIMAL_PAGES_STORAGE_KEY);
    if (!raw) return {};
    return normalizeUserMinimalPagesRules(JSON.parse(raw));
  } catch {
    return {};
  }
}

export function setCachedUserMinimalPagesRules(userRules, { dispatch = true } = {}) {
  const normalized = normalizeUserMinimalPagesRules(userRules);
  try {
    window.localStorage.setItem(USER_MINIMAL_PAGES_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // ignore storage errors
  }
  if (dispatch) {
    dispatchMinimalPagesChanged(undefined, normalized);
  }
  return normalized;
}

/**
 * Determines whether a page should be visible when Settings -> Page View is set to "Minimal pages".
 * Precedence: User-specific override -> Role-level override -> DEFAULT_MINIMAL_PATHS.
 * Always combine with Page Access (only pages allowed by Page Access can appear in Minimal View).
 */
export function isPageVisibleInMinimalView(
  pagePath,
  role,
  minimalRules = null,
  userId = null,
  userMinimalRules = null,
) {
  const rawPath = String(pagePath || "").trim();
  if (!rawPath.startsWith("/")) return false;
  const cleanPath = rawPath.startsWith("/dashboard/")
    ? "/dashboard"
    : rawPath === "/report/drilldown" || rawPath.startsWith("/report/drilldown/")
      ? "/report"
      : rawPath;
  const roleLower = String(role || "")
    .trim()
    .toLowerCase();

  const uid = userId != null ? String(userId).trim() : "";
  if (uid) {
    const activeUserRules = userMinimalRules || getCachedUserMinimalPagesRules();
    const userMap = activeUserRules?.[uid];
    if (userMap && Object.prototype.hasOwnProperty.call(userMap, cleanPath)) {
      return Boolean(userMap[cleanPath]);
    }
  }

  const activeRules = minimalRules || getCachedMinimalPagesRules();
  const roleMap = activeRules?.[roleLower];
  if (roleMap && Object.prototype.hasOwnProperty.call(roleMap, cleanPath)) {
    return Boolean(roleMap[cleanPath]);
  }

  return DEFAULT_MINIMAL_PATHS.has(cleanPath);
}

export function isMinimalPageForRole(pagePath, role, rules = null) {
  const normPath = String(pagePath || "").trim();
  const roleKey = String(role || "").trim().toLowerCase();
  const source = rules || getCachedMinimalPagesRules();
  const rolePaths = source?.[roleKey];
  if (Array.isArray(rolePaths)) {
    return rolePaths.includes(normPath);
  }
  return Array.isArray(DEFAULT_MINIMAL_PATHS?.[roleKey])
    ? DEFAULT_MINIMAL_PATHS[roleKey].includes(normPath)
    : false;
}
