/**
 * @file frontend/src/pages/PageAccess/PageAccess.jsx
 * @description Admin-only page to configure page visibility by role or per individual user.
 * @exports PageAccess
 */

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { RotateCcw, Save, Search, ShieldCheck, UserCheck, Users } from "lucide-react";
import { api, showToast } from "../../lib/api";
import {
  MANAGED_ROLES,
  getCachedPageAccessRules,
  getCachedRoleApplicablePages,
  getCachedUserPageAccessRules,
  isPageEligibleForRole,
  normalizePageAccessRules,
  normalizeRoleApplicablePages,
  normalizeUserPageAccessRules,
  setCachedPageAccessRules,
  setCachedRoleApplicablePages,
  setCachedUserPageAccessRules,
} from "../../lib/pageAccess";
import { normalizePermissions } from "../../lib/permissions";
import { navItems } from "../../components/Layout/Layout";
import "./pageAccess.css";

// Default role permission lists matching backend bootstrapService.js
const DEFAULT_ROLE_PERMS = {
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

const ROLE_LABELS = {
  manager: "Manager",
  editor: "Editor",
  guest: "Guest",
  reviewer: "Reviewer",
};

function defaultAllowedForRole(item, role) {
  if (item.adminOnly) return false;
  if (item.alwaysAllowed) return true;
  if (item.managerOrAdminOnly && role !== "manager") return false;
  const perms = normalizePermissions(DEFAULT_ROLE_PERMS[role] || []);
  return perms.includes(item.permission);
}

export default function PageAccess() {
  const configurablePages = useMemo(
    () => navItems.filter((item) => !item.adminOnly),
    [],
  );

  const [activeTab, setActiveTab] = useState("role"); // "role" | "user"
  const [applicablePages, setApplicablePages] = useState(() => getCachedRoleApplicablePages());
  const [savedRules, setSavedRules] = useState(() => getCachedPageAccessRules());
  const [draftRules, setDraftRules] = useState(() => getCachedPageAccessRules());

  const [users, setUsers] = useState([]);
  const [selectedUserId, setSelectedUserId] = useState("");
  const [savedUserRules, setSavedUserRules] = useState(() => getCachedUserPageAccessRules());
  const [draftUserRules, setDraftUserRules] = useState(() => getCachedUserPageAccessRules());

  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const applyServerPayload = useCallback((res, { dispatch = false } = {}) => {
    const normalizedApplicable =
      res?.applicablePages && typeof res.applicablePages === "object"
        ? normalizeRoleApplicablePages(res.applicablePages)
        : getCachedRoleApplicablePages();
    setApplicablePages(normalizedApplicable);
    setCachedRoleApplicablePages(normalizedApplicable, { dispatch: false });

    const normalizedRole = normalizePageAccessRules(res?.rules, normalizedApplicable);
    setSavedRules(normalizedRole);
    setDraftRules(normalizedRole);
    setCachedPageAccessRules(normalizedRole, { dispatch: false });

    const normalizedUser = normalizeUserPageAccessRules(res?.userRules || {});
    setSavedUserRules(normalizedUser);
    setDraftUserRules(normalizedUser);
    setCachedUserPageAccessRules(normalizedUser, { dispatch: false });

    if (Array.isArray(res?.users)) {
      setUsers(res.users);
      setSelectedUserId((prev) => {
        if (prev && res.users.some((u) => String(u.id) === String(prev))) return String(prev);
        return res.users[0] ? String(res.users[0].id) : "";
      });
    }

    if (dispatch) {
      setCachedPageAccessRules(normalizedRole, { dispatch: true });
    }
  }, []);

  const loadRules = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api("/page-access", { silent: true });
      applyServerPayload(res, { dispatch: false });
    } catch (err) {
      showToast("error", err?.message || "Failed to load page access rules.");
    } finally {
      setLoading(false);
    }
  }, [applyServerPayload]);

  useEffect(() => {
    void loadRules();
  }, [loadRules]);

  const selectedUser = useMemo(
    () => users.find((u) => String(u.id) === String(selectedUserId)) || null,
    [users, selectedUserId],
  );

  const isEffectiveAllowed = useCallback(
    (item, role, rulesObj) => {
      if (item.alwaysAllowed) return true;
      if (!isPageEligibleForRole(item.path, role, applicablePages)) return false;
      const map = rulesObj?.[role];
      if (map && Object.prototype.hasOwnProperty.call(map, item.path)) {
        return Boolean(map[item.path]);
      }
      return defaultAllowedForRole(item, role);
    },
    [applicablePages],
  );

  const isUserEffectiveAllowed = useCallback(
    (item, userObj, roleRulesObj, userRulesObj) => {
      if (!userObj) return false;
      if (item.alwaysAllowed) return true;
      if (!isPageEligibleForRole(item.path, userObj.role, applicablePages)) return false;
      const uMap = userRulesObj?.[String(userObj.id)];
      if (uMap && Object.prototype.hasOwnProperty.call(uMap, item.path)) {
        return Boolean(uMap[item.path]);
      }
      return isEffectiveAllowed(item, userObj.role, roleRulesObj);
    },
    [applicablePages, isEffectiveAllowed],
  );

  const hasUserOverride = useCallback((item, userObj, userRulesObj) => {
    if (!userObj) return false;
    const uMap = userRulesObj?.[String(userObj.id)];
    return Boolean(uMap && Object.prototype.hasOwnProperty.call(uMap, item.path));
  }, []);

  // Role tab mutations
  const toggleCell = (item, role) => {
    if (item.alwaysAllowed || !isPageEligibleForRole(item.path, role, applicablePages)) return;
    setDraftRules((prev) => {
      const current = isEffectiveAllowed(item, role, prev);
      const next = {
        manager: { ...(prev.manager || {}) },
        editor: { ...(prev.editor || {}) },
        guest: { ...(prev.guest || {}) },
        reviewer: { ...(prev.reviewer || {}) },
      };
      next[role][item.path] = !current;
      return next;
    });
  };

  const setRoleAll = (role, allowed) => {
    setDraftRules((prev) => {
      const next = {
        manager: { ...(prev.manager || {}) },
        editor: { ...(prev.editor || {}) },
        guest: { ...(prev.guest || {}) },
        reviewer: { ...(prev.reviewer || {}) },
      };
      for (const item of configurablePages) {
        if (item.alwaysAllowed) {
          next[role][item.path] = true;
          continue;
        }
        if (!isPageEligibleForRole(item.path, role, applicablePages)) {
          next[role][item.path] = false;
          continue;
        }
        next[role][item.path] = allowed;
      }
      return next;
    });
  };

  // User tab mutations
  const toggleUserCell = (item) => {
    if (!selectedUser) return;
    if (item.alwaysAllowed || !isPageEligibleForRole(item.path, selectedUser.role, applicablePages)) return;
    const uid = String(selectedUser.id);
    setDraftUserRules((prev) => {
      const current = isUserEffectiveAllowed(item, selectedUser, savedRules, prev);
      const next = { ...prev };
      const uMap = { ...(next[uid] || {}) };
      uMap[item.path] = !current;
      next[uid] = uMap;
      return next;
    });
  };

  const clearUserCellOverride = (item) => {
    if (!selectedUser) return;
    const uid = String(selectedUser.id);
    setDraftUserRules((prev) => {
      const uMap = { ...(prev[uid] || {}) };
      if (!Object.prototype.hasOwnProperty.call(uMap, item.path)) return prev;
      delete uMap[item.path];
      const next = { ...prev };
      if (Object.keys(uMap).length === 0) delete next[uid];
      else next[uid] = uMap;
      return next;
    });
  };

  const setSelectedUserAll = (allowed) => {
    if (!selectedUser) return;
    const uid = String(selectedUser.id);
    setDraftUserRules((prev) => {
      const next = { ...prev };
      const uMap = { ...(next[uid] || {}) };
      for (const item of configurablePages) {
        if (item.alwaysAllowed || !isPageEligibleForRole(item.path, selectedUser.role, applicablePages)) continue;
        uMap[item.path] = allowed;
      }
      next[uid] = uMap;
      return next;
    });
  };

  const clearSelectedUserOverridesDraft = () => {
    if (!selectedUser) return;
    const uid = String(selectedUser.id);
    setDraftUserRules((prev) => {
      if (!prev[uid]) return prev;
      const next = { ...prev };
      delete next[uid];
      return next;
    });
  };

  const roleDirty = useMemo(
    () => JSON.stringify(draftRules) !== JSON.stringify(savedRules),
    [draftRules, savedRules],
  );

  const userDirty = useMemo(() => {
    if (!selectedUser) return false;
    const uid = String(selectedUser.id);
    return (
      JSON.stringify(draftUserRules[uid] || {}) !==
      JSON.stringify(savedUserRules[uid] || {})
    );
  }, [draftUserRules, savedUserRules, selectedUser]);

  const dirty = activeTab === "role" ? roleDirty : userDirty;

  const handleSave = async () => {
    setSaving(true);
    try {
      if (activeTab === "role") {
        const res = await api("/page-access", {
          method: "PUT",
          body: JSON.stringify({ rules: draftRules }),
        });
        applyServerPayload(res, { dispatch: true });
        showToast("success", "Role page access settings saved.");
      } else {
        if (!selectedUser) return;
        const uid = String(selectedUser.id);
        const savedMap = savedUserRules[uid] || {};
        const draftMap = draftUserRules[uid] || {};
        const pagesPayload = {};
        const allKeys = new Set([...Object.keys(savedMap), ...Object.keys(draftMap)]);
        for (const k of allKeys) {
          if (Object.prototype.hasOwnProperty.call(draftMap, k)) {
            pagesPayload[k] = draftMap[k];
          } else {
            // Explicitly null removes override so user inherits from role
            pagesPayload[k] = null;
          }
        }
        const res = await api("/page-access", {
          method: "PUT",
          body: JSON.stringify({ userId: uid, pages: pagesPayload }),
        });
        applyServerPayload(res, { dispatch: true });
        showToast("success", `Page access saved for ${selectedUser.full_name || selectedUser.email}.`);
      }
    } catch (err) {
      showToast("error", err?.message || "Failed to save page access settings.");
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    setSaving(true);
    try {
      if (activeTab === "role") {
        const res = await api("/page-access", { method: "DELETE" });
        applyServerPayload(res, { dispatch: true });
        showToast("success", "Page access reset to default role permissions.");
      } else {
        if (!selectedUser) return;
        const uid = String(selectedUser.id);
        const res = await api(`/page-access?userId=${encodeURIComponent(uid)}`, {
          method: "DELETE",
        });
        applyServerPayload(res, { dispatch: true });
        showToast(
          "success",
          `Cleared custom overrides for ${selectedUser.full_name || selectedUser.email}.`,
        );
      }
    } catch (err) {
      showToast("error", err?.message || "Failed to reset page access.");
    } finally {
      setSaving(false);
    }
  };

  const groupedPages = useMemo(() => {
    const term = search.trim().toLowerCase();
    const map = new Map();
    for (const item of configurablePages) {
      if (term) {
        const hay = `${item.label} ${item.group} ${item.subGroup || ""} ${item.path}`.toLowerCase();
        if (!hay.includes(term)) continue;
      }
      if (!map.has(item.group)) map.set(item.group, []);
      map.get(item.group).push(item);
    }
    return Array.from(map.entries());
  }, [configurablePages, search]);

  const selectedUserOverrideCount = useMemo(() => {
    if (!selectedUser) return 0;
    const uMap = draftUserRules[String(selectedUser.id)];
    return uMap ? Object.keys(uMap).length : 0;
  }, [draftUserRules, selectedUser]);

  return (
    <div className="page page-access-page">
      <section className="card page-access-card">
        <div className="page-access-header">
          <div className="page-access-title-wrap">
            <ShieldCheck size={20} className="page-access-icon" />
            <div>
              <h2>Page Access</h2>
              <p className="page-access-subtitle">
                {activeTab === "role" ? (
                  <>
                    Choose which pages <strong>Manager</strong>, <strong>Editor</strong>,{" "}
                    <strong>Guest</strong>, and <strong>Reviewer</strong> can see. Admin always retains full access to every page.
                  </>
                ) : (
                  <>
                    Override page visibility for an individual user. Custom user settings take precedence over role rules within their role&apos;s allowed boundaries.
                  </>
                )}
              </p>
            </div>
          </div>

          <div className="page-access-toolbar-actions">
            <button
              type="button"
              className="secondary"
              disabled={saving || loading || (activeTab === "user" && !selectedUser)}
              onClick={handleReset}
            >
              <RotateCcw size={15} />
              <span>{activeTab === "role" ? "Reset Defaults" : "Reset User Overrides"}</span>
            </button>
            <button
              type="button"
              className="primary"
              disabled={saving || loading || !dirty || (activeTab === "user" && !selectedUser)}
              onClick={handleSave}
            >
              <Save size={15} />
              <span>{saving ? "Saving…" : dirty ? "Save Changes" : "Saved"}</span>
            </button>
          </div>
        </div>

        <div className="page-access-tabs" role="tablist" aria-label="Page access mode">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "role"}
            className={`page-access-tab${activeTab === "role" ? " is-active" : ""}`}
            onClick={() => setActiveTab("role")}
          >
            <Users size={15} />
            <span>Access by Role</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "user"}
            className={`page-access-tab${activeTab === "user" ? " is-active" : ""}`}
            onClick={() => setActiveTab("user")}
          >
            <UserCheck size={15} />
            <span>Access by User</span>
          </button>
        </div>

        {activeTab === "user" ? (
          <div className="page-access-user-bar">
            <label className="page-access-user-select-wrap">
              <span>User</span>
              <select
                value={selectedUserId}
                onChange={(e) => setSelectedUserId(e.target.value)}
                disabled={loading || users.length === 0}
              >
                {users.length === 0 ? (
                  <option value="">No configurable users found</option>
                ) : (
                  users.map((u) => {
                    const customCount = draftUserRules[String(u.id)]
                      ? Object.keys(draftUserRules[String(u.id)]).length
                      : 0;
                    const labelRole = ROLE_LABELS[u.role] || u.role;
                    const disabledTag = u.is_disabled ? " (Disabled)" : "";
                    const customTag = customCount > 0 ? ` · ${customCount} custom` : "";
                    return (
                      <option key={u.id} value={u.id}>
                        {u.full_name || u.email} — {labelRole}
                        {disabledTag}
                        {customTag}
                      </option>
                    );
                  })
                )}
              </select>
            </label>

            {selectedUser ? (
              <div className="page-access-user-meta">
                <span className="page-access-role-badge">
                  {ROLE_LABELS[selectedUser.role] || selectedUser.role}
                </span>
                <span className="page-access-override-summary">
                  {selectedUserOverrideCount > 0
                    ? `${selectedUserOverrideCount} custom override${selectedUserOverrideCount === 1 ? "" : "s"}`
                    : "Inheriting all from role"}
                </span>
                <div className="page-access-role-quick">
                  <button
                    type="button"
                    onClick={() => setSelectedUserAll(true)}
                    title="Allow all applicable pages for this user"
                  >
                    Allow All
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedUserAll(false)}
                    title="Hide all applicable pages for this user"
                  >
                    Hide All
                  </button>
                  <button
                    type="button"
                    onClick={clearSelectedUserOverridesDraft}
                    disabled={selectedUserOverrideCount === 0}
                    title="Revert all rows to inherit from role"
                  >
                    Inherit Role
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="page-access-search">
          <Search size={15} />
          <input
            type="text"
            placeholder="Filter pages by name, group, or path..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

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
      </section>
    </div>
  );
}
