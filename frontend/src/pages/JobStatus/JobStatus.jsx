/**
 * @file frontend/src/pages/JobStatus/JobStatus.jsx
 * @description React page component for Job Status.
 * @exports JobStatus
 */

import React, { useEffect, useRef, useState } from "react";
import { usePersistedModalState } from "../../hooks/usePersistedModalState";
import {
  BarChart3,
  CheckCircle2,
  Edit3,
  Info,
  LoaderCircle,
  RefreshCw,
  Trash2,
  XCircle,
} from "lucide-react";
import { api, showToast } from "../../lib/api";
import Pagination from "../../components/Pagination/Pagination";
import ConfirmDialog from "../../components/ConfirmDialog/ConfirmDialog";
import Modal from "../../components/Modal/Modal";
import ScheduledReportForm from "../../components/ScheduledReportForm/ScheduledReportForm";
import { usePagination } from "../../hooks/usePagination";
import { useSwipePagination } from "../../hooks/useSwipePagination";
import { getDashboardReports } from "../Dashboard/Dashboard";
import { shiftIsoDate, todayKolkata } from "../../utils/dates.js";
import "./jobStatus.css";
import "./scheduledReports.css";

const scheduleLabels = {
  "daily-planned-recipe-email": "Food chart daily mail (planned recipes)",
  "daily-email-report": "Daily 7-day email report",
  "weekly-email-report": "Weekly 4-week email report",
  "monthly-email-report": "Monthly 3-month email report",
  "yearly-email-report": "Yearly 2-year email report",
  "marketing-list-email": "Marketing List email",
};

const scheduleOrder = {
  daily: 1,
  weekly: 2,
  monthly: 3,
  yearly: 4,
};

const staticScheduleOrder = {
  "daily-planned-recipe-email": 1,
  "daily-email-report": 2,
  "weekly-email-report": 3,
  "monthly-email-report": 4,
  "yearly-email-report": 5,
  "marketing-list-email": 6,
};

const weekdayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const monthNames = [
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

import {
  buildDashboardJobReportConfig,
  describeCron,
  describeDashboardJobFilters,
  describeReportConfig,
  describeScheduledJob,
  formatDate,
  formatDuration,
} from "./jobStatusHelpers";
import ScheduledDashboardEmailsCard from "./ScheduledDashboardEmailsCard";
import OneTimeAndSchedulesSection from "./OneTimeAndSchedulesSection";
import ExecutionHistorySection from "./ExecutionHistorySection";
import JobStatusModals from "./JobStatusModals";

export default function JobStatus({ user, navigate }) {
  const pagination = usePagination("job-status", null);

  const [page, setPage] = useState(1);
  const [selectedJobName, setSelectedJobName] = useState("");
  const [schedules, setSchedules] = useState([]);
  const [savingJobNames, setSavingJobNames] = useState({});
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [scheduledJobs, setScheduledJobs] = useState([]);
  const [oneTimeJobs, setOneTimeJobs] = useState([]);
  const [dashboardEmailPage, setDashboardEmailPage] = useState(1);
  const [dashboardEmailPageSize, setDashboardEmailPageSize] = useState(5);
  const [dashboardEmailSearch, setDashboardEmailSearch] = useState("");
  const [oneTimeEmailPage, setOneTimeEmailPage] = useState(1);
  const [oneTimeEmailPageSize, setOneTimeEmailPageSize] = useState(5);
  const [oneTimeEmailSearch, setOneTimeEmailSearch] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [editingJob, setEditingJob] = usePersistedModalState("editingJob", null);
  const [editBusy, setEditBusy] = useState(false);
  const [deletingJob, setDeletingJob] = usePersistedModalState("deletingJob", null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deletingOneTimeJob, setDeletingOneTimeJob] = usePersistedModalState(
    "deletingOneTimeJob",
    null,
  );
  const [oneTimeDeleteBusy, setOneTimeDeleteBusy] = useState(false);
  const followUpTimerRef = useRef(null);
  const loadInFlightRef = useRef(false);
  const lastDueTriggerAtRef = useRef(0);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);

    return () => {
      clearInterval(timer);
      if (followUpTimerRef.current) clearTimeout(followUpTimerRef.current);
    };
  }, []);

  const initialLoadedRef = useRef(false);
  const load = async ({ silent = initialLoadedRef.current } = {}) => {
    if (!pagination.ready || loadInFlightRef.current) return;
    loadInFlightRef.current = true;

    if (followUpTimerRef.current) {
      clearTimeout(followUpTimerRef.current);
      followUpTimerRef.current = null;
    }

    try {
      const [statusData, customJobs] = await Promise.all([
        api(
          `/job-status?page=${page}&pageSize=${pagination.pageSize}&search=${encodeURIComponent(
            pagination.search,
          )}${selectedJobName ? `&jobName=${encodeURIComponent(selectedJobName)}` : ""}`,
          {
            loadingMessage: silent ? undefined : "Loading job status…",
            silent,
          },
        ),
        api("/scheduled-reports", {
          loadingMessage: silent ? undefined : "Loading scheduled reports…",
          silent,
        }),
      ]);

      setSchedules(
        [...(statusData.schedules || [])]
          .map((item) => ({
            ...item,
            label:
              scheduleLabels[item.jobName] ||
              String(item.label || "").replace(/\s*\(next day\)/gi, ""),
          }))
          .sort(
            (a, b) =>
              (staticScheduleOrder[a.jobName] || 99) - (staticScheduleOrder[b.jobName] || 99),
          ),
      );

      const fetchedRows = statusData.rows || [];
      setRows(fetchedRows);
      setTotal(statusData.total || 0);
      setOneTimeJobs(statusData.oneTimeScheduledJobs || []);

      setScheduledJobs(
        [...(customJobs || [])].sort(
          (a, b) =>
            (scheduleOrder[a.frequency] || 99) - (scheduleOrder[b.frequency] || 99) ||
            String(a.time_of_day).localeCompare(String(b.time_of_day)) ||
            String(a.name).localeCompare(String(b.name)),
        ),
      );

      if (statusData.hasMoreDueJobs || fetchedRows.some((row) => row.status === "running")) {
        followUpTimerRef.current = setTimeout(() => {
          load({ silent: true }).catch(() => {});
        }, 1500);
      }
    } finally {
      initialLoadedRef.current = true;
      loadInFlightRef.current = false;
    }
  };

  useEffect(() => {
    setPage(1);
  }, [pagination.search, pagination.pageSize, selectedJobName]);

  useEffect(() => {
    load().catch(() => {});
  }, [page, pagination.pageSize, pagination.search, selectedJobName, pagination.ready]);

  useEffect(() => {
    if (!pagination.ready) return undefined;

    const timer = setInterval(() => {
      load({ silent: true }).catch(() => {});
    }, 15000);

    return () => clearInterval(timer);
  }, [page, pagination.pageSize, pagination.search, selectedJobName, pagination.ready]);

  // Immediately trigger a silent poll as soon as any scheduled one-time email
  // or custom dashboard report crosses its scheduled timestamp.
  useEffect(() => {
    if (!pagination.ready || loadInFlightRef.current) return;
    if (now - lastDueTriggerAtRef.current < 8000) return;

    const hasDueOneTime = oneTimeJobs.some((job) => {
      if (!job.scheduled_for) return false;
      const targetMs = new Date(job.scheduled_for).getTime();
      return Number.isFinite(targetMs) && targetMs <= now;
    });

    const hasDueScheduled = scheduledJobs.some((job) => {
      if (!job.active || !job.next_run_at) return false;
      const targetMs = new Date(job.next_run_at).getTime();
      return Number.isFinite(targetMs) && targetMs <= now;
    });

    if (hasDueOneTime || hasDueScheduled) {
      lastDueTriggerAtRef.current = now;
      load({ silent: true }).catch(() => {});
    }
  }, [now, oneTimeJobs, scheduledJobs, pagination.ready]);

  const refresh = async () => {
    setRefreshing(true);

    try {
      await load({ silent: true });
    } finally {
      setRefreshing(false);
    }
  };

  const saveEdit = async (payload) => {
    setEditBusy(true);

    try {
      await api(`/scheduled-reports/${editingJob.id}`, {
        method: "PUT",
        body: JSON.stringify(payload),
        loadingMessage: "Saving scheduled report…",
      });

      setEditingJob(null);
      await load({ silent: true });
    } finally {
      setEditBusy(false);
    }
  };

  const removeJob = async () => {
    setDeleteBusy(true);

    try {
      await api(`/scheduled-reports/${deletingJob.id}`, {
        method: "DELETE",
        loadingMessage: "Removing scheduled report…",
      });

      setDeletingJob(null);
      await load({ silent: true });
    } finally {
      setDeleteBusy(false);
    }
  };

  const removeOneTimeJob = async () => {
    setOneTimeDeleteBusy(true);

    try {
      await api(`/reports/schedule-email/${deletingOneTimeJob.id}`, {
        method: "DELETE",
        loadingMessage: "Removing one-time report email…",
      });

      setDeletingOneTimeJob(null);
      await load({ silent: true });
    } finally {
      setOneTimeDeleteBusy(false);
    }
  };

  const reportForJob = (job) =>
    getDashboardReports().find((report) => report.key === job.report_key) || {
      key: job.report_key,
      label: job.report_label || job.report_key,
      help: "Scheduled dashboard report",
    };

  const canManage = (job) =>
    user?.role === "admin" || String(job.owner_user_id) === String(user?.id);

  const canOpenReports = !Array.isArray(user?.permissions) || user.permissions.includes("report");

  const openJobInReports = (reportConfig) => {
    try {
      sessionStorage.setItem(
        "job_status_open_report_config",
        JSON.stringify({ config: reportConfig || {}, autoRun: true }),
      );
    } catch {
      // Ignore storage errors
    }
    navigate?.("/report");
  };

  const filteredDashboardEmails = scheduledJobs.filter((job) => {
    const query = dashboardEmailSearch.trim().toLocaleLowerCase();
    return (
      !query ||
      [
        job.name,
        job.report_label,
        job.report_help,
        job.owner_name,
        job.owner_email,
        describeDashboardJobFilters(job.filters),
      ].some((value) =>
        String(value || "")
          .toLocaleLowerCase()
          .includes(query),
      )
    );
  });
  const dashboardEmailPageCount = Math.max(
    1,
    Math.ceil(filteredDashboardEmails.length / dashboardEmailPageSize),
  );
  const visibleDashboardEmails = filteredDashboardEmails.slice(
    (Math.min(dashboardEmailPage, dashboardEmailPageCount) - 1) * dashboardEmailPageSize,
    Math.min(dashboardEmailPage, dashboardEmailPageCount) * dashboardEmailPageSize,
  );

  const filteredOneTimeEmails = oneTimeJobs.filter((job) => {
    const query = oneTimeEmailSearch.trim().toLocaleLowerCase();
    return (
      !query ||
      [
        job.name,
        job.status,
        job.last_error,
        job.owner_name,
        job.owner_email,
        job.creator_name,
        job.creator_email,
      ].some((value) =>
        String(value || "")
          .toLocaleLowerCase()
          .includes(query),
      )
    );
  });
  const oneTimeEmailPageCount = Math.max(
    1,
    Math.ceil(filteredOneTimeEmails.length / oneTimeEmailPageSize),
  );
  const visibleOneTimeEmails = filteredOneTimeEmails.slice(
    (Math.min(oneTimeEmailPage, oneTimeEmailPageCount) - 1) * oneTimeEmailPageSize,
    Math.min(oneTimeEmailPage, oneTimeEmailPageCount) * oneTimeEmailPageSize,
  );
  const dashboardEmailSwipeProps = useSwipePagination({
    page: dashboardEmailPage,
    total: filteredDashboardEmails.length,
    pageSize: dashboardEmailPageSize,
    setPage: setDashboardEmailPage,
  });
  const oneTimeEmailSwipeProps = useSwipePagination({
    page: oneTimeEmailPage,
    total: filteredOneTimeEmails.length,
    pageSize: oneTimeEmailPageSize,
    setPage: setOneTimeEmailPage,
  });
  const historySwipeProps = useSwipePagination({
    page,
    total,
    pageSize: pagination.pageSize,
    setPage,
    dataKey: rows,
  });

  return (
    <section>
      <div className="page-heading">
        <div>
          <h1>Job Status</h1>

          <p>View configured scheduler jobs and manage user-scheduled dashboard report emails.</p>
        </div>

        <button className="secondary" type="button" onClick={refresh} disabled={refreshing}>
          <RefreshCw size={17} className={refreshing ? "job-status-spin" : ""} />

          {refreshing ? "Refreshing…" : "Refresh"}
        </button>
      </div>

      <ScheduledDashboardEmailsCard
        canManage={canManage}
        canOpenReports={canOpenReports}
        dashboardEmailPage={dashboardEmailPage}
        dashboardEmailPageSize={dashboardEmailPageSize}
        dashboardEmailSearch={dashboardEmailSearch}
        dashboardEmailSwipeProps={dashboardEmailSwipeProps}
        filteredDashboardEmails={filteredDashboardEmails}
        openJobInReports={openJobInReports}
        scheduledJobs={scheduledJobs}
        setDashboardEmailPage={setDashboardEmailPage}
        setDashboardEmailPageSize={setDashboardEmailPageSize}
        setDashboardEmailSearch={setDashboardEmailSearch}
        setDeletingJob={setDeletingJob}
        setEditingJob={setEditingJob}
        user={user}
        visibleDashboardEmails={visibleDashboardEmails}
      />

      <OneTimeAndSchedulesSection
        canOpenReports={canOpenReports}
        filteredOneTimeEmails={filteredOneTimeEmails}
        oneTimeEmailPage={oneTimeEmailPage}
        oneTimeEmailPageSize={oneTimeEmailPageSize}
        oneTimeEmailSearch={oneTimeEmailSearch}
        oneTimeEmailSwipeProps={oneTimeEmailSwipeProps}
        oneTimeJobs={oneTimeJobs}
        openJobInReports={openJobInReports}
        savingJobNames={savingJobNames}
        schedules={schedules}
        selectedJobName={selectedJobName}
        setDeletingOneTimeJob={setDeletingOneTimeJob}
        setOneTimeEmailPage={setOneTimeEmailPage}
        setOneTimeEmailPageSize={setOneTimeEmailPageSize}
        setOneTimeEmailSearch={setOneTimeEmailSearch}
        setPage={setPage}
        setSavingJobNames={setSavingJobNames}
        setSchedules={setSchedules}
        setSelectedJobName={setSelectedJobName}
        visibleOneTimeEmails={visibleOneTimeEmails}
      />

      <ExecutionHistorySection
        historySwipeProps={historySwipeProps}
        page={page}
        pagination={pagination}
        rows={rows}
        scheduleLabels={scheduleLabels}
        selectedJobName={selectedJobName}
        setPage={setPage}
        setSelectedJobName={setSelectedJobName}
        total={total}
      />

      <JobStatusModals
        deleteBusy={deleteBusy}
        deletingJob={deletingJob}
        deletingOneTimeJob={deletingOneTimeJob}
        editBusy={editBusy}
        editingJob={editingJob}
        oneTimeDeleteBusy={oneTimeDeleteBusy}
        removeJob={removeJob}
        removeOneTimeJob={removeOneTimeJob}
        reportForJob={reportForJob}
        saveEdit={saveEdit}
        setDeletingJob={setDeletingJob}
        setDeletingOneTimeJob={setDeletingOneTimeJob}
        setEditingJob={setEditingJob}
      />
    </section>
  );
}
