/**
 * @file backend/src/controllers/authController.js
 * @description Express request controller for Auth Controller.
 * @exports loginController, requestResetController, resetPasswordController, meController, updateLastPageController, getUiPreferencesController, +1 more
 */

import { q } from "../db/index.js";
import { login, requestPasswordReset, resetPassword } from "../services/authService.js";

export async function loginController(req, res) {
  const { email, password } = req.body || {};
  if (!email || !password)
    return res.status(400).json({ error: "Email and password are required" });
  res.json(await login(email, password));
}

export async function requestResetController(req, res) {
  const { email } = req.body || {};
  if (!email) return res.status(400).json({ error: "Email is required" });
  res.json(await requestPasswordReset(email));
}

export async function resetPasswordController(req, res) {
  const { email, otp, password, confirmPassword } = req.body || {};
  if (!email || !otp || !password || !confirmPassword) {
    return res
      .status(400)
      .json({ error: "Email, OTP, password and confirmed password are required" });
  }
  res.json(await resetPassword(email, otp, password, confirmPassword));
}

export function meController(req, res) {
  res.json({
    id: req.user.id,
    fullName: req.user.full_name,
    email: req.user.email,
    role: req.user.role,
    permissions: req.user.permissions,
    allowedLocationIds: Array.isArray(req.user.allowed_location_ids)
      ? req.user.allowed_location_ids.map(String)
      : [],
    lastOpenedPath: req.user.last_opened_path || null,
  });
}

export async function updateLastPageController(req, res) {
  const rawPath = String(req.body?.path || "").trim();
  if (!rawPath || !rawPath.startsWith("/") || rawPath === "/" || rawPath.length > 300) {
    return res.status(400).json({ error: "Valid authenticated path is required" });
  }
  await q(`UPDATE public.users SET last_opened_path = $1 WHERE id = $2`, [rawPath, req.user.id]);
  return res.json({ ok: true, lastOpenedPath: rawPath });
}

let uiPrefsTableEnsured = false;
async function ensureUserUiPrefsTable() {
  if (uiPrefsTableEnsured) return;
  await q(`
    CREATE TABLE IF NOT EXISTS public.user_ui_preferences (
      user_id BIGINT PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
      preferences JSONB NOT NULL DEFAULT '{}'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  uiPrefsTableEnsured = true;
}

export async function getUiPreferencesController(req, res) {
  await ensureUserUiPrefsTable();
  const resRows = await q(`SELECT preferences FROM public.user_ui_preferences WHERE user_id = $1`, [
    req.user.id,
  ]);
  return res.json({ preferences: resRows.rows?.[0]?.preferences || {} });
}

export async function updateUiPreferencesController(req, res) {
  await ensureUserUiPrefsTable();
  const incoming =
    req.body?.preferences &&
    typeof req.body.preferences === "object" &&
    !Array.isArray(req.body.preferences)
      ? req.body.preferences
      : null;
  if (!incoming) {
    return res.status(400).json({ error: "Valid preferences object is required" });
  }
  const resRows = await q(
    `INSERT INTO public.user_ui_preferences (user_id, preferences, updated_at)
     VALUES ($1, $2::jsonb, NOW())
     ON CONFLICT (user_id) DO UPDATE
       SET preferences = COALESCE(public.user_ui_preferences.preferences, '{}'::jsonb) || EXCLUDED.preferences,
           updated_at = NOW()
     RETURNING preferences`,
    [req.user.id, JSON.stringify(incoming)],
  );
  return res.json({ ok: true, preferences: resRows.rows?.[0]?.preferences || {} });
}
