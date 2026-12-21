/**
 * @file frontend/src/lib/permissions.js
 * @description Frontend helper library for Permissions.
 * @exports PERMISSIONS_BY_ROLE, normalizePermissions, normalizeUser
 */

export const PERMISSIONS_BY_ROLE = {
  admin: [
    "add-expense",
    "add-survivor",
    "add-item",
    "add-unit",
    "bulk-upload-expenses",
    "bulk-upload-categories-items",
    "report",
    "dashboard",
    "add-user",
    "job-status",
    "marketing-list",
  ],
  manager: [
    "add-expense",
    "add-survivor",
    "add-item",
    "add-unit",
    "report",
    "dashboard",
    "job-status",
    "marketing-list",
  ],
  editor: ["add-expense", "marketing-list"],
};

const LAST_AUTHENTICATED_PATH_KEY = "daily-expenses:last-authenticated-path";
const NAV_HISTORY_KEY = "daily-expenses:nav-history";
const MAX_NAV_HISTORY = 50;

export function normalizePermissions(value) {
  if (Array.isArray(value)) {
    return value.flatMap((item) => normalizePermissions(item));
  }

  if (typeof value === "string") {
    let text = value.trim();

    if (!text) {
      return [];
    }

    /*
     * PostgreSQL array:
     * {add-expense,add-item,report}
     */
    if (text.startsWith("{") && text.endsWith("}")) {
      text = text.slice(1, -1);
    }

    /*
     * JSON array:
     * ["add-expense","report"]
     */
    if (text.startsWith("[") && text.endsWith("]")) {
      try {
        const parsed = JSON.parse(text);

        if (Array.isArray(parsed)) {
          return normalizePermissions(parsed);
        }
      } catch {
        // Continue with string parsing.
      }
    }

    /*
     * PostgreSQL array values may contain
     * quoted items.
     */
    return text.split(",").flatMap((item) => {
      const cleaned = item
        .trim()
        .replace(/^["']|["']$/g, "")
        .replace(/^\{|\}$/g, "")
        .trim();

      return cleaned ? [cleaned] : [];
    });
  }

  if (value && typeof value === "object") {
    if (Array.isArray(value.permissions)) {
      return normalizePermissions(value.permissions);
    }

    /*
     * Support objects such as:
     * { "add-expense": true, "report": true }
     */
    const enabled = Object.entries(value)
      .filter(([, enabledValue]) => enabledValue === true)
      .map(([permission]) => permission);

    if (enabled.length) {
      return enabled;
    }
  }

  return [];
}

export function normalizeUser(rawUser) {
  if (!rawUser || typeof rawUser !== "object") {
    return null;
  }

  const role = String(rawUser.role || "")
    .trim()
    .toLowerCase();

  let permissions = normalizePermissions(rawUser.permissions);

  if (permissions.length === 0 && PERMISSIONS_BY_ROLE[role]) {
    permissions = [...PERMISSIONS_BY_ROLE[role]];
  }

  return {
    ...rawUser,
    role,
    permissions,
  };
}
