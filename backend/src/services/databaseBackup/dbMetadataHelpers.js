/**
 * @file backend/src/services/databaseBackup/dbMetadataHelpers.js
 * @description Shared PostgreSQL introspection, topological FK sorting, value serialization, and PIN helpers.
 */

import { q } from "../../db/index.js";

export const PRESERVED_RBAC_TABLES = new Set(["roles", "permissions", "role_permissions", "app_settings"]);
export const RESET_PIN_SETTING_KEY = "database_reset_pin_hash";
export const FOUR_DIGIT_PIN_RE = /^\d{4}$/;

export async function ensureAppSettingsTable(client = { query: q }) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS public.app_settings (
      setting_key TEXT PRIMARY KEY,
      setting_value TEXT NOT NULL,
      updated_by BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
}

export async function readResetPinRow(client = { query: q }) {
  await ensureAppSettingsTable(client);
  const res = await client.query(
    `SELECT setting_value, updated_at
       FROM public.app_settings
      WHERE setting_key = $1
      LIMIT 1`,
    [RESET_PIN_SETTING_KEY],
  );
  return res.rows[0] || null;
}
export const BACKUP_FORMAT = "daily-expenses-db-backup";
export const BACKUP_VERSION = 1;
const INSERT_BATCH_SIZE = 200;

export function quoteIdent(name) {
  return `"${String(name).replace(/"/g, '""')}"`;
}

export function createHttpError(status, message, details = undefined) {
  const err = new Error(message);
  err.status = status;
  if (details !== undefined) err.details = details;
  return err;
}

export function formatBackupTimestamp() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(new Date());
  const pick = (type) => parts.find((p) => p.type === type)?.value || "00";
  return `${pick("year")}-${pick("month")}-${pick("day")}_${pick("hour")}${pick("minute")}${pick("second")}`;
}

export async function listPublicTables(client) {
  const res = await client.query(
    `SELECT table_name
       FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_type = 'BASE TABLE'
      ORDER BY table_name ASC`,
  );
  return res.rows.map((r) => r.table_name);
}

export async function getTableColumns(client, tableName) {
  const res = await client.query(
    `SELECT column_name, data_type, udt_name, is_identity
       FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = $1
      ORDER BY ordinal_position ASC`,
    [tableName],
  );
  return res.rows;
}

export async function getAdminRoleIds(client) {
  const res = await client.query(
    `SELECT id FROM public.roles WHERE LOWER(name) = 'admin' ORDER BY id ASC`,
  );
  return res.rows.map((r) => r.id);
}

export async function getForeignKeyEdges(client, tableNames) {
  const tableSet = new Set(tableNames);
  const res = await client.query(
    `SELECT
        src.relname AS child_table,
        tgt.relname AS parent_table
       FROM pg_constraint con
       JOIN pg_class src ON src.oid = con.conrelid
       JOIN pg_namespace src_ns ON src_ns.oid = src.relnamespace
       JOIN pg_class tgt ON tgt.oid = con.confrelid
       JOIN pg_namespace tgt_ns ON tgt_ns.oid = tgt.relnamespace
      WHERE con.contype = 'f'
        AND src_ns.nspname = 'public'
        AND tgt_ns.nspname = 'public'`,
  );
  const edges = [];
  for (const row of res.rows) {
    if (
      row.child_table !== row.parent_table &&
      tableSet.has(row.child_table) &&
      tableSet.has(row.parent_table)
    ) {
      edges.push({ child: row.child_table, parent: row.parent_table });
    }
  }
  return edges;
}

export function topoSortTables(tableNames, edges) {
  const parentsByChild = new Map();
  const childrenByParent = new Map();
  for (const name of tableNames) {
    parentsByChild.set(name, new Set());
    childrenByParent.set(name, new Set());
  }
  for (const { child, parent } of edges) {
    parentsByChild.get(child)?.add(parent);
    childrenByParent.get(parent)?.add(child);
  }

  const inDegree = new Map();
  for (const name of tableNames) {
    inDegree.set(name, parentsByChild.get(name).size);
  }

  const queue = tableNames.filter((n) => inDegree.get(n) === 0).sort();
  const ordered = [];
  const visited = new Set();

  while (queue.length > 0) {
    const current = queue.shift();
    if (visited.has(current)) continue;
    visited.add(current);
    ordered.push(current);

    for (const child of childrenByParent.get(current) || []) {
      const nextDeg = (inDegree.get(child) || 0) - 1;
      inDegree.set(child, nextDeg);
      if (nextDeg === 0) {
        queue.push(child);
      }
    }
    queue.sort();
  }

  // Append any cyclic tables deterministically so nothing is dropped.
  for (const name of tableNames) {
    if (!visited.has(name)) ordered.push(name);
  }
  return ordered;
}

