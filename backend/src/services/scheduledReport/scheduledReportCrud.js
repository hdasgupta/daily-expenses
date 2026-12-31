/**
 * @file backend/src/services/scheduledReport/scheduledReportCrud.js
 * @description CRUD operations for scheduled report jobs and recipient listing.
 */

import { q } from "../../db/index.js";
import {
  decorateJob,
  ensureScheduledReportSchema,
  error,
  normalizePayload,
  resolveScheduledReportFilters,
} from "./scheduledReportHelpers.js";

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
    const mod = await import("../scheduledReportScheduler.js");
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

