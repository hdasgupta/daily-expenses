/**
 * @file frontend/src/pages/Users/Users.jsx
 * @description React page component for Users.
 * @exports Users
 */

import React, { useEffect, useRef, useState } from "react";
import RequiredStar from "../../components/RequiredStar/RequiredStar";
import { usePersistedModalState } from "../../hooks/usePersistedModalState";
import { ChevronDown, ChevronRight, Edit3, MapPin, Plus, RotateCcw, Trash2 } from "lucide-react";
import { api } from "../../lib/api";
import Pagination from "../../components/Pagination/Pagination";
import PasswordField from "../../components/PasswordField/PasswordField";
import ConfirmDialog from "../../components/ConfirmDialog/ConfirmDialog";
import { usePagination } from "../../hooks/usePagination";
import { useSwipePagination } from "../../hooks/useSwipePagination";
import { useCollapsibleState } from "../../hooks/useCollapsiblePreference";

const emptyForm = {
  fullName: "",
  email: "",
  role: "editor",
  password: "",
  confirmPassword: "",
  isDisabled: false,
  allowedLocationIds: [],
};

export default function Users() {
  const pagination = usePagination("users", "full_name");
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const swipeProps = useSwipePagination({
    page,
    total,
    pageSize: pagination.pageSize,
    setPage,
    dataKey: rows,
  });
  const [roles, setRoles] = useState([]);
  const [locations, setLocations] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState(null);
  const [formCollapsed, setFormCollapsed] = useCollapsibleState("add-user", false);
  useEffect(() => {
    if (editingId) setFormCollapsed(false);
  }, [editingId]);
  const [deleteId, setDeleteId] = usePersistedModalState("deleteId", null);

  const initialLoadedRef = useRef(false);
  const load = async () => {
    if (!pagination.ready) return;
    const isSilent = initialLoadedRef.current;
    try {
      const data = await api(
        `/users?page=${page}&pageSize=${pagination.pageSize}&search=${encodeURIComponent(pagination.search)}&sortColumn=${encodeURIComponent(pagination.sortColumn || "full_name")}&sortDirection=${pagination.sortDirection}`,
        { silent: isSilent },
      );
      setRows(data.rows);
      setTotal(data.total);
    } finally {
      initialLoadedRef.current = true;
    }
  };
  useEffect(() => {
    api("/roles", { loadingMessage: "Loading roles…" })
      .then(setRoles)
      .catch(() => {});
    api("/marketing-locations", { silent: true })
      .then((res) => setLocations(Array.isArray(res) ? res : []))
      .catch(() => {});
  }, []);
  useEffect(() => {
    load().catch(() => {});
  }, [
    page,
    pagination.pageSize,
    pagination.search,
    pagination.sortColumn,
    pagination.sortDirection,
    pagination.ready,
  ]);

  const submit = async (event) => {
    event.preventDefault();
    const body = { ...form };
    if (editingId && !body.password) {
      delete body.password;
      delete body.confirmPassword;
    }
    await api(editingId ? `/users/${editingId}` : "/users", {
      method: editingId ? "PUT" : "POST",
      body: JSON.stringify(body),
      loadingMessage: editingId ? "Updating user…" : "Adding user…",
    });
    setForm(emptyForm);
    setEditingId(null);
    await load();
  };
  const remove = async () => {
    await api(`/users/${deleteId}`, { method: "DELETE", loadingMessage: "Removing user…" });
    setDeleteId(null);
    await load();
  };

  return (
    <section
      style={swipeProps.style}
      onTouchStart={swipeProps.onTouchStart}
      onTouchEnd={swipeProps.onTouchEnd}
    >
      <div className="page-heading">
        <div>
          <h1>Add Users</h1>
          <p>Each user has one role. Permissions come from that role.</p>
        </div>
      </div>
      <form className="card form-stack" onSubmit={submit}>
        <button
          type="button"
          className="collapsible-form-toggle"
          aria-expanded={!formCollapsed}
          onClick={() => setFormCollapsed((v) => !v)}
        >
          <span className="section-label" style={{ marginBottom: 0 }}>
            {editingId ? "Update user" : "Add user"}
          </span>
          {formCollapsed ? <ChevronRight size={17} /> : <ChevronDown size={17} />}
        </button>
        {!formCollapsed ? (
          <>
            <label>
              <span>
                Full name <RequiredStar />
              </span>
              <input
                required
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
              />
            </label>
            <label>
              <span>
                Email / login ID <RequiredStar />
              </span>
              <input
                required
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
            </label>
            <label>
              <span>
                Role <RequiredStar />
              </span>
              <select
                required
                value={form.role}
                onChange={(e) => setForm({ ...form, role: e.target.value })}
              >
                {roles.map((role) => (
                  <option key={role.id} value={role.name}>
                    {role.name}
                  </option>
                ))}
              </select>
            </label>
            <PasswordField
              value={form.password}
              onChange={(value) => setForm({ ...form, password: value })}
              confirmValue={form.confirmPassword}
              onConfirmChange={(value) => setForm({ ...form, confirmPassword: value })}
              confirm={true}
              required={!editingId}
              confirmRequired={Boolean(form.password) || !editingId}
              label={editingId ? "New password (optional)" : "Password"}
            />
            <div className="form-field-group" style={{ display: "grid", gap: 6 }}>
              <span style={{ fontSize: "0.86rem", fontWeight: 600, display: "inline-flex", alignItems: "center", gap: 5 }}>
                <MapPin size={14} /> Allowed Locations
              </span>
              <small style={{ color: "var(--muted)", fontSize: "0.76rem" }}>
                Leave unrestricted for All locations. Selecting 1 location locks it by default in Settings.
              </small>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                <button
                  type="button"
                  className={!form.allowedLocationIds?.length ? "primary" : "secondary"}
                  style={{ padding: "5px 10px", fontSize: "0.78rem", minHeight: 32 }}
                  onClick={() => setForm({ ...form, allowedLocationIds: [] })}
                >
                  All (Unrestricted)
                </button>
                {locations.map((loc) => {
                  const idStr = String(loc.id);
                  const selected = (form.allowedLocationIds || []).includes(idStr);
                  return (
                    <button
                      key={idStr}
                      type="button"
                      className={selected ? "primary" : "secondary"}
                      style={{ padding: "5px 10px", fontSize: "0.78rem", minHeight: 32 }}
                      onClick={() => {
                        const prev = form.allowedLocationIds || [];
                        const next = selected
                          ? prev.filter((x) => x !== idStr)
                          : [...prev, idStr];
                        setForm({ ...form, allowedLocationIds: next });
                      }}
                    >
                      {loc.name}
                    </button>
                  );
                })}
              </div>
            </div>
            <label className="check-row">
              <input
                type="checkbox"
                checked={form.isDisabled}
                onChange={(e) => setForm({ ...form, isDisabled: e.target.checked })}
              />{" "}
              Disable account
            </label>
            <div className="form-actions">
              <button className="primary" type="submit">
                <Plus size={18} />
                {editingId ? "Update user" : "Add user"}
              </button>
              <button
                className="secondary"
                type="button"
                onClick={() => {
                  setEditingId(null);
                  setForm(emptyForm);
                }}
              >
                <RotateCcw size={17} /> Reset
              </button>
            </div>
          </>
        ) : null}
      </form>
      <Pagination
        page={page}
        setPage={setPage}
        total={total}
        {...pagination}
        sortOptions={[
          { value: "full_name", label: "Name" },
          { value: "email", label: "Email" },
          { value: "role", label: "Role" },
          { value: "created_at", label: "Created" },
        ]}
      />
      <div className="list-stack" ref={swipeProps.rowsRef}>
        {rows.map((row) => (
          <article className="list-card" key={row.id}>
            <div className="list-main">
              <strong>{row.full_name}</strong>
              <span>
                {row.email} · {row.role} {row.is_disabled ? "· Disabled" : ""}
              </span>
              {Array.isArray(row.allowed_location_ids) && row.allowed_location_ids.length > 0 ? (
                <span style={{ fontSize: "0.76rem", color: "var(--primary)", fontWeight: 600 }}>
                  Locations:{" "}
                  {row.allowed_location_ids
                    .map((lid) => locations.find((l) => String(l.id) === String(lid))?.name || `#${lid}`)
                    .join(", ")}
                </span>
              ) : (
                <span style={{ fontSize: "0.74rem", color: "var(--muted)" }}>Locations: All</span>
              )}
            </div>
            <div className="row-actions">
              <button
                className="icon-button soft"
                title="Update user"
                onClick={() => {
                  setEditingId(row.id);
                  setForm({
                    fullName: row.full_name,
                    email: row.email,
                    role: row.role,
                    password: "",
                    confirmPassword: "",
                    isDisabled: row.is_disabled,
                    allowedLocationIds: Array.isArray(row.allowed_location_ids)
                      ? row.allowed_location_ids.map(String)
                      : [],
                  });
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
              >
                <Edit3 size={17} />
              </button>
              <button
                className="icon-button danger-soft"
                title="Remove user"
                onClick={() => setDeleteId(row.id)}
              >
                <Trash2 size={17} />
              </button>
            </div>
          </article>
        ))}
        {!rows.length ? <div className="empty-card">No users match the search.</div> : null}
      </div>
      <Pagination
        page={page}
        setPage={setPage}
        total={total}
        {...pagination}
        sortOptions={[
          { value: "full_name", label: "Name" },
          { value: "email", label: "Email" },
          { value: "role", label: "Role" },
          { value: "created_at", label: "Created" },
        ]}
      />
      <ConfirmDialog
        open={Boolean(deleteId)}
        message="This will permanently remove the selected user."
        onCancel={() => setDeleteId(null)}
        onConfirm={remove}
      />
    </section>
  );
}
