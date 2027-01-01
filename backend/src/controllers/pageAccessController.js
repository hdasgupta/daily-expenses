/**
 * @file backend/src/controllers/pageAccessController.js
 * @description Express controller for admin-managed per-role and per-user page visibility overrides
 *              respecting dynamic role applicable pages configured on the Roles page.
 * @exports ensureRolePageAccessTable, getPageAccess, updatePageAccess, resetPageAccess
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
  "/approval-queue",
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
  "/roles",
  "/page-access",
  "/minimal-pages",
  "/database-backup",
  "/activities",
  "/events",
]);

const ADMIN_ONLY_PATHS = new Set([
  "/holidays",
  "/ingredient-mappings",
  "/similar-items",
  "/stock-out-reminder-times",
  "/roles",
  "/page-access",
  "/minimal-pages",
  "/database-backup",
  "/activities",
  "/events",
]);

const GUEST_ONLY_PAGES = new Set(["/recipe-request"]);
const ALWAYS_ALLOWED_PAGES = new Set(["/faq"]);

function isPageEligibleForRole(pagePath, role, applicableByRole = null) {
  const roleLower = String(role || "")
    .trim()
    .toLowerCase();
  const cleanPath = String(pagePath || "").trim();
  if (!cleanPath.startsWith("/")) return false;
  if (ALWAYS_ALLOWED_PAGES.has(cleanPath)) return true;
  if (roleLower === "admin") return true;
  if (ADMIN_ONLY_PATHS.has(cleanPath)) return false;

  // Dynamic selection from the Roles page takes precedence when configured for this role
  if (
    applicableByRole &&
    typeof applicableByRole === "object" &&
    Array.isArray(applicableByRole[roleLower])
  ) {
    if (cleanPath === "/stock-movements") {
      return (
        applicableByRole[roleLower].includes("/stock-movements") ||
        applicableByRole[roleLower].includes("/inventory")
      );
    }
    return applicableByRole[roleLower].includes(cleanPath);
  }

  // Default fallback boundaries for built-in roles when no Roles-page override is saved
  if (GUEST_ONLY_PAGES.has(cleanPath)) return roleLower === "guest";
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

function isAdminUser(req) {
  return String(req.user?.role || "")
    .trim()
    .toLowerCase() === "admin";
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
  await q(`
    CREATE TABLE IF NOT EXISTS public.user_page_access (
      user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      page_path TEXT NOT NULL,
      allowed BOOLEAN NOT NULL DEFAULT TRUE,
      updated_by_user_id BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (user_id, page_path)
    );
  `);
  await q(`
    CREATE TABLE IF NOT EXISTS public.role_applicable_pages (
      role_name TEXT NOT NULL,
      page_path TEXT NOT NULL,
      updated_by_user_id BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (role_name, page_path)
    );
  `);
  tableEnsured = true;
}

async function fetchApplicablePagesByRole() {
  const res = await q(
    `SELECT role_name, page_path
       FROM public.role_applicable_pages
      ORDER BY role_name, page_path`,
  );
  const map = {};
  for (const row of res.rows) {
    const r = String(row.role_name || "")
      .trim()
      .toLowerCase();
    const p = String(row.page_path || "").trim();
    if (!r || !p.startsWith("/")) continue;
    if (!map[r]) map[r] = [];
    if (!map[r].includes(p)) map[r].push(p);
  }
  return map;
}

function normalizeRules(rows = [], applicableByRole = null) {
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
    rules[role][pagePath] = isPageEligibleForRole(pagePath, role, applicableByRole)
      ? Boolean(row.allowed)
      : false;
  }
  return rules;
}

function normalizeUserRules(rows = [], roleByUserId = {}, applicableByRole = null) {
  const userRules = {};
  for (const row of rows) {
    const userId = String(row.user_id || "").trim();
    const pagePath = String(row.page_path || "").trim();
    if (!userId || !pagePath.startsWith("/")) continue;
    const role = roleByUserId[userId];
    const allowed = role
      ? isPageEligibleForRole(pagePath, role, applicableByRole)
        ? Boolean(row.allowed)
        : false
      : Boolean(row.allowed);
    if (!userRules[userId]) userRules[userId] = {};
    userRules[userId][pagePath] = ALWAYS_ALLOWED_PAGES.has(pagePath) ? true : allowed;
  }
  return userRules;
}

async function fetchManagedUsers() {
  const result = await q(
    `SELECT u.id, u.full_name, u.email, r.name AS role, u.is_disabled
       FROM public.users u
       JOIN public.roles r ON r.id = u.role_id
      WHERE lower(r.name) = ANY($1::text[])
      ORDER BY lower(r.name), lower(u.full_name), lower(u.email)`,
    [MANAGED_ROLES],
  );
  return result.rows.map((u) => ({
    id: String(u.id),
    full_name: u.full_name,
    email: u.email,
    role: String(u.role || "").trim().toLowerCase(),
    is_disabled: Boolean(u.is_disabled),
  }));
}

async function buildAdminPayload() {
  const [roleRes, userRes, users, applicablePages] = await Promise.all([
    q(
      `SELECT role_name, page_path, allowed
         FROM public.role_page_access
        WHERE role_name = ANY($1::text[])`,
      [MANAGED_ROLES],
    ),
    q(
      `SELECT user_id, page_path, allowed
         FROM public.user_page_access`,
    ),
    fetchManagedUsers(),
    fetchApplicablePagesByRole(),
  ]);
  const roleByUserId = {};
  for (const u of users) roleByUserId[u.id] = u.role;
  return {
    rules: normalizeRules(roleRes.rows, applicablePages),
    userRules: normalizeUserRules(userRes.rows, roleByUserId, applicablePages),
    users,
    applicablePages,
  };
}

export async function getPageAccess(req, res) {
  res.set("Cache-Control", "private, no-cache");
  try {
    await ensureRolePageAccessTable();
    if (isAdminUser(req)) {
      return res.json(await buildAdminPayload());
    }

    const userId = req.user?.id;
    const roleLower = String(req.user?.role || "")
      .trim()
      .toLowerCase();
    const [roleRes, userRes, applicablePagesAll] = await Promise.all([
      q(
        `SELECT role_name, page_path, allowed
           FROM public.role_page_access
          WHERE role_name = ANY($1::text[])`,
        [MANAGED_ROLES],
      ),
      userId
        ? q(
            `SELECT user_id, page_path, allowed
               FROM public.user_page_access
              WHERE user_id = $1::bigint`,
            [userId],
          )
        : Promise.resolve({ rows: [] }),
      fetchApplicablePagesByRole(),
    ]);

    const applicablePages =
      roleLower && Array.isArray(applicablePagesAll[roleLower])
        ? { [roleLower]: applicablePagesAll[roleLower] }
        : {};
    const roleByUserId = userId ? { [String(userId)]: roleLower } : {};
    return res.json({
      rules: normalizeRules(roleRes.rows, applicablePages),
      userRules: normalizeUserRules(userRes.rows, roleByUserId, applicablePages),
      applicablePages,
    });
  } catch (err) {
    return res.status(500).json({ error: err?.message || "Failed to load page access rules." });
  }
}

export async function updatePageAccess(req, res) {
  try {
    await ensureRolePageAccessTable();
    const body = req.body || {};
    const updatedBy = req.user?.id || null;
    const applicablePages = await fetchApplicablePagesByRole();

    // 1. Role-level updates
    const roleEntries = [];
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
            const clamped = ALWAYS_ALLOWED_PAGES.has(pagePath)
              ? true
              : isPageEligibleForRole(pagePath, role, applicablePages)
                ? rawAllowed
                : false;
            roleEntries.push({ role, pagePath, allowed: clamped });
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
      if (body.allowed && !isPageEligibleForRole(pagePath, role, applicablePages)) {
        return res.status(400).json({
          error: `Page ${pagePath} is not applicable for the ${role} role.`,
        });
      }
      roleEntries.push({ role, pagePath, allowed: body.allowed });
    }

    // 2. User-level updates
    const userUpserts = [];
    const userDeletes = [];
    const users = await fetchManagedUsers();
    const userMap = new Map(users.map((u) => [u.id, u]));

    const processUserPagesMap = (userIdRaw, pagesMap) => {
      const userId = String(userIdRaw || "").trim();
      const targetUser = userMap.get(userId);
      if (!targetUser || !pagesMap || typeof pagesMap !== "object") return;
      for (const [rawPath, rawAllowed] of Object.entries(pagesMap)) {
        const pagePath = String(rawPath || "").trim();
        if (!pagePath.startsWith("/")) continue;
        if (rawAllowed === null) {
          userDeletes.push({ userId, pagePath });
          continue;
        }
        if (typeof rawAllowed === "boolean") {
          const clamped = ALWAYS_ALLOWED_PAGES.has(pagePath)
            ? true
            : isPageEligibleForRole(pagePath, targetUser.role, applicablePages)
              ? rawAllowed
              : false;
          userUpserts.push({ userId, pagePath, allowed: clamped });
        }
      }
    };

    if (body.userRules && typeof body.userRules === "object") {
      for (const [uid, pagesMap] of Object.entries(body.userRules)) {
        processUserPagesMap(uid, pagesMap);
      }
    } else if (body.userId && body.pages && typeof body.pages === "object") {
      processUserPagesMap(body.userId, body.pages);
    } else if (
      body.userId &&
      body.pagePath &&
      (typeof body.allowed === "boolean" || body.allowed === null)
    ) {
      const uid = String(body.userId || "").trim();
      const targetUser = userMap.get(uid);
      if (!targetUser) {
        return res.status(400).json({ error: "User not found or cannot be configured." });
      }
      const pagePath = String(body.pagePath || "").trim();
      if (!pagePath.startsWith("/")) {
        return res.status(400).json({ error: "Invalid page path." });
      }
      if (body.allowed === null) {
        userDeletes.push({ userId: uid, pagePath });
      } else {
        if (ALWAYS_ALLOWED_PAGES.has(pagePath) && !body.allowed) {
          return res.status(400).json({ error: "Filtered FAQ must stay accessible for all users." });
        }
        if (body.allowed && !isPageEligibleForRole(pagePath, targetUser.role, applicablePages)) {
          return res.status(400).json({
            error: `Page ${pagePath} is not applicable for the ${targetUser.role} role.`,
          });
        }
        userUpserts.push({ userId: uid, pagePath, allowed: body.allowed });
      }
    }

    if (roleEntries.length === 0 && userUpserts.length === 0 && userDeletes.length === 0) {
      return res.status(400).json({ error: "No valid page access changes provided." });
    }

    for (const entry of roleEntries) {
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

    for (const entry of userUpserts) {
      await q(
        `INSERT INTO public.user_page_access (user_id, page_path, allowed, updated_by_user_id, updated_at)
         VALUES ($1::bigint, $2, $3, $4::bigint, NOW())
         ON CONFLICT (user_id, page_path)
         DO UPDATE SET allowed = EXCLUDED.allowed,
                       updated_by_user_id = EXCLUDED.updated_by_user_id,
                       updated_at = NOW()`,
        [entry.userId, entry.pagePath, entry.allowed, updatedBy],
      );
    }

    for (const entry of userDeletes) {
      await q(
        `DELETE FROM public.user_page_access
          WHERE user_id = $1::bigint AND page_path = $2`,
        [entry.userId, entry.pagePath],
      );
    }

    return res.json(await buildAdminPayload());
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
    const userIdParam = String(req.query.userId || "").trim();
    const scopeParam = String(req.query.scope || "")
      .trim()
      .toLowerCase();

    if (userIdParam) {
      await q(`DELETE FROM public.user_page_access WHERE user_id = $1::bigint`, [userIdParam]);
    } else if (scopeParam === "users") {
      await q(`DELETE FROM public.user_page_access`);
    } else if (roleParam && MANAGED_ROLES.includes(roleParam)) {
      await q(`DELETE FROM public.role_page_access WHERE role_name = $1`, [roleParam]);
    } else {
      await q(`DELETE FROM public.role_page_access WHERE role_name = ANY($1::text[])`, [
        MANAGED_ROLES,
      ]);
    }

    return res.json(await buildAdminPayload());
  } catch (err) {
    return res.status(500).json({ error: err?.message || "Failed to reset page access rules." });
  }
}
