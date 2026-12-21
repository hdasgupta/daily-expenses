/**
 * @file frontend/src/components/ScheduledReportForm/ScheduledReportForm.jsx
 * @description Shared React UI component for Scheduled Report Form.
 * @exports ScheduledReportForm
 */

import React, { useEffect, useMemo, useState } from "react";
import RequiredStar from "../RequiredStar/RequiredStar";
import ScheduleRecipients from "../ScheduleRecipients/ScheduleRecipients";

const frequencyLabels = { daily: "Daily", weekly: "Weekly", monthly: "Monthly", yearly: "Yearly" };
const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const months = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function frequencyFor(reportKey) {
  return String(reportKey || "").split("-")[0] || "daily";
}

function normalizeFilters(rawFilters = {}) {
  if (!rawFilters || typeof rawFilters !== "object") {
    return { categories: [], categoryLabels: [], survivors: [], survivorLabels: [] };
  }
  const clean = (arr) =>
    Array.isArray(arr) ? [...new Set(arr.map((v) => String(v ?? "").trim()).filter(Boolean))] : [];
  return {
    categories: clean(rawFilters.categories),
    categoryLabels: clean(rawFilters.categoryLabels),
    survivors: clean(rawFilters.survivors),
    survivorLabels: clean(rawFilters.survivorLabels),
  };
}

function formatFiltersSummary(filters = {}) {
  const norm = normalizeFilters(filters);
  const parts = [];
  const categories = norm.categoryLabels.length ? norm.categoryLabels : norm.categories;
  const survivors = norm.survivorLabels.length ? norm.survivorLabels : norm.survivors;

  if (categories.length) {
    parts.push(`Categories: ${categories.join(", ")}`);
  }
  if (survivors.length) {
    parts.push(`Survivors: ${survivors.join(", ")}`);
  }
  return parts.length ? parts.join(" · ") : "All categories · All survivors";
}

function defaultForm(reportKey, job) {
  const frequency = frequencyFor(reportKey);
  return {
    name: job?.name || "",
    reportKey,
    frequency,
    time: job?.time_of_day || "06:00",
    dayOfWeek: job?.day_of_week ?? 0,
    dayOfMonth: job?.day_of_month ?? 1,
    monthOfYear: job?.month_of_year ?? 1,
    active: job?.active ?? true,
  };
}

export default function ScheduledReportForm({
  report,
  job = null,
  filters = null,
  recipient = "",
  onSubmit,
  busy,
  isAdmin = false,
}) {
  const [form, setForm] = useState(() => defaultForm(report?.key || job?.report_key, job));
  const [selectedManagerIds, setSelectedManagerIds] = useState([]);

  useEffect(() => {
    setForm(defaultForm(report?.key || job?.report_key, job));
    setSelectedManagerIds([]);
  }, [report?.key, job?.id]);

  const effectiveFilters = useMemo(
    () => normalizeFilters(filters ?? job?.filters ?? {}),
    [filters, job?.filters],
  );
  const filterSummaryText = useMemo(
    () => formatFiltersSummary(effectiveFilters),
    [effectiveFilters],
  );

  const frequency = form.frequency;
  const frequencyLabel = frequencyLabels[frequency] || frequency;
  const periodHelp = useMemo(() => report?.help || "Dashboard report", [report]);
  const update = (key, value) => setForm((current) => ({ ...current, [key]: value }));

  const submit = (event) => {
    event.preventDefault();
    onSubmit({
      ...form,
      dayOfWeek: Number(form.dayOfWeek),
      dayOfMonth: Number(form.dayOfMonth),
      monthOfYear: Number(form.monthOfYear),
      filters: effectiveFilters,
      ...(isAdmin && !job && selectedManagerIds.length ? { managerIds: selectedManagerIds } : {}),
    });
  };

  return (
    <form className="scheduled-report-form" onSubmit={submit}>
      <div className="notice schedule-summary">
        <div>
          <strong>{report?.label || job?.report_label || job?.report_key}</strong>
          <span>{periodHelp}</span>
          <span style={{ display: "block", marginTop: 6, fontSize: 12.5, fontWeight: 500 }}>
            <b>Filters applied:</b> {filterSummaryText}
          </span>
        </div>
      </div>

      <label>
        <span>
          Schedule name <RequiredStar />
        </span>
        <input
          value={form.name}
          maxLength={150}
          onChange={(event) => update("name", event.target.value)}
          placeholder={`${report?.label || "Dashboard report"} email`}
          required
        />
      </label>

      <div className="two-col">
        <label>
          Delivery frequency
          <input value={frequencyLabel} readOnly />
          <span className="field-note">The delivery period matches this dashboard report.</span>
        </label>
        <label>
          <span>
            Send time <RequiredStar />
          </span>
          <input
            type="time"
            value={form.time}
            onChange={(event) => update("time", event.target.value)}
            required
          />
          <span className="field-note">India Standard Time (Asia/Kolkata)</span>
        </label>
      </div>

      {frequency === "weekly" ? (
        <label>
          Weekday
          <select
            value={form.dayOfWeek}
            onChange={(event) => update("dayOfWeek", event.target.value)}
          >
            {weekdays.map((day, index) => (
              <option key={day} value={index}>
                {day}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      {frequency === "monthly" ? (
        <label>
          Day of month
          <select
            value={form.dayOfMonth}
            onChange={(event) => update("dayOfMonth", event.target.value)}
          >
            {Array.from({ length: 28 }, (_, index) => index + 1).map((day) => (
              <option key={day} value={day}>
                {day}
              </option>
            ))}
          </select>
          <span className="field-note">Days 1–28 are used so the job exists in every month.</span>
        </label>
      ) : null}

      {frequency === "yearly" ? (
        <div className="two-col">
          <label>
            Month
            <select
              value={form.monthOfYear}
              onChange={(event) => update("monthOfYear", event.target.value)}
            >
              {months.map((month, index) => (
                <option key={month} value={index + 1}>
                  {month}
                </option>
              ))}
            </select>
          </label>
          <label>
            Day of month
            <select
              value={form.dayOfMonth}
              onChange={(event) => update("dayOfMonth", event.target.value)}
            >
              {Array.from({ length: 28 }, (_, index) => index + 1).map((day) => (
                <option key={day} value={day}>
                  {day}
                </option>
              ))}
            </select>
          </label>
        </div>
      ) : null}

      {isAdmin && !job ? (
        <ScheduleRecipients
          isAdmin={isAdmin}
          value={selectedManagerIds}
          onChange={setSelectedManagerIds}
          multiple
        />
      ) : (
        <div className="scheduled-report-recipient">
          <strong>Send to</strong>
          <span>{recipient || job?.owner_email || "your account email"}</span>
        </div>
      )}

      <label className="switch-row">
        <input
          type="checkbox"
          checked={Boolean(form.active)}
          onChange={(event) => update("active", event.target.checked)}
        />
        <span className="switch" />
        <span>Schedule is active</span>
      </label>

      <div className="form-actions scheduled-report-form-actions">
        <button className="primary" type="submit" disabled={busy}>
          {busy ? "Saving…" : job ? "Save changes" : "Schedule email"}
        </button>
      </div>
    </form>
  );
}
