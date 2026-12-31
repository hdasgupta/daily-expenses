/**
 * @file backend/src/services/oneTimeReportEmailService.js
 * @description One-time report email scheduler polling and execution service.
 */

import { q } from "../db/index.js";
import { cleanConfig, buildReportPdfData } from "./reportService.js";
import { sendReportEmail } from "./mailService.js";
import { buildExpenseReportHtml } from "./emailReportHtmlService.js";
import { notifyAdminFailure } from "./adminAlertService.js";
import {
  FAILED_RETRY_COOLDOWN_MINUTES,
  STALE_RUNNING_SECONDS,
  TIMEZONE,
  ensureOneTimeReportEmailSchedulerSchema,
  listOneTimeReportEmailJobs,
  reconcileStaleOneTimeReportEmailJobs,
  removeOneTimeReportEmailJob,
  scheduleOneTimeReportEmail,
} from "./oneTimeReportEmail/oneTimeEmailCrud.js";

let schedulerStarted = false;
let schedulerTimer = null;

export {
  ensureOneTimeReportEmailSchedulerSchema,
  listOneTimeReportEmailJobs,
  reconcileStaleOneTimeReportEmailJobs,
  removeOneTimeReportEmailJob,
  scheduleOneTimeReportEmail,
};

const SCHEDULER_POLL_MS = 5_000;

export function startOneTimeReportEmailScheduler() {
  if (schedulerStarted) return;

  schedulerStarted = true;
  console.log(
    `One-time report email scheduler enabled (${SCHEDULER_POLL_MS}ms polling, Asia/Kolkata schedules normalized to UTC)`,
  );

  const scheduleNextPoll = () => {
    schedulerTimer = setTimeout(async () => {
      try {
        await processDueOneTimeReportEmailJobs();
      } catch (error) {
        console.error("One-time report email scheduler poll failed", {
          error: error?.message || String(error),
          stack: error?.stack,
        });
      } finally {
        if (schedulerStarted) scheduleNextPoll();
      }
    }, SCHEDULER_POLL_MS);
  };

  void (async () => {
    try {
      await ensureOneTimeReportEmailSchedulerSchema();
      const clock = await q(`SELECT now() AS db_now, CURRENT_TIMESTAMP AS current_timestamp`);
      console.log(
        JSON.stringify({
          event: "one_time_report_email_scheduler_started",
          timezone: TIMEZONE,
          databaseNow: clock.rows[0]?.db_now || null,
          databaseCurrentTimestamp: clock.rows[0]?.current_timestamp || null,
          pollingMs: SCHEDULER_POLL_MS,
        }),
      );

      await processDueOneTimeReportEmailJobs();
      scheduleNextPoll();
    } catch (error) {
      console.error("One-time report email scheduler initialization failed", {
        error: error?.message || String(error),
        stack: error?.stack,
      });
      schedulerStarted = false;
      if (schedulerTimer) clearTimeout(schedulerTimer);
      schedulerTimer = null;
    }
  })();
}

export async function processDueOneTimeReportEmailJobs({
  maxJobs = Infinity,
  deadlineMs = Infinity,
} = {}) {
  if (activeOneTimePollPromise) {
    return activeOneTimePollPromise;
  }

  activeOneTimePollPromise = (async () => {
    let executedCount = 0;
    let hasMoreDue = false;

    try {
      await reconcileStaleOneTimeReportEmailJobs();

      const due = await q(
        `SELECT j.id
           FROM public.one_time_report_email_jobs j
           JOIN public.users u ON u.id = j.owner_user_id
          WHERE j.scheduled_for <= clock_timestamp()
            AND u.is_disabled = FALSE
            AND (
              j.status = 'pending'
              OR (
                j.status = 'failed'
                AND (
                  j.last_attempt_at IS NULL
                  OR j.last_error LIKE 'Previous execution was interrupted%'
                  OR j.last_error ILIKE '%fetch failed%'
                  OR j.last_attempt_at <= clock_timestamp() - ($1::int * INTERVAL '1 minute')
                )
              )
            )
          ORDER BY j.scheduled_for ASC, j.id ASC
          LIMIT 20`,
        [FAILED_RETRY_COOLDOWN_MINUTES],
      );

      for (const row of due.rows) {
        if (executedCount >= maxJobs || Date.now() >= deadlineMs) {
          hasMoreDue = true;
          break;
        }

        try {
          const ran = await executeOneTimeReportEmailJob(row.id);
          if (ran) executedCount += 1;
        } catch (workerError) {
          console.error("One-time report email worker failed unexpectedly", {
            jobId: row.id,
            error: workerError?.message || String(workerError),
            stack: workerError?.stack,
          });
        }
      }
    } finally {
      activeOneTimePollPromise = null;
    }

    return { executedCount, hasMoreDue };
  })();

  return activeOneTimePollPromise;
}

