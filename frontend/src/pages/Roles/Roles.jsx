/**
 * @file frontend/src/pages/Roles/Roles.jsx
 * @description Admin-only page to insert, edit, remove roles and choose applicable pages per role.
 * @exports Roles
 */

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { KeyRound, Pencil, Plus, Save, Search, Trash2, X } from "lucide-react";
import { api, showToast } from "../../lib/api";
import { isPageEligibleForRole, setCachedRoleApplicablePages } from "../../lib/pageAccess";
import { navItems } from "../../components/Layout/Layout";
import "./roles.css";

function formatRoleTitle(name) {
  const clean = String(name || "").trim();
  if (!clean) return "";
  return clean
    .split(/[-_]+/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export default function Roles() {
  const configurablePages = useMemo(
    () => navItems.filter((item) => !item.adminOnly),
    [],
  );

  const [roles, setRoles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Editor state: null = closed, { mode: "create" | "edit", id, name, isProtected, pages: Set }
  const [editor, setEditor] = useState(null);
  const [pageSearch, setPageSearch] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  const getDefaultApplicablePages = useCallback(
    (roleName) => {
      const set = new Set();
      for (const item of configurablePages) {
        if (item.alwaysAllowed || isPageEligibleForRole(item.path, roleName)) {
          set.add(item.path);
        }
      }
      return set;
    },
    [configurablePages],
  );

  const loadRoles = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api("/roles/manage", { silent: true });
      setRoles(Array.isArray(res?.roles) ? res.roles : []);
    } catch (err) {
      showToast("error", err?.message || "Failed to load roles.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRoles();
  }, [loadRoles]);

  const openCreate = () => {
    setConfirmDeleteId(null);
    setPageSearch("");
    setEditor({
      mode: "create",
      id: null,
      name: "",
      isProtected: false,
      pages: new Set(["/faq"]),
    });
  };

  const openEdit = (role) => {
    setConfirmDeleteId(null);
    setPageSearch("");
    const initialPages = Array.isArray(role.applicablePages)
      ? new Set(role.applicablePages)
      : getDefaultApplicablePages(role.name);
    for (const item of configurablePages) {
      if (item.alwaysAllowed) initialPages.add(item.path);
    }
    setEditor({
      mode: "edit",
      id: role.id,
      name: role.name,
      isProtected: Boolean(role.isProtected),
      pages: initialPages,
    });
  };

  const closeEditor = () => {
    setEditor(null);
    setPageSearch("");
  };

  const togglePage = (item) => {
    if (!editor || editor.isProtected || item.alwaysAllowed) return;
    setEditor((prev) => {
      if (!prev) return prev;
      const nextPages = new Set(prev.pages);
      if (nextPages.has(item.path)) nextPages.delete(item.path);
      else nextPages.add(item.path);
      return { ...prev, pages: nextPages };
    });
  };

  const setAllPages = (checked) => {
    if (!editor || editor.isProtected) return;
    setEditor((prev) => {
      if (!prev) return prev;
      const nextPages = new Set();
      for (const item of configurablePages) {
        if (item.alwaysAllowed || checked) nextPages.add(item.path);
      }
      return { ...prev, pages: nextPages };
    });
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!editor) return;
    const trimmed = String(editor.name || "").trim();
    if (!trimmed) {
      showToast("error", "Please enter a role name.");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: trimmed,
        applicablePages: Array.from(editor.pages),
      };
      const res =
        editor.mode === "create"
          ? await api("/roles/manage", {
              method: "POST",
              body: JSON.stringify(payload),
            })
          : await api(`/roles/manage/${encodeURIComponent(editor.id)}`, {
              method: "PUT",
              body: JSON.stringify(payload),
            });
      if (Array.isArray(res?.roles)) {
        setRoles(res.roles);
        const applicableMap = {};
        for (const r of res.roles) {
          if (Array.isArray(r.applicablePages)) {
            applicableMap[String(r.name || "").trim().toLowerCase()] = r.applicablePages;
          }
        }
        setCachedRoleApplicablePages(applicableMap, { dispatch: true });
      }
      showToast(
        "success",
        editor.mode === "create"
          ? `Role "${formatRoleTitle(trimmed)}" created.`
          : `Role "${formatRoleTitle(trimmed)}" updated.`,
      );
      closeEditor();
    } catch (err) {
      showToast("error", err?.message || "Failed to save role.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (role) => {
    setSaving(true);
    try {
      const res = await api(`/roles/manage/${encodeURIComponent(role.id)}`, {
        method: "DELETE",
      });
      if (Array.isArray(res?.roles)) {
        setRoles(res.roles);
        const applicableMap = {};
        for (const r of res.roles) {
          if (Array.isArray(r.applicablePages)) {
            applicableMap[String(r.name || "").trim().toLowerCase()] = r.applicablePages;
          }
        }
        setCachedRoleApplicablePages(applicableMap, { dispatch: true });
      }
      setConfirmDeleteId(null);
      if (editor?.id === role.id) closeEditor();
      showToast("success", `Role "${formatRoleTitle(role.name)}" removed.`);
    } catch (err) {
      showToast("error", err?.message || "Failed to remove role.");
    } finally {
      setSaving(false);
    }
  };

  const groupedPages = useMemo(() => {
    const term = pageSearch.trim().toLowerCase();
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
  }, [configurablePages, pageSearch]);

  const roleApplicableCount = useCallback(
    (role) => {
      if (role.isProtected) return "All pages";
      const pages = Array.isArray(role.applicablePages)
        ? role.applicablePages
        : Array.from(getDefaultApplicablePages(role.name));
      return `${pages.length} page${pages.length === 1 ? "" : "s"}`;
    },
    [getDefaultApplicablePages],
  );

  return (
    <div className="page roles-page">
      <section className="card roles-card">
        <div className="roles-header">
          <div className="roles-title-wrap">
            <KeyRound size={20} className="roles-icon" />
            <div>
              <h2>Roles</h2>
              <p className="roles-subtitle">
                Create, edit, or remove roles and choose which pages are applicable to each role. Admin always retains full access.
              </p>
            </div>
          </div>

          <button type="button" className="primary roles-add-btn" onClick={openCreate}>
            <Plus size={15} />
            <span>Add Role</span>
          </button>
        </div>

        {loading ? (
          <p className="roles-empty">Loading roles…</p>
        ) : roles.length === 0 ? (
          <p className="roles-empty">No roles found.</p>
        ) : (
          <div className="roles-table-wrap">
            <table className="roles-table">
              <thead>
                <tr>
                  <th>Role</th>
                  <th>Type</th>
                  <th className="roles-center-col">Users</th>
                  <th className="roles-center-col">Applicable Pages</th>
                  <th className="roles-actions-col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {roles.map((role) => (
                  <tr key={role.id} className={editor?.id === role.id ? "is-editing" : undefined}>
                    <td>
                      <div className="roles-name">{formatRoleTitle(role.name)}</div>
                      <div className="roles-slug">{role.name}</div>
                    </td>
                    <td>
                      <span
                        className={`roles-pill${
                          role.isProtected
                            ? " is-protected"
                            : role.isSystem
                              ? " is-system"
                              : " is-custom"
                        }`}
                      >
                        {role.isProtected ? "Protected" : role.isSystem ? "Built-in" : "Custom"}
                      </span>
                    </td>
                    <td className="roles-center-col">{role.userCount}</td>
                    <td className="roles-center-col">{roleApplicableCount(role)}</td>
                    <td className="roles-actions-cell">
                      {confirmDeleteId === role.id ? (
                        <div className="roles-confirm-wrap">
                          <button
                            type="button"
                            className="roles-action-btn is-danger"
                            disabled={saving}
                            onClick={() => handleDelete(role)}
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            className="roles-action-btn"
                            disabled={saving}
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="roles-action-group">
                          <button
                            type="button"
                            className="roles-action-btn"
                            onClick={() => openEdit(role)}
                            title={role.isProtected ? "View protected role" : `Edit ${role.name}`}
                          >
                            <Pencil size={14} />
                            <span>Edit</span>
                          </button>
                          {!role.isProtected ? (
                            <button
                              type="button"
                              className="roles-action-btn is-danger"
                              disabled={saving || role.userCount > 0}
                              onClick={() => setConfirmDeleteId(role.id)}
                              title={
                                role.userCount > 0
                                  ? `Reassign ${role.userCount} user(s) before deleting`
                                  : `Delete ${role.name}`
                              }
                            >
                              <Trash2 size={14} />
                              <span>Remove</span>
                            </button>
                          ) : null}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {editor ? (
        <section className="card roles-editor-card">
          <form onSubmit={handleSave} className="roles-editor-form">
            <div className="roles-editor-header">
              <div>
                <h3>
                  {editor.mode === "create"
                    ? "Create New Role"
                    : `Edit Role: ${formatRoleTitle(editor.name)}`}
                </h3>
                <p className="roles-subtitle">
                  {editor.isProtected
                    ? "The Admin role is protected and always has full access to every page."
                    : "Select the pages that are applicable for this role."}
                </p>
              </div>
              <button
                type="button"
                className="roles-icon-close"
                onClick={closeEditor}
                aria-label="Close role editor"
              >
                <X size={18} />
              </button>
            </div>

            <div className="roles-field-row">
              <label className="roles-field">
                <span>Role Name</span>
                <input
                  type="text"
                  value={editor.name}
                  disabled={editor.isProtected || saving}
                  onChange={(e) => setEditor((prev) => ({ ...prev, name: e.target.value }))}
                  placeholder="e.g. auditor, supervisor, kitchen-staff"
                  required
                />
              </label>
            </div>

            {!editor.isProtected ? (
              <>
                <div className="roles-pages-toolbar">
                  <div className="roles-search">
                    <Search size={15} />
                    <input
                      type="text"
                      placeholder="Filter pages by name, group, or path..."
                      value={pageSearch}
                      onChange={(e) => setPageSearch(e.target.value)}
                    />
                  </div>
                  <div className="roles-quick-btns">
                    <button type="button" onClick={() => setAllPages(true)}>
                      Select All
                    </button>
                    <button type="button" onClick={() => setAllPages(false)}>
                      Clear
                    </button>
                  </div>
                </div>

                <div className="roles-pages-list">
                  {groupedPages.map(([group, items]) => (
                    <div key={group} className="roles-page-group">
                      <div className="roles-page-group-title">{group}</div>
                      <div className="roles-page-grid">
                        {items.map((item) => {
                          const locked = Boolean(item.alwaysAllowed);
                          const checked = locked || editor.pages.has(item.path);
                          return (
                            <label
                              key={item.path}
                              className={`roles-page-option${checked ? " is-checked" : ""}${locked ? " is-locked" : ""}`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={locked || saving}
                                onChange={() => togglePage(item)}
                              />
                              <div className="roles-page-option-text">
                                <span className="roles-page-option-label">
                                  {item.label}
                                  {item.guestOnly ? (
                                    <span className="roles-mini-pill">Guest only</span>
                                  ) : null}
                                  {locked ? (
                                    <span className="roles-mini-pill">Always on</span>
                                  ) : null}
                                </span>
                                <span className="roles-page-option-path">
                                  {item.subGroup ? `${item.subGroup} · ` : ""}
                                  {item.path}
                                </span>
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            ) : null}

            <div className="roles-editor-footer">
              <button type="button" className="secondary" onClick={closeEditor} disabled={saving}>
                Cancel
              </button>
              {!editor.isProtected ? (
                <button type="submit" className="primary" disabled={saving}>
                  <Save size={15} />
                  <span>
                    {saving
                      ? "Saving…"
                      : editor.mode === "create"
                        ? "Create Role"
                        : "Save Changes"}
                  </span>
                </button>
              ) : null}
            </div>
          </form>
        </section>
      ) : null}
    </div>
  );
}
