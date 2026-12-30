/**
 * @file backend/scripts/scheduler/schedulerHelpers.js
 * @description Shared timezone/date key helpers, cron normalization, and DB execution claim/complete/fail helpers.
 */

import { env } from "../../src/config/env.js";
import { q } from "../../src/db/index.js";

export const STALE_RUNNING_SECONDS = 35;
export const FAILED_RETRY_COOLDOWN_MINUTES = 2;

export const WEEKDAY_NUM = {
  Sunday: 0,
  Monday: 1,
  Tuesday: 2,
  Wednesday: 3,
  Thursday: 4,
  Friday: 5,
  Saturday: 6,
};

export function normalizeCronExpression(cronExpr) {
  const raw = String(cronExpr || "").trim();
  if (!raw) return "";
  return raw.replace(/^(\S+\s+\S+\s+)L(\s+\S+\s+\S+)$/i, "$128-31$2");
}

export function getLocalDateParts(timezone, date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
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

export function localDateKey(timezone, date = new Date()) {
  const { year, month, day } = getLocalDateParts(timezone, date);
  return `${year}-${month}-${day}`;
}

export function yesterdayDateKeyFromLocal(local) {
  const d = new Date(Date.UTC(Number(local.year), Number(local.month) - 1, Number(local.day) - 1));
  return d.toISOString().slice(0, 10);
}

export function lastPastSaturdayDateKey(local) {
  const weekday =
    local.weekday in WEEKDAY_NUM
      ? WEEKDAY_NUM[local.weekday]
      : new Date(
          Date.UTC(Number(local.year), Number(local.month) - 1, Number(local.day)),
        ).getUTCDay();
  // Number of days since the most recent past Saturday (strictly before today: 1..7 days ago)
  const daysSinceSaturday = (weekday - 6 + 7) % 7 || 7;
  const d = new Date(
    Date.UTC(Number(local.year), Number(local.month) - 1, Number(local.day) - daysSinceSaturday),
  );
  return d.toISOString().slice(0, 10);
}

export function previousMonthKeyFromLocal(local) {
  const d = new Date(Date.UTC(Number(local.year), Number(local.month) - 2, 1));
  return d.toISOString().slice(0, 7);
}

export function previousYearKeyFromLocal(local) {
  return String(Number(local.year) - 1);
}

export function isLastDayOfMonth(local) {
  const date = new Date(`${local.year}-${local.month}-${local.day}T00:00:00Z`);
  const tomorrow = new Date(date);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);

  return (
    tomorrow.getUTCFullYear() !== Number(local.year) ||
    tomorrow.getUTCMonth() + 1 !== Number(local.month)
  );
}

export function logSchedulerEvent(event, details = {}) {
  console.log(
    JSON.stringify({
      event,
      timestamp: new Date().toISOString(),
      ...details,
    }),
  );
}

export async function reconcileStaleEmailExecutions() {
  try {
    await q(
      `UPDATE public.scheduler_job_executions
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
        WHERE status = 'running'
          AND started_at < now() - ($2::int * INTERVAL '1 second')`,
      [FAILED_RETRY_COOLDOWN_MINUTES + 1, STALE_RUNNING_SECONDS],
    );
  } catch (error) {
    console.error("Failed to reconcile stale email scheduler executions", {
      error: error?.message || String(error),
      stack: error?.stack,
    });
  }
}

export async function isSystemJobDueOrRetryable(jobName, scheduledKey) {
  const existing = await q(
    `SELECT status, started_at, completed_at, error_message
       FROM public.scheduler_job_executions
      WHERE job_name = $1
        AND scheduled_key = $2`,
    [jobName, scheduledKey],
  );
  const row = existing.rows[0];
  if (!row) return true;
  if (row.status === "completed" || row.status === "skipped") return false;
  if (row.status === "running") {
    const ageMs = Date.now() - new Date(row.started_at).getTime();
    return ageMs >= STALE_RUNNING_SECONDS * 1000;
  }
  if (
    row.status === "failed" &&
    row.error_message !== "Execution interrupted or timed out before completion" &&
    !String(row.error_message || "")
      .toLowerCase()
      .includes("fetch failed")
  ) {
    const refMs = new Date(row.completed_at || row.started_at).getTime();
    if (Date.now() - refMs < FAILED_RETRY_COOLDOWN_MINUTES * 60 * 1000) {
      return false;
    }
  }
  return true;
}

export async function claimJobExecution(jobName, scheduledKey) {
  const result = await q(
    `INSERT INTO public.scheduler_job_executions
      (job_name, scheduled_key, status, started_at, completed_at, duration_ms, error_message)
     VALUES ($1, $2, 'running', now(), NULL, NULL, NULL)
     ON CONFLICT (job_name, scheduled_key) WHERE scheduled_key IS NOT NULL
     DO UPDATE
       SET status = 'running',
           started_at = now(),
           completed_at = NULL,
           duration_ms = NULL,
           error_message = NULL
     WHERE public.scheduler_job_executions.status NOT IN ('completed', 'skipped')
       AND (
         public.scheduler_job_executions.status <> 'running'
         OR public.scheduler_job_executions.started_at < now() - ($3::int * INTERVAL '1 second')
       )
       AND (
         public.scheduler_job_executions.status <> 'failed'
         OR public.scheduler_job_executions.error_message = 'Execution interrupted or timed out before completion'
         OR public.scheduler_job_executions.error_message ILIKE '%fetch failed%'
         OR COALESCE(
              public.scheduler_job_executions.completed_at,
              public.scheduler_job_executions.started_at
            ) <= now() - ($4::int * INTERVAL '1 minute')
       )
     RETURNING id`,
    [jobName, scheduledKey, STALE_RUNNING_SECONDS, FAILED_RETRY_COOLDOWN_MINUTES],
  );
  return result.rows[0]?.id || null;
}

export async function markJobCompleted(executionId, durationMs, status = "completed", details = null) {
  await q(
    `UPDATE public.scheduler_job_executions
     SET status = $3,
         completed_at = now(),
         duration_ms = $2,
         error_message = $4
     WHERE id = $1`,
    [executionId, durationMs, status, details],
  );
}

export function formatExecutionDetails(result) {
  const count = Number(result?.recipients ?? 0);
  const reason = String(result?.reason || "").trim();
  if (reason && !/^recipients=/i.test(reason)) {
    return `Recipients: ${count} — ${reason}`;
  }
  return `Recipients: ${count}`;
}

export async function markJobFailed(executionId, durationMs, error) {
  await q(
    `UPDATE public.scheduler_job_executions
     SET status = 'failed',
         completed_at = now(),
         duration_ms = $2,
         error_message = $3
     WHERE id = $1`,
    [executionId, durationMs, `Recipients: 0 — ${error?.message || String(error)}`],
  );
}

export function timezoneForJob(jobName) {
  if (jobName === "daily-planned-recipe-email") return env.dailyPlannedRecipeTimezone;
  if (jobName === "daily-email-report") return env.dailyEmailReportTimezone;
  if (jobName === "monthly-email-report") return env.monthlyEmailReportTimezone;
  if (jobName === "yearly-email-report") return env.yearlyEmailReportTimezone;
  if (jobName === "marketing-list-email") return env.marketingListEmailTimezone;
  return env.weeklyEmailReportTimezone;
}

