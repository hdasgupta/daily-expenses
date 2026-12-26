/**
 * @file backend/src/controllers/rolesController.js
 * @description Admin-only CRUD controller for managing roles and their applicable pages.
 * @exports ensureRoleApplicablePagesTable, listManagedRoles, createManagedRole, updateManagedRole, deleteManagedRole
 */

import { q } from "../db/index.js";
import { ensureRolePageAccessTable } from "./pageAccessController.js";

const SYSTEM_ROLES = new Set(["admin", "manager", "editor", "guest", "reviewer"]);
const ALWAYS_ALLOWED_PAGES = new Set(["/faq"]);
const ADMIN_ONLY_PATHS = new Set([
  "/holidays",
  "/ingredient-mappings",
  "/similar-items",
  "/stock-out-reminder-times",
  "/roles",
  "/page-access",
  "/database-backup",
]);

let applicableTableEnsured = false;

export async function ensureRoleApplicablePagesTable() {
  if (applicableTableEnsured) return;
  await q(`
    CREATE TABLE IF NOT EXISTS public.role_applicable_pages (
      role_name TEXT NOT NULL,
      page_path TEXT NOT NULL,
      updated_by_user_id BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (role_name, page_path)
    );
  `);
  applicableTableEnsured = true;
}

function normalizeRoleName(raw) {
  return String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-");
}

function sanitizeApplicablePages(rawPages, roleName) {
  const arr = Array.isArray(rawPages) ? rawPages : [];
  const out = new Set();
  for (const p of arr) {
    const clean = String(p || "").trim();
    if (!clean.startsWith("/")) continue;
    if (roleName !== "admin" && ADMIN_ONLY_PATHS.has(clean)) continue;
    out.add(clean);
  }
  for (const p of ALWAYS_ALLOWED_PAGES) out.add(p);
  return Array.from(out).sort();
}

async function fetchRolesWithMeta() {
  await ensureRoleApplicablePagesTable();
  const [rolesRes, pagesRes] = await Promise.all([
    q(`
      SELECT
        r.id,
        r.name,
        COUNT(u.id)::int AS user_count
      FROM public.roles r
      LEFT JOIN public.users u ON u.role_id = r.id
      GROUP BY r.id, r.name
      ORDER BY
        CASE WHEN LOWER(r.name) = 'admin' THEN 0 ELSE 1 END,
        LOWER(r.name) ASC
    `),
    q(`
      SELECT role_name, page_path
      FROM public.role_applicable_pages
      ORDER BY role_name, page_path
    `),
  ]);

  const pagesByRole = new Map();
  for (const row of pagesRes.rows) {
    const r = String(row.role_name || "").trim().toLowerCase();
    if (!pagesByRole.has(r)) pagesByRole.set(r, []);
    pagesByRole.get(r).push(row.page_path);
  }

  return rolesRes.rows.map((r) => {
    const lower = String(r.name || "").trim().toLowerCase();
    return {
      id: String(r.id),
      name: r.name,
      userCount: Number(r.user_count || 0),
      isSystem: SYSTEM_ROLES.has(lower),
      isProtected: lower === "admin",
      applicablePages: pagesByRole.has(lower) ? pagesByRole.get(lower) : null,
    };
  });
}

export async function listManagedRoles(req, res) {
  res.set("Cache-Control", "private, no-cache");
  try {
    const roles = await fetchRolesWithMeta();
    return res.json({ roles });
  } catch (err) {
    return res.status(500).json({ error: err?.message || "Failed to load roles." });
  }
}

export async function createManagedRole(req, res) {
  try {
    await ensureRoleApplicablePagesTable();
    await ensureRolePageAccessTable();
    const body = req.body || {};
    const name = normalizeRoleName(body.name);
    if (!name || name.length < 2 || name.length > 40) {
      return res.status(400).json({ error: "Role name must be 2 to 40 characters." });
    }
    if (!/^[a-z0-9][a-z0-9_-]*$/.test(name)) {
      return res.status(400).json({
        error: "Role name can only contain letters, numbers, hyphens, and underscores.",
      });
    }

    const existing = await q(`SELECT id FROM public.roles WHERE LOWER(name) = LOWER($1)`, [name]);
    if (existing.rows.length > 0) {
      return res.status(409).json({ error: `Role "${name}" already exists.` });
    }

    const inserted = await q(
      `INSERT INTO public.roles (name) VALUES ($1) RETURNING id, name`,
      [name],
    );
    const created = inserted.rows[0];
    const applicablePages = sanitizeApplicablePages(body.applicablePages, name);
    const updatedBy = req.user?.id || null;

    for (const pagePath of applicablePages) {
      await q(
        `INSERT INTO public.role_applicable_pages (role_name, page_path, updated_by_user_id, updated_at)
         VALUES ($1, $2, $3::bigint, NOW())
         ON CONFLICT (role_name, page_path) DO NOTHING`,
        [name, pagePath, updatedBy],
      );
    }

    const roles = await fetchRolesWithMeta();
    return res.status(201).json({
      role: roles.find((r) => r.id === String(created.id)) || null,
      roles,
    });
  } catch (err) {
    return res.status(500).json({ error: err?.message || "Failed to create role." });
  }
}

