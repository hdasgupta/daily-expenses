/**
 * @file backend/src/controllers/pageAccessController.js
 * @description Express controller for admin-managed per-role page visibility overrides with strict role boundaries.
 * @exports getPageAccess, updatePageAccess, resetPageAccess
 */

import { q } from "../db/index.js";

const MANAGED_ROLES = ["manager", "editor", "guest", "reviewer"];

const EDITOR_STATIC_PAGES = new Set([
  "/marketing-list",
  "/add-expense",
  "/report",
  "/dashboard",
]);

const MANIPULATION_PAGES = new Set([
  "/report",
  "/survivor-monthly-report",
  "/audit-pack",
  "/dashboard",
  "/price-trend",
  "/order-frequency",
  "/ingredient-frequency",
  "/recipe-cost",
]);

const BULK_UPLOAD_PAGES = new Set([
  "/bulk-upload-categories-items",
  "/bulk-upload-expenses",
]);

const ADMINISTRATION_PAGES = new Set([
  "/add-user",
  "/page-access",
  "/database-backup",
]);

const ADMIN_ONLY_PATHS = new Set([
  "/holidays",
  "/ingredient-mappings",
  "/similar-items",
  "/stock-out-reminder-times",
  "/page-access",
  "/database-backup",
]);

const GUEST_ONLY_PAGES = new Set(["/recipe-request"]);
const ALWAYS_ALLOWED_PAGES = new Set(["/faq"]);

function isPageEligibleForRole(pagePath, role) {
  const roleLower = String(role || "")
    .trim()
    .toLowerCase();
  const cleanPath = String(pagePath || "").trim();
  if (!cleanPath.startsWith("/")) return false;
  if (ALWAYS_ALLOWED_PAGES.has(cleanPath)) return true;
  if (GUEST_ONLY_PAGES.has(cleanPath)) return roleLower === "guest";
  if (ADMIN_ONLY_PATHS.has(cleanPath)) return false;
  if (roleLower === "manager") {
    return !BULK_UPLOAD_PAGES.has(cleanPath) && !ADMINISTRATION_PAGES.has(cleanPath);
  }
  if (roleLower === "editor") {
    return EDITOR_STATIC_PAGES.has(cleanPath);
  }
  if (roleLower === "guest") {
    return false;
  }
  if (roleLower === "reviewer") {
    return MANIPULATION_PAGES.has(cleanPath);
  }
  return false;
}

let tableEnsured = false;

export async function ensureRolePageAccessTable() {
  if (tableEnsured) return;
  await q(`
    CREATE TABLE IF NOT EXISTS public.role_page_access (
      role_name TEXT NOT NULL,
      page_path TEXT NOT NULL,
      allowed BOOLEAN NOT NULL DEFAULT TRUE,
      updated_by_user_id BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (role_name, page_path)
    );
  `);
  tableEnsured = true;
}

function normalizeRules(rows = []) {
  const rules = {
    manager: {},
    editor: {},
    guest: {},
    reviewer: {},
  };
  for (const row of rows) {
    const role = String(row.role_name || "")
      .trim()
      .toLowerCase();
    const pagePath = String(row.page_path || "").trim();
    if (!MANAGED_ROLES.includes(role) || !pagePath.startsWith("/")) continue;
    rules[role][pagePath] = isPageEligibleForRole(pagePath, role) ? Boolean(row.allowed) : false;
  }
  return rules;
}

export async function getPageAccess(req, res) {
  res.set("Cache-Control", "private, no-cache");
  try {
    await ensureRolePageAccessTable();
    const result = await q(
      `SELECT role_name, page_path, allowed
         FROM public.role_page_access
         WHERE role_name = ANY($1::text[])`,
      [MANAGED_ROLES],
    );
    return res.json({ rules: normalizeRules(result.rows) });
  } catch (err) {
    return res.status(500).json({ error: err?.message || "Failed to load page access rules." });
  }
}

