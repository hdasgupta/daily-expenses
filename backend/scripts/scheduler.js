/**
 * @file backend/scripts/scheduler.js
 * @description Email scheduler entrypoint: missed-report catch-up and cron registration.
 * @exports normalizeCronExpression, reconcileStaleEmailExecutions, catchUpMissedEmailReports, startEmailSchedulers
 */

import cron from "node-cron";
import { env } from "../src/config/env.js";
import { isSchedulerActive, isJobActive } from "../src/services/schedulerControlService.js";
import { nextDayIST } from "../src/controllers/marketingController.js";
import {
  getLocalDateParts,
  isSystemJobDueOrRetryable,
  lastPastSaturdayDateKey,
  localDateKey,
  logSchedulerEvent,
  normalizeCronExpression,
  previousMonthKeyFromLocal,
  previousYearKeyFromLocal,
  reconcileStaleEmailExecutions,
  timezoneForJob,
  yesterdayDateKeyFromLocal,
} from "./scheduler/schedulerHelpers.js";
import {
  retryRecentFailedSystemJobs,
  runDailyEmailReport,
  runDailyPlannedRecipeEmail,
  runMarketingListEmail,
  runMonthlyEmailReport,
  runWeeklyEmailReport,
  runYearlyEmailReport,
} from "./scheduler/schedulerRunners.js";

export { normalizeCronExpression, reconcileStaleEmailExecutions };

let started = false;
let activeCatchUpPromise = null;

