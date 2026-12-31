/**
 * @file backend/src/controllers/marketing/marketingEmailsAndAlerts.js
 * @description Scheduled marketing list emails and weekly alert acceptance handlers.
 */

import crypto from "node:crypto";
import { q } from "../../db/index.js";
import { env } from "../../config/env.js";
import { sendMarketingListEmail } from "../../services/mailService.js";
import { ensureMarketingItemCostSchema, itemSelect, nextDayIST } from "./marketingHelpers.js";

export async function sendMarketingListForDate(purchaseDate = nextDayIST()) {
  await ensureMarketingItemCostSchema();
  const items = (
    await q(
      `${itemSelect} WHERE m.status='pending' AND m.purchase_date=$1::date ORDER BY c.name,m.item_name`,
      [purchaseDate],
    )
  ).rows;

  if (!items.length) {
    return {
      skipped: true,
      reason: "No items scheduled for this date",
      date: purchaseDate,
      rows: 0,
      recipients: 0,
    };
  }

  const recipients = (
    await q(
      `SELECT u.email, u.is_disabled
         FROM public.users u
         JOIN public.roles r ON r.id=u.role_id
        WHERE lower(r.name) IN ('manager','admin')
          AND COALESCE(u.is_disabled, false) = false
          AND NULLIF(TRIM(u.email), '') IS NOT NULL
        ORDER BY CASE WHEN lower(r.name)='manager' THEN 1 ELSE 2 END, u.email`,
    )
  ).rows.filter((recipient) => recipient.email && !recipient.is_disabled);

  if (!recipients.length) {
    return {
      skipped: true,
      reason: "No active (non-disabled) manager or admin recipients found",
      date: purchaseDate,
      rows: items.length,
      recipients: 0,
    };
  }

  for (const recipient of recipients) {
    if (!recipient.email || recipient.is_disabled) continue;
    await sendMarketingListEmail(recipient.email, purchaseDate, items);
  }

  return {
    skipped: false,
    reason: `recipients=${recipients.length}; items=${items.length}; date=${purchaseDate}`,
    date: purchaseDate,
    rows: items.length,
    recipients: recipients.length,
  };
}

export async function sendScheduledEmail(req, res) {
  const expected = String(env.marketingListCronSecret || "");
  const supplied = String(req.headers["x-marketing-cron-secret"] || "");
  if (
    !expected ||
    !supplied ||
    expected.length !== supplied.length ||
    !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(supplied))
  ) {
    return res.status(401).json({ error: "Invalid cron secret" });
  }

  const purchaseDate = String(req.body?.date || nextDayIST());
  const key = `marketing-list-email:${purchaseDate}`;
  const started = Date.now();

  const claim = await q(
    `INSERT INTO public.scheduler_job_executions(job_name,scheduled_key,status,started_at)
     VALUES('marketing-list-email',$1,'running',now())
     ON CONFLICT (job_name,scheduled_key) WHERE scheduled_key IS NOT NULL
     DO UPDATE SET status='running',started_at=now(),completed_at=NULL,duration_ms=NULL,error_message=NULL
     WHERE public.scheduler_job_executions.status='failed'
        OR (public.scheduler_job_executions.status='running' AND public.scheduler_job_executions.started_at < now() - INTERVAL '5 minutes')
     RETURNING id`,
    [key],
  );

  if (!claim.rowCount) return res.json({ ok: true, duplicate: true, date: purchaseDate });

  try {
    const result = await sendMarketingListForDate(purchaseDate);
    if (result.skipped) {
      await q(
        "UPDATE public.scheduler_job_executions SET status='skipped',completed_at=now(),duration_ms=$2,error_message=$3 WHERE id=$1",
        [claim.rows[0].id, Date.now() - started, `Recipients: 0 — ${result.reason}`],
      );
      return res.json({
        ok: true,
        status: "skipped",
        reason: "no-items",
        date: purchaseDate,
        itemCount: 0,
        recipientCount: 0,
      });
    }

    await q(
      "UPDATE public.scheduler_job_executions SET status='completed',completed_at=now(),duration_ms=$2,error_message=$3 WHERE id=$1",
      [claim.rows[0].id, Date.now() - started, `Recipients: ${Number(result.recipients || 0)}`],
    );
    res.json({
      ok: true,
      status: "completed",
      date: purchaseDate,
      itemCount: result.rows,
      recipientCount: result.recipients,
    });
  } catch (error) {
    await q(
      "UPDATE public.scheduler_job_executions SET status='failed',completed_at=now(),duration_ms=$2,error_message=$3 WHERE id=$1",
      [
        claim.rows[0].id,
        Date.now() - started,
        `Recipients: 0 — ${String(error?.message || error).slice(0, 1980)}`,
      ],
    );
    throw error;
  }
}

