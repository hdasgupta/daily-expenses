/**
 * @file frontend/src/pages/MinimalPages/MinimalPages.jsx
 * @description Admin-only page under Administration -> Users to configure role-wise and user-wise
 *              visible pages when "Minimal pages" is selected in Settings -> Page View.
 *              Strictly integrated with Page Access: pages blocked in Page Access cannot be enabled.
 * @exports MinimalPages
 */

import React, { useEffect, useMemo, useState } from "react";
import { Minimize2, RotateCcw, Save, Search, UserCheck, Users } from "lucide-react";
import { api } from "../../lib/api";
import { showToast } from "../../lib/toast";
import { navItems } from "../../components/Layout/Layout";
import {
  getCachedPageAccessRules,
  getCachedRoleApplicablePages,
  getCachedUserPageAccessRules,
  isPageEligibleForRole,
  normalizePageAccessRules,
  normalizeRoleApplicablePages,
  normalizeUserPageAccessRules,
  resolveRolePageOverride,
} from "../../lib/pageAccess";
import {
  DEFAULT_MINIMAL_PATHS,
  MINIMAL_MANAGED_ROLES,
  getCachedMinimalPagesRules,
  getCachedUserMinimalPagesRules,
  normalizeMinimalPagesRules,
  normalizeUserMinimalPagesRules,
  setCachedMinimalPagesRules,
  setCachedUserMinimalPagesRules,
} from "../../lib/minimalPages";
import "../PageAccess/pageAccess.css";

const ROLE_LABELS = {
  admin: "Admin",
  manager: "Manager",
  editor: "Editor",
  guest: "Guest",
  reviewer: "Reviewer",
};

function isAllowedByPageAccessForRole(pagePath, role, paRules, applicablePages) {
  if (role === "admin") return true;
  if (!isPageEligibleForRole(pagePath, role, applicablePages)) return false;
  const roleMap = paRules?.[role];
  if (roleMap && Object.prototype.hasOwnProperty.call(roleMap, pagePath)) {
    return Boolean(roleMap[pagePath]);
  }
  return true;
}

function isAllowedByPageAccessForUser(pagePath, userObj, paRules, userPaRules, applicablePages) {
  if (!userObj) return false;
  const role = String(userObj.role || "").trim().toLowerCase();
  if (role === "admin") return true;
  if (!isPageEligibleForRole(pagePath, role, applicablePages)) return false;
  const override = resolveRolePageOverride(pagePath, role, paRules, userObj.id, userPaRules);
  if (override === false) return false;
  return true;
}

