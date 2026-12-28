/**
 * @file backend/src/controllers/eventsController.js
 * @description Admin-only audit events API & automatic mutation event logger.
 * @exports ensureAppEventsTable, recordMutationEvent, listEvents
 */

import { pool } from "../db/index.js";

let tableEnsured = false;

export async function ensureAppEventsTable() {
  if (tableEnsured) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS app_events (
      id BIGSERIAL PRIMARY KEY,
      event_date DATE NOT NULL DEFAULT CURRENT_DATE,
      user_id INTEGER,
      username TEXT,
      role TEXT,
      location_id INTEGER,
      location_name TEXT,
      action TEXT NOT NULL,
      table_name TEXT NOT NULL,
      record_id TEXT,
      method TEXT,
      path TEXT,
      summary TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_app_events_created_at ON app_events(created_at DESC, id DESC);
    CREATE INDEX IF NOT EXISTS idx_app_events_filters ON app_events(event_date, user_id, location_id, action);
  `);
  tableEnsured = true;
}

function inferAction(method) {
  const m = String(method || "").toUpperCase();
  if (m === "POST") return "ADD";
  if (m === "PUT" || m === "PATCH") return "MODIFY";
  if (m === "DELETE") return "DELETE";
  return "";
}

function inferTableName(cleanPath) {
  const seg = String(cleanPath || "")
    .replace(/^\/api\//, "/")
    .split("?")[0]
    .split("/")
    .filter(Boolean)[0];
  return seg || "general";
}

function extractLocationId(req) {
  const raw =
    req.body?.locationId ??
    req.body?.location_id ??
    req.query?.locationId ??
    req.query?.location_id ??
    null;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function extractEventDate(req) {
  const raw =
    req.body?.date ??
    req.body?.expenseDate ??
    req.body?.expense_date ??
    req.body?.purchaseDate ??
    req.body?.purchase_date ??
    req.body?.txnDate ??
    req.body?.txn_date ??
    req.body?.requestDate ??
    req.body?.request_date ??
    req.query?.date ??
    null;
  if (raw && /^\d{4}-\d{2}-\d{2}/.test(String(raw))) {
    return String(raw).slice(0, 10);
  }
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

function extractRecordId(req) {
  const parts = String(req.originalUrl || req.url || "")
    .split("?")[0]
    .split("/")
    .filter(Boolean);
  for (let i = parts.length - 1; i >= 0; i -= 1) {
    if (/^\d+$/.test(parts[i])) return parts[i];
  }
  if (req.body?.id != null) return String(req.body.id);
  return null;
}

export function eventAuditMiddleware(req, res, next) {
  const action = inferAction(req.method);
  if (!action) return next();

  const cleanPath = String(req.originalUrl || req.url || "").split("?")[0];
  // Skip auth/check/events/read-only utility POSTs
  if (
    cleanPath.includes("/auth/") ||
    cleanPath.includes("/check-anomalies") ||
    cleanPath.includes("/admin/events") ||
    cleanPath.includes("/raja/")
  ) {
    return next();
  }

  res.on("finish", () => {
    if (res.statusCode < 200 || res.statusCode >= 300) return;
    if (!req.user || !req.user.id) return;

    const userId = Number(req.user.id) || null;
    const username = req.user.username || req.user.name || req.user.email || `User #${userId}`;
    const role = req.user.role || "";
    const locationId = extractLocationId(req);
    const eventDate = extractEventDate(req);
    const tableName = inferTableName(cleanPath);
    const recordId = extractRecordId(req);
    const summary = `${action} on ${tableName}${recordId ? ` #${recordId}` : ""} (${req.method} ${cleanPath})`;

    void (async () => {
      try {
        await ensureAppEventsTable();
        let locationName = null;
        if (locationId) {
          const locRes = await pool
            .query("SELECT name FROM marketing_locations WHERE id = $1 LIMIT 1", [locationId])
            .catch(() => null);
          locationName = locRes?.rows?.[0]?.name || null;
        }
        await pool.query(
          `INSERT INTO app_events
            (event_date, user_id, username, role, location_id, location_name, action, table_name, record_id, method, path, summary)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
          [
            eventDate,
            userId,
            username,
            role,
            locationId,
            locationName,
            action,
            tableName,
            recordId,
            req.method,
            cleanPath,
            summary,
          ],
        );
      } catch {
        // Non-blocking audit log: never fail user requests
      }
    })();
  });

  next();
}

export async function listEvents(req, res, next) {
  try {
    await ensureAppEventsTable();
    const { userId, date, locationId, action } = req.query || {};
    const rawLimit = Number(req.query?.limit || 200);
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 1000) : 200;

    const where = [];
    const params = [];

    if (userId && /^\d+$/.test(String(userId))) {
      params.push(Number(userId));
      where.push(`user_id = $${params.length}`);
    }
    if (date && /^\d{4}-\d{2}-\d{2}$/.test(String(date))) {
      params.push(String(date));
      where.push(`event_date = $${params.length}`);
    }
    if (locationId && /^\d+$/.test(String(locationId))) {
      params.push(Number(locationId));
      where.push(`location_id = $${params.length}`);
    }
    if (action && ["ADD", "MODIFY", "DELETE"].includes(String(action).toUpperCase())) {
      params.push(String(action).toUpperCase());
      where.push(`action = $${params.length}`);
    }

    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    params.push(limit);

    const [eventsRes, usersRes, locsRes] = await Promise.all([
      pool.query(
        `SELECT id, event_date, user_id, username, role, location_id, location_name, action, table_name, record_id, method, path, summary, created_at
         FROM app_events
         ${whereSql}
         ORDER BY created_at DESC, id DESC
         LIMIT $${params.length}`,
        params,
      ),
      pool.query(
        `SELECT DISTINCT user_id AS id, COALESCE(username, 'User #' || user_id) AS name
         FROM app_events
         WHERE user_id IS NOT NULL
         ORDER BY name ASC`,
      ),
      pool.query(
        `SELECT DISTINCT location_id AS id, COALESCE(location_name, 'Location #' || location_id) AS name
         FROM app_events
         WHERE location_id IS NOT NULL
         ORDER BY name ASC`,
      ),
    ]);

    res.json({
      events: eventsRes.rows || [],
      users: usersRes.rows || [],
      locations: locsRes.rows || [],
    });
  } catch (err) {
    next(err);
  }
}
