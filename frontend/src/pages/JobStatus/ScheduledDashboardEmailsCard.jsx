/**
 * @file frontend/src/pages/JobStatus/ScheduledDashboardEmailsCard.jsx
 * @description Scheduled dashboard email jobs card with pagination, search, edit, and delete actions.
 */

import React from "react";
import { BarChart3, Edit3, Trash2 } from "lucide-react";
import Pagination from "../../components/Pagination/Pagination";
import {
  PdfContentsInfo,
  buildDashboardJobReportConfig,
  describeDashboardJobFilters,
  describeScheduledJob,
  formatDate,
} from "./jobStatusHelpers";

export default function ScheduledDashboardEmailsCard({
  canManage,
  canOpenReports,
  dashboardEmailPage,
  dashboardEmailPageSize,
  dashboardEmailSearch,
  dashboardEmailSwipeProps,
  filteredDashboardEmails,
  openJobInReports,
  scheduledJobs,
  setDashboardEmailPage,
  setDashboardEmailPageSize,
  setDashboardEmailSearch,
  setDeletingJob,
  setEditingJob,
  user,
  visibleDashboardEmails,
}) {
  return (
      <div
        className="card"
        style={{ marginBottom: 14, ...dashboardEmailSwipeProps.style }}
        onTouchStart={dashboardEmailSwipeProps.onTouchStart}
        onTouchEnd={dashboardEmailSwipeProps.onTouchEnd}
      >
        <div className="card-title">
          <strong>Scheduled dashboard emails</strong>

          <span>
            Created from Dashboard detail pages. Each job sends one interactive HTML report to its
            owner at the selected time.
          </span>
        </div>

        {scheduledJobs.length ? (
          <Pagination
            page={dashboardEmailPage}
            total={filteredDashboardEmails.length}
            pageSize={dashboardEmailPageSize}
            setPage={setDashboardEmailPage}
            setPageSize={setDashboardEmailPageSize}
            search={dashboardEmailSearch}
            setSearch={(value) => {
              setDashboardEmailSearch(value);
              setDashboardEmailPage(1);
            }}
            sortColumn={null}
            sortDirection="asc"
            setSort={() => {}}
            sortOptions={[]}
          />
        ) : null}

        {scheduledJobs.length ? (
          <div className="scheduled-job-stack" ref={dashboardEmailSwipeProps.rowsRef}>
            {visibleDashboardEmails.map((job) => (
              <article className="scheduled-job-card" key={job.id}>
                <div className="scheduled-job-head">
                  <div>
                    <strong>{job.name}</strong>

                    <span>{job.report_label}</span>
                  </div>

                  <span className={`scheduled-job-status ${job.active ? "active" : "paused"}`}>
                    {job.active ? "Active" : "Paused"}
                  </span>
                </div>

                <div className="scheduled-job-meta">
                  <span>
                    <b>Timing:</b> {describeScheduledJob(job)}
                  </span>

                  <span>
                    <b>Next run:</b> {job.next_run_at ? formatDate(job.next_run_at) : "—"}
                  </span>

                  <span>
                    <b>Job created by:</b>{" "}
                    {job.creator_name || job.creator_email
                      ? `${job.creator_name || "Unknown"} · ${job.creator_email || "—"}`
                      : "Unknown"}
                  </span>

                  <span>
                    <b>Dashboard source:</b> {job.report_label} —{" "}
                    {job.report_help || "Dashboard report"}
                  </span>

                  <span>
                    <b>Filters applied:</b> {describeDashboardJobFilters(job.filters)}
                  </span>

                  <span className="job-pdf-content">
                    <b>HTML contents:</b> Interactive chart · summary/pivot table · raw data{" "}
                    <PdfContentsInfo
                      dashboardSource={`${job.report_label} — ${job.report_help || "Dashboard report"}`}
                      dashboardFilters={describeDashboardJobFilters(job.filters)}
                    />
                  </span>

                  <span>
                    <b>Timezone:</b> Asia/Kolkata
                  </span>
                </div>

                {user?.role === "admin" ? (
                  <div className="scheduled-job-owner">
                    <b>Owner:</b> {job.owner_name} · {job.owner_email}
                  </div>
                ) : null}

                {canOpenReports || canManage(job) ? (
                  <div className="scheduled-report-actions" style={{ marginTop: 10 }}>
                    {canOpenReports ? (
                      <button
                        className="secondary"
                        type="button"
                        onClick={() => openJobInReports(buildDashboardJobReportConfig(job))}
                      >
                        <BarChart3 size={15} />
                        Show report
                      </button>
                    ) : null}

                    {canManage(job) ? (
                      <>
                        <button
                          className="secondary"
                          type="button"
                          onClick={() => setEditingJob(job)}
                        >
                          <Edit3 size={15} />
                          Edit
                        </button>

                        <button
                          className="danger"
                          type="button"
                          onClick={() => setDeletingJob(job)}
                        >
                          <Trash2 size={15} />
                          Remove
                        </button>
                      </>
                    ) : null}
                  </div>
                ) : null}
              </article>
            ))}
          </div>
        ) : (
          <div className="empty-card">
            No user-scheduled report emails yet. Open a Dashboard report and choose “Schedule
            email”.
          </div>
        )}
        {scheduledJobs.length ? (
          <Pagination
            page={dashboardEmailPage}
            total={filteredDashboardEmails.length}
            pageSize={dashboardEmailPageSize}
            setPage={setDashboardEmailPage}
            setPageSize={setDashboardEmailPageSize}
            search={dashboardEmailSearch}
            setSearch={(value) => {
              setDashboardEmailSearch(value);
              setDashboardEmailPage(1);
            }}
            sortColumn={null}
            sortDirection="asc"
            setSort={() => {}}
            sortOptions={[]}
          />
        ) : null}
      </div>
  );
}