export default function MinimalPages() {
  const [activeTab, setActiveTab] = useState("role");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");

  const [savedRules, setSavedRules] = useState(() => getCachedMinimalPagesRules());
  const [draftRules, setDraftRules] = useState(() => getCachedMinimalPagesRules());

  const [users, setUsers] = useState([]);
  const [selectedUserId, setSelectedUserId] = useState("");
  const [savedUserRules, setSavedUserRules] = useState(() => getCachedUserMinimalPagesRules());
  const [draftUserRules, setDraftUserRules] = useState(() => getCachedUserMinimalPagesRules());

  // Page Access state for strict integration
  const [paRules, setPaRules] = useState(() => getCachedPageAccessRules());
  const [userPaRules, setUserPaRules] = useState(() => getCachedUserPageAccessRules());
  const [applicablePages, setApplicablePages] = useState(() => getCachedRoleApplicablePages());

  const applyServerPayload = (res, { dispatch = true } = {}) => {
    const normRole = normalizeMinimalPagesRules(res?.rules || {});
    setSavedRules(normRole);
    setDraftRules(normRole);
    setCachedMinimalPagesRules(normRole, { dispatch: false });

    const normUser = normalizeUserMinimalPagesRules(res?.userRules || {});
    setSavedUserRules(normUser);
    setDraftUserRules(normUser);
    setCachedUserMinimalPagesRules(normUser, { dispatch: false });

    if (Array.isArray(res?.users)) {
      setUsers(res.users);
      setSelectedUserId((prev) => {
        if (prev && res.users.some((u) => String(u.id) === String(prev))) return String(prev);
        return res.users[0] ? String(res.users[0].id) : "";
      });
    }
    if (dispatch) {
      setCachedMinimalPagesRules(normRole, { dispatch: true });
    }
  };

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([
      api("/minimal-pages", { silent: true }),
      api("/page-access", { silent: true }).catch(() => null),
    ])
      .then(([mpRes, paRes]) => {
        if (!active) return;
        if (paRes) {
          const normApp = normalizeRoleApplicablePages(paRes.applicablePages || {});
          setApplicablePages(normApp);
          setPaRules(normalizePageAccessRules(paRes.rules || {}, normApp));
          setUserPaRules(normalizeUserPageAccessRules(paRes.userRules || {}));
        }
        applyServerPayload(mpRes, { dispatch: true });
      })
      .catch((err) => {
        if (!active) return;
        showToast(err?.message || "Failed to load minimal pages configuration.", "error");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const selectedUser = useMemo(
    () => users.find((u) => String(u.id) === String(selectedUserId)) || null,
    [users, selectedUserId],
  );

  const groupedPages = useMemo(() => {
    const qLower = search.trim().toLowerCase();
    const groups = new Map();
    for (const item of navItems) {
      if (qLower) {
        const hay = `${item.label} ${item.path} ${item.group || ""}`.toLowerCase();
        if (!hay.includes(qLower)) continue;
      }
      const g = item.group || "Other";
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(item);
    }
    return Array.from(groups.entries());
  }, [search]);

  const getRoleEffective = (role, pagePath, rulesObj = draftRules) => {
    if (!isAllowedByPageAccessForRole(pagePath, role, paRules, applicablePages)) return false;
    const map = rulesObj?.[role];
    if (map && Object.prototype.hasOwnProperty.call(map, pagePath)) {
      return Boolean(map[pagePath]);
    }
    return DEFAULT_MINIMAL_PATHS.has(pagePath);
  };

  const getUserEffective = (userObj, pagePath, userRulesObj = draftUserRules, roleRulesObj = savedRules) => {
    if (!userObj) return false;
    if (!isAllowedByPageAccessForUser(pagePath, userObj, paRules, userPaRules, applicablePages)) {
      return false;
    }
    const uid = String(userObj.id);
    const uMap = userRulesObj?.[uid];
    if (uMap && Object.prototype.hasOwnProperty.call(uMap, pagePath)) {
      return Boolean(uMap[pagePath]);
    }
    const role = String(userObj.role || "").trim().toLowerCase();
    return getRoleEffective(role, pagePath, roleRulesObj);
  };

  const toggleRolePage = (role, pagePath) => {
    if (!isAllowedByPageAccessForRole(pagePath, role, paRules, applicablePages)) return;
    setDraftRules((prev) => {
      const current = getRoleEffective(role, pagePath, prev);
      return {
        ...prev,
        [role]: {
          ...(prev[role] || {}),
          [pagePath]: !current,
        },
      };
    });
  };

  const setAllForRole = (role, allowed) => {
    setDraftRules((prev) => {
      const nextRole = { ...(prev[role] || {}) };
      for (const item of navItems) {
        if (!isAllowedByPageAccessForRole(item.path, role, paRules, applicablePages)) continue;
        nextRole[item.path] = allowed;
      }
      return { ...prev, [role]: nextRole };
    });
  };

  const toggleUserPage = (pagePath) => {
    if (!selectedUser) return;
    if (!isAllowedByPageAccessForUser(pagePath, selectedUser, paRules, userPaRules, applicablePages)) {
      return;
    }
    const uid = String(selectedUser.id);
    setDraftUserRules((prev) => {
      const current = getUserEffective(selectedUser, pagePath, prev, savedRules);
      return {
        ...prev,
        [uid]: {
          ...(prev[uid] || {}),
          [pagePath]: !current,
        },
      };
    });
  };

  const clearUserOverrideForPage = (pagePath) => {
    if (!selectedUser) return;
    const uid = String(selectedUser.id);
    setDraftUserRules((prev) => {
      const nextUser = { ...(prev[uid] || {}) };
      delete nextUser[pagePath];
      const next = { ...prev };
      if (Object.keys(nextUser).length === 0) {
        delete next[uid];
      } else {
        next[uid] = nextUser;
      }
      return next;
    });
  };

  const setAllForSelectedUser = (allowed) => {
    if (!selectedUser) return;
    const uid = String(selectedUser.id);
    setDraftUserRules((prev) => {
      const nextUser = { ...(prev[uid] || {}) };
      for (const item of navItems) {
        if (!isAllowedByPageAccessForUser(item.path, selectedUser, paRules, userPaRules, applicablePages)) {
          continue;
        }
        nextUser[item.path] = allowed;
      }
      return { ...prev, [uid]: nextUser };
    });
  };

  const hasUnsavedChanges = useMemo(() => {
    if (activeTab === "role") {
      return JSON.stringify(draftRules) !== JSON.stringify(savedRules);
    }
    const uid = String(selectedUserId || "");
    if (!uid) return false;
    return JSON.stringify(draftUserRules[uid] || {}) !== JSON.stringify(savedUserRules[uid] || {});
  }, [activeTab, draftRules, savedRules, draftUserRules, savedUserRules, selectedUserId]);

  const handleSave = async () => {
    setSaving(true);
    try {
      if (activeTab === "role") {
        const res = await api("/minimal-pages", {
          method: "PUT",
          body: JSON.stringify({ rules: draftRules }),
        });
        applyServerPayload(res, { dispatch: true });
        showToast("Role-wise minimal pages saved.", "success");
      } else if (selectedUser) {
        const uid = String(selectedUser.id);
        const res = await api("/minimal-pages", {
          method: "PUT",
          body: JSON.stringify({
            userId: selectedUser.id,
            pages: draftUserRules[uid] || {},
          }),
        });
        applyServerPayload(res, { dispatch: true });
        showToast(`Minimal pages saved for ${selectedUser.name}.`, "success");
      }
    } catch (err) {
      showToast(err?.message || "Failed to save minimal pages.", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    setSaving(true);
    try {
      if (activeTab === "role") {
        const res = await api("/minimal-pages", { method: "DELETE" });
        applyServerPayload(res, { dispatch: true });
        showToast("Role-wise minimal pages reset to defaults.", "success");
      } else if (selectedUser) {
        const res = await api(
          `/minimal-pages?userId=${encodeURIComponent(String(selectedUser.id))}`,
          { method: "DELETE" },
        );
        applyServerPayload(res, { dispatch: true });
        showToast(`Minimal pages reset to role defaults for ${selectedUser.name}.`, "success");
      }
    } catch (err) {
      showToast(err?.message || "Failed to reset minimal pages.", "error");
    } finally {
      setSaving(false);
    }
  };

  const selectedUserCustomCount = selectedUser
    ? Object.keys(draftUserRules[String(selectedUser.id)] || {}).length
    : 0;

  return (
    <div className="page page-access-page">
      <section className="card page-access-card">
        <div className="page-access-header">
          <div className="page-access-title-wrap">
            <Minimize2 size={20} className="page-access-icon" />
            <div>
              <h1>Minimal Pages</h1>
              <p className="page-access-subtitle">
                Choose which pages remain visible role-wise or user-wise when a user selects{" "}
                <strong>Minimal pages</strong> in Settings &rarr; Page View. Pages blocked in{" "}
                <strong>Page Access</strong> are automatically disabled here.
              </p>
            </div>
          </div>
          <div className="page-access-toolbar-actions">
            <button
              type="button"
              className="secondary"
              disabled={loading || saving}
              onClick={() => void handleReset()}
            >
              <RotateCcw size={15} />
              <span>{activeTab === "role" ? "Reset Defaults" : "Inherit Role"}</span>
            </button>
            <button
              type="button"
              className="primary"
              disabled={loading || saving || !hasUnsavedChanges}
              onClick={() => void handleSave()}
            >
              <Save size={15} />
              <span>{saving ? "Saving…" : "Save Changes"}</span>
            </button>
          </div>
        </div>

        <div className="page-access-tabs" role="tablist" aria-label="Minimal pages mode">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "role"}
            className={`page-access-tab${activeTab === "role" ? " is-active" : ""}`}
            onClick={() => setActiveTab("role")}
          >
            <Users size={15} />
            <span>By Role</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "user"}
            className={`page-access-tab${activeTab === "user" ? " is-active" : ""}`}
            onClick={() => setActiveTab("user")}
          >
            <UserCheck size={15} />
            <span>By User</span>
          </button>
        </div>

        {activeTab === "user" ? (
          <div className="page-access-user-bar">
            <label className="page-access-user-select-wrap">
              <span>Select user</span>
              <select
                value={selectedUserId}
                onChange={(e) => setSelectedUserId(e.target.value)}
                disabled={loading || users.length === 0}
              >
                {users.length === 0 ? (
                  <option value="">No users found</option>
                ) : (
                  users.map((u) => (
                    <option key={u.id} value={String(u.id)}>
                      {u.name} ({ROLE_LABELS[u.role] || u.role || "User"})
                      {!u.isActive ? " — Inactive" : ""}
                    </option>
                  ))
                )}
              </select>
            </label>
            {selectedUser ? (
              <div className="page-access-user-meta">
                <span className="page-access-role-badge">
                  {ROLE_LABELS[selectedUser.role] || selectedUser.role}
                </span>
                <span className="page-access-override-summary">
                  {selectedUserCustomCount > 0
                    ? `${selectedUserCustomCount} custom override${selectedUserCustomCount === 1 ? "" : "s"}`
                    : "Inheriting role minimal pages"}
                </span>
                <div className="page-access-role-quick">
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => setAllForSelectedUser(true)}
                  >
                    Select all
                  </button>
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => setAllForSelectedUser(false)}
                  >
                    Clear all
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="page-access-search">
          <Search size={15} />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter pages by name, path, or group…"
          />
        </div>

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
      </section>
    </div>
  );
}
