/**
 * @file backend/src/services/scheduledReport/scheduledReportHelpers.js
 * @description Schema setup, filter normalization/resolution, payload validation, and job decoration.
 */

import cron from "node-cron";
import { q } from "../../db/index.js";
import { getDashboardDefinition } from "../dashboardReportService.js";
import { toIsoDateString } from "../../utils/dates.js";

const FREQUENCIES = new Set(["daily", "weekly", "monthly", "yearly"]);

let schemaReadyPromise = null;

export async function ensureScheduledReportSchema() {
  if (!schemaReadyPromise) {
    schemaReadyPromise = q(
      `ALTER TABLE public.scheduled_report_jobs
         ADD COLUMN IF NOT EXISTS filters JSONB NOT NULL DEFAULT '{}'::jsonb`,
    ).catch((err) => {
      schemaReadyPromise = null;
      console.error("Failed to ensure scheduled_report_jobs.filters column", err);
    });
  }
  await schemaReadyPromise;
}

function cleanStringArray(values) {
  if (!Array.isArray(values)) return [];
  return [...new Set(values.map((v) => String(v ?? "").trim()).filter(Boolean))];
}

export function normalizeScheduledFilters(rawFilters, existingFilters = null) {
  let source = rawFilters;
  if (source === undefined) {
    source = existingFilters;
  }
  if (typeof source === "string") {
    try {
      source = JSON.parse(source);
    } catch {
      source = {};
    }
  }
  if (!source || typeof source !== "object") {
    return {};
  }

  const categories = cleanStringArray(source.categories);
  const categoryLabels = cleanStringArray(source.categoryLabels);
  const survivors = cleanStringArray(source.survivors);
  const survivorLabels = cleanStringArray(source.survivorLabels);

  const normalized = {};
  if (categories.length) normalized.categories = categories;
  if (categoryLabels.length) normalized.categoryLabels = categoryLabels;
  if (survivors.length) normalized.survivors = survivors;
  if (survivorLabels.length) normalized.survivorLabels = survivorLabels;
  return normalized;
}

export function formatScheduledFilterSummary(filters = {}) {
  const normalized = normalizeScheduledFilters(filters);
  const parts = [];
  const categories = normalized.categoryLabels?.length
    ? normalized.categoryLabels
    : normalized.categories || [];
  const survivors = normalized.survivorLabels?.length
    ? normalized.survivorLabels
    : normalized.survivors || [];

  if (categories.length) {
    parts.push(`Categories: ${categories.join(", ")}`);
  }
  if (survivors.length) {
    parts.push(`Survivors: ${survivors.join(", ")}`);
  }
  return parts.join(" · ");
}

export async function resolveScheduledReportFilters(rawFilters = {}) {
  const next = normalizeScheduledFilters(rawFilters);

  if (
    next.categories?.length &&
    (!next.categoryLabels || next.categoryLabels.length !== next.categories.length)
  ) {
    const numericIds = next.categories.filter((id) => /^\d+$/.test(id));
    if (numericIds.length) {
      const res = await q(`SELECT id, name FROM public.categories WHERE id = ANY($1::bigint[])`, [
        numericIds,
      ]);
      const map = new Map(res.rows.map((r) => [String(r.id), r.name]));
      next.categoryLabels = next.categories.map((id) => map.get(String(id)) || String(id));
    }
  }

  if (
    next.survivors?.length &&
    (!next.survivorLabels || next.survivorLabels.length !== next.survivors.length)
  ) {
    const numericIds = next.survivors.filter((id) => /^\d+$/.test(id));
    if (numericIds.length) {
      const res = await q(
        `SELECT id, full_name FROM public.survivors WHERE id = ANY($1::bigint[])`,
        [numericIds],
      );
      const map = new Map(res.rows.map((r) => [String(r.id), r.full_name]));
      next.survivorLabels = next.survivors.map((id) => map.get(String(id)) || String(id));
    }
  }

  return next;
}

export function error(message, statusCode = 400) {
  const result = new Error(message);
  result.statusCode = statusCode;
  return result;
}

export function reportFrequency(reportKey) {
  return String(reportKey || "").split("-")[0];
}

function validateTime(value) {
  const text = String(value || "").trim();

  if (!/^\d{2}:\d{2}$/.test(text)) {
    throw error("Choose a valid delivery time.");
  }

  const [hour, minute] = text.split(":").map(Number);

  if (hour > 23 || minute > 59) {
    throw error("Choose a valid delivery time.");
  }

  return text;
}

