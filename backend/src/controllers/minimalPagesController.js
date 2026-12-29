/**
 * @file backend/src/controllers/minimalPagesController.js
 * @description Express controller for admin-managed role-wise and user-wise Minimal Pages
 *              visibility lists (used when a user selects "Minimal pages" in Settings -> Page View).
 * @exports ensureMinimalPagesTables, getMinimalPages, updateMinimalPages, resetMinimalPages
 */

import { q } from "../db/index.js";

const MANAGED_ROLES = ["admin", "manager", "editor", "guest", "reviewer"];

const DEFAULT_MINIMAL_PATHS = [
  "/marketing-list",
  "/add-expense",
  "/report",
  "/dashboard",
  "/faq",
];

function isAdminUser(req) {
  return (
    String(req.user?.role || "")
      .trim()
      .toLowerCase() === "admin"
  );
}

let tablesEnsured = false;

export async function ensureMinimalPagesTables() {
  if (tablesEnsured) return;
  await q(`
    CREATE TABLE IF NOT EXISTS public.role_minimal_pages (
      role_name TEXT NOT NULL,
      page_path TEXT NOT NULL,
      allowed BOOLEAN NOT NULL DEFAULT TRUE,
      updated_by_user_id BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (role_name, page_path)
    );
  `);
  await q(`
    CREATE TABLE IF NOT EXISTS public.user_minimal_pages (
      user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      page_path TEXT NOT NULL,
      allowed BOOLEAN NOT NULL DEFAULT TRUE,
      updated_by_user_id BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (user_id, page_path)
    );
  `);
  tablesEnsured = true;
}

function emptyRulesMap() {
  return {
    admin: {},
    manager: {},
    editor: {},
    guest: {},
    reviewer: {},
  };
}

async function buildMinimalPagesPayload(req) {
  await ensureMinimalPagesTables();
  const admin = isAdminUser(req);
  const currentUserId = req.user?.id ? Number(req.user.id) : null;
  const currentRole = String(req.user?.role || "")
    .trim()
    .toLowerCase();

  const [roleRes, userRes, usersListRes] = await Promise.all([
    admin
      ? q(`SELECT role_name, page_path, allowed FROM public.role_minimal_pages ORDER BY role_name, page_path`)
      : q(
          `SELECT role_name, page_path, allowed FROM public.role_minimal_pages WHERE role_name = $1 ORDER BY page_path`,
          [currentRole],
        ),
    admin
      ? q(`SELECT user_id, page_path, allowed FROM public.user_minimal_pages ORDER BY user_id, page_path`)
      : currentUserId
        ? q(
            `SELECT user_id, page_path, allowed FROM public.user_minimal_pages WHERE user_id = $1 ORDER BY page_path`,
            [currentUserId],
          )
        : Promise.resolve({ rows: [] }),
    admin
      ? q(
          `SELECT u.id, u.full_name, u.email, LOWER(COALESCE(r.name, '')) AS role, COALESCE(u.is_disabled, FALSE) AS is_disabled
             FROM public.users u
             LEFT JOIN public.roles r ON r.id = u.role_id
            ORDER BY u.full_name ASC, u.id ASC`,
        )
      : Promise.resolve({ rows: [] }),
  ]);

  const rules = emptyRulesMap();
  for (const row of roleRes.rows || []) {
    const r = String(row.role_name || "")
      .trim()
      .toLowerCase();
    const p = String(row.page_path || "").trim();
    if (!MANAGED_ROLES.includes(r) || !p.startsWith("/")) continue;
    rules[r][p] = Boolean(row.allowed);
  }

  const userRules = {};
  for (const row of userRes.rows || []) {
    const uid = String(row.user_id || "").trim();
    const p = String(row.page_path || "").trim();
    if (!uid || !p.startsWith("/")) continue;
    if (!userRules[uid]) userRules[uid] = {};
    userRules[uid][p] = Boolean(row.allowed);
  }

  const users = (usersListRes.rows || []).map((u) => ({
    id: Number(u.id),
    name: u.full_name || u.email || `User #${u.id}`,
    email: u.email || "",
    role: String(u.role || "").trim().toLowerCase(),
    isActive: !u.is_disabled,
  }));

  return {
    rules,
    userRules,
    users,
    defaults: DEFAULT_MINIMAL_PATHS,
  };
}

export async function getMinimalPages(req, res) {
  res.set("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  res.set("Pragma", "no-cache");
  const payload = await buildMinimalPagesPayload(req);
  res.json(payload);
}

export async function updateMinimalPages(req, res) {
  await ensureMinimalPagesTables();
  const actorId = req.user?.id ? Number(req.user.id) : null;
  const body = req.body || {};

  // User-wise update
  if (body.userId != null) {
    const targetUserId = Number(body.userId);
    if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
      return res.status(400).json({ error: "Valid userId is required." });
    }
    const pages = body.pages && typeof body.pages === "object" ? body.pages : {};
    await q(`DELETE FROM public.user_minimal_pages WHERE user_id = $1`, [targetUserId]);
    for (const [pagePath, allowed] of Object.entries(pages)) {
      const cleanPath = String(pagePath || "").trim();
      if (!cleanPath.startsWith("/") || typeof allowed !== "boolean") continue;
      await q(
        `INSERT INTO public.user_minimal_pages (user_id, page_path, allowed, updated_by_user_id, updated_at)
         VALUES ($1, $2, $3, $4, NOW())
         ON CONFLICT (user_id, page_path)
         DO UPDATE SET allowed = EXCLUDED.allowed, updated_by_user_id = EXCLUDED.updated_by_user_id, updated_at = NOW()`,
        [targetUserId, cleanPath, allowed, actorId],
      );
    }
    const payload = await buildMinimalPagesPayload(req);
    return res.json(payload);
  }

  // Role-wise update
  const incomingRules = body.rules && typeof body.rules === "object" ? body.rules : {};
  for (const role of MANAGED_ROLES) {
    if (!Object.prototype.hasOwnProperty.call(incomingRules, role)) continue;
    const roleMap = incomingRules[role];
    await q(`DELETE FROM public.role_minimal_pages WHERE role_name = $1`, [role]);
    if (!roleMap || typeof roleMap !== "object") continue;
    for (const [pagePath, allowed] of Object.entries(roleMap)) {
      const cleanPath = String(pagePath || "").trim();
      if (!cleanPath.startsWith("/") || typeof allowed !== "boolean") continue;
      await q(
        `INSERT INTO public.role_minimal_pages (role_name, page_path, allowed, updated_by_user_id, updated_at)
         VALUES ($1, $2, $3, $4, NOW())
         ON CONFLICT (role_name, page_path)
         DO UPDATE SET allowed = EXCLUDED.allowed, updated_by_user_id = EXCLUDED.updated_by_user_id, updated_at = NOW()`,
        [role, cleanPath, allowed, actorId],
      );
    }
  }

  const payload = await buildMinimalPagesPayload(req);
  return res.json(payload);
}

export async function resetMinimalPages(req, res) {
  await ensureMinimalPagesTables();
  const userIdParam = req.query?.userId;
  if (userIdParam != null && String(userIdParam).trim() !== "") {
    const targetUserId = Number(userIdParam);
    if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
      return res.status(400).json({ error: "Valid userId is required." });
    }
    await q(`DELETE FROM public.user_minimal_pages WHERE user_id = $1`, [targetUserId]);
  } else {
    await q(`DELETE FROM public.role_minimal_pages`);
  }
  const payload = await buildMinimalPagesPayload(req);
  res.json(payload);
}
