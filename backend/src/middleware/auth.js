/**
 * @file backend/src/middleware/auth.js
 * @description Express middleware for Auth.
 * @exports indiaTimezoneOnly, signUser, auth, permit, permitAny, requireAdmin, +4 more
 */

import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { findUserWithPermissions } from "../models/userModel.js";

// Retained for existing route compatibility.
// Access is no longer restricted by timezone.
export function indiaTimezoneOnly(req, res, next) {
  next();
}

export function signUser(user) {
  return jwt.sign({ id: user.id }, env.jwtSecret, { expiresIn: env.jwtExpiresIn });
}

function extractBearerToken(headerValue) {
  const raw = String(headerValue || "").trim();
  if (!/^Bearer\s+/i.test(raw)) return "";

  let token = raw.replace(/^Bearer\s+/i, "").trim();
  token = token.replace(/^['"`]+|['"`]+$/g, "").trim();
  if (/^Bearer\s+/i.test(token)) {
    token = token
      .replace(/^Bearer\s+/i, "")
      .trim()
      .replace(/^['"`]+|['"`]+$/g, "")
      .trim();
  }
  return token;
}

export async function auth(req, res, next) {
  const token = extractBearerToken(req.headers.authorization);

  if (!token) {
    return res.status(401).json({
      error: "Authentication required",
    });
  }

  let decoded;
  try {
    decoded = jwt.verify(token, env.jwtSecret);
  } catch (error) {
    const message =
      error?.name === "TokenExpiredError"
        ? "Token has expired. Please log in again."
        : "Invalid or expired token";
    return res.status(401).json({
      error: message,
    });
  }

  try {
    const user = await findUserWithPermissions(decoded.id);

    if (!user || user.is_disabled) {
      return res.status(401).json({
        error: "Account is unavailable",
      });
    }

    req.user = user;
    return next();
  } catch (error) {
    return next(error);
  }
}

export function permit(permission) {
  return (req, res, next) => {
    if (req.user?.permissions?.includes(permission)) {
      return next();
    }

    res.status(403).json({
      error: "Permission denied",
    });
  };
}

export function permitAny(permissions) {
  const allowed = Array.isArray(permissions) ? permissions : [permissions];
  return (req, res, next) => {
    if (allowed.some((permission) => req.user?.permissions?.includes(permission))) {
      return next();
    }

    res.status(403).json({
      error: "Permission denied",
    });
  };
}

export function requireAdmin(req, res, next) {
  const role = String(req.user?.role || req.user?.role_name || "")
    .trim()
    .toLowerCase();
  if (role === "admin") {
    return next();
  }
  return res.status(403).json({
    error: "Admin access required",
  });
}

export function requireManagerOrAdmin(req, res, next) {
  const role = String(req.user?.role || req.user?.role_name || "")
    .trim()
    .toLowerCase();
  if (role === "admin" || role === "manager") {
    return next();
  }
  return res.status(403).json({
    error: "Manager or Admin access required",
  });
}

export function requireEditorOrAbove(req, res, next) {
  const role = String(req.user?.role || req.user?.role_name || "")
    .trim()
    .toLowerCase();
  if (role === "admin" || role === "manager" || role === "editor") {
    return next();
  }
  return res.status(403).json({
    error: "Editor, Manager, or Admin access required",
  });
}

export function isEditorRole(user) {
  return (
    String(user?.role || user?.role_name || "")
      .trim()
      .toLowerCase() === "editor"
  );
}

export async function assertEditorCanModifyRecord(
  qFn,
  { table, id, user, ownerColumn = "created_by" },
) {
  if (!isEditorRole(user)) return;
  const cleanId = String(id || "").trim();
  if (!/^\d+$/.test(cleanId)) return;
  const res = await qFn(
    `SELECT LOWER(COALESCE(r.name, '')) AS creator_role
       FROM ${table} t
       LEFT JOIN public.users u ON u.id = t.${ownerColumn}
       LEFT JOIN public.roles r ON r.id = u.role_id
      WHERE t.id = $1::bigint
      LIMIT 1`,
    [cleanId],
  );
  const creatorRole = String(res.rows?.[0]?.creator_role || "").trim();
  if (creatorRole === "admin" || creatorRole === "manager") {
    const err = new Error("Editors cannot modify or remove items created by an Admin or Manager.");
    err.status = 403;
    throw err;
  }
}

export async function assertEditorCanModifyRecords(
  qFn,
  { table, ids, user, ownerColumn = "created_by" },
) {
  if (!isEditorRole(user)) return;
  const cleanIds = Array.from(
    new Set(
      (Array.isArray(ids) ? ids : [])
        .map((x) => String(x || "").trim())
        .filter((x) => /^\d+$/.test(x)),
    ),
  );
  if (!cleanIds.length) return;
  const res = await qFn(
    `SELECT t.id::text AS id
       FROM ${table} t
       LEFT JOIN public.users u ON u.id = t.${ownerColumn}
       LEFT JOIN public.roles r ON r.id = u.role_id
      WHERE t.id = ANY($1::bigint[])
        AND LOWER(COALESCE(r.name, '')) IN ('admin', 'manager')
      LIMIT 1`,
    [cleanIds],
  );
  if (res.rows?.length) {
    const err = new Error("Editors cannot modify or remove items created by an Admin or Manager.");
    err.status = 403;
    throw err;
  }
}
