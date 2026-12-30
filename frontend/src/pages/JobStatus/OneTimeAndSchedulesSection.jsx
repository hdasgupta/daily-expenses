/**
 * @file frontend/src/pages/JobStatus/OneTimeAndSchedulesSection.jsx
 * @description One-time report HTML emails card and system cron schedule cards.
 */

import React from "react";
import { BarChart3, Trash2 } from "lucide-react";
import Pagination from "../../components/Pagination/Pagination";
import { api, showToast } from "../../lib/api";
import {
  PdfContentsInfo,
  describeCron,
  formatDate,
} from "./jobStatusHelpers";

export default function OneTimeAndSchedulesSection({
  canOpenReports,
  filteredOneTimeEmails,
  oneTimeEmailPage,
  oneTimeEmailPageSize,
  oneTimeEmailSearch,
  oneTimeEmailSwipeProps,
  oneTimeJobs,
  openJobInReports,
  savingJobNames,
  schedules,
  selectedJobName,
  setDeletingOneTimeJob,
  setOneTimeEmailPage,
  setOneTimeEmailPageSize,
  setOneTimeEmailSearch,
  setPage,
  setSavingJobNames,
  setSchedules,
  setSelectedJobName,
  visibleOneTimeEmails,
}) {
  return (
    <>
      <div
        className="card"
        style={{ marginBottom: 14, ...oneTimeEmailSwipeProps.style }}
        onTouchStart={oneTimeEmailSwipeProps.onTouchStart}
        onTouchEnd={oneTimeEmailSwipeProps.onTouchEnd}
      >
        <div className="card-title">
          <strong>One-time report HTML emails</strong>
          <span>
            Scheduled from the Report page. Each item disappears after the email is successfully
            triggered.
          </span>
        </div>

        {oneTimeJobs.length ? (
          <Pagination
            page={oneTimeEmailPage}
            total={filteredOneTimeEmails.length}
            pageSize={oneTimeEmailPageSize}
            setPage={setOneTimeEmailPage}
            setPageSize={setOneTimeEmailPageSize}
            search={oneTimeEmailSearch}
            setSearch={(value) => {
              setOneTimeEmailSearch(value);
              setOneTimeEmailPage(1);
            }}
            sortColumn={null}
            sortDirection="asc"
            setSort={() => {}}
            sortOptions={[]}
          />
        ) : null}

        {oneTimeJobs.length ? (
          <div className="scheduled-job-stack" ref={oneTimeEmailSwipeProps.rowsRef}>
            {visibleOneTimeEmails.map((job) => (
              <article className="scheduled-job-card" key={job.id}>
                <div className="scheduled-job-head">
                  <div>
                    <strong>{job.name}</strong>
                    <span>Report HTML email</span>
                  </div>
                  <span
                    className={`scheduled-job-status ${job.status === "failed" ? "paused" : "active"}`}
                  >
                    {job.status === "failed" ? "Retrying" : "Scheduled"}
                  </span>
                </div>

                <div className="scheduled-job-meta">
                  <span>
                    <b>Job created by:</b>{" "}
                    {job.creator_name || job.creator_email
                      ? `${job.creator_name || "Unknown"} · ${job.creator_email || "—"}`
                      : "—"}
                  </span>
                  <span>
                    <b>Job for:</b>{" "}
                    {job.owner_name || job.owner_email
                      ? `${job.owner_name || "Unknown"} · ${job.owner_email || "—"}`
                      : "—"}
                  </span>
                  <span>
                    <b>Scheduled for:</b> {formatDate(job.scheduled_for)}
                  </span>
                  <span>
                    <b>Timezone:</b> Asia/Kolkata
                  </span>
                  <span className="job-pdf-content">
                    <b>HTML contents:</b> Interactive chart · summary/pivot table · raw data{" "}
                    <PdfContentsInfo config={job.config} categoryOnly />
                  </span>
                  {job.last_attempt_at ? (
                    <span>
                      <b>Last attempt:</b> {formatDate(job.last_attempt_at)}
                    </span>
                  ) : null}
                  {job.last_error ? (
                    <span>
                      <b>Last error:</b> {job.last_error}
                    </span>
                  ) : null}
                </div>

                <div className="scheduled-report-actions" style={{ marginTop: 10 }}>
                  {canOpenReports ? (
                    <button
                      className="secondary"
                      type="button"
                      onClick={() => openJobInReports(job.config || {})}
                    >
                      <BarChart3 size={15} />
                      Show report
                    </button>
                  ) : null}
                  <button
                    className="danger"
                    type="button"
                    onClick={() => setDeletingOneTimeJob(job)}
                  >
                    <Trash2 size={15} />
                    Remove
                  </button>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="empty-card">No one-time report emails are currently scheduled.</div>
        )}
        {oneTimeJobs.length ? (
          <Pagination
            page={oneTimeEmailPage}
            total={filteredOneTimeEmails.length}
            pageSize={oneTimeEmailPageSize}
            setPage={setOneTimeEmailPage}
            setPageSize={setOneTimeEmailPageSize}
            search={oneTimeEmailSearch}
            setSearch={(value) => {
              setOneTimeEmailSearch(value);
              setOneTimeEmailPage(1);
            }}
            sortColumn={null}
            sortDirection="asc"
            setSort={() => {}}
            sortOptions={[]}
          />
        ) : null}
      </div>

      <div className="job-schedule-grid">
        {schedules.map((schedule) => {
          const isSelected = selectedJobName === schedule.jobName;
          const toggleSelect = () => {
            setSelectedJobName((curr) => (curr === schedule.jobName ? "" : schedule.jobName));
            setPage(1);
          };
          return (
            <article
              className={`card job-schedule-card is-selectable${isSelected ? " is-selected" : ""}`}
              key={schedule.jobName}
              role="button"
              tabIndex={0}
              aria-pressed={isSelected}
              onClick={toggleSelect}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  toggleSelect();
                }
              }}
              title={
                isSelected
                  ? "Click to clear filter and show all jobs"
                  : `Click to show only ${schedule.label} in execution history`
              }
            >
              <div className="job-schedule-head">
                <strong>{schedule.label}</strong>

                <div className="job-schedule-head-right">
                  <span
                    className={`job-config-badge ${
                      schedule.configured && schedule.valid ? "configured" : "not-configured"
                    }`}
                  >
                    {schedule.configured && schedule.valid ? "Configured" : "Not configured"}
                  </span>
                </div>
              </div>

              <div className="job-schedule-toggle-row">
                <button
                  type="button"
                  role="switch"
                  aria-checked={schedule.active !== false}
                  disabled={Boolean(savingJobNames[schedule.jobName])}
                  className={`job-status-scheduler-switch is-compact${
                    schedule.active !== false ? " is-active" : " is-inactive"
                  }`}
                  onClick={async (event) => {
                    event.stopPropagation();
                    if (savingJobNames[schedule.jobName]) return;
                    const prev = schedule.active !== false;
                    const next = !prev;
                    setSavingJobNames((curr) => ({ ...curr, [schedule.jobName]: true }));
                    setSchedules((curr) =>
                      curr.map((item) =>
                        item.jobName === schedule.jobName ? { ...item, active: next } : item,
                      ),
                    );
                    try {
                      const res = await api(
                        `/job-status/scheduler/jobs/${encodeURIComponent(schedule.jobName)}`,
                        {
                          method: "PUT",
                          body: JSON.stringify({ active: next }),
                        },
                      );
                      const confirmed = typeof res?.active === "boolean" ? res.active : next;
                      setSchedules((curr) =>
                        curr.map((item) =>
                          item.jobName === schedule.jobName ? { ...item, active: confirmed } : item,
                        ),
                      );
                      showToast(
                        `${schedule.label}: ${confirmed ? "Activated" : "Paused"}`,
                        confirmed ? "success" : "info",
                      );
                    } catch (err) {
                      setSchedules((curr) =>
                        curr.map((item) =>
                          item.jobName === schedule.jobName ? { ...item, active: prev } : item,
                        ),
                      );
                      showToast(err?.message || "Could not update job status", "error");
                    } finally {
                      setSavingJobNames((curr) => ({ ...curr, [schedule.jobName]: false }));
                    }
                  }}
                  title={
                    schedule.active !== false
                      ? `Pause ${schedule.label}`
                      : `Activate ${schedule.label}`
                  }
                >
                  <span className="job-status-switch-track" aria-hidden="true">
                    <span className="job-status-switch-thumb" />
                  </span>
                  <span className="job-status-switch-label">
                    {schedule.active !== false ? "Active" : "Inactive"}
                  </span>
                </button>
              </div>

              <div className="job-schedule-details">
                <span>
                  <b>Execution timing:</b> {describeCron(schedule.cron, schedule.jobName)}
                </span>

                <span>
                  <b>Timezone:</b> {schedule.timezone || "—"}
                </span>

                <span>
                  <b>Next scheduled run:</b>{" "}
                  {schedule.nextRunAt ? formatDate(schedule.nextRunAt) : "—"}
                </span>
              </div>
            </article>
          );
        })}
      </div>
    </>
  );
}
