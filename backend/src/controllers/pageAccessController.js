/**
 * @file backend/src/controllers/pageAccessController.js
 * @description Express controller for admin-managed per-role page visibility overrides (manager, editor, guest).
 * @exports getPageAccess, updatePageAccess, resetPageAccess
 */

import { q } from "../db/index.js";

const MANAGED_ROLES = ["manager", "editor", "guest", "reviewer"];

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
    rules[role][pagePath] = Boolean(row.allowed);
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

    // Support both single-entry updates and bulk rules map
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
            entries.push({ role, pagePath, allowed: rawAllowed });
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