export function normalizePayload(data = {}, existing = null) {
  const reportKey = String(data.reportKey ?? existing?.report_key ?? "").trim();

  const definition = getDashboardDefinition(reportKey);

  if (!definition) {
    throw error("Choose a valid dashboard report.");
  }

  const frequency = String(
    data.frequency ?? existing?.frequency ?? reportFrequency(reportKey),
  ).trim();

  if (!FREQUENCIES.has(frequency)) {
    throw error("Choose daily, weekly, monthly, or yearly delivery.");
  }

  if (frequency !== reportFrequency(reportKey)) {
    throw error("The delivery frequency must match the dashboard report period.");
  }

  const name = String(data.name ?? existing?.name ?? "").trim();

  if (!name) {
    throw error("Enter a name for this scheduled report.");
  }

  if (name.length > 150) {
    throw error("The scheduled report name must be 150 characters or fewer.");
  }

  const time = validateTime(data.time ?? existing?.time_of_day?.slice?.(0, 5) ?? "06:00");

  let dayOfWeek = null;
  let dayOfMonth = null;
  let monthOfYear = null;

  if (frequency === "weekly") {
    dayOfWeek = Number(data.dayOfWeek ?? existing?.day_of_week ?? 0);

    if (!Number.isInteger(dayOfWeek) || dayOfWeek < 0 || dayOfWeek > 6) {
      throw error("Choose a valid weekday.");
    }
  }

  if (frequency === "monthly") {
    dayOfMonth = Number(data.dayOfMonth ?? existing?.day_of_month ?? 1);

    if (!Number.isInteger(dayOfMonth) || dayOfMonth < 1 || dayOfMonth > 28) {
      throw error("Choose a day between 1 and 28 for monthly delivery.");
    }
  }

  if (frequency === "yearly") {
    dayOfMonth = Number(data.dayOfMonth ?? existing?.day_of_month ?? 1);

    monthOfYear = Number(data.monthOfYear ?? existing?.month_of_year ?? 1);

    if (!Number.isInteger(dayOfMonth) || dayOfMonth < 1 || dayOfMonth > 28) {
      throw error("Choose a day between 1 and 28 for yearly delivery.");
    }

    if (!Number.isInteger(monthOfYear) || monthOfYear < 1 || monthOfYear > 12) {
      throw error("Choose a valid month for yearly delivery.");
    }
  }

  const [hour, minute] = time.split(":").map(Number);

  const cronExpression =
    frequency === "daily"
      ? `${minute} ${hour} * * *`
      : frequency === "weekly"
        ? `${minute} ${hour} * * ${dayOfWeek}`
        : frequency === "monthly"
          ? `${minute} ${hour} ${dayOfMonth} * *`
          : `${minute} ${hour} ${dayOfMonth} ${monthOfYear} *`;

  if (!cron.validate(cronExpression)) {
    throw error("The selected schedule is not valid.");
  }

  const filters = normalizeScheduledFilters(data.filters, existing?.filters);

  return {
    name,
    reportKey,
    frequency,
    time,
    dayOfWeek,
    dayOfMonth,
    monthOfYear,
    cronExpression,
    filters,
  };
}

export function decorateJob(row) {
  let nextRunAt = null;

  if (row.cron_expression && row.active) {
    try {
      const task = cron.schedule(row.cron_expression, () => {}, {
        timezone: "Asia/Kolkata",
      });

      const next = task.getNextRun();

      nextRunAt = next instanceof Date && !Number.isNaN(next.getTime()) ? next.toISOString() : null;

      task.stop();
      task.destroy();
    } catch (e) {
      console.error(`Unable to calculate next run for scheduled report ${row.id}`, e);
    }
  }

  const definition = getDashboardDefinition(row.report_key);

  const normalizedFilters = normalizeScheduledFilters(row.filters);

  return {
    ...row,
    filters: normalizedFilters,
    filter_summary: formatScheduledFilterSummary(normalizedFilters),
    time_of_day: String(row.time_of_day || "").slice(0, 5),
    report_label: definition?.label || row.report_key,
    report_help: definition?.help || "Dashboard report",
    next_run_at: nextRunAt,
  };
}

