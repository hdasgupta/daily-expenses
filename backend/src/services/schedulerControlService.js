/**
 * @file backend/src/services/schedulerControlService.js
 * @description Backend business-logic service for Scheduler Control Service.
 * @exports isSchedulerActive, setSchedulerActive, getJobActiveStates, isJobActive, setJobActive
 */

import { q } from "../db/index.js";

const SETTING_KEY = "scheduler_active";
const CACHE_TTL_MS = 3000;

let schemaReady = false;
let cachedActive = null;
let cacheExpiresAt = 0;

async function ensureAppSettingsSchema() {
  if (schemaReady) return;
  await q(`
    CREATE TABLE IF NOT EXISTS public.app_settings (
      setting_key TEXT PRIMARY KEY,
      setting_value TEXT NOT NULL,
      updated_by BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
  schemaReady = true;
}

export async function isSchedulerActive() {
  const now = Date.now();
  if (cachedActive !== null && now < cacheExpiresAt) {
    return cachedActive;
  }
  try {
    await ensureAppSettingsSchema();
    const res = await q(
      `SELECT setting_value FROM public.app_settings WHERE setting_key = $1 LIMIT 1`,
      [SETTING_KEY],
    );
    const val = res.rows[0]?.setting_value;
    const active = val === undefined || val === null ? true : String(val).toLowerCase() !== "false";
    cachedActive = active;
    cacheExpiresAt = now + CACHE_TTL_MS;
    return active;
  } catch (err) {
    console.error("Failed to read scheduler_active setting; defaulting to active", err);
    return cachedActive !== null ? cachedActive : true;
  }
}

export async function setSchedulerActive(active, updatedBy = null) {
  await ensureAppSettingsSchema();
  const nextActive = Boolean(active);
  const res = await q(
    `INSERT INTO public.app_settings (setting_key, setting_value, updated_by, updated_at)
     VALUES ($1, $2, $3, now())
     ON CONFLICT (setting_key) DO UPDATE
       SET setting_value = EXCLUDED.setting_value,
           updated_by = EXCLUDED.updated_by,
           updated_at = now()
     RETURNING setting_value, updated_at`,
    [SETTING_KEY, nextActive ? "true" : "false", updatedBy || null],
  );
  cachedActive = nextActive;
  cacheExpiresAt = Date.now() + CACHE_TTL_MS;
  return {
    active: nextActive,
    updatedAt: res.rows[0]?.updated_at || new Date().toISOString(),
  };
}

const JOB_STATES_KEY = "scheduler_job_states";
let cachedJobStates = null;
let jobStatesExpiresAt = 0;

export async function getJobActiveStates() {
  const now = Date.now();
  if (cachedJobStates !== null && now < jobStatesExpiresAt) {
    return cachedJobStates;
  }
  try {
    await ensureAppSettingsSchema();
    const res = await q(
      `SELECT setting_value FROM public.app_settings WHERE setting_key = $1 LIMIT 1`,
      [JOB_STATES_KEY],
    );
    const raw = res.rows[0]?.setting_value;
    const parsed = raw ? JSON.parse(raw) : {};
    const clean = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    cachedJobStates = clean;
    jobStatesExpiresAt = now + CACHE_TTL_MS;
    return clean;
  } catch (err) {
    console.error("Failed to read scheduler_job_states; defaulting all jobs active", err);
    return cachedJobStates || {};
  }
}

export async function isJobActive(jobName) {
  const key = String(jobName || "").trim();
  if (!key) return true;
  const states = await getJobActiveStates();
  return states[key] !== false;
}

export async function setJobActive(jobName, active, updatedBy = null) {
  const key = String(jobName || "").trim();
  if (!key) {
    throw new Error("jobName is required");
  }
  await ensureAppSettingsSchema();
  const current = { ...(await getJobActiveStates()) };
  const nextActive = Boolean(active);
  current[key] = nextActive;
  const res = await q(
    `INSERT INTO public.app_settings (setting_key, setting_value, updated_by, updated_at)
     VALUES ($1, $2, $3, now())
     ON CONFLICT (setting_key) DO UPDATE
       SET setting_value = EXCLUDED.setting_value,
           updated_by = EXCLUDED.updated_by,
           updated_at = now()
     RETURNING updated_at`,
    [JOB_STATES_KEY, JSON.stringify(current), updatedBy || null],
  );
  cachedJobStates = current;
  jobStatesExpiresAt = Date.now() + CACHE_TTL_MS;
  return {
    jobName: key,
    active: nextActive,
    updatedAt: res.rows[0]?.updated_at || new Date().toISOString(),
  };
}