async function claimJob(id) {
  console.log(
    JSON.stringify({
      event: "one_time_report_email_execution_started",
      jobId: id,
    }),
  );

  const result = await q(
    `UPDATE public.one_time_report_email_jobs
        SET status = 'running',
            last_attempt_at = now(),
            updated_at = now(),
            last_error = NULL
      WHERE id = $1
        AND scheduled_for <= clock_timestamp()
        AND status IN ('pending', 'failed')
      RETURNING *`,
    [id],
  );

  if (!result.rows[0]) {
    console.log(
      JSON.stringify({
        event: "one_time_report_email_claim_skipped",
        jobId: id,
        reason: "job_not_due_or_already_running",
      }),
    );
    return null;
  }

  const jobResult = await q(
    `SELECT j.*, u.email AS owner_email, u.full_name AS owner_name, u.is_disabled AS owner_disabled
       FROM public.one_time_report_email_jobs j
       JOIN public.users u ON u.id = j.owner_user_id
      WHERE j.id = $1`,
    [id],
  );

  const job = jobResult.rows[0];
  if (!job) {
    throw new Error(`Claimed one-time report email job ${id} could not be reloaded.`);
  }
  if (job.owner_disabled) {
    await q(
      `UPDATE public.one_time_report_email_jobs
          SET status = 'pending',
              updated_at = now()
        WHERE id = $1`,
      [id],
    );
    console.log(
      JSON.stringify({
        event: "one_time_report_email_skipped_disabled_user",
        jobId: id,
        ownerUserId: job.owner_user_id,
      }),
    );
    return null;
  }

  console.log(
    JSON.stringify({
      event: "one_time_report_email_job_claimed",
      jobId: id,
      ownerUserId: job.owner_user_id,
      scheduledFor: job.scheduled_for,
    }),
  );

  return job;
}

async function updateExecutionHistory(jobName, scheduledKey, values) {
  try {
    await q(
      `INSERT INTO public.scheduler_job_runs
        (job_name, scheduled_key, status, started_at, completed_at, duration_ms, error_message)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (job_name, scheduled_key) DO UPDATE
         SET status = EXCLUDED.status,
             started_at = EXCLUDED.started_at,
             completed_at = EXCLUDED.completed_at,
             duration_ms = EXCLUDED.duration_ms,
             error_message = EXCLUDED.error_message`,
      [
        jobName,
        scheduledKey,
        values.status,
        values.startedAt || null,
        values.completedAt || null,
        values.durationMs ?? null,
        values.errorMessage || null,
      ],
    );
  } catch (historyError) {
    console.error("One-time report email execution history update failed", {
      jobName,
      scheduledKey,
      requestedStatus: values.status,
      error: historyError?.message || String(historyError),
      stack: historyError?.stack,
    });
    throw historyError;
  }
}

async function executeOneTimeReportEmailJob(id) {
  let job = null;
  let executionJobName = null;
  let scheduledKey = null;
  const startedAt = Date.now();

  try {
    job = await claimJob(id);
    if (!job) return false;

    executionJobName = `one-time-report:${id}:user:${job.owner_user_id}`;
    scheduledKey = String(job.scheduled_for);

    await updateExecutionHistory(executionJobName, scheduledKey, {
      status: "running",
      startedAt: new Date().toISOString(),
      completedAt: null,
      durationMs: null,
      errorMessage: null,
    });

    const report = await buildReportPdfData(job.config || {});

    if (!report.rows?.length && !report.rawRows?.length) {
      throw error("No report data to email.");
    }

    const html = buildExpenseReportHtml(report, job.config || {});

    await sendReportEmail(job.owner_email, html, {
      subject: `Scheduled Expense Report (Interactive HTML) — ${job.name}`,
      htmlBody: `<p>Your self-contained interactive HTML expense report <strong>${job.name}</strong> is attached.</p>`,
    });

    const durationMs = Date.now() - startedAt;
    await updateExecutionHistory(executionJobName, scheduledKey, {
      status: "completed",
      startedAt: new Date(startedAt).toISOString(),
      completedAt: new Date().toISOString(),
      durationMs,
      errorMessage: "Recipients: 1",
    });

    await q(`DELETE FROM public.one_time_report_email_jobs WHERE id = $1`, [id]);

    console.log(
      JSON.stringify({
        event: "one_time_report_email_completed",
        jobId: id,
        ownerUserId: job.owner_user_id,
        executionJobName,
        scheduledKey,
      }),
    );
    return true;
  } catch (workerError) {
    const durationMs = Date.now() - startedAt;
    const errorMessage = workerError?.message || String(workerError);

    console.error("One-time report email execution failed", {
      jobId: id,
      executionJobName,
      scheduledKey,
      error: errorMessage,
      stack: workerError?.stack,
    });

    try {
      await q(
        `UPDATE public.one_time_report_email_jobs
            SET status = 'failed',
                last_attempt_at = now(),
                last_error = $2,
                updated_at = now()
          WHERE id = $1`,
        [id, errorMessage],
      );
    } catch (jobUpdateError) {
      console.error("One-time report email failed-job state update failed", {
        jobId: id,
        error: jobUpdateError?.message || String(jobUpdateError),
        stack: jobUpdateError?.stack,
      });
    }

    if (executionJobName && scheduledKey) {
      try {
        await updateExecutionHistory(executionJobName, scheduledKey, {
          status: "failed",
          startedAt: new Date(startedAt).toISOString(),
          completedAt: new Date().toISOString(),
          durationMs,
          errorMessage: `Recipients: 0 — ${errorMessage}`,
        });
      } catch {
        // updateExecutionHistory already logs the detailed persistence error.
      }
    }

    if (job) {
      void notifyAdminFailure({
        category: "custom-scheduler-email",
        schedulerName: job.name || `Scheduled report #${id}`,
        schedulerOwnerName: job.owner_name || null,
        schedulerOwnerEmail: job.owner_email || null,
        schedulerSchedule: `one-time at ${job.scheduled_for || "unknown"}`,
        failureTime: new Date().toISOString(),
        failureMessage: errorMessage,
        stack: workerError?.stack,
      }).catch(() => {});
    }
    return false;
  }
}
