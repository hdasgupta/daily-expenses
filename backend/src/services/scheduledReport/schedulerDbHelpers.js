/**
 * @file backend/src/services/scheduledReport/schedulerDbHelpers.js
 * @description Timezone due-check helpers, v4 reset migration, and DB execution claim/finish helpers.
 */

import { q } from "../../db/index.js";

let migrationChecked = false;
export const activeJobLocks = new Set();

export const STALE_RUNNING_SECONDS = 35;
export const FAILED_RETRY_COOLDOWN_MINUTES = 2;

export const WEEKDAY_INDEX = {
  Sunday: 0,
  Monday: 1,
  Tuesday: 2,
  Wednesday: 3,
  Thursday: 4,
  Friday: 5,
  Saturday: 6,
};

export function localParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "long",
    hourCycle: "h23",
  }).formatToParts(date);

  const mapped = Object.fromEntries(
    parts.filter(({ type }) => type !== "literal").map(({ type, value }) => [type, value]),
  );

  if (mapped.hour === "24") {
    mapped.hour = "00";
  }

  return mapped;
}

export function yesterdayDateKey(local) {
  const d = new Date(Date.UTC(Number(local.year), Number(local.month) - 1, Number(local.day) - 1));
  return d.toISOString().slice(0, 10);
}

export function dueFor(job, local) {
  const [hour, minute] = String(job.time_of_day || "00:00:00")
    .slice(0, 5)
    .split(":")
    .map(Number);

  const currentHour = Number(local.hour === "24" ? 0 : local.hour);
  const currentMinute = Number(local.minute);
  const currentMinutes = currentHour * 60 + currentMinute;
  const scheduledMinutes = hour * 60 + minute;

  if (currentMinutes < scheduledMinutes) return false;

  if (job.frequency === "daily") return true;

  if (job.frequency === "weekly") {
    const weekday =
      local.weekday in WEEKDAY_INDEX
        ? WEEKDAY_INDEX[local.weekday]
        : new Date(`${local.year}-${local.month}-${local.day}T00:00:00Z`).getUTCDay();
    return Number(weekday) === Number(job.day_of_week);
  }

  if (job.frequency === "monthly") {
    return Number(local.day) === Number(job.day_of_month);
  }

  if (job.frequency === "yearly") {
    return (
      Number(local.month) === Number(job.month_of_year) &&
      Number(local.day) === Number(job.day_of_month)
    );
  }

  return false;
}

export function scheduledKey(job, local) {
  if (job.frequency === "daily") {
    return `${local.year}-${local.month}-${local.day}`;
  }

  if (job.frequency === "weekly") {
    return `${local.year}-${local.month}-${local.day}`;
  }

  if (job.frequency === "monthly") {
    return `${local.year}-${local.month}`;
  }

  return `${local.year}`;
}

export function executionJobName(jobId) {
  return `scheduled-report:${jobId}`;
}

