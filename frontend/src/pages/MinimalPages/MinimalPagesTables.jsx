/**
 * @file frontend/src/pages/MinimalPages/MinimalPagesTables.jsx
 * @description Role-wise and user-wise minimal pages configuration tables.
 */

import React from "react";
import { Check, Lock, RotateCcw } from "lucide-react";
import { MINIMAL_MANAGED_ROLES, isMinimalPageForRole } from "../../lib/minimalPages";
import {
  ROLE_LABELS,
  isAllowedByPageAccessForRole,
  isAllowedByPageAccessForUser,
} from "./minimalPagesHelpers";

export default function MinimalPagesTables({
  activeTab,
  applicablePages,
  clearUserOverrideForPage,
  draftRules,
  draftUserRules,
  getRoleEffective,
  getUserEffective,
  groupedPages,
  loading,
  paRules,
  savedRules,
  saving,
  selectedUser,
  setAllForRole,
  toggleRolePage,
  toggleUserPage,
  userPaRules,
}) {
  return (
    <>
        {loading ? (
          <p className="page-access-empty">Loading minimal pages configuration…</p>
        ) : activeTab === "role" ? (
          <div className="page-access-table-wrap">
            <table className="page-access-table">
              <thead>
                <tr>
                  <th className="page-access-page-col">Page</th>
                  {MINIMAL_MANAGED_ROLES.map((role) => (
                    <th key={role} className="page-access-role-col">
                      <div className="page-access-role-head">
                        <span>{ROLE_LABELS[role]}</span>
                        <div className="page-access-role-quick">
                          <button
                            type="button"
                            className="secondary"
                            onClick={() => setAllForRole(role, true)}
                          >
                            All
                          </button>
                          <button
                            type="button"
                            className="secondary"
                            onClick={() => setAllForRole(role, false)}
                          >
                            None
                          </button>
                        </div>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {groupedPages.length === 0 ? (
                  <tr>
                    <td colSpan={MINIMAL_MANAGED_ROLES.length + 1} className="page-access-empty-cell">
                      No pages match your search.
                    </td>
                  </tr>
                ) : (
                  groupedPages.map(([groupName, items]) => (
                    <React.Fragment key={groupName}>
                      <tr className="page-access-group-row">
                        <td colSpan={MINIMAL_MANAGED_ROLES.length + 1}>{groupName}</td>
                      </tr>
                      {items.map((item) => (
                        <tr key={item.path}>
                          <td className="page-access-page-cell">
                            <div className="page-access-page-name">{item.label}</div>
                            <div className="page-access-page-path">{item.path}</div>
                          </td>
                          {MINIMAL_MANAGED_ROLES.map((role) => {
                            const allowedByPa = isAllowedByPageAccessForRole(
                              item.path,
                              role,
                              paRules,
                              applicablePages,
                            );
                            const checked = getRoleEffective(role, item.path, draftRules);
                            return (
                              <td key={role} className="page-access-check-cell">
                                <label
                                  className={`page-access-checkbox-label${!allowedByPa ? " is-locked" : ""}`}
                                  title={
                                    !allowedByPa
                                      ? "Blocked in Page Access for this role"
                                      : checked
                                        ? "Visible in Minimal Pages"
                                        : "Hidden in Minimal Pages"
                                  }
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    disabled={!allowedByPa}
                                    onChange={() => toggleRolePage(role, item.path)}
                                  />
                                </label>
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </React.Fragment>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : !selectedUser ? (
          <p className="page-access-empty">No users available.</p>
        ) : (
          <div className="page-access-table-wrap">
            <table className="page-access-table">
              <thead>
                <tr>
                  <th className="page-access-page-col">Page</th>
                  <th className="page-access-source-col">Source</th>
                  <th className="page-access-role-col">Visible in Minimal</th>
                </tr>
              </thead>
              <tbody>
                {groupedPages.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="page-access-empty-cell">
                      No pages match your search.
                    </td>
                  </tr>
                ) : (
                  groupedPages.map(([groupName, items]) => (
                    <React.Fragment key={groupName}>
                      <tr className="page-access-group-row">
                        <td colSpan={3}>{groupName}</td>
                      </tr>
                      {items.map((item) => {
                        const allowedByPa = isAllowedByPageAccessForUser(
                          item.path,
                          selectedUser,
                          paRules,
                          userPaRules,
                          applicablePages,
                        );
                        const uid = String(selectedUser.id);
                        const hasCustom = Boolean(
                          draftUserRules?.[uid] &&
                            Object.prototype.hasOwnProperty.call(draftUserRules[uid], item.path),
                        );
                        const checked = getUserEffective(
                          selectedUser,
                          item.path,
                          draftUserRules,
                          savedRules,
                        );
                        return (
                          <tr key={item.path}>
                            <td className="page-access-page-cell">
                              <div className="page-access-page-name">{item.label}</div>
                              <div className="page-access-page-path">{item.path}</div>
                            </td>
                            <td className="page-access-source-cell">
                              {!allowedByPa ? (
                                <span className="page-access-source-pill is-locked">
                                  Blocked by Page Access
                                </span>
                              ) : hasCustom ? (
                                <div className="page-access-source-custom">
                                  <span className="page-access-source-pill is-custom">Custom</span>
                                  <button
                                    type="button"
                                    className="page-access-inherit-btn"
                                    onClick={() => clearUserOverrideForPage(item.path)}
                                  >
                                    Inherit
                                  </button>
                                </div>
                              ) : (
                                <span className="page-access-source-pill">
                                  Role ({ROLE_LABELS[selectedUser.role] || selectedUser.role})
                                </span>
                              )}
                            </td>
                            <td className="page-access-check-cell">
                              <label
                                className={`page-access-checkbox-label${!allowedByPa ? " is-locked" : ""}`}
                                title={
                                  !allowedByPa
                                    ? "Blocked in Page Access for this user"
                                    : checked
                                      ? "Visible in Minimal Pages"
                                      : "Hidden in Minimal Pages"
                                }
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  disabled={!allowedByPa}
                                  onChange={() => toggleUserPage(item.path)}
                                />
                              </label>
                            </td>
                          </tr>
                        );
                      })}
                    </React.Fragment>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
    </>
  );
}
