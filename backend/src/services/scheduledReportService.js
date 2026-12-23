/**
 * @file backend/src/services/scheduledReportService.js
 * @description Backend business-logic service for Scheduled Report Service.
 * @exports normalizeScheduledFilters, formatScheduledFilterSummary, reportFrequency, listScheduledReportRecipients, listScheduledReportJobs, createScheduledReportJob, +5 more
 */

import cron from "node-cron";
import { q } from "../db/index.js";
import { getDashboardDefinition, runDashboardReport } from "./dashboardReportService.js";
import { buildScheduledReportPdf } from "./scheduledReportPdfService.js";
import { sendReportEmail } from "./mailService.js";
import { buildScheduledReportHtml } from "./emailReportHtmlService.js";
import { signedObjectUrl } from "./storageService.js";
import { nowIso, toIsoDateString } from "../utils/dates.js";

const FREQUENCIES = new Set(["daily", "weekly", "monthly", "yearly"]);

let schemaReadyPromise = null;

async function ensureScheduledReportSchema() {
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

async function resolveScheduledReportFilters(rawFilters = {}) {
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

function error(message, statusCode = 400) {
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

function normalizePayload(data = {}, existing = null) {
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

function decorateJob(row) {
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

export async function listScheduledReportRecipients() {
  const result = await q(
    `SELECT u.id, u.full_name, u.email
       FROM public.users u
       JOIN public.roles r ON r.id = u.role_id
      WHERE r.name = 'manager'
        AND u.is_disabled = false
      ORDER BY u.full_name ASC, u.email ASC`,
  );

  return result.rows;
}

export async function listScheduledReportJobs({ userId, isAdmin = false }) {
  await ensureScheduledReportSchema();
  await q(
    `UPDATE public.scheduled_report_jobs
        SET created_by_user_id = owner_user_id,
            updated_at = now()
      WHERE created_by_user_id IS NULL`,
  );

  const result = await q(
    `SELECT j.id, j.name, j.owner_user_id, j.created_by_user_id, j.report_key, j.frequency,
            j.time_of_day, j.day_of_week, j.day_of_month, j.month_of_year,
            j.cron_expression, j.filters, j.active, j.created_at, j.updated_at,
            u.full_name AS owner_name, u.email AS owner_email,
            COALESCE(c.full_name, u.full_name) AS creator_name,
            COALESCE(c.email, u.email) AS creator_email
       FROM public.scheduled_report_jobs j
       JOIN public.users u ON u.id = j.owner_user_id
       LEFT JOIN public.users c ON c.id = j.created_by_user_id
      WHERE ($1 = TRUE OR j.owner_user_id = $2)
      ORDER BY CASE j.frequency
                 WHEN 'daily' THEN 1
                 WHEN 'weekly' THEN 2
                 WHEN 'monthly' THEN 3
                 WHEN 'yearly' THEN 4
                 ELSE 5
               END,
               j.time_of_day,
               j.name`,
    [Boolean(isAdmin), userId],
  );

  return result.rows.map(decorateJob);
}

async function getJob(id) {
  const result = await q(
    `SELECT *
       FROM public.scheduled_report_jobs
      WHERE id = $1`,
    [id],
  );

  return result.rows[0] || null;
}

function canManage(job, user) {
  return user.role === "admin" || String(job.owner_user_id) === String(user.id);
}

async function triggerImmediateScheduledReportPoll() {
  try {
    const mod = await import("./scheduledReportScheduler.js");
    await mod.processDueScheduledReportJobs({
      maxJobs: 1,
      deadlineMs: Date.now() + 6000,
    });
  } catch (pollError) {
    console.error("Immediate scheduled-report poll failed", {
      error: pollError?.message || String(pollError),
      stack: pollError?.stack,
    });
  }
}

export async function createScheduledReportJob(data, user) {
  const config = normalizePayload(data);
  const requestedIds = [
    ...new Set(
      (Array.isArray(data.managerIds) ? data.managerIds : [])
        .map((id) => String(id).trim())
        .filter(Boolean),
    ),
  ];

  let recipientIds = [String(user.id)];

  if (requestedIds.length) {
    if (user.role !== "admin") {
      throw error("Only administrators can schedule report jobs for managers.", 403);
    }

    if (requestedIds.some((id) => !/^\d+$/.test(id))) {
      throw error("One or more selected managers are invalid.");
    }

    const valid = await q(
      `SELECT u.id
         FROM public.users u
         JOIN public.roles r ON r.id = u.role_id
        WHERE u.id = ANY($1::bigint[])
          AND r.name = 'manager'
          AND u.is_disabled = false`,
      [requestedIds],
    );

    const validIds = new Set(valid.rows.map((row) => String(row.id)));
    if (validIds.size !== requestedIds.length) {
      throw error("One or more selected accounts are not active managers.");
    }

    recipientIds = requestedIds;
  }

  await ensureScheduledReportSchema();
  const resolvedFilters = await resolveScheduledReportFilters(config.filters);

  const result = await q(
    `INSERT INTO public.scheduled_report_jobs
      (name, owner_user_id, created_by_user_id, report_key, frequency, time_of_day, day_of_week,
       day_of_month, month_of_year, cron_expression, active, filters)
     SELECT $1, recipient.id, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb
       FROM public.users recipient
      WHERE recipient.id = ANY($2::bigint[])
     RETURNING *`,
    [
      config.name,
      recipientIds,
      user.id,
      config.reportKey,
      config.frequency,
      config.time,
      config.dayOfWeek,
      config.dayOfMonth,
      config.monthOfYear,
      config.cronExpression,
      data.active !== false,
      JSON.stringify(resolvedFilters || {}),
    ],
  );

  const jobs = result.rows.map(decorateJob);

  await triggerImmediateScheduledReportPoll();

  if (requestedIds.length > 1) {
    return {
      jobs,
      count: jobs.length,
    };
  }

  return jobs[0];
}

export async function updateScheduledReportJob(id, data, user) {
  const existing = await getJob(id);

  if (!existing) {
    throw error("Scheduled report not found.", 404);
  }

  if (!canManage(existing, user)) {
    throw error("You can only edit your own scheduled reports.", 403);
  }

  const config = normalizePayload(data, existing);

  const active = data.active == null ? Boolean(existing.active) : Boolean(data.active);

  await ensureScheduledReportSchema();
  const resolvedFilters = await resolveScheduledReportFilters(config.filters);

  const result = await q(
    `UPDATE public.scheduled_report_jobs
        SET name = $1,
            report_key = $2,
            frequency = $3,
            time_of_day = $4,
            day_of_week = $5,
            day_of_month = $6,
            month_of_year = $7,
            cron_expression = $8,
            active = $9,
            filters = $10::jsonb,
            updated_at = now()
      WHERE id = $11
      RETURNING *`,
    [
      config.name,
      config.reportKey,
      config.frequency,
      config.time,
      config.dayOfWeek,
      config.dayOfMonth,
      config.monthOfYear,
      config.cronExpression,
      active,
      JSON.stringify(resolvedFilters || {}),
      id,
    ],
  );

  // Clear any non-running execution lock from the current day/month/year so that
  // editing a job's delivery time allows it to fire at the newly selected time today.
  await q(
    `DELETE FROM public.scheduler_job_runs
      WHERE job_name = $1
        AND status <> 'running'
        AND started_at >= now() - INTERVAL '36 hours'`,
    [`scheduled-report:${id}`],
  );

  const updated = decorateJob(result.rows[0]);

  await triggerImmediateScheduledReportPoll();

  return updated;
}

export async function deleteScheduledReportJob(id, user) {
  const existing = await getJob(id);

  if (!existing) {
    throw error("Scheduled report not found.", 404);
  }

  if (!canManage(existing, user)) {
    throw error("You can only remove your own scheduled reports.", 403);
  }

  await q(
    `DELETE FROM public.scheduled_report_jobs
      WHERE id = $1`,
    [id],
  );
}

export async function getScheduledReportForExecution(id) {
  const result = await q(
    `SELECT j.*, u.email AS owner_email, u.full_name AS owner_name
       FROM public.scheduled_report_jobs j
       JOIN public.users u ON u.id = j.owner_user_id
      WHERE j.id = $1
        AND j.active = TRUE
        AND u.is_disabled = FALSE`,
    [id],
  );

  return result.rows[0] || null;
}

function rawDumpSql(extraClauses = []) {
  const filterSql = extraClauses.length ? `\n       AND ${extraClauses.join("\n       AND ")}` : "";
  return `
    SELECT e.id AS expense_id,
           e.expense_date,
           c.name AS category,
           COALESCE(i.name, e.other_item, 'Total') AS item,
           e.total_cost,
           e.comment,
           e.proof_key,
           s.full_name AS survivor,
           es.amount AS share_price
      FROM public.expenses e
      JOIN public.categories c
        ON c.id = e.category_id
      LEFT JOIN public.items i
        ON i.id = e.item_id
      LEFT JOIN public.expense_shares es
        ON es.expense_id = e.id
      LEFT JOIN public.survivors s
        ON s.id = es.survivor_id
     WHERE e.expense_date >= $1
       AND e.expense_date <= $2${filterSql}
     ORDER BY e.expense_date,
              e.id,
              s.full_name
     LIMIT 5000`;
}

function enumeratePeriodBuckets(unit, count, dateFrom) {
  if (!dateFrom) return [];
  const [y, m, d] = String(dateFrom).slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return [];

  if (unit === "day") {
    return Array.from({ length: count }, (_, idx) => {
      const dt = new Date(Date.UTC(y, m - 1, d + idx));
      return dt.toISOString().slice(0, 10);
    });
  }

  if (unit === "week") {
    return Array.from({ length: count }, (_, idx) => {
      const dt = new Date(Date.UTC(y, m - 1, d + idx * 7));
      return dt.toISOString().slice(0, 10);
    });
  }

  if (unit === "month") {
    return Array.from({ length: count }, (_, idx) => {
      const dt = new Date(Date.UTC(y, m - 1 + idx, 1));
      return dt.toISOString().slice(0, 10);
    });
  }

  if (unit === "year") {
    return Array.from({ length: count }, (_, idx) => y + idx);
  }

  return [];
}

export async function buildScheduledReport(reportKey, rawFilters = {}) {
  const resolvedFilters = await resolveScheduledReportFilters(rawFilters);
  const filterSummaryText = formatScheduledFilterSummary(resolvedFilters);
  const definition = getDashboardDefinition(reportKey);
  const summary = await runDashboardReport(reportKey, "summary", resolvedFilters);
  summary.filters = resolvedFilters;
  summary.filterSummaryText = filterSummaryText;

  const match = String(summary.rangeLabel || "").match(
    /^(\d{4}-\d{2}-\d{2}) to (\d{4}-\d{2}-\d{2})$/,
  );

  if (definition && match) {
    const periodColumn = definition.groupBy?.[0];
    const periods = enumeratePeriodBuckets(definition.unit, definition.count, match[1]);
    summary.periods = periods;
    summary.periodColumn = periodColumn;

    if (
      Array.isArray(definition.groupBy) &&
      definition.groupBy.length === 1 &&
      periodColumn &&
      periods.length
    ) {
      const byPeriod = new Map();
      for (const row of summary.rows || []) {
        const key =
          periodColumn === "year"
            ? String(Number(row[periodColumn]))
            : toIsoDateString(row[periodColumn]);
        byPeriod.set(key, Number(byPeriod.get(key) || 0) + Number(row.total || 0));
      }
      summary.rows = periods.map((periodValue) => {
        const key = String(periodValue);
        return {
          [periodColumn]: periodValue,
          total: Number(byPeriod.get(key) || 0),
        };
      });
    }
  }

  let dumpRows = [];

  if (match) {
    const params = [match[1], match[2]];
    const extraClauses = [];
    const categoryIds = (resolvedFilters.categories || []).filter((id) => /^\d+$/.test(id));
    if (categoryIds.length) {
      params.push(categoryIds);
      extraClauses.push(`e.category_id = ANY($${params.length}::bigint[])`);
    }
    const survivorIds = (resolvedFilters.survivors || []).filter((id) => /^\d+$/.test(id));
    if (survivorIds.length) {
      params.push(survivorIds);
      extraClauses.push(`es.survivor_id = ANY($${params.length}::bigint[])`);
    }

    const dumpResult = await q(rawDumpSql(extraClauses), params);
    const proofCache = new Map();

    const getCachedProofUrl = async (key) => {
      if (!key) return null;
      if (!proofCache.has(key)) {
        proofCache.set(key, signedObjectUrl(key));
      }
      return proofCache.get(key);
    };

    dumpRows = await Promise.all(
      dumpResult.rows.map(async (row) => ({
        ...row,
        expense_date: toIsoDateString(row.expense_date),
        total_cost: Number(row.total_cost || 0),
        share_price: row.share_price == null ? null : Number(row.share_price),
        proof_url: await getCachedProofUrl(row.proof_key),
      })),
    );
  } else {
    const rawResult = await runDashboardReport(reportKey, "drilldown", resolvedFilters);
    dumpRows = rawResult.rows || [];
  }

  return {
    summary,
    raw: dumpRows,
    generatedAt: nowIso(),
  };
}

function escapeHtmlText(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatScheduledEmailSubject(job, summary) {
  const definition = getDashboardDefinition(job.report_key);

  const reportLabel = definition?.label || "Expense Report";

  const rangeLabel = summary?.rangeLabel || "Selected reporting period";

  return "Scheduled Expense Report (Interactive HTML) — " + reportLabel + " — " + rangeLabel;
}

function formatScheduledEmailBody(job, summary, raw) {
  const definition = getDashboardDefinition(job.report_key);

  const reportLabel = definition?.label || "Expense Report";

  const rangeLabel = summary?.rangeLabel || "the selected reporting period";

  const rowCount = Array.isArray(raw) ? raw.length : 0;

  const filterText = summary?.filterSummaryText || "All categories and survivors";

  return `
    <p>
      Attached is the scheduled <strong>${escapeHtmlText(reportLabel)}</strong>
      interactive HTML report for <strong>${escapeHtmlText(rangeLabel)}</strong>.
    </p>
    <p>
      <strong>Filters applied:</strong> ${escapeHtmlText(filterText)}
    </p>
    <p>
      The interactive HTML attachment works offline and contains interactive charts, summary analysis,
      together with the underlying expense details and share
      information${rowCount ? ` (${rowCount} detail rows)` : ""}.
      Where available, expense proof links are included in the report.
    </p>
  `;
}

export async function sendScheduledReportJob(job) {
  if (job?.owner_disabled || job?.is_disabled) {
    return {
      recipients: 0,
      rows: 0,
      skipped: true,
      reportKey: job.report_key,
    };
  }
  const { summary, raw, generatedAt } = await buildScheduledReport(job.report_key, job.filters);

  const html = buildScheduledReportHtml({
    summary,
    raw,
    generatedAt,
  });

  const subject = formatScheduledEmailSubject(job, summary);

  const htmlBody = formatScheduledEmailBody(job, summary, raw);

  await sendReportEmail(job.owner_email, html, {
    subject,
    htmlBody,
  });

  return {
    recipients: 1,
    rows: raw.length,
    reportKey: job.report_key,
    reportTitle: getDashboardDefinition(job.report_key)?.label || job.report_key,
  };
}

export { normalizePayload };