export async function runOneTimeV4ResetIfNeeded() {
  if (migrationChecked) return;
  try {
    await q(`
      CREATE TABLE IF NOT EXISTS public.scheduler_migrations (
        key TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    const mig = await q(
      `INSERT INTO public.scheduler_migrations (key)
       VALUES ('reset_oct_2026_email_runs_v4')
       ON CONFLICT (key) DO NOTHING
       RETURNING key`,
    );
    if (mig.rowCount > 0) {
      await q(
        `DELETE FROM public.scheduler_job_runs
          WHERE job_name LIKE 'scheduled-report:%'
            AND started_at >= '2026-10-16T00:00:00Z'`,
      );
      await q(
        `DELETE FROM public.scheduler_job_executions
          WHERE job_name <> 'daily-planned-recipe-email'
            AND (
              status IN ('failed', 'running')
              OR started_at >= '2026-10-18T00:00:00Z'
            )`,
      );
    }
    migrationChecked = true;
  } catch (error) {
    console.error("Failed to run one-time scheduler v4 migration", error);
  }
}

export async function reconcileStaleScheduledReportRuns() {
  try {
    await runOneTimeV4ResetIfNeeded();

    await q(
      `UPDATE public.scheduler_job_runs
          SET status = 'failed',
              completed_at = now() - ($1::int * INTERVAL '1 minute'),
              duration_ms = COALESCE(
                duration_ms,
                GREATEST(0, (EXTRACT(EPOCH FROM (now() - started_at)) * 1000)::int)
              ),
              error_message = COALESCE(
                error_message,
                'Execution interrupted or timed out before completion'
              )
        WHERE job_name LIKE 'scheduled-report:%'
          AND status = 'running'
          AND started_at < now() - ($2::int * INTERVAL '1 second')`,
      [FAILED_RETRY_COOLDOWN_MINUTES + 1, STALE_RUNNING_SECONDS],
    );
  } catch (error) {
    console.error("Failed to reconcile stale scheduled-report runs", {
      error: error?.message || String(error),
      stack: error?.stack,
    });
  }
}

export async function isAlreadyCompletedOrCoolingDown(job, key) {
  const jobName = executionJobName(job.id);
  const existing = await q(
    `SELECT status, started_at, completed_at, error_message
       FROM public.scheduler_job_runs
      WHERE job_name = $1
        AND scheduled_key = $2`,
    [jobName, key],
  );

  const row = existing.rows[0];
  if (!row) return false;

  if (row.status === "running") {
    const ageMs = Date.now() - new Date(row.started_at).getTime();
    if (ageMs < STALE_RUNNING_SECONDS * 1000) return true;
    return false;
  }

  // If the user edited the scheduled report after the previous run started,
  // allow the updated schedule to execute again for the current period.
  if (job.updated_at && row.started_at) {
    const updatedMs = new Date(job.updated_at).getTime();
    const startedMs = new Date(row.started_at).getTime();
    if (Number.isFinite(updatedMs) && Number.isFinite(startedMs) && updatedMs > startedMs) {
      return false;
    }
  }

  if (row.status === "completed") return true;

  if (
    row.status === "failed" &&
    row.error_message !== "Execution interrupted or timed out before completion" &&
    !String(row.error_message || "")
      .toLowerCase()
      .includes("fetch failed")
  ) {
    const refTime = new Date(row.completed_at || row.started_at).getTime();
    if (Date.now() - refTime < FAILED_RETRY_COOLDOWN_MINUTES * 60 * 1000) {
      return true;
    }
  }

  return false;
}

export async function claimExecution(job, key) {
  const jobName = executionJobName(job.id);
  const lockKey = `${jobName}:${key}`;

  if (activeJobLocks.has(lockKey)) {
    return { acquired: false };
  }

  activeJobLocks.add(lockKey);

  const jobUpdatedAt = job.updated_at
    ? new Date(job.updated_at).toISOString()
    : new Date(0).toISOString();

  try {
    const result = await q(
      `INSERT INTO public.scheduler_job_runs (
         job_name,
         scheduled_key,
         status,
         started_at,
         completed_at,
         duration_ms,
         error_message
       )
       VALUES ($1, $2, 'running', now(), NULL, NULL, NULL)
       ON CONFLICT (job_name, scheduled_key) DO UPDATE
         SET status = 'running',
             started_at = now(),
             completed_at = NULL,
             duration_ms = NULL,
             error_message = NULL
       WHERE (
         public.scheduler_job_runs.status <> 'running'
         OR public.scheduler_job_runs.started_at < now() - ($3::int * INTERVAL '1 second')
       )
       AND (
         public.scheduler_job_runs.started_at < $5::timestamptz
         OR (
           public.scheduler_job_runs.status <> 'completed'
           AND (
             public.scheduler_job_runs.status <> 'failed'
             OR public.scheduler_job_runs.error_message = 'Execution interrupted or timed out before completion'
             OR public.scheduler_job_runs.error_message ILIKE '%fetch failed%'
             OR COALESCE(
                  public.scheduler_job_runs.completed_at,
                  public.scheduler_job_runs.started_at
                ) <= now() - ($4::int * INTERVAL '1 minute')
           )
         )
       )
       RETURNING job_name, scheduled_key`,
      [jobName, key, STALE_RUNNING_SECONDS, FAILED_RETRY_COOLDOWN_MINUTES, jobUpdatedAt],
    );

    if (!result.rowCount) {
      activeJobLocks.delete(lockKey);
      return { acquired: false };
    }

    return {
      acquired: true,
      lockKey,
      jobName,
      scheduledKey: key,
    };
  } catch (error) {
    activeJobLocks.delete(lockKey);
    throw error;
  }
}

export async function finishExecution(execution, status, startedAt, errorMessage = null) {
  const durationMs = Math.max(0, Date.now() - startedAt);

  await q(
    `UPDATE public.scheduler_job_runs
        SET status = $1,
            completed_at = now(),
            duration_ms = $2,
            error_message = $3
      WHERE job_name = $4
        AND scheduled_key = $5`,
    [status, durationMs, errorMessage, execution.jobName, execution.scheduledKey],
  );
}

