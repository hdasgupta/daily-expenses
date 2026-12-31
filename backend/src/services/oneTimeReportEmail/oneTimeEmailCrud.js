/**
 * @file backend/src/services/oneTimeReportEmail/oneTimeEmailCrud.js
 * @description Schema setup, stale-job reconciliation, validation, and CRUD for one-time scheduled report emails.
 */

import { q } from "../../db/index.js";
import { buildReportPdfData, cleanConfig } from "../reportService.js";
import { processDueOneTimeReportEmailJobs } from "../oneTimeReportEmailService.js";

export const TIMEZONE = "Asia/Kolkata";
export const STALE_RUNNING_SECONDS = 35;
export const FAILED_RETRY_COOLDOWN_MINUTES = 1;

export async function ensureOneTimeReportEmailSchedulerSchema() {
  await q(`
    CREATE TABLE IF NOT EXISTS public.one_time_report_email_jobs (
      id BIGSERIAL PRIMARY KEY,
      owner_user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      created_by_user_id BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
      name VARCHAR(150) NOT NULL DEFAULT 'Report PDF email',
      config JSONB NOT NULL DEFAULT '{}'::jsonb,
      scheduled_for TIMESTAMPTZ NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'pending',
      last_attempt_at TIMESTAMPTZ,
      last_error TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);

  await q(`
    DO $$
    BEGIN
      IF EXISTS (
        SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'public'
           AND table_name = 'one_time_report_email_jobs'
           AND column_name = 'scheduled_for'
           AND data_type = 'timestamp without time zone'
      ) THEN
        ALTER TABLE public.one_time_report_email_jobs
          ALTER COLUMN scheduled_for TYPE TIMESTAMPTZ
          USING scheduled_for AT TIME ZONE 'Asia/Kolkata';
      END IF;
    END $$
  `);

  await q(`
    DO $$
    BEGIN
      IF EXISTS (
        SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'public'
           AND table_name = 'scheduler_job_runs'
           AND column_name = 'job_name'
           AND character_maximum_length IS NOT NULL
           AND character_maximum_length < 100
      ) THEN
        ALTER TABLE public.scheduler_job_runs
          ALTER COLUMN job_name TYPE VARCHAR(100);
      END IF;

      IF EXISTS (
        SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'public'
           AND table_name = 'scheduler_job_runs'
           AND column_name = 'scheduled_key'
           AND character_maximum_length IS NOT NULL
           AND character_maximum_length < 100
      ) THEN
        ALTER TABLE public.scheduler_job_runs
          ALTER COLUMN scheduled_key TYPE VARCHAR(100);
      END IF;
    END $$
  `);

  await q(`
    DO $$
    BEGIN
      IF EXISTS (
        SELECT 1
          FROM pg_constraint c
          JOIN pg_class t ON t.oid = c.conrelid
          JOIN pg_namespace n ON n.oid = t.relnamespace
         WHERE n.nspname = 'public'
           AND t.relname = 'one_time_report_email_jobs'
           AND c.conname = 'one_time_report_email_jobs_status_check'
      ) THEN
        ALTER TABLE public.one_time_report_email_jobs
          DROP CONSTRAINT one_time_report_email_jobs_status_check;
      END IF;

      ALTER TABLE public.one_time_report_email_jobs
        ADD CONSTRAINT one_time_report_email_jobs_status_check
        CHECK (status IN ('pending', 'running', 'failed'));
    END $$
  `);

  await q(`CREATE INDEX IF NOT EXISTS idx_one_time_report_email_jobs_due
            ON public.one_time_report_email_jobs(status, scheduled_for, id)`);
}

export async function reconcileStaleOneTimeReportEmailJobs() {
  try {
    await q(
      `UPDATE public.one_time_report_email_jobs
          SET status = 'failed',
              last_error = COALESCE(
                last_error,
                'Previous execution was interrupted before completion; queued for retry'
              ),
              updated_at = now()
        WHERE status = 'running'
          AND COALESCE(last_attempt_at, updated_at, created_at) < now() - ($1::int * INTERVAL '1 second')`,
      [STALE_RUNNING_SECONDS],
    );

    await q(
      `UPDATE public.scheduler_job_runs
          SET status = 'failed',
              completed_at = now() - INTERVAL '2 minutes',
              duration_ms = COALESCE(
                duration_ms,
                GREATEST(0, (EXTRACT(EPOCH FROM (now() - started_at)) * 1000)::int)
              ),
              error_message = COALESCE(
                error_message,
                'Execution interrupted or timed out before completion'
              )
        WHERE job_name LIKE 'one-time-report:%'
          AND status = 'running'
          AND started_at < now() - ($1::int * INTERVAL '1 second')`,
      [STALE_RUNNING_SECONDS],
    );
  } catch (error) {
    console.error("Failed to reconcile stale one-time report email jobs", {
      error: error?.message || String(error),
      stack: error?.stack,
    });
  }
}

export function error(message, statusCode = 400) {
  const result = new Error(message);
  result.statusCode = statusCode;
  return result;
}

export function normalizeName(value) {
  const name = String(value || "Report PDF email").trim();
  if (!name) return "Report PDF email";
  if (name.length > 150) throw error("The schedule name must be 150 characters or fewer.");
  return name;
}

export function kolkataTodayIso() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export function hasFutureDateInReportConfig(config = {}) {
  const filters = config.filters || {};
  const today = kolkataTodayIso();

  if (filters.date && String(filters.date) > today) return true;
  if (filters.dateFrom && String(filters.dateFrom) > today) return true;
  if (filters.dateTo && String(filters.dateTo) > today) return true;

  if (filters.month) {
    const month = String(filters.month);
    const currentMonth = today.slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(month) && month >= currentMonth) return true;
  }

  if (filters.year) {
    const year = String(filters.year);
    const currentYear = today.slice(0, 4);
    if (/^\d{4}$/.test(year) && year >= currentYear) return true;
  }

  return false;
}

export async function resolveScheduledFor(value) {
  const text = String(value || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(text)) {
    throw error("Choose a valid future date and time.");
  }

  const result = await q(`SELECT ($1::timestamp AT TIME ZONE $2) AS scheduled_for`, [
    text,
    TIMEZONE,
  ]);
  const scheduledFor = result.rows[0]?.scheduled_for;
  const timestamp = scheduledFor ? new Date(scheduledFor).getTime() : NaN;

  // HTML <input type="time"> only has minute resolution (HH:MM), so selecting the
  // current minute or the next minute when seconds > 30 should be accepted cleanly.
  if (!Number.isFinite(timestamp) || timestamp < Date.now() - 60_000) {
    throw error("Choose a current or future date and time.");
  }

  return new Date(timestamp).toISOString();
}

export async function scheduleOneTimeReportEmail({
  config,
  scheduledFor,
  name,
  user,
  managerIds = [],
}) {
  const clean = cleanConfig(config || {});
  const when = await resolveScheduledFor(scheduledFor);
  const scheduleName = normalizeName(name);

  const report = await buildReportPdfData(clean);
  const hasCurrentData = Boolean(report.rows?.length || report.rawRows?.length);
  if (!hasCurrentData && !hasFutureDateInReportConfig(clean)) {
    throw error(
      "Cannot schedule an email for a report with no data unless the report includes a future date.",
    );
  }

  const requestedIds = [
    ...new Set(
      (Array.isArray(managerIds) ? managerIds : []).map((id) => String(id).trim()).filter(Boolean),
    ),
  ];

  let recipients = [{ id: user.id, email: user.email }];
  if (requestedIds.length) {
    if (user.role !== "admin") {
      throw error("Only administrators can schedule report emails for managers.", 403);
    }
    if (requestedIds.some((id) => !/^\d+$/.test(id))) {
      throw error("One or more selected managers are invalid.");
    }
    const valid = await q(
      `SELECT u.id, u.email
         FROM public.users u
         JOIN public.roles r ON r.id = u.role_id
        WHERE u.id = ANY($1::bigint[])
          AND r.name = 'manager'
          AND u.is_disabled = false`,
      [requestedIds],
    );
    const validById = new Map(valid.rows.map((row) => [String(row.id), row]));
    if (validById.size !== requestedIds.length) {
      throw error("One or more selected accounts are not active managers.");
    }
    recipients = requestedIds.map((id) => validById.get(id));
  }

  const result = await q(
    `INSERT INTO public.one_time_report_email_jobs
      (owner_user_id, created_by_user_id, name, config, scheduled_for, status)
     SELECT recipient.id, $2::bigint, $3, $4::jsonb, $5::timestamptz, 'pending'
       FROM unnest($1::bigint[]) AS selected(id)
       JOIN public.users recipient ON recipient.id = selected.id
     RETURNING id, owner_user_id, created_by_user_id, name, scheduled_for, status, created_at`,
    [
      recipients.map((recipient) => recipient.id),
      user.id,
      scheduleName,
      JSON.stringify(clean),
      when,
    ],
  );

  const emailById = new Map(recipients.map((recipient) => [String(recipient.id), recipient.email]));

  if (new Date(when).getTime() <= Date.now() + 2000) {
    try {
      await processDueOneTimeReportEmailJobs({
        maxJobs: 2,
        deadlineMs: Date.now() + 6000,
      });
    } catch (schedulerError) {
      console.error("One-time report email immediate execution failed", {
        error: schedulerError?.message || String(schedulerError),
        stack: schedulerError?.stack,
      });
    }
  } else if (process.env.VERCEL !== "1") {
    void processDueOneTimeReportEmailJobs().catch((schedulerError) => {
      console.error("One-time report email immediate poll failed", {
        error: schedulerError?.message || String(schedulerError),
        stack: schedulerError?.stack,
      });
    });
  }

  return {
    jobs: result.rows.map((row) => ({
      ...row,
      report_email: emailById.get(String(row.owner_user_id)),
      timezone: TIMEZONE,
    })),
    count: result.rows.length,
    timezone: TIMEZONE,
  };
}

export async function listOneTimeReportEmailJobs(userId) {
  const result = await q(
    `SELECT id, name, scheduled_for, status, last_attempt_at, last_error, created_at, updated_at
       FROM public.one_time_report_email_jobs
      WHERE owner_user_id = $1
      ORDER BY scheduled_for ASC, id ASC`,
    [userId],
  );
  return result.rows;
}

export async function removeOneTimeReportEmailJob({ id, userId, isAdmin = false }) {
  const jobId = Number(id);
  if (!Number.isInteger(jobId) || jobId <= 0) {
    throw error("Invalid scheduled email job.", 400);
  }

  const result = await q(
    `DELETE FROM public.one_time_report_email_jobs
      WHERE id = $1
        AND ($2::boolean = TRUE OR owner_user_id = $3)
      RETURNING id`,
    [jobId, Boolean(isAdmin), userId],
  );

  if (!result.rows.length) {
    throw error(
      "Scheduled report email not found or you do not have permission to remove it.",
      404,
    );
  }
}

let schedulerStarted = false;
let schedulerTimer = null;
let activeOneTimePollPromise = null;
