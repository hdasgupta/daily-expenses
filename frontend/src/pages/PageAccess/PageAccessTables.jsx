/**
 * @file frontend/src/pages/PageAccess/PageAccessTables.jsx
 * @description Role-wise and user-wise page access toggle tables.
 */

import React from "react";
import { Check, Lock, RotateCcw } from "lucide-react";
import { MANAGED_ROLES, isPageEligibleForRole } from "../../lib/pageAccess";
import { ROLE_LABELS } from "./pageAccessHelpers";

export default function PageAccessTables({
  activeTab,
  applicablePages,
  clearUserCellOverride,
  draftRules,
  draftUserRules,
  groupedPages,
  hasUserOverride,
  isEffectiveAllowed,
  isUserEffectiveAllowed,
  loading,
  savedRules,
  saving,
  selectedUser,
  setRoleAll,
  toggleCell,
  toggleUserCell,
}) {
  return (
    <>
        {loading ? (
          <p className="page-access-empty">Loading page access rules…</p>
        ) : activeTab === "role" ? (
          <div className="page-access-table-wrap">
            <table className="page-access-table">
              <thead>
                <tr>
                  <th className="page-access-page-col">Page</th>
                  {MANAGED_ROLES.map((role) => (
                    <th key={role} className="page-access-role-col">
                      <div className="page-access-role-head">
                        <span>{ROLE_LABELS[role]}</span>
                        <div className="page-access-role-quick">
                          <button
                            type="button"
                            onClick={() => setRoleAll(role, true)}
                            title={`Allow all applicable pages for ${ROLE_LABELS[role]}`}
                          >
                            All
                          </button>
                          <button
                            type="button"
                            onClick={() => setRoleAll(role, false)}
                            title={`Hide all applicable pages for ${ROLE_LABELS[role]}`}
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
                    <td colSpan={5} className="page-access-empty-cell">
                      No matching pages found.
                    </td>
                  </tr>
                ) : (
                  groupedPages.map(([group, items]) => (
                    <React.Fragment key={group}>
                      <tr className="page-access-group-row">
                        <td colSpan={5}>{group}</td>
                      </tr>
                      {items.map((item) => (
                        <tr key={item.path}>
                          <td>
                            <div className="page-access-page-name">
                              {item.label}
                              {item.guestOnly ? (
                                <span className="page-access-guest-pill">Guest only</span>
                              ) : null}
                            </div>
                            <div className="page-access-page-path">
                              {item.subGroup ? `${item.subGroup} · ` : ""}
                              {item.path}
                            </div>
                          </td>
                          {MANAGED_ROLES.map((role) => {
                            const lockedOn = Boolean(item.alwaysAllowed);
                            const lockedOff = !lockedOn && !isPageEligibleForRole(item.path, role, applicablePages);
                            const disabled = lockedOn || lockedOff;
                            const checked = isEffectiveAllowed(item, role, draftRules);
                            const lockTitle = lockedOn
                              ? "Always allowed for all roles"
                              : item.guestOnly && role !== "guest"
                                ? "Guest only"
                                : lockedOff
                                  ? `Not applicable for ${ROLE_LABELS[role]} (enable in Roles)`
                                  : undefined;
                            return (
                              <td key={role} className="page-access-check-cell">
                                <label
                                  className={`page-access-checkbox-label${disabled ? " is-locked" : ""}`}
                                  title={lockTitle}
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    disabled={disabled}
                                    onChange={() => toggleCell(item, role)}
                                    aria-label={`${item.label} visible to ${ROLE_LABELS[role]}`}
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
          <p className="page-access-empty">No Manager, Editor, Guest, or Reviewer users available.</p>
        ) : (
          <div className="page-access-table-wrap">
            <table className="page-access-table">
              <thead>
                <tr>
                  <th className="page-access-page-col">Page</th>
                  <th className="page-access-source-col">Source</th>
                  <th className="page-access-role-col">Access</th>
                </tr>
              </thead>
              <tbody>
                {groupedPages.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="page-access-empty-cell">
                      No matching pages found.
                    </td>
                  </tr>
                ) : (
                  groupedPages.map(([group, items]) => (
                    <React.Fragment key={group}>
                      <tr className="page-access-group-row">
                        <td colSpan={3}>{group}</td>
                      </tr>
                      {items.map((item) => {
                        const lockedOn = Boolean(item.alwaysAllowed);
                        const lockedOff =
                          !lockedOn && !isPageEligibleForRole(item.path, selectedUser.role, applicablePages);
                        const disabled = lockedOn || lockedOff;
                        const overridden = !disabled && hasUserOverride(item, selectedUser, draftUserRules);
                        const checked = isUserEffectiveAllowed(
                          item,
                          selectedUser,
                          savedRules,
                          draftUserRules,
                        );
                        const lockTitle = lockedOn
                          ? "Always allowed for all users"
                          : item.guestOnly && selectedUser.role !== "guest"
                            ? "Guest only"
                            : lockedOff
                              ? `Not applicable for ${ROLE_LABELS[selectedUser.role] || selectedUser.role} (enable in Roles)`
                              : undefined;
                        return (
                          <tr key={item.path}>
                            <td>
                              <div className="page-access-page-name">
                                {item.label}
                                {item.guestOnly ? (
                                  <span className="page-access-guest-pill">Guest only</span>
                                ) : null}
                              </div>
                              <div className="page-access-page-path">
                                {item.subGroup ? `${item.subGroup} · ` : ""}
                                {item.path}
                              </div>
                            </td>
                            <td className="page-access-source-cell">
                              {disabled ? (
                                <span className="page-access-source-pill is-locked">
                                  {lockedOn ? "Always on" : "N/A"}
                                </span>
                              ) : overridden ? (
                                <div className="page-access-source-custom">
                                  <span className="page-access-source-pill is-custom">Custom</span>
                                  <button
                                    type="button"
                                    className="page-access-inherit-btn"
                                    onClick={() => clearUserCellOverride(item)}
                                    title="Revert to role rule"
                                  >
                                    Reset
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
                                className={`page-access-checkbox-label${disabled ? " is-locked" : ""}`}
                                title={lockTitle}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  disabled={disabled}
                                  onChange={() => toggleUserCell(item)}
                                  aria-label={`${item.label} visible to ${selectedUser.full_name || selectedUser.email}`}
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
