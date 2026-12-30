/**
 * @file backend/scripts/scheduler/schedulerRunners.js
 * @description Individual email report job runners and failed-job retry loop.
 */

import { env } from "../../src/config/env.js";
import { isSchedulerActive, isJobActive } from "../../src/services/schedulerControlService.js";
import { q } from "../../src/db/index.js";
import {
  sendDailyEmailReportToManagers,
  sendMonthlyEmailReportToManagers,
  sendWeeklyEmailReportToManagers,
  sendYearlyEmailReportToManagers,
} from "../../src/services/periodEmailReportService.js";
import { sendDailyPlannedRecipeEmailToAdmins } from "../../src/services/dailyPlannedRecipeEmailService.js";
import { sendMarketingListForDate, nextDayIST } from "../../src/controllers/marketingController.js";
import { notifyAdminFailure } from "../../src/services/adminAlertService.js";
import {
  FAILED_RETRY_COOLDOWN_MINUTES,
  claimJobExecution,
  formatExecutionDetails,
  getLocalDateParts,
  isLastDayOfMonth,
  localDateKey,
  logSchedulerEvent,
  markJobCompleted,
  markJobFailed,
  previousMonthKeyFromLocal,
  previousYearKeyFromLocal,
  timezoneForJob,
  yesterdayDateKeyFromLocal,
} from "./schedulerHelpers.js";

export const activeEmailJobs = new Set();

export async function runEmailJobOnce(jobName, scheduledKey, send) {
  if (!(await isSchedulerActive())) {
    logSchedulerEvent("scheduler_job_skipped_paused", { jobName, scheduledKey });
    return false;
  }
  if (!(await isJobActive(jobName))) {
    logSchedulerEvent("scheduler_job_skipped_inactive", { jobName, scheduledKey });
    return false;
  }
  const lockKey = `${jobName}:${scheduledKey}`;
  if (activeEmailJobs.has(lockKey)) {
    logSchedulerEvent("scheduler_job_skipped_locked", { jobName, scheduledKey });
    return false;
  }

  activeEmailJobs.add(lockKey);
  const timezone = timezoneForJob(jobName);

  logSchedulerEvent("scheduler_job_started", {
    jobName,
    scheduledKey,
    timezone,
    localTime: getLocalDateParts(timezone),
  });

  let executionId = null;
  const startedAt = Date.now();

  try {
    await reconcileStaleEmailExecutions();

    executionId = await claimJobExecution(jobName, scheduledKey);
    if (!executionId) {
      logSchedulerEvent("scheduler_job_skipped_already_completed_or_cooldown", {
        jobName,
        scheduledKey,
      });
      return false;
    }

    logSchedulerEvent("scheduler_execution_started", {
      jobName,
      scheduledKey,
      executionId,
    });

    const result = await send();
    const durationMs = Math.max(0, Date.now() - startedAt);
    const executionStatus = result?.skipped ? "skipped" : "completed";
    await markJobCompleted(
      executionId,
      durationMs,
      executionStatus,
      formatExecutionDetails(result),
    );

    logSchedulerEvent(
      executionStatus === "skipped" ? "scheduler_job_skipped" : "scheduler_job_completed",
      {
        jobName,
        scheduledKey,
        executionId,
        durationMs,
        result,
      },
    );
    return result;
  } catch (error) {
    const durationMs = Math.max(0, Date.now() - startedAt);
    if (executionId) {
      try {
        await markJobFailed(executionId, durationMs, error);
      } catch (markError) {
        console.error("Failed to record email job failure in database", {
          jobName,
          scheduledKey,
          executionId,
          error: markError?.message || String(markError),
        });
      }
    }

    logSchedulerEvent("scheduler_job_failed", {
      jobName,
      scheduledKey,
      executionId,
      durationMs,
      error: error?.message || String(error),
      stack: error?.stack,
    });

    void notifyAdminFailure({
      category: "default-scheduler-email",
      schedulerType: jobName,
      failureTime: new Date().toISOString(),
      failureMessage: error?.message || String(error),
      stack: error?.stack,
    }).catch(() => {});
    throw error;
  } finally {
    activeEmailJobs.delete(lockKey);
  }
}

export async function runDailyEmailReport(customScheduledKey = null) {
  const scheduledKey = customScheduledKey || localDateKey(env.dailyEmailReportTimezone);
  const result = await runEmailJobOnce(
    "daily-email-report",
    scheduledKey,
    sendDailyEmailReportToManagers,
  );
  if (result) {
    console.log(
      `7-day email report sent to ${result.recipients} manager(s), ${result.rows} dump row(s)`,
    );
  }
  return Boolean(result);
}

export async function runDailyPlannedRecipeEmail(customScheduledKey = null) {
  const scheduledKey = customScheduledKey || localDateKey(env.dailyPlannedRecipeTimezone);
  return runEmailJobOnce("daily-planned-recipe-email", scheduledKey, () =>
    sendDailyPlannedRecipeEmailToAdmins(scheduledKey),
  );
}

