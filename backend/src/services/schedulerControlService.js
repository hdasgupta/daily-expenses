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
