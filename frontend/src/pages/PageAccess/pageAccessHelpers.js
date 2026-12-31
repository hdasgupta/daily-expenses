/**
 * @file frontend/src/pages/PageAccess/pageAccessHelpers.js
 * @description Default role permissions, labels, and role fallback helper for Page Access.
 */

import { normalizePermissions } from "../../lib/permissions";

export const DEFAULT_ROLE_PERMS = {
  manager: [
    "add-expense",
    "add-survivor",
    "add-item",
    "add-unit",
    "report",
    "dashboard",
    "job-status",
  ],
  editor: ["add-expense"],
  guest: ["recipe-request"],
  reviewer: ["report", "dashboard"],
};

export const ROLE_LABELS = {
  manager: "Manager",
  editor: "Editor",
  guest: "Guest",
  reviewer: "Reviewer",
};

export function defaultAllowedForRole(item, role) {
  if (item.adminOnly) return false;
  if (item.alwaysAllowed) return true;
  if (item.managerOrAdminOnly && role !== "manager") return false;
  const perms = normalizePermissions(DEFAULT_ROLE_PERMS[role] || []);
  return perms.includes(item.permission);
}