export async function runMarketingListEmail(customPurchaseDate = null) {
  const purchaseDate = customPurchaseDate || nextDayIST();
  const scheduledKey = `marketing-list-email:${purchaseDate}`;
  return runEmailJobOnce("marketing-list-email", scheduledKey, () =>
    sendMarketingListForDate(purchaseDate),
  );
}

export async function runMonthlyEmailReport(customScheduledKey = null) {
  if (!customScheduledKey) {
    const local = getLocalDateParts(env.monthlyEmailReportTimezone);
    if (!isLastDayOfMonth(local)) {
      logSchedulerEvent("monthly_email_report_skipped_not_last_day", {
        local,
        cron: env.monthlyEmailReportCron,
      });
      return false;
    }
    customScheduledKey = `${local.year}-${local.month}`;
  }
  const result = await runEmailJobOnce(
    "monthly-email-report",
    customScheduledKey,
    sendMonthlyEmailReportToManagers,
  );
  if (result) {
    console.log(
      `3-month email report sent to ${result.recipients} manager(s), ${result.rows} dump row(s)`,
    );
  }
  return Boolean(result);
}

export async function runYearlyEmailReport(customScheduledKey = null) {
  if (!customScheduledKey) {
    const local = getLocalDateParts(env.yearlyEmailReportTimezone);
    if (local.month !== "12" || local.day !== "31") {
      logSchedulerEvent("yearly_email_report_skipped_not_december_31", { local });
      return false;
    }
    customScheduledKey = `${local.year}`;
  }
  const result = await runEmailJobOnce(
    "yearly-email-report",
    customScheduledKey,
    sendYearlyEmailReportToManagers,
  );
  if (result) {
    console.log(
      `2-year email report sent to ${result.recipients} manager(s), ${result.rows} dump row(s)`,
    );
  }
  return Boolean(result);
}

export async function runWeeklyEmailReport(customScheduledKey = null) {
  if (!customScheduledKey) {
    const local = getLocalDateParts(env.weeklyEmailReportTimezone);
    if (local.weekday !== undefined && local.weekday !== "Saturday") {
      logSchedulerEvent("weekly_email_report_skipped_not_saturday", { local });
      return false;
    }
    customScheduledKey = localDateKey(env.weeklyEmailReportTimezone);
  }
  const result = await runEmailJobOnce(
    "weekly-email-report",
    customScheduledKey,
    sendWeeklyEmailReportToManagers,
  );
  if (result) {
    console.log(
      `4-week email report sent to ${result.recipients} manager(s), ${result.rows} dump row(s)`,
    );
  }
  return Boolean(result);
}

export async function retryRecentFailedSystemJobs({ maxJobs = Infinity, deadlineMs = Infinity } = {}) {
  let executedCount = 0;
  let hasMoreDue = false;

  const failed = await q(
    `SELECT job_name, scheduled_key
       FROM public.scheduler_job_executions
      WHERE status = 'failed'
        AND scheduled_key IS NOT NULL
        AND (
          started_at >= now() - INTERVAL '7 days'
          OR error_message ILIKE '%fetch failed%'
        )
        AND (
          error_message = 'Execution interrupted or timed out before completion'
          OR error_message ILIKE '%fetch failed%'
          OR COALESCE(completed_at, started_at) <= now() - ($1::int * INTERVAL '1 minute')
        )
      ORDER BY started_at DESC`,
    [FAILED_RETRY_COOLDOWN_MINUTES],
  );

  for (const row of failed.rows) {
    if (executedCount >= maxJobs || Date.now() >= deadlineMs) {
      hasMoreDue = true;
      break;
    }

    try {
      let ran = false;
      if (row.job_name === "daily-email-report") {
        ran = Boolean(await runDailyEmailReport(row.scheduled_key));
      } else if (row.job_name === "daily-planned-recipe-email") {
        ran = Boolean(await runDailyPlannedRecipeEmail(row.scheduled_key));
      } else if (row.job_name === "weekly-email-report") {
        ran = Boolean(await runWeeklyEmailReport(row.scheduled_key));
      } else if (row.job_name === "monthly-email-report") {
        ran = Boolean(await runMonthlyEmailReport(row.scheduled_key));
      } else if (row.job_name === "yearly-email-report") {
        ran = Boolean(await runYearlyEmailReport(row.scheduled_key));
      } else if (row.job_name === "marketing-list-email") {
        const purchaseDate = String(row.scheduled_key).replace(/^marketing-list-email:/, "");
        ran = Boolean(await runMarketingListEmail(purchaseDate));
      }
      if (ran) executedCount += 1;
    } catch (error) {
      console.error(`Failed retry for system job ${row.job_name} (${row.scheduled_key})`, error);
    }
  }

  return { executedCount, hasMoreDue };
}