export async function getTableRowCounts(client) {
  const tableNames = await listPublicTables(client);
  const tables = [];
  const nonEmptyTables = [];
  let totalDataRows = 0;
  let adminUserCount = 0;
  let nonAdminUserCount = 0;

  for (const tableName of tableNames) {
    const quoted = quoteIdent(tableName);
    if (tableName === "users") {
      const adminRes = await client.query(
        `SELECT COUNT(*)::int AS cnt
           FROM public.users u
           LEFT JOIN public.roles r ON r.id = u.role_id
          WHERE LOWER(COALESCE(r.name, '')) = 'admin'`,
      );
      const nonAdminRes = await client.query(
        `SELECT COUNT(*)::int AS cnt
           FROM public.users u
           LEFT JOIN public.roles r ON r.id = u.role_id
          WHERE LOWER(COALESCE(r.name, '')) <> 'admin'`,
      );
      adminUserCount = Number(adminRes.rows[0]?.cnt || 0);
      nonAdminUserCount = Number(nonAdminRes.rows[0]?.cnt || 0);
      totalDataRows += nonAdminUserCount;
      tables.push({
        table: tableName,
        rowCount: nonAdminUserCount,
        adminUserCount,
        totalRows: adminUserCount + nonAdminUserCount,
        preservedRbac: false,
      });
      if (nonAdminUserCount > 0) {
        nonEmptyTables.push({
          table: tableName,
          rowCount: nonAdminUserCount,
          note: "non-admin users",
        });
      }
      continue;
    }

    const res = await client.query(`SELECT COUNT(*)::int AS cnt FROM public.${quoted}`);
    const rowCount = Number(res.rows[0]?.cnt || 0);
    const preservedRbac = PRESERVED_RBAC_TABLES.has(tableName);
    if (!preservedRbac) {
      totalDataRows += rowCount;
      if (rowCount > 0) {
        nonEmptyTables.push({ table: tableName, rowCount });
      }
    }
    tables.push({
      table: tableName,
      rowCount,
      preservedRbac,
    });
  }

  return {
    tables,
    totalDataRows,
    adminUserCount,
    nonAdminUserCount,
    nonEmptyTables,
    isCleanForRestore: nonEmptyTables.length === 0,
  };
}


export function serializeValueForColumn(val, colMeta) {
  if (val === undefined) return null;
  if (val === null) return null;
  if (colMeta && (colMeta.data_type === "jsonb" || colMeta.data_type === "json")) {
    return typeof val === "string" ? val : JSON.stringify(val);
  }
  return val;
}

export async function syncTableSequences(client, tableName) {
  const columns = await getTableColumns(client, tableName);
  const quotedTable = `public.${quoteIdent(tableName)}`;
  for (const col of columns) {
    const seqRes = await client.query(`SELECT pg_get_serial_sequence($1, $2) AS seq_name`, [
      quotedTable,
      col.column_name,
    ]);
    const seqName = seqRes.rows[0]?.seq_name;
    if (!seqName) continue;
    const quotedCol = quoteIdent(col.column_name);
    const maxRes = await client.query(`SELECT MAX(${quotedCol}) AS max_val FROM ${quotedTable}`);
    const maxVal = maxRes.rows[0]?.max_val;
    if (maxVal === null || maxVal === undefined) {
      await client.query(`SELECT setval($1::regclass, 1, false)`, [seqName]);
    } else {
      await client.query(`SELECT setval($1::regclass, $2::bigint, true)`, [
        seqName,
        String(maxVal),
      ]);
    }
  }
}

