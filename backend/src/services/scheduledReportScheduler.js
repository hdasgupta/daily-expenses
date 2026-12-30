/**
 * @file backend/src/services/scheduledReportScheduler.js
 * @description Scheduled report cron runner and due-job processor.
 */

import cron from "node-cron";
import { q } from "../db/index.js";
import {
  getScheduledReportForExecution,
  sendScheduledReportJob,
} from "./scheduledReportService.js";
import { notifyAdminFailure } from "./adminAlertService.js";
import {
  FAILED_RETRY_COOLDOWN_MINUTES,
  claimExecution,
  dueFor,
  executionJobName,
  finishExecution,
  isAlreadyCompletedOrCoolingDown,
  localParts,
  reconcileStaleScheduledReportRuns,
  runOneTimeV4ResetIfNeeded,
  scheduledKey,
} from "./scheduledReport/schedulerDbHelpers.js";

export { reconcileStaleScheduledReportRuns };

let started = false;
let activePollPromise = null;
const activeJobLocks = new Set();

async function runJob(jobId, key) {
  let execution = null;
  let startedAt = Date.now();
  let job = null;

  try {
    job = await getScheduledReportForExecution(jobId);

    if (!job) return false;

    const claim = await claimExecution(job, key);

    if (!claim.acquired) return false;

    execution = claim;
    startedAt = Date.now();

    console.log(
      JSON.stringify({
        event: "scheduled_report_started",
        jobId,
        scheduledKey: key,
        reportKey: job.report_key,
      }),
    );

    const result = await sendScheduledReportJob(job);
    const recipientCount = Number(result?.recipients ?? 0);
    const executionStatus = result?.skipped ? "skipped" : "completed";

    await finishExecution(execution, executionStatus, startedAt, `Recipients: ${recipientCount}`);

    console.log(
      JSON.stringify({
        event: "scheduled_report_completed",
        jobId,
        scheduledKey: key,
        result,
      }),
    );
    return true;
  } catch (error) {
    const errorMessage = error?.message || String(error);

    console.error("Scheduled report failed", {
      jobId,
      scheduledKey: key,
      error: errorMessage,
      stack: error?.stack,
    });

    if (execution) {
      try {
        await finishExecution(execution, "failed", startedAt, `Recipients: 0 — ${errorMessage}`);
      } catch (finishError) {
        console.error("Failed to record scheduled report failure", {
          jobId,
          scheduledKey: key,
          error: finishError?.message || String(finishError),
          stack: finishError?.stack,
        });
      }
    }

    const failedJob = typeof job === "object" && job ? job : null;
    void notifyAdminFailure({
      category: "custom-scheduler-email",
      schedulerName: failedJob?.name || `Scheduled report #${jobId}`,
      schedulerOwnerName: failedJob?.owner_name || null,
      schedulerOwnerEmail: failedJob?.owner_email || null,
      schedulerSchedule: failedJob
        ? `${failedJob.frequency || "unknown"} at ${String(failedJob.time_of_day || "").slice(0, 5) || "unknown"}`
        : `Scheduled report #${jobId}`,
      failureTime: new Date().toISOString(),
      failureMessage: errorMessage,
      stack: error?.stack,
    }).catch((alertError) => {
      console.error("Failed to send scheduled report admin alert", {
        jobId,
        error: alertError?.message || String(alertError),
      });
    });
    return false;
  } finally {
    if (execution?.lockKey) {
      activeJobLocks.delete(execution.lockKey);
    }
  }
}

async function resolveDueKeyForJob(job, local) {
  const todayKey = `${local.year}-${local.month}-${local.day}`;

  if (dueFor(job, local)) {
    const key = scheduledKey(job, local);
    if (!(await isAlreadyCompletedOrCoolingDown(job, key))) {
      return key;
    }
  }

  // If a daily job's time for today has not yet arrived, check whether yesterday's
  // scheduled run was missed (for jobs created before today).
  if (job.frequency === "daily") {
    const createdDateKey = job.created_at
      ? (() => {
          const p = localParts(new Date(job.created_at));
          return `${p.year}-${p.month}-${p.day}`;
        })()
      : null;

    if (!createdDateKey || createdDateKey < todayKey) {
      const yKey = yesterdayDateKey(local);
      const existingYesterday = await q(
        `SELECT status
           FROM public.scheduler_job_runs
          WHERE job_name = $1
            AND scheduled_key = $2`,
        [executionJobName(job.id), yKey],
      );
      if (
        !existingYesterday.rows[0] ||
        (existingYesterday.rows[0].status === "failed" &&
          !(await isAlreadyCompletedOrCoolingDown(job, yKey)))
      ) {
        return yKey;
      }
    }
  }

  // Retry any recent failed run for this job from the last 7 days
  const failedRun = await q(
    `SELECT scheduled_key
       FROM public.scheduler_job_runs
      WHERE job_name = $1
        AND status = 'failed'
        AND started_at >= now() - INTERVAL '7 days'
      ORDER BY started_at DESC
      LIMIT 1`,
    [executionJobName(job.id)],
  );

  if (failedRun.rows[0]?.scheduled_key) {
    const fKey = failedRun.rows[0].scheduled_key;
    if (!(await isAlreadyCompletedOrCoolingDown(job, fKey))) {
      return fKey;
    }
  }

  return null;
}

export async function processDueScheduledReportJobs({
  maxJobs = Infinity,
  deadlineMs = Infinity,
} = {}) {
  if (activePollPromise) {
    return activePollPromise;
  }

  activePollPromise = (async () => {
    let executedCount = 0;
    let hasMoreDue = false;

    try {
      await reconcileStaleScheduledReportRuns();

      const local = localParts();

      const result = await q(
        `SELECT j.*
           FROM public.scheduled_report_jobs j
           JOIN public.users u ON u.id = j.owner_user_id
          WHERE j.active = TRUE
            AND u.is_disabled = FALSE
          ORDER BY j.id`,
      );

      for (const job of result.rows) {
        const key = await resolveDueKeyForJob(job, local);
        if (!key) continue;

        if (executedCount >= maxJobs || Date.now() >= deadlineMs) {
          hasMoreDue = true;
          break;
        }

        try {
          const ran = await runJob(job.id, key);
          if (ran) executedCount += 1;
        } catch (error) {
          console.error("Scheduled report worker failed unexpectedly", {
            jobId: job.id,
            error: error?.message || String(error),
            stack: error?.stack,
          });
        }
      }
    } finally {
      activePollPromise = null;
    }

    return { executedCount, hasMoreDue };
  })();

  return activePollPromise;
}

export function startScheduledReportScheduler() {
  if (started) return;

  started = true;

  console.log("User scheduled-report scheduler enabled (Asia/Kolkata, minute polling)");

  if (!cron.validate("* * * * *")) {
    console.error("Internal scheduled-report scheduler expression is invalid");
    return;
  }

  cron.schedule(
    "* * * * *",
    async () => {
      try {
        await processDueScheduledReportJobs();
      } catch (error) {
        console.error("Scheduled-report scheduler poll failed", error);
      }
    },
    { timezone: "Asia/Kolkata" },
  );

  void processDueScheduledReportJobs().catch((error) => {
    console.error("Initial scheduled-report scheduler poll failed", error);
  });
}
