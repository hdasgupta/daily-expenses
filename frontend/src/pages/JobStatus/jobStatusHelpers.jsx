/**
 * @file frontend/src/pages/JobStatus/jobStatusHelpers.jsx
 * @description Cron/date/duration formatters, filter describers, PDF contents badge, and execution detail renderers.
 */

import React from "react";
import {
  CheckCircle2,
  Clock,
  Info,
  LoaderCircle,
  XCircle,
} from "lucide-react";
import { formatDateKolkata, shiftIsoDate, todayKolkata } from "../../utils/dates";

const weekdayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatDate(value) {
  if (!value) return "—";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "—";
  }

  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "medium",
    timeZone: "Asia/Kolkata",
  }).format(date);
}

export function formatDuration(ms) {
  if (ms == null || ms < 0) return "—";

  const seconds = Math.floor(ms / 1000);
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const sec = seconds % 60;

  return h ? `${h}h ${m}m ${sec}s` : m ? `${m}m ${sec}s` : `${sec}s`;
}

export function formatCronTime(hour, minute) {
  const date = new Date(2000, 0, 1, Number(hour), Number(minute));

  return new Intl.DateTimeFormat("en-IN", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

export function describeCron(cronExpression, jobName = "") {
  if (!cronExpression) return "—";

  const normalizedCron = cronExpression.trim();

  if (
    jobName === "monthly-email-report" &&
    /^\d+\s+\d+\s+(L|28-31)\s+\*\s+\*$/i.test(normalizedCron)
  ) {
    const parts = normalizedCron.split(/\s+/);
    return `Last day of every month at ${formatCronTime(parts[1], parts[0])}`;
  }

  const parts = normalizedCron.split(/\s+/);

  if (parts.length !== 5 && parts.length !== 6) {
    return cronExpression;
  }

  const offset = parts.length === 6 ? 1 : 0;

  const minute = parts[offset];
  const hour = parts[offset + 1];
  const dayOfMonth = parts[offset + 2];
  const month = parts[offset + 3];
  const dayOfWeek = parts[offset + 4];

  if (minute === "*" && hour === "*") {
    return "Every minute";
  }

  if (/^\d+$/.test(minute) && /^\d+$/.test(hour)) {
    const time = formatCronTime(hour, minute);

    if (dayOfMonth === "*" && month === "*" && dayOfWeek === "*") {
      return `Every day at ${time}`;
    }

    if (dayOfMonth === "1" && month === "*" && dayOfWeek === "*") {
      return `On the 1st day of every month at ${time}`;
    }

    if (dayOfMonth === "1" && month === "1" && dayOfWeek === "*") {
      return `Every January 1 at ${time}`;
    }

    if (dayOfMonth === "*" && month === "*" && /^\d+$/.test(dayOfWeek)) {
      return `Every ${weekdayNames[Number(dayOfWeek)] || dayOfWeek} at ${time}`;
    }

    if (dayOfMonth === "*" && month === "*" && /^\d+(,\d+)+$/.test(dayOfWeek)) {
      return `Every ${dayOfWeek
        .split(",")
        .map((value) => weekdayNames[Number(value)] || value)
        .join(", ")} at ${time}`;
    }

    if (/^\d+$/.test(dayOfMonth) && /^\d+$/.test(month) && dayOfWeek === "*") {
      return `Every ${monthNames[Number(month) - 1] || month} ${dayOfMonth} at ${time}`;
    }
  }

  if (/^\*\/\d+$/.test(minute) && hour === "*") {
    return `Every ${Number(minute.slice(2))} minutes`;
  }

  if (/^\*\/\d+$/.test(hour) && minute === "0") {
    return `Every ${Number(hour.slice(2))} hours`;
  }

  return cronExpression;
}

const reportFieldLabels = {
  date: "date",
  week: "week",
  month: "month",
  year: "year",
  survivor: "survivor",
  category: "category",
  item: "item",
  price: "amount",
};

export function describeReportConfig(config = {}, { categoryOnly = false } = {}) {
  const filters = config.filters || {};
  const filterParts = [];

  if (filters.date) filterParts.push(`date = ${filters.date}`);
  if (filters.dateFrom || filters.dateTo) {
    filterParts.push(`date range = ${filters.dateFrom || "any"} to ${filters.dateTo || "any"}`);
  }
  if (filters.month) filterParts.push(`month = ${filters.month}`);
  if (filters.year) filterParts.push(`year = ${filters.year}`);
  if (filters.hasProof === "true") filterParts.push("has proof = yes");
  if (filters.hasProof === "false") filterParts.push("has proof = no");

  if (filters.categoryItems?.length) {
    const labels = Array.isArray(filters.categoryItemLabels)
      ? filters.categoryItemLabels
      : filters.categoryItems;
    const categoriesOnly = [
      ...new Set(
        labels
          .map((value) =>
            String(value)
              .split(/\s+-\s+/)[0]
              .trim(),
          )
          .filter(Boolean),
      ),
    ];
    filterParts.push(
      `${categoryOnly ? "categories" : "category"} = ${(categoryOnly ? categoriesOnly : labels).join(", ")}`,
    );
  }
  if (filters.categories?.length) {
    const categoryLabels = Array.isArray(filters.categoryLabels)
      ? filters.categoryLabels
      : filters.categories;
    filterParts.push(`categories = ${categoryLabels.join(", ")}`);
  }
  if (filters.survivors?.length) filterParts.push(`survivors = ${filters.survivors.join(", ")}`);

  const groupBy = Array.isArray(config.groupBy) ? config.groupBy : [];
  const groupText = groupBy.length
    ? groupBy.map((value) => reportFieldLabels[value] || value).join(", ")
    : "none";

  const sortColumns = Array.isArray(config.sortColumns) ? config.sortColumns : [];
  const sortText = sortColumns.length
    ? sortColumns
        .map(
          (item) =>
            `${reportFieldLabels[item.column] || item.column} ${item.direction === "desc" ? "descending" : "ascending"}`,
        )
        .join(", ")
    : groupBy.length
      ? "grouping order, then newest expense date first"
      : "default expense order";

  return {
    filters: filterParts.length ? filterParts.join("; ") : "none — all matching expense records",
    groupBy: groupText,
    sorting: sortText,
    summarise: config.summarise
      ? "yes — values are aggregated per group"
      : "no — individual expense records are retained",
  };
}

export function describeDashboardJobFilters(filters = {}) {
  if (!filters || typeof filters !== "object") {
    return "All categories & survivors";
  }
  const parts = [];
  const categories =
    Array.isArray(filters.categoryLabels) && filters.categoryLabels.length
      ? filters.categoryLabels
      : Array.isArray(filters.categories) && filters.categories.length
        ? filters.categories
        : [];
  const survivors =
    Array.isArray(filters.survivorLabels) && filters.survivorLabels.length
      ? filters.survivorLabels
      : Array.isArray(filters.survivors) && filters.survivors.length
        ? filters.survivors
        : [];
  if (categories.length) {
    parts.push(`Categories: ${categories.join(", ")}`);
  }
  if (survivors.length) {
    parts.push(`Survivors: ${survivors.join(", ")}`);
  }
  return parts.length ? parts.join(" · ") : "All categories & survivors";
}

export function PdfContentsInfo({
  config,
  dashboardSource = "",
  dashboardFilters = "",
  categoryOnly = false,
}) {
  const details = config ? describeReportConfig(config, { categoryOnly }) : null;
  const description = details
    ? `HTML report contents: interactive chart, summary/pivot table, and filtered raw expense data. Filters: ${details.filters}. Group by: ${details.groupBy}. Sorting: ${details.sorting}. Summarised: ${details.summarise}. Interactive dashboard controls are not included.`
    : `Interactive HTML contains the dashboard report chart, summary/pivot table, and underlying expense data. Dashboard source: ${dashboardSource || "predefined dashboard report"}. Filters applied: ${dashboardFilters || "All categories & survivors"}. Interactive dashboard controls are not included.`;

  return (
    <span className="job-pdf-info">
      <button className="job-info-icon" type="button" aria-label="About HTML report contents">
        <Info size={14} />
      </button>
      <span className="job-info-tooltip" role="tooltip">
        {description}
      </span>
    </span>
  );
}

const ERROR_TEXT_PATTERN =
  /\b(error|failed|failure|exception|timeout|timed out|refused|rejected|invalid|unable|cannot|denied|unhandled|interrupted|unauthorized|forbidden|econn|enotfound|etimedout|socket|crash)\b/i;

export function isLikelyErrorText(text, status) {
  if (status === "failed") return true;
  if (status === "skipped") return false;
  return ERROR_TEXT_PATTERN.test(String(text || ""));
}

export function renderExecutionDetailCell(row) {
  const raw = String(row?.error_message || "").trim();
  if (!raw) {
    return <span className="job-detail-muted">—</span>;
  }

  const splitMatch = raw.match(/^(Recipients:\s*\d+)\s*[—-]\s*(.+)$/i);
  if (splitMatch) {
    const recipientPart = splitMatch[1];
    const detailPart = splitMatch[2].trim();
    const isErr = isLikelyErrorText(detailPart, row?.status);
    return (
      <span className="job-detail-split">
        <span className={`job-detail-chip ${isErr ? "muted" : "info"}`}>{recipientPart}</span>
        <span className={isErr ? "job-detail-error" : "job-detail-muted"}>{detailPart}</span>
      </span>
    );
  }

  if (/^Recipients:\s*\d+$/i.test(raw) || /^recipients=\d+/i.test(raw)) {
    const isSuccess = row?.status === "completed";
    return <span className={`job-detail-chip ${isSuccess ? "success" : "info"}`}>{raw}</span>;
  }

  if (isLikelyErrorText(raw, row?.status)) {
    return <span className="job-detail-error">{raw}</span>;
  }

  return <span className="job-detail-info">{raw}</span>;
}

export function statusIcon(status) {
  if (status === "completed") {
    return <CheckCircle2 size={15} />;
  }

  if (status === "failed") {
    return <XCircle size={15} />;
  }

  if (status === "skipped") {
    return <CheckCircle2 size={15} />;
  }

  return <LoaderCircle size={15} className="job-status-spin" />;
}

export function describeScheduledJob(job) {
  if (job.frequency === "daily") {
    return `Every day at ${formatCronTime(
      Number(job.time_of_day.slice(0, 2)),
      Number(job.time_of_day.slice(3, 5)),
    )}`;
  }

  if (job.frequency === "weekly") {
    return `Every ${weekdayNames[Number(job.day_of_week)] || "week"} at ${formatCronTime(
      Number(job.time_of_day.slice(0, 2)),
      Number(job.time_of_day.slice(3, 5)),
    )}`;
  }

  if (job.frequency === "monthly") {
    return `Day ${job.day_of_month} of every month at ${formatCronTime(
      Number(job.time_of_day.slice(0, 2)),
      Number(job.time_of_day.slice(3, 5)),
    )}`;
  }

  return `Every ${
    monthNames[Number(job.month_of_year) - 1] || "year"
  } ${job.day_of_month} at ${formatCronTime(
    Number(job.time_of_day.slice(0, 2)),
    Number(job.time_of_day.slice(3, 5)),
  )}`;
}

export const DASHBOARD_REPORT_SPECS = {
  daily: { unit: "day", count: 7, groupBy: ["date"] },
  weekly: { unit: "week", count: 4, groupBy: ["week"] },
  monthly: { unit: "month", count: 3, groupBy: ["month"] },
  yearly: { unit: "year", count: 2, groupBy: ["year"] },
  "daily-category": { unit: "day", count: 7, groupBy: ["date", "category"] },
  "weekly-category": { unit: "week", count: 4, groupBy: ["week", "category"] },
  "monthly-category": { unit: "month", count: 3, groupBy: ["month", "category"] },
  "yearly-category": { unit: "year", count: 2, groupBy: ["year", "category"] },
  "daily-survivor": { unit: "day", count: 7, groupBy: ["date", "survivor"] },
  "weekly-survivor": { unit: "week", count: 4, groupBy: ["week", "survivor"] },
  "monthly-survivor": { unit: "month", count: 3, groupBy: ["month", "survivor"] },
  "yearly-survivor": { unit: "year", count: 2, groupBy: ["year", "survivor"] },
  "daily-survivor-category": { unit: "day", count: 7, groupBy: ["date", "survivor", "category"] },
  "weekly-survivor-category": { unit: "week", count: 4, groupBy: ["week", "survivor", "category"] },
  "monthly-survivor-category": {
    unit: "month",
    count: 3,
    groupBy: ["month", "survivor", "category"],
  },
  "yearly-survivor-category": { unit: "year", count: 2, groupBy: ["year", "survivor", "category"] },
};

export function computeDashboardDateRange(unit, count) {
  const today = todayKolkata();
  const yesterday = shiftIsoDate(today, -1);
  if (unit === "day") {
    return { dateFrom: shiftIsoDate(today, -(count - 1)), dateTo: today };
  }
  if (unit === "week") {
    return { dateFrom: shiftIsoDate(yesterday, -(count * 7 - 1)), dateTo: yesterday };
  }
  if (unit === "month") {
    const [y, m] = yesterday.split("-").map(Number);
    const startDate = new Date(Date.UTC(y, m - 1 - (count - 1), 1));
    return { dateFrom: startDate.toISOString().slice(0, 10), dateTo: yesterday };
  }
  const [y] = yesterday.split("-").map(Number);
  return { dateFrom: `${y - (count - 1)}-01-01`, dateTo: yesterday };
}

export function buildDashboardJobReportConfig(job) {
  const spec = DASHBOARD_REPORT_SPECS[job?.report_key] || {
    unit: "day",
    count: 7,
    groupBy: ["date"],
  };
  const range = computeDashboardDateRange(spec.unit, spec.count);
  const categories = Array.isArray(job?.filters?.categories)
    ? job.filters.categories.map(String).filter(Boolean)
    : [];
  const survivors = Array.isArray(job?.filters?.survivors)
    ? job.filters.survivors.map(String).filter(Boolean)
    : [];

  const activeFilters = ["date"];
  if (categories.length) activeFilters.push("categories");
  if (survivors.length) activeFilters.push("survivors");

  const sortColumns = spec.groupBy.map((column, index) => ({
    column,
    direction: index === 0 ? "desc" : "asc",
  }));

  return {
    activeFilters,
    dateFilterType: "range",
    filters: {
      date: "",
      dateFrom: range.dateFrom,
      dateTo: range.dateTo,
      month: "",
      year: "",
      hasProof: "",
      categoryItems: [],
      categories,
      survivors,
    },
    sortColumns,
    groupBy: [...spec.groupBy],
    summarise: true,
  };
}