export async function updatePageAccess(req, res) {
  try {
    await ensureRolePageAccessTable();
    const body = req.body || {};

    const entries = [];
    if (body.rules && typeof body.rules === "object") {
      for (const [rawRole, pagesMap] of Object.entries(body.rules)) {
        const role = String(rawRole || "")
          .trim()
          .toLowerCase();
        if (!MANAGED_ROLES.includes(role) || !pagesMap || typeof pagesMap !== "object") continue;
        for (const [rawPath, rawAllowed] of Object.entries(pagesMap)) {
          const pagePath = String(rawPath || "").trim();
          if (!pagePath.startsWith("/")) continue;
          if (typeof rawAllowed === "boolean") {
            // Silently clamp disallowed role/page pairs to false; FAQ stays true
            const clamped = ALWAYS_ALLOWED_PAGES.has(pagePath)
              ? true
              : isPageEligibleForRole(pagePath, role)
                ? rawAllowed
                : false;
            entries.push({ role, pagePath, allowed: clamped });
          }
        }
      }
    } else if (body.role && body.pagePath && typeof body.allowed === "boolean") {
      const role = String(body.role || "")
        .trim()
        .toLowerCase();
      const pagePath = String(body.pagePath || "").trim();
      if (!MANAGED_ROLES.includes(role)) {
        return res.status(400).json({ error: "Role must be manager, editor, guest, or reviewer." });
      }
      if (!pagePath.startsWith("/")) {
        return res.status(400).json({ error: "Invalid page path." });
      }
      if (ALWAYS_ALLOWED_PAGES.has(pagePath) && !body.allowed) {
        return res.status(400).json({ error: "Filtered FAQ must stay accessible for all roles." });
      }
      if (body.allowed && !isPageEligibleForRole(pagePath, role)) {
        return res.status(400).json({
          error: `Page ${pagePath} is not permitted for the ${role} role.`,
        });
      }
      entries.push({ role, pagePath, allowed: body.allowed });
    }

    if (entries.length === 0) {
      return res.status(400).json({ error: "No valid page access changes provided." });
    }

    const updatedBy = req.user?.id || null;
    for (const entry of entries) {
      await q(
        `INSERT INTO public.role_page_access (role_name, page_path, allowed, updated_by_user_id, updated_at)
         VALUES ($1, $2, $3, $4::bigint, NOW())
         ON CONFLICT (role_name, page_path)
         DO UPDATE SET allowed = EXCLUDED.allowed,
                       updated_by_user_id = EXCLUDED.updated_by_user_id,
                       updated_at = NOW()`,
        [entry.role, entry.pagePath, entry.allowed, updatedBy],
      );
    }

    const result = await q(
      `SELECT role_name, page_path, allowed
         FROM public.role_page_access
         WHERE role_name = ANY($1::text[])`,
      [MANAGED_ROLES],
    );
    return res.json({ rules: normalizeRules(result.rows) });
  } catch (err) {
    return res.status(500).json({ error: err?.message || "Failed to update page access rules." });
  }
}

export async function resetPageAccess(req, res) {
  try {
    await ensureRolePageAccessTable();
    const roleParam = String(req.query.role || "")
      .trim()
      .toLowerCase();
    if (roleParam && MANAGED_ROLES.includes(roleParam)) {
      await q(`DELETE FROM public.role_page_access WHERE role_name = $1`, [roleParam]);
    } else {
      await q(`DELETE FROM public.role_page_access WHERE role_name = ANY($1::text[])`, [
        MANAGED_ROLES,
      ]);
    }
    const result = await q(
      `SELECT role_name, page_path, allowed
         FROM public.role_page_access
         WHERE role_name = ANY($1::text[])`,
      [MANAGED_ROLES],
    );
    return res.json({ rules: normalizeRules(result.rows) });
  } catch (err) {
    return res.status(500).json({ error: err?.message || "Failed to reset page access rules." });
  }
}
