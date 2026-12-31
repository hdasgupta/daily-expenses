/**
 * @file frontend/src/pages/MinimalPages/minimalPagesHelpers.js
 * @description Role labels and page-access eligibility helpers for Minimal Pages.
 */

import { isPageAllowedForRole, isPageEligibleForRole, resolveRolePageOverride } from "../../lib/pageAccess";

export const ROLE_LABELS = {
  admin: "Admin",
  manager: "Manager",
  editor: "Editor",
  guest: "Guest",
  reviewer: "Reviewer",
};

export function isAllowedByPageAccessForRole(pagePath, role, paRules, applicablePages) {
  if (role === "admin") return true;
  if (!isPageEligibleForRole(pagePath, role, applicablePages)) return false;
  const roleMap = paRules?.[role];
  if (roleMap && Object.prototype.hasOwnProperty.call(roleMap, pagePath)) {
    return Boolean(roleMap[pagePath]);
  }
  return true;
}

export function isAllowedByPageAccessForUser(pagePath, userObj, paRules, userPaRules, applicablePages) {
  if (!userObj) return false;
  const role = String(userObj.role || "").trim().toLowerCase();
  if (role === "admin") return true;
  if (!isPageEligibleForRole(pagePath, role, applicablePages)) return false;
  const override = resolveRolePageOverride(pagePath, role, paRules, userObj.id, userPaRules);
  if (override === false) return false;
  return true;
}

