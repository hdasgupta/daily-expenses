export const APP_ROLES = ["admin", "manager", "editor", "guest", "reviewer"];

export const APP_ROLE_LABELS = {
  admin: "Admin",
  manager: "Manager",
  editor: "Editor",
  guest: "Guest",
  reviewer: "Reviewer",
};

function normalizeRole(role) {
  return String(role || "")
    .trim()
    .toLowerCase();
}

const rawBuildRole = normalizeRole(import.meta.env.VITE_APP_ROLE);

export const IS_LITE_APP =
  rawBuildRole === "lite" ||
  String(import.meta.env.VITE_APP_LITE || "").trim().toLowerCase() === "true";

export const APP_ROLE = APP_ROLES.includes(rawBuildRole) ? rawBuildRole : "";

export const APP_ROLE_LABEL = IS_LITE_APP
  ? "Lite"
  : APP_ROLE
    ? APP_ROLE_LABELS[APP_ROLE]
    : "";

export function isRoleRestrictedApp() {
  return Boolean(APP_ROLE);
}

export function isUserAllowedInApp(role) {
  if (!APP_ROLE) return true;
  return normalizeRole(role) === APP_ROLE;
}

export const APP_UPDATE_CHANNEL = IS_LITE_APP ? "lite" : APP_ROLE || "universal";

export const APP_APK_PREFIX = IS_LITE_APP
  ? "daily-expenses-lite"
  : APP_ROLE
    ? `daily-expenses-${APP_ROLE}`
    : "daily-expenses";

export function formatAppRoleLabel(role) {
  const normalized = normalizeRole(role);
  if (!normalized) return "Unknown";
  return APP_ROLE_LABELS[normalized] || normalized.charAt(0).toUpperCase() + normalized.slice(1);
}

export function getRoleMismatchMessage(userRole) {
  if (!APP_ROLE) return "";
  const actualLabel = formatAppRoleLabel(userRole);
  const article = /^[aeiou]/i.test(APP_ROLE_LABEL) ? "an" : "a";
  const hasKnownRole = Boolean(APP_ROLE_LABELS[normalizeRole(userRole)]);
  if (hasKnownRole) {
    return `Access denied: your account role is ${actualLabel}, but this is the DE ${APP_ROLE_LABEL} app. Please sign in with ${article} ${APP_ROLE_LABEL} account or use the DE ${actualLabel} app.`;
  }
  return `Access denied: this is the DE ${APP_ROLE_LABEL} app. Please sign in with ${article} ${APP_ROLE_LABEL} account.`;
}

export const APP_ICON_BG_COLORS = {
  universal: "#FFFFFF",
  lite: "#0D9488",
  admin: "#DC2626",
  manager: "#2563EB",
  editor: "#F59E0B",
  guest: "#DB2777",
  reviewer: "#18181B",
};

export const APP_ICON_BG =
  APP_ICON_BG_COLORS[APP_UPDATE_CHANNEL] || APP_ICON_BG_COLORS.universal;

if (typeof document !== "undefined" && document.documentElement) {
  document.documentElement.style.setProperty("--app-icon-bg", APP_ICON_BG);
  if (IS_LITE_APP) {
    document.documentElement.classList.add("lite-mode", "no-animations", "gestures-paused", "no-collapsible");
  }
}
