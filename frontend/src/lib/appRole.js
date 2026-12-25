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

export const APP_ROLE = APP_ROLES.includes(rawBuildRole) ? rawBuildRole : "";

export const APP_ROLE_LABEL = APP_ROLE ? APP_ROLE_LABELS[APP_ROLE] : "";

export function isRoleRestrictedApp() {
  return Boolean(APP_ROLE);
}

export function isUserAllowedInApp(role) {
  if (!APP_ROLE) return true;
  return normalizeRole(role) === APP_ROLE;
}

export const APP_UPDATE_CHANNEL = APP_ROLE || "universal";

export const APP_APK_PREFIX = APP_ROLE ? `daily-expenses-${APP_ROLE}` : "daily-expenses";