export async function updateManagedRole(req, res) {
  try {
    await ensureRoleApplicablePagesTable();
    await ensureRolePageAccessTable();
    const roleId = String(req.params.id || "").trim();
    if (!roleId) return res.status(400).json({ error: "Invalid role ID." });

    const existingRes = await q(`SELECT id, name FROM public.roles WHERE id = $1::bigint`, [roleId]);
    if (existingRes.rows.length === 0) {
      return res.status(404).json({ error: "Role not found." });
    }
    const existing = existingRes.rows[0];
    const oldName = String(existing.name || "").trim().toLowerCase();
    const body = req.body || {};

    let newName = oldName;
    if (body.name !== undefined) {
      const candidate = normalizeRoleName(body.name);
      if (oldName === "admin" && candidate !== "admin") {
        return res.status(400).json({ error: "The admin role cannot be renamed." });
      }
      if (!candidate || candidate.length < 2 || candidate.length > 40) {
        return res.status(400).json({ error: "Role name must be 2 to 40 characters." });
      }
      if (!/^[a-z0-9][a-z0-9_-]*$/.test(candidate)) {
        return res.status(400).json({
          error: "Role name can only contain letters, numbers, hyphens, and underscores.",
        });
      }
      if (candidate !== oldName) {
        const dup = await q(
          `SELECT id FROM public.roles WHERE LOWER(name) = LOWER($1) AND id <> $2::bigint`,
          [candidate, roleId],
        );
        if (dup.rows.length > 0) {
          return res.status(409).json({ error: `Role "${candidate}" already exists.` });
        }
        await q(`UPDATE public.roles SET name = $1 WHERE id = $2::bigint`, [candidate, roleId]);
        await q(`UPDATE public.role_applicable_pages SET role_name = $1 WHERE role_name = $2`, [
          candidate,
          oldName,
        ]);
        await q(`UPDATE public.role_page_access SET role_name = $1 WHERE role_name = $2`, [
          candidate,
          oldName,
        ]);
        newName = candidate;
      }
    }

    if (Array.isArray(body.applicablePages) && newName !== "admin") {
      const applicablePages = sanitizeApplicablePages(body.applicablePages, newName);
      const updatedBy = req.user?.id || null;

      await q(`DELETE FROM public.role_applicable_pages WHERE role_name = $1`, [newName]);
      for (const pagePath of applicablePages) {
        await q(
          `INSERT INTO public.role_applicable_pages (role_name, page_path, updated_by_user_id, updated_at)
           VALUES ($1, $2, $3::bigint, NOW())
           ON CONFLICT (role_name, page_path) DO UPDATE
             SET updated_by_user_id = EXCLUDED.updated_by_user_id,
                 updated_at = NOW()`,
          [newName, pagePath, updatedBy],
        );
      }

      // Clamp any existing role_page_access entries that are no longer applicable
      if (applicablePages.length > 0) {
        await q(
          `UPDATE public.role_page_access
              SET allowed = FALSE, updated_at = NOW()
            WHERE role_name = $1
              AND NOT (page_path = ANY($2::text[]))`,
          [newName, applicablePages],
        );
      }
    }

    const roles = await fetchRolesWithMeta();
    return res.json({
      role: roles.find((r) => r.id === roleId) || null,
      roles,
    });
  } catch (err) {
    return res.status(500).json({ error: err?.message || "Failed to update role." });
  }
}

export async function deleteManagedRole(req, res) {
  try {
    await ensureRoleApplicablePagesTable();
    await ensureRolePageAccessTable();
    const roleId = String(req.params.id || "").trim();
    if (!roleId) return res.status(400).json({ error: "Invalid role ID." });

    const existingRes = await q(`SELECT id, name FROM public.roles WHERE id = $1::bigint`, [roleId]);
    if (existingRes.rows.length === 0) {
      return res.status(404).json({ error: "Role not found." });
    }
    const roleName = String(existingRes.rows[0].name || "").trim().toLowerCase();
    if (roleName === "admin") {
      return res.status(400).json({ error: "The admin role cannot be deleted." });
    }

    const countRes = await q(
      `SELECT COUNT(*)::int AS cnt FROM public.users WHERE role_id = $1::bigint`,
      [roleId],
    );
    const userCount = Number(countRes.rows[0]?.cnt || 0);
    if (userCount > 0) {
      return res.status(400).json({
        error: `Cannot delete "${roleName}" while ${userCount} user${userCount === 1 ? " is" : "s are"} assigned to it.`,
      });
    }

    await q(`DELETE FROM public.role_applicable_pages WHERE role_name = $1`, [roleName]);
    await q(`DELETE FROM public.role_page_access WHERE role_name = $1`, [roleName]);
    await q(`DELETE FROM public.role_permissions WHERE role_id = $1::bigint`, [roleId]);
    await q(`DELETE FROM public.roles WHERE id = $1::bigint`, [roleId]);

    const roles = await fetchRolesWithMeta();
    return res.json({ deletedId: roleId, roles });
  } catch (err) {
    return res.status(500).json({ error: err?.message || "Failed to delete role." });
  }
}