export async function catchUpMissedEmailReports({
  maxJobs = Infinity,
  deadlineMs = Infinity,
} = {}) {
  if (activeCatchUpPromise) {
    return activeCatchUpPromise;
  }

  activeCatchUpPromise = (async () => {
    let executedCount = 0;
    let hasMoreDue = false;

    try {
      await reconcileStaleEmailExecutions();
      const retryOutcome = await retryRecentFailedSystemJobs({ maxJobs, deadlineMs });
      executedCount += retryOutcome.executedCount;
      if (retryOutcome.hasMoreDue) {
        hasMoreDue = true;
        return { executedCount, hasMoreDue };
      }

      // 1. Daily planned recipe email (due at 06:00 AM IST today)
      const recipeLocal = getLocalDateParts(env.dailyPlannedRecipeTimezone);
      const recipeHour = Number(recipeLocal.hour === "24" ? 0 : recipeLocal.hour);
      const recipeTodayKey = `${recipeLocal.year}-${recipeLocal.month}-${recipeLocal.day}`;
      if (
        recipeHour >= 6 &&
        (await isSystemJobDueOrRetryable("daily-planned-recipe-email", recipeTodayKey))
      ) {
        if (executedCount >= maxJobs || Date.now() >= deadlineMs) {
          hasMoreDue = true;
          return { executedCount, hasMoreDue };
        }
        try {
          const ran = await runDailyPlannedRecipeEmail(recipeTodayKey);
          if (ran) executedCount += 1;
        } catch (error) {
          console.error("Missed daily planned recipe email catch-up failed", error);
        }
      }

      // 2. Daily 7-day email report & Marketing List email
      //    - If it is currently 23:59, run for todayKey (and tomorrow's marketing list).
      //    - Otherwise, ensure yesterday's 23:59 run (yesterdayKey, and today's marketing list)
      //      was not missed when the serverless function was idle at 23:59.
      const dailyLocal = getLocalDateParts(env.dailyEmailReportTimezone);
      const dailyHour = Number(dailyLocal.hour === "24" ? 0 : dailyLocal.hour);
      const dailyMinute = Number(dailyLocal.minute);
      const dailyTodayKey = `${dailyLocal.year}-${dailyLocal.month}-${dailyLocal.day}`;
      const dailyYesterdayKey = yesterdayDateKeyFromLocal(dailyLocal);

      const dueDailyKey = dailyHour === 23 && dailyMinute >= 59 ? dailyTodayKey : dailyYesterdayKey;

      if (await isSystemJobDueOrRetryable("daily-email-report", dueDailyKey)) {
        if (executedCount >= maxJobs || Date.now() >= deadlineMs) {
          hasMoreDue = true;
          return { executedCount, hasMoreDue };
        }
        try {
          const ran = await runDailyEmailReport(dueDailyKey);
          if (ran) executedCount += 1;
        } catch (error) {
          console.error("Missed 7-day email report catch-up failed", error);
        }
      }

      const dueMarketingPurchaseDate =
        dailyHour === 23 && dailyMinute >= 59 ? nextDayIST() : dailyTodayKey;
      const dueMarketingKey = `marketing-list-email:${dueMarketingPurchaseDate}`;
      if (await isSystemJobDueOrRetryable("marketing-list-email", dueMarketingKey)) {
        if (executedCount >= maxJobs || Date.now() >= deadlineMs) {
          hasMoreDue = true;
          return { executedCount, hasMoreDue };
        }
        try {
          const ran = await runMarketingListEmail(dueMarketingPurchaseDate);
          if (ran) executedCount += 1;
        } catch (error) {
          console.error("Missed marketing list email catch-up failed", error);
        }
      }

      // 3. Weekly 4-week email report (due Saturday 23:59 IST; catch up most recent Saturday if missed)
      const weeklyLocal = getLocalDateParts(env.weeklyEmailReportTimezone);
      const weeklyHour = Number(weeklyLocal.hour === "24" ? 0 : weeklyLocal.hour);
      const weeklyMinute = Number(weeklyLocal.minute);
      const weeklyTodayKey = `${weeklyLocal.year}-${weeklyLocal.month}-${weeklyLocal.day}`;
      const dueWeeklyKey =
        weeklyLocal.weekday === "Saturday" && weeklyHour === 23 && weeklyMinute >= 59
          ? weeklyTodayKey
          : lastPastSaturdayDateKey(weeklyLocal);

      if (await isSystemJobDueOrRetryable("weekly-email-report", dueWeeklyKey)) {
        if (executedCount >= maxJobs || Date.now() >= deadlineMs) {
          hasMoreDue = true;
          return { executedCount, hasMoreDue };
        }
        try {
          const ran = await runWeeklyEmailReport(dueWeeklyKey);
          if (ran) executedCount += 1;
        } catch (error) {
          console.error("Missed 4-week email report catch-up failed", error);
        }
      }

      // 4. Monthly 3-month email report (due last day of month at 23:59 IST; catch up previous month if missed)
      const monthlyLocal = getLocalDateParts(env.monthlyEmailReportTimezone);
      const monthlyHour = Number(monthlyLocal.hour === "24" ? 0 : monthlyLocal.hour);
      const monthlyMinute = Number(monthlyLocal.minute);
      const dueMonthlyKey =
        isLastDayOfMonth(monthlyLocal) && monthlyHour === 23 && monthlyMinute >= 59
          ? `${monthlyLocal.year}-${monthlyLocal.month}`
          : previousMonthKeyFromLocal(monthlyLocal);

      if (await isSystemJobDueOrRetryable("monthly-email-report", dueMonthlyKey)) {
        if (executedCount >= maxJobs || Date.now() >= deadlineMs) {
          hasMoreDue = true;
          return { executedCount, hasMoreDue };
        }
        try {
          const ran = await runMonthlyEmailReport(dueMonthlyKey);
          if (ran) executedCount += 1;
        } catch (error) {
          console.error("Missed 3-month email report catch-up failed", error);
        }
      }

      // 5. Yearly 2-year email report (due Dec 31 at 23:59 IST; catch up previous year if missed)
      const yearlyLocal = getLocalDateParts(env.yearlyEmailReportTimezone);
      const yearlyHour = Number(yearlyLocal.hour === "24" ? 0 : yearlyLocal.hour);
      const yearlyMinute = Number(yearlyLocal.minute);
      const dueYearlyKey =
        yearlyLocal.month === "12" &&
        yearlyLocal.day === "31" &&
        yearlyHour === 23 &&
        yearlyMinute >= 59
          ? `${yearlyLocal.year}`
          : previousYearKeyFromLocal(yearlyLocal);

      if (await isSystemJobDueOrRetryable("yearly-email-report", dueYearlyKey)) {
        if (executedCount >= maxJobs || Date.now() >= deadlineMs) {
          hasMoreDue = true;
          return { executedCount, hasMoreDue };
        }
        try {
          const ran = await runYearlyEmailReport(dueYearlyKey);
          if (ran) executedCount += 1;
        } catch (error) {
          console.error("Missed 2-year email report catch-up failed", error);
        }
      }
    } finally {
      activeCatchUpPromise = null;
    }

    return { executedCount, hasMoreDue };
  })();

  return activeCatchUpPromise;
}

