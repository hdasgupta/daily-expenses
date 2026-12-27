/**
 * @file frontend/src/pages/Holidays/Holidays.jsx
 * @description React page component for Holidays.
 * @exports Holidays
 */

import React, { useEffect, useMemo, useState } from "react";
import { CalendarHeart, Pencil, Plus, Trash2 } from "lucide-react";
import { api, showToast } from "../../lib/api";
import Pagination from "../../components/Pagination/Pagination";
import RequiredStar from "../../components/RequiredStar/RequiredStar";
import { usePagination } from "../../hooks/usePagination";
import { formatLongDateWithWeekday, todayKolkata } from "../../utils/dates.js";
import { isSundayDate, setHolidaysCache, useHolidayTheme } from "../../hooks/useHolidayTheme";
import "./holidays.css";

const HOLIDAY_SORT_OPTIONS = [
  { value: "holidayDate", label: "Date" },
  { value: "name", label: "Holiday Name" },
  { value: "notes", label: "Notes" },
];

export default function Holidays() {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [yearFilter, setYearFilter] = useState(
    () => String(todayKolkata() || "").slice(0, 4) || "all",
  );
  const [page, setPage] = useState(1);
  const pagination = usePagination("holidays", "holidayDate", "asc");
  const [form, setForm] = useState({
    holidayDate: todayKolkata(),
    name: "",
    notes: "",
  });

  const dateThemeInfo = useHolidayTheme(form.holidayDate);

  const loadHolidays = async () => {
    setLoading(true);
    try {
      const data = await api("/holidays");
      const list = Array.isArray(data) ? data : [];
      setRows(list);
      setHolidaysCache(list);
    } catch (err) {
      showToast("error", err?.message || "Failed to load holidays.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadHolidays();
  }, []);

  const years = useMemo(() => {
    const currentYear = String(todayKolkata() || "").slice(0, 4);
    const set = new Set([currentYear]);
    if (/^\d{4}$/.test(yearFilter)) set.add(yearFilter);
    for (const row of rows) {
      const y = String(row.holidayDate || "").slice(0, 4);
      if (/^\d{4}$/.test(y)) set.add(y);
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [rows, yearFilter]);

  const yearCounts = useMemo(() => {
    const counts = { all: rows.length };
    for (const row of rows) {
      const y = String(row.holidayDate || "").slice(0, 4);
      if (/^\d{4}$/.test(y)) counts[y] = (counts[y] || 0) + 1;
    }
    return counts;
  }, [rows]);

  const filteredRows = useMemo(() => {
    const byYear =
      yearFilter === "all"
        ? rows
        : rows.filter((r) => String(r.holidayDate || "").startsWith(`${yearFilter}-`));
    const q = String(pagination.search || "").trim().toLowerCase();
    const searched = q
      ? byYear.filter((r) => {
          const weekday = isSundayDate(r.holidayDate)
            ? "sunday"
            : formatLongDateWithWeekday(r.holidayDate).split(",")[0].toLowerCase();
          return (
            String(r.holidayDate || "").toLowerCase().includes(q) ||
            String(r.name || "").toLowerCase().includes(q) ||
            String(r.notes || "").toLowerCase().includes(q) ||
            weekday.includes(q)
          );
        })
      : byYear;
    const sortCol = pagination.sortColumn || "holidayDate";
    const dir = pagination.sortDirection === "desc" ? -1 : 1;
    return [...searched].sort((a, b) => {
      const av = String(a?.[sortCol] || "");
      const bv = String(b?.[sortCol] || "");
      return av.localeCompare(bv, undefined, { sensitivity: "base" }) * dir;
    });
  }, [rows, yearFilter, pagination.search, pagination.sortColumn, pagination.sortDirection]);

  const effectivePageSize = Math.max(1, Number(pagination.pageSize) || 10);
  const totalPages = Math.max(1, Math.ceil(filteredRows.length / effectivePageSize));
  const currentPage = Math.min(Math.max(1, page), totalPages);
  const pagedRows = useMemo(() => {
    const start = (currentPage - 1) * effectivePageSize;
    return filteredRows.slice(start, start + effectivePageSize);
  }, [filteredRows, currentPage, effectivePageSize]);

  useEffect(() => {
    setPage(1);
  }, [yearFilter, pagination.search, pagination.sortColumn, pagination.sortDirection, pagination.pageSize]);

  const resetForm = () => {
    setEditingId(null);
    setForm({ holidayDate: todayKolkata(), name: "", notes: "" });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.holidayDate || !form.name.trim()) {
      showToast("error", "Holiday date and name are required.");
      return;
    }
    const duplicate = rows.find(
      (r) =>
        String(r.holidayDate || "").slice(0, 10) === form.holidayDate &&
        String(r.id) !== String(editingId || ""),
    );
    if (duplicate) {
      showToast("error", `A holiday is already marked on ${form.holidayDate} (${duplicate.name}).`);
      return;
    }
    setSaving(true);
    try {
      const payload = {
        holidayDate: form.holidayDate,
        name: form.name.trim(),
        notes: form.notes.trim(),
      };
      if (editingId) {
        await api(`/holidays/${editingId}`, {
          method: "PUT",
          body: JSON.stringify(payload),
        });
        showToast("success", "Holiday updated.");
      } else {
        await api("/holidays", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        showToast("success", "Holiday marked.");
      }
      resetForm();
      await loadHolidays();
    } catch (err) {
      showToast("error", err?.message || "Failed to save holiday.");
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (row) => {
    setEditingId(row.id);
    setForm({
      holidayDate: String(row.holidayDate || "").slice(0, 10),
      name: row.name || "",
      notes: row.notes || "",
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleDelete = async (row) => {
    if (!window.confirm(`Remove holiday "${row.name}" on ${row.holidayDate}?`)) return;
    try {
      await api(`/holidays/${row.id}`, { method: "DELETE" });
      if (editingId === row.id) resetForm();
      showToast("success", "Holiday removed.");
      await loadHolidays();
    } catch (err) {
      showToast("error", err?.message || "Failed to remove holiday.");
    }
  };

  return (
    <div className="page">
      <div className="page-heading">
        <div>
          <h1 style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <CalendarHeart size={24} /> Holidays
          </h1>
          <p className="muted">
            Mark holidays here. Pages taking a date filter automatically switch to a reddish theme
            on Sundays and marked holidays.
          </p>
        </div>
        {dateThemeInfo.isHolidayTheme ? (
          <span className="holiday-date-pill">{dateThemeInfo.label}</span>
        ) : null}
      </div>

      <form className="card form-grid" onSubmit={handleSubmit}>
        <h2 className="section-title">{editingId ? "Edit Holiday" : "Mark a Holiday"}</h2>
        <div className="two-col">
          <label>
            <span>
              Holiday Date <RequiredStar />
            </span>
            <input
              type="date"
              value={form.holidayDate}
              onChange={(e) => setForm((prev) => ({ ...prev, holidayDate: e.target.value }))}
              required
            />
            {form.holidayDate ? (
              <span className="date-long-preview">
                {formatLongDateWithWeekday(form.holidayDate)}
                {isSundayDate(form.holidayDate) ? " (Sunday)" : ""}
              </span>
            ) : null}
          </label>
          <label>
            <span>
              Holiday Name <RequiredStar />
            </span>
            <input
              type="text"
              maxLength={120}
              placeholder="e.g. Durga Puja, Independence Day"
              value={form.name}
              onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
              required
            />
          </label>
        </div>
        <label>
          <span>Notes (optional)</span>
          <input
            type="text"
            maxLength={400}
            placeholder="Optional description or reminder"
            value={form.notes}
            onChange={(e) => setForm((prev) => ({ ...prev, notes: e.target.value }))}
          />
        </label>
        <div className="form-actions">
          {editingId ? (
            <button type="button" className="secondary" onClick={resetForm} disabled={saving}>
              Cancel
            </button>
          ) : null}
          <button type="submit" className="primary" disabled={saving}>
            <Plus size={15} /> {saving ? "Saving…" : editingId ? "Update Holiday" : "Save Holiday"}
          </button>
        </div>
      </form>

      <div className="card">
        <div className="row-between" style={{ gap: "0.75rem", flexWrap: "wrap" }}>
          <h2 className="section-title" style={{ margin: 0 }}>
            Marked Holidays ({filteredRows.length})
          </h2>
        </div>

        <div className="holidays-year-tabs" role="tablist" aria-label="Filter holidays by year">
          <button
            type="button"
            role="tab"
            aria-selected={yearFilter === "all"}
            className={`holidays-year-tab${yearFilter === "all" ? " is-active" : ""}`}
            onClick={() => setYearFilter("all")}
          >
            All Years
            <span className="holidays-year-tab-count">{yearCounts.all || 0}</span>
          </button>
          {years.map((y) => (
            <button
              key={y}
              type="button"
              role="tab"
              aria-selected={yearFilter === y}
              className={`holidays-year-tab${yearFilter === y ? " is-active" : ""}`}
              onClick={() => setYearFilter(y)}
            >
              {y}
              <span className="holidays-year-tab-count">{yearCounts[y] || 0}</span>
            </button>
          ))}
        </div>

        <div style={{ marginTop: "0.75rem" }}>
          <Pagination
            page={currentPage}
            total={filteredRows.length}
            pageSize={pagination.pageSize}
            setPage={setPage}
            setPageSize={pagination.setPageSize}
            search={pagination.search}
            setSearch={pagination.setSearch}
            sortColumn={pagination.sortColumn}
            sortDirection={pagination.sortDirection}
            setSort={pagination.setSort}
            sortOptions={HOLIDAY_SORT_OPTIONS}
            resetKey={`${yearFilter}|${pagination.search}|${pagination.sortColumn}|${pagination.sortDirection}|${pagination.pageSize}`}
          />
        </div>

        {loading ? (
          <div className="empty-card" style={{ marginTop: "0.75rem" }}>
            Loading holidays…
          </div>
        ) : !filteredRows.length ? (
          <div className="empty-card" style={{ marginTop: "0.75rem" }}>
            {pagination.search.trim()
              ? "No holidays match your search."
              : "No holidays marked yet. Sundays are always styled automatically."}
          </div>
        ) : (
          <>
          <div className="table-scroll" style={{ marginTop: "0.75rem" }}>
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Day</th>
                  <th>Holiday Name</th>
                  <th>Notes</th>
                  <th style={{ width: "120px" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {pagedRows.map((row) => {
                  const sun = isSundayDate(row.holidayDate);
                  return (
                    <tr key={row.id}>
                      <td style={{ whiteSpace: "nowrap" }}>{row.holidayDate}</td>
                      <td style={{ whiteSpace: "nowrap" }}>
                        {sun ? (
                          <span className="holiday-date-pill">Sunday</span>
                        ) : (
                          formatLongDateWithWeekday(row.holidayDate).split(",")[0]
                        )}
                      </td>
                      <td>
                        <strong>{row.name}</strong>
                      </td>
                      <td className="muted">{row.notes || "—"}</td>
                      <td>
                        <div style={{ display: "inline-flex", gap: "0.35rem" }}>
                          <button
                            type="button"
                            className="icon-button"
                            title="Edit holiday"
                            aria-label={`Edit ${row.name}`}
                            onClick={() => handleEdit(row)}
                          >
                            <Pencil size={15} />
                          </button>
                          <button
                            type="button"
                            className="icon-button danger"
                            title="Delete holiday"
                            aria-label={`Delete ${row.name}`}
                            onClick={() => void handleDelete(row)}
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div style={{ marginTop: "0.75rem" }}>
            <Pagination
              page={currentPage}
              total={filteredRows.length}
              pageSize={pagination.pageSize}
              setPage={setPage}
              setPageSize={pagination.setPageSize}
              search={pagination.search}
              setSearch={pagination.setSearch}
              sortColumn={pagination.sortColumn}
              sortDirection={pagination.sortDirection}
              setSort={pagination.setSort}
              sortOptions={HOLIDAY_SORT_OPTIONS}
              resetKey={`${yearFilter}|${pagination.search}|${pagination.sortColumn}|${pagination.sortDirection}|${pagination.pageSize}`}
            />
          </div>
          </>
        )}
      </div>
    </div>
  );
}