let weeklyAcceptancesTableReadyPromise = null;

async function ensureWeeklyAcceptancesTable() {
  if (!weeklyAcceptancesTableReadyPromise) {
    weeklyAcceptancesTableReadyPromise = q(
      `CREATE TABLE IF NOT EXISTS public.marketing_weekly_alert_acceptances (
        user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
        week_start DATE NOT NULL,
        location_key VARCHAR(50) NOT NULL DEFAULT '',
        item_key VARCHAR(250) NOT NULL,
        accepted_qty NUMERIC(14,4) NOT NULL DEFAULT 0,
        accepted_count INTEGER NOT NULL DEFAULT 0,
        accepted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (user_id, week_start, location_key, item_key)
      );
      ALTER TABLE public.marketing_weekly_alert_acceptances ADD COLUMN IF NOT EXISTS accepted_qty NUMERIC(14,4) NOT NULL DEFAULT 0;
      ALTER TABLE public.marketing_weekly_alert_acceptances ADD COLUMN IF NOT EXISTS accepted_count INTEGER NOT NULL DEFAULT 0;`,
    ).catch((err) => {
      weeklyAcceptancesTableReadyPromise = null;
      console.error("Failed to ensure marketing_weekly_alert_acceptances", err);
    });
  }
  await weeklyAcceptancesTableReadyPromise;
}

export async function listWeeklyAlertAcceptances(req, res) {
  await ensureWeeklyAcceptancesTable();
  const weekStart = String(req.query.weekStart || "").slice(0, 10);
  const locationKey = /^\d+$/.test(String(req.query.locationId || "").trim())
    ? String(req.query.locationId).trim()
    : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStart)) {
    return res.json({ acceptedKeys: [], acceptances: {} });
  }
  const result = await q(
    `SELECT item_key, accepted_qty, accepted_count
       FROM public.marketing_weekly_alert_acceptances
      WHERE user_id = $1
        AND week_start = $2::date
        AND location_key = $3`,
    [req.user.id, weekStart, locationKey],
  );
  const acceptances = {};
  const acceptedKeys = [];
  for (const row of result.rows || []) {
    const key = String(row.item_key || "");
    if (!key) continue;
    acceptedKeys.push(key);
    acceptances[key] = {
      acceptedQty: Number(row.accepted_qty || 0),
      acceptedCount: Number(row.accepted_count || 0),
    };
  }
  return res.json({ acceptedKeys, acceptances });
}

export async function acceptWeeklyAlert(req, res) {
  await ensureWeeklyAcceptancesTable();
  const weekStart = String(req.body?.weekStart || "").slice(0, 10);
  const locationKey = /^\d+$/.test(String(req.body?.locationId || "").trim())
    ? String(req.body.locationId).trim()
    : "";
  const itemKey = String(req.body?.itemKey || "")
    .trim()
    .slice(0, 250);
  const acceptedQty = Math.max(0, Number(req.body?.acceptedQty || 0));
  const acceptedCount = Math.max(0, Number.parseInt(req.body?.acceptedCount, 10) || 0);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStart) || !itemKey) {
    return res.status(400).json({ error: "weekStart and itemKey are required" });
  }
  await q(
    `INSERT INTO public.marketing_weekly_alert_acceptances (user_id, week_start, location_key, item_key, accepted_qty, accepted_count, accepted_at)
     VALUES ($1, $2::date, $3, $4, $5, $6, now())
     ON CONFLICT (user_id, week_start, location_key, item_key)
     DO UPDATE SET accepted_qty = EXCLUDED.accepted_qty, accepted_count = EXCLUDED.accepted_count, accepted_at = now()`,
    [req.user.id, weekStart, locationKey, itemKey, acceptedQty, acceptedCount],
  );
  return res.json({ ok: true, itemKey, acceptedQty, acceptedCount });
}
