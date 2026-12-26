/**
 * @file frontend/src/pages/PageAccess/PageAccess.jsx
 * @description Admin-only page to configure which pages Manager, Editor, and Guest roles can view.
 * @exports PageAccess
 */

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { RotateCcw, Save, Search, ShieldCheck } from "lucide-react";
import { api, showToast } from "../../lib/api";
import {
  MANAGED_ROLES,
  getCachedPageAccessRules,
  isPageEligibleForRole,
  normalizePageAccessRules,
  setCachedPageAccessRules,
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

  const [savedRules, setSavedRules] = useState(() => getCachedPageAccessRules());
  const [draftRules, setDraftRules] = useState(() => getCachedPageAccessRules());
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadRules = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api("/page-access", { silent: true });
      const normalized = normalizePageAccessRules(res?.rules);
      setSavedRules(normalized);
      setDraftRules(normalized);
      setCachedPageAccessRules(normalized, { dispatch: false });
    } catch (err) {
      showToast("error", err?.message || "Failed to load page access rules.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRules();
  }, [loadRules]);

  const isEffectiveAllowed = useCallback((item, role, rulesObj) => {
    if (item.alwaysAllowed) return true;
    if (!isPageEligibleForRole(item.path, role)) return false;
    const map = rulesObj?.[role];
    if (map && Object.prototype.hasOwnProperty.call(map, item.path)) {
      return Boolean(map[item.path]);
    }
    return defaultAllowedForRole(item, role);
  }, []);

  const toggleCell = (item, role) => {
    if (item.alwaysAllowed || !isPageEligibleForRole(item.path, role)) return;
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
        if (!isPageEligibleForRole(item.path, role)) {
          next[role][item.path] = false;
          continue;
        }
        next[role][item.path] = allowed;
      }
      return next;
    });
  };

  const dirty = useMemo(
    () => JSON.stringify(draftRules) !== JSON.stringify(savedRules),
    [draftRules, savedRules],
  );

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await api("/page-access", {
        method: "PUT",
        body: JSON.stringify({ rules: draftRules }),
      });
      const normalized = normalizePageAccessRules(res?.rules || draftRules);
      setSavedRules(normalized);
      setDraftRules(normalized);
      setCachedPageAccessRules(normalized, { dispatch: true });
      showToast("success", "Page access settings saved.");
    } catch (err) {
      showToast("error", err?.message || "Failed to save page access settings.");
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    setSaving(true);
    try {
      const res = await api("/page-access", { method: "DELETE" });
      const normalized = normalizePageAccessRules(res?.rules);
      setSavedRules(normalized);
      setDraftRules(normalized);
      setCachedPageAccessRules(normalized, { dispatch: true });
      showToast("success", "Page access reset to default role permissions.");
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

  return (
    <div className="page page-access-page">
      <section className="card page-access-card">
        <div className="page-access-header">
          <div className="page-access-title-wrap">
            <ShieldCheck size={20} className="page-access-icon" />
            <div>
              <h2>Role Page Access</h2>
              <p className="page-access-subtitle">
                Choose which pages <strong>Manager</strong>, <strong>Editor</strong>,{" "}
                <strong>Guest</strong>, and <strong>Reviewer</strong> can see. Admin always retains full access to every page.
              </p>
            </div>
          </div>

          <div className="page-access-toolbar-actions">
            <button
              type="button"
              className="secondary"
              disabled={saving || loading}
              onClick={handleReset}
            >
              <RotateCcw size={15} />
              <span>Reset Defaults</span>
            </button>
            <button
              type="button"
              className="primary"
              disabled={saving || loading || !dirty}
              onClick={handleSave}
            >
              <Save size={15} />
              <span>{saving ? "Saving…" : dirty ? "Save Changes" : "Saved"}</span>
            </button>
          </div>
        </div>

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
        ) : (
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
                            title={`Allow all pages for ${ROLE_LABELS[role]}`}
                          >
                            All
                          </button>
                          <button
                            type="button"
                            onClick={() => setRoleAll(role, false)}
                            title={`Hide all pages for ${ROLE_LABELS[role]}`}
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
                            const lockedOff = !lockedOn && !isPageEligibleForRole(item.path, role);
                            const disabled = lockedOn || lockedOff;
                            const checked = isEffectiveAllowed(item, role, draftRules);
                            const lockTitle = lockedOn
                              ? "Always allowed for all roles"
                              : item.guestOnly && role !== "guest"
                                ? "Guest only"
                                : lockedOff
                                  ? `Not applicable for ${ROLE_LABELS[role]}`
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
        )}
      </section>
    </div>
  );
}