export function startEmailSchedulers() {
  if (started) return;
  started = true;

  logSchedulerEvent("scheduler_starting", {
    serverTime: new Date().toISOString(),
    dailyEmailReportCron: env.dailyEmailReportCron,
    dailyPlannedRecipeCron: env.dailyPlannedRecipeCron,
    dailyPlannedRecipeTimezone: env.dailyPlannedRecipeTimezone,
    dailyEmailReportTimezone: env.dailyEmailReportTimezone,
    monthlyEmailReportCron: env.monthlyEmailReportCron,
    monthlyEmailReportTimezone: env.monthlyEmailReportTimezone,
    weeklyEmailReportCron: env.weeklyEmailReportCron,
    weeklyEmailReportTimezone: env.weeklyEmailReportTimezone,
    yearlyEmailReportCron: env.yearlyEmailReportCron,
    yearlyEmailReportTimezone: env.yearlyEmailReportTimezone,
    marketingListEmailCron: env.marketingListEmailCron,
    marketingListEmailTimezone: env.marketingListEmailTimezone,
  });

  const dailyCron = normalizeCronExpression(env.dailyEmailReportCron);
  if (!cron.validate(dailyCron)) {
    console.error(`Invalid DAILY_EMAIL_REPORT_CRON: ${env.dailyEmailReportCron}`);
  } else {
    cron.schedule(
      dailyCron,
      async () => {
        logSchedulerEvent("daily_email_report_triggered", {
          cron: env.dailyEmailReportCron,
          timezone: env.dailyEmailReportTimezone,
          localTime: getLocalDateParts(env.dailyEmailReportTimezone),
        });
        try {
          await runDailyEmailReport();
        } catch (error) {
          console.error("7-day email report job failed", error);
        }
      },
      { timezone: env.dailyEmailReportTimezone },
    );
    console.log(
      `7-day email report scheduler enabled: ${env.dailyEmailReportCron} (${env.dailyEmailReportTimezone})`,
    );
  }

  const recipeCron = normalizeCronExpression(env.dailyPlannedRecipeCron);
  if (!cron.validate(recipeCron)) {
    console.error(`Invalid DAILY_PLANNED_RECIPE_CRON: ${env.dailyPlannedRecipeCron}`);
  } else {
    cron.schedule(
      recipeCron,
      async () => {
        logSchedulerEvent("daily_planned_recipe_email_triggered", {
          cron: env.dailyPlannedRecipeCron,
          timezone: env.dailyPlannedRecipeTimezone,
          localTime: getLocalDateParts(env.dailyPlannedRecipeTimezone),
        });
        try {
          const result = await runDailyPlannedRecipeEmail();
          if (result && !result.skipped) {
            console.log(`Daily planned recipe email sent to ${result.recipients} admin(s)`);
          }
        } catch (error) {
          console.error("Daily planned recipe email job failed", error);
        }
      },
      { timezone: env.dailyPlannedRecipeTimezone },
    );
    console.log(
      `Daily planned recipe email scheduler enabled: ${env.dailyPlannedRecipeCron} (${env.dailyPlannedRecipeTimezone})`,
    );
  }

  const weeklyCron = normalizeCronExpression(env.weeklyEmailReportCron);
  if (!cron.validate(weeklyCron)) {
    console.error(`Invalid WEEKLY_EMAIL_REPORT_CRON: ${env.weeklyEmailReportCron}`);
  } else {
    cron.schedule(
      weeklyCron,
      async () => {
        logSchedulerEvent("weekly_email_report_triggered", {
          cron: env.weeklyEmailReportCron,
          timezone: env.weeklyEmailReportTimezone,
          localTime: getLocalDateParts(env.weeklyEmailReportTimezone),
        });
        try {
          await runWeeklyEmailReport();
        } catch (error) {
          console.error("4-week email report job failed", error);
        }
      },
      { timezone: env.weeklyEmailReportTimezone },
    );
    console.log(
      `4-week email report scheduler enabled: ${env.weeklyEmailReportCron} (${env.weeklyEmailReportTimezone})`,
    );
  }

  const monthlyCron = normalizeCronExpression(env.monthlyEmailReportCron);
  if (!cron.validate(monthlyCron)) {
    console.error(`Invalid MONTHLY_EMAIL_REPORT_CRON: ${env.monthlyEmailReportCron}`);
  } else {
    cron.schedule(
      monthlyCron,
      async () => {
        logSchedulerEvent("monthly_email_report_triggered", {
          cron: env.monthlyEmailReportCron,
          timezone: env.monthlyEmailReportTimezone,
          localTime: getLocalDateParts(env.monthlyEmailReportTimezone),
        });
        try {
          await runMonthlyEmailReport();
        } catch (error) {
          console.error("3-month email report job failed", error);
        }
      },
      { timezone: env.monthlyEmailReportTimezone },
    );
    console.log(
      `3-month email report scheduler enabled: ${env.monthlyEmailReportCron} (${env.monthlyEmailReportTimezone})`,
    );
  }

  const yearlyCron = normalizeCronExpression(env.yearlyEmailReportCron);
  if (!cron.validate(yearlyCron)) {
    console.error(`Invalid YEARLY_EMAIL_REPORT_CRON: ${env.yearlyEmailReportCron}`);
  } else {
    cron.schedule(
      yearlyCron,
      async () => {
        logSchedulerEvent("yearly_email_report_triggered", {
          cron: env.yearlyEmailReportCron,
          timezone: env.yearlyEmailReportTimezone,
          localTime: getLocalDateParts(env.yearlyEmailReportTimezone),
        });
        try {
          await runYearlyEmailReport();
        } catch (error) {
          console.error("2-year email report job failed", error);
        }
      },
      { timezone: env.yearlyEmailReportTimezone },
    );
    console.log(
      `2-year email report scheduler enabled: ${env.yearlyEmailReportCron} (${env.yearlyEmailReportTimezone})`,
    );
  }

  const marketingCron = normalizeCronExpression(env.marketingListEmailCron);
  if (!cron.validate(marketingCron)) {
    console.error(`Invalid MARKETING_LIST_EMAIL_CRON: ${env.marketingListEmailCron}`);
  } else {
    cron.schedule(
      marketingCron,
      async () => {
        logSchedulerEvent("marketing_list_email_triggered", {
          cron: env.marketingListEmailCron,
          timezone: env.marketingListEmailTimezone,
          localTime: getLocalDateParts(env.marketingListEmailTimezone),
        });
        try {
          await runMarketingListEmail();
        } catch (error) {
          console.error("Marketing list email job failed", error);
        }
      },
      { timezone: env.marketingListEmailTimezone },
    );
    console.log(
      `Marketing list email scheduler enabled: ${env.marketingListEmailCron} (${env.marketingListEmailTimezone})`,
    );
  }

  cron.schedule(
    "*/5 * * * *",
    async () => {
      try {
        await catchUpMissedEmailReports();
      } catch (error) {
        console.error("Periodic email scheduler recovery check failed", error);
      }
    },
    { timezone: "Asia/Kolkata" },
  );

  void catchUpMissedEmailReports();
}
