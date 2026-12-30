/**
 * @file backend/src/services/databaseBackupService.js
 * @description Dynamic PostgreSQL backup, clean (preserving admin users and system tables), encrypted 4-digit reset PIN management (bcrypt in app_settings), and foreign-key-ordered ZIP restore service.
 * @exports getDatabaseBackupStatus, setDatabaseResetPin, buildDatabaseBackupZip, cleanDatabaseKeepingAdmin, restoreDatabaseFromBackupZip
 */

import bcrypt from "bcryptjs";
import pg from "pg";
import { HeadBucketCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { env } from "../config/env.js";
import { q, withTransaction } from "../db/index.js";
import {
  deleteObject,
  getObjectBuffer,
  headObjectMeta,
  isStorageConfigured,
  listAllObjects,
} from "./storageService.js";

const PRESERVED_RBAC_TABLES = new Set(["roles", "permissions", "role_permissions", "app_settings"]);
const RESET_PIN_SETTING_KEY = "database_reset_pin_hash";
const FOUR_DIGIT_PIN_RE = /^\d{4}$/;

async function ensureAppSettingsTable(client = { query: q }) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS public.app_settings (
      setting_key TEXT PRIMARY KEY,
      setting_value TEXT NOT NULL,
      updated_by BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
}

async function readResetPinRow(client = { query: q }) {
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
const BACKUP_FORMAT = "daily-expenses-db-backup";
const BACKUP_VERSION = 1;
const INSERT_BATCH_SIZE = 200;

function quoteIdent(name) {
  return `"${String(name).replace(/"/g, '""')}"`;
}

function createHttpError(status, message, details = undefined) {
  const err = new Error(message);
  err.status = status;
  if (details !== undefined) err.details = details;
  return err;
}

function formatBackupTimestamp() {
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

async function listPublicTables(client) {
  const res = await client.query(
    `SELECT table_name
       FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_type = 'BASE TABLE'
      ORDER BY table_name ASC`,
  );
  return res.rows.map((r) => r.table_name);
}

async function getTableColumns(client, tableName) {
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

async function getAdminRoleIds(client) {
  const res = await client.query(
    `SELECT id FROM public.roles WHERE LOWER(name) = 'admin' ORDER BY id ASC`,
  );
  return res.rows.map((r) => r.id);
}

async function getForeignKeyEdges(client, tableNames) {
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

function topoSortTables(tableNames, edges) {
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

async function getTableRowCounts(client) {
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

export async function getDatabaseBackupStatus() {
  const [counts, pinRow] = await Promise.all([
    getTableRowCounts({ query: q }),
    readResetPinRow({ query: q }),
  ]);
  return {
    ...counts,
    hasResetPin: Boolean(pinRow?.setting_value),
    resetPinUpdatedAt: pinRow?.updated_at || null,
    storage: {
      configured: isStorageConfigured(),
      bucket: env.s3Bucket || "",
      endpoint: env.s3Endpoint || "",
      region: env.s3Region || "us-east-2",
    },
  };
}

export async function setDatabaseResetPin({ currentPin, newPin, updatedBy = null }) {
  const cleanNewPin = String(newPin || "").trim();
  if (!FOUR_DIGIT_PIN_RE.test(cleanNewPin)) {
    throw createHttpError(400, "Reset PIN must be exactly 4 digits.");
  }

  const existing = await readResetPinRow({ query: q });
  if (existing?.setting_value) {
    const cleanCurrent = String(currentPin || "").trim();
    if (!FOUR_DIGIT_PIN_RE.test(cleanCurrent)) {
      throw createHttpError(400, "Enter your current 4-digit reset PIN.");
    }
    const matches = await bcrypt.compare(cleanCurrent, existing.setting_value);
    if (!matches) {
      throw createHttpError(403, "Current reset PIN is incorrect.");
    }
  }

  const pinHash = await bcrypt.hash(cleanNewPin, 12);
  const res = await q(
    `INSERT INTO public.app_settings (setting_key, setting_value, updated_by, updated_at)
     VALUES ($1, $2, $3, now())
     ON CONFLICT (setting_key)
     DO UPDATE SET
       setting_value = EXCLUDED.setting_value,
       updated_by = EXCLUDED.updated_by,
       updated_at = now()
     RETURNING updated_at`,
    [RESET_PIN_SETTING_KEY, pinHash, updatedBy || null],
  );

  return {
    hasResetPin: true,
    resetPinUpdatedAt: res.rows[0]?.updated_at || new Date().toISOString(),
  };
}

export async function buildDatabaseBackupZip({ createdBy } = {}) {
  const { default: JSZip } = await import("jszip");
  const zip = new JSZip();

  const tableNames = await listPublicTables({ query: q });
  const edges = await getForeignKeyEdges({ query: q }, tableNames);
  const tableOrder = topoSortTables(tableNames, edges);

  const manifestTables = {};
  let totalRows = 0;

  for (const tableName of tableOrder) {
    const columns = await getTableColumns({ query: q }, tableName);
    const colNames = columns.map((c) => c.column_name);
    const quoted = quoteIdent(tableName);

    let rows;
    if (tableName === "users") {
      const res = await q(
        `SELECT u.*
           FROM public.users u
           LEFT JOIN public.roles r ON r.id = u.role_id
          WHERE LOWER(COALESCE(r.name, '')) <> 'admin'
          ORDER BY u.id ASC`,
      );
      rows = res.rows;
    } else {
      const res = await q(`SELECT * FROM public.${quoted}`);
      rows = res.rows;
    }

    totalRows += rows.length;
    manifestTables[tableName] = {
      rowCount: rows.length,
      columns: colNames,
      preservedRbac: PRESERVED_RBAC_TABLES.has(tableName),
    };
    zip.file(`tables/${tableName}.json`, JSON.stringify(rows));
  }

  const manifest = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    createdAt: new Date().toISOString(),
    createdBy: createdBy || null,
    excludedAdminUsers: true,
    tableOrder,
    tableCount: tableOrder.length,
    totalRows,
    tables: manifestTables,
  };

  zip.file("manifest.json", JSON.stringify(manifest, null, 2));

  const buffer = await zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });

  return {
    buffer,
    filename: `daily-expenses-backup-${formatBackupTimestamp()}.zip`,
    tableCount: tableOrder.length,
    totalRows,
  };
}

export async function cleanDatabaseKeepingAdmin({ adminUserId, resetPin }) {
  const pinRow = await readResetPinRow({ query: q });
  if (!pinRow?.setting_value) {
    throw createHttpError(400, "Set a 4-digit reset PIN first before cleaning the database.");
  }
  const cleanPin = String(resetPin || "").trim();
  if (!FOUR_DIGIT_PIN_RE.test(cleanPin)) {
    throw createHttpError(400, "Enter a valid 4-digit reset PIN.");
  }
  const pinMatches = await bcrypt.compare(cleanPin, pinRow.setting_value);
  if (!pinMatches) {
    throw createHttpError(403, "Invalid 4-digit reset PIN.");
  }

  return withTransaction(async (client) => {
    const tableNames = await listPublicTables(client);
    const tablesToTruncate = tableNames.filter(
      (name) => name !== "users" && !PRESERVED_RBAC_TABLES.has(name),
    );

    if (tablesToTruncate.length > 0) {
      const quotedList = tablesToTruncate.map((name) => `public.${quoteIdent(name)}`).join(", ");
      await client.query(`TRUNCATE TABLE ${quotedList} RESTART IDENTITY CASCADE`);
    }

    const deleteParams = [];
    let whereClause = `role_id NOT IN (SELECT id FROM public.roles WHERE LOWER(name) = 'admin')`;
    if (adminUserId !== undefined && adminUserId !== null && /^\d+$/.test(String(adminUserId))) {
      deleteParams.push(String(adminUserId));
      whereClause = `id <> $1::bigint AND ${whereClause}`;
    }

    const deletedUsersRes = await client.query(
      `DELETE FROM public.users WHERE ${whereClause}`,
      deleteParams,
    );

    // Ensure the users sequence stays ahead of the remaining admin user IDs.
    await syncTableSequences(client, "users");

    const remainingRes = await client.query(`SELECT COUNT(*)::int AS cnt FROM public.users`);

    return {
      truncatedTables: tablesToTruncate.length,
      deletedUsers: Number(deletedUsersRes.rowCount || 0),
      remainingAdminUsers: Number(remainingRes.rows[0]?.cnt || 0),
    };
  });
}

function serializeValueForColumn(val, colMeta) {
  if (val === undefined) return null;
  if (val === null) return null;
  if (colMeta && (colMeta.data_type === "jsonb" || colMeta.data_type === "json")) {
    return typeof val === "string" ? val : JSON.stringify(val);
  }
  return val;
}

async function syncTableSequences(client, tableName) {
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

export async function restoreDatabaseFromBackupZip(zipBuffer) {
  if (!zipBuffer || !zipBuffer.length) {
    throw createHttpError(400, "Please upload a valid backup ZIP file.");
  }

  const { default: JSZip } = await import("jszip");
  let zip;
  try {
    zip = await JSZip.loadAsync(zipBuffer);
  } catch {
    throw createHttpError(400, "Uploaded file is not a valid ZIP archive.");
  }

  const manifestEntry = zip.file("manifest.json");
  if (!manifestEntry) {
    throw createHttpError(400, "Backup ZIP is missing manifest.json.");
  }

  let manifest;
  try {
    manifest = JSON.parse(await manifestEntry.async("string"));
  } catch {
    throw createHttpError(400, "manifest.json inside backup ZIP is invalid JSON.");
  }

  if (manifest?.format !== BACKUP_FORMAT || Number(manifest?.version) !== BACKUP_VERSION) {
    throw createHttpError(400, "Unsupported or unrecognized backup archive format.");
  }

  return withTransaction(async (client) => {
    const status = await getTableRowCounts(client);
    if (!status.isCleanForRestore) {
      const summary = status.nonEmptyTables
        .slice(0, 8)
        .map((t) => `${t.table} (${t.rowCount})`)
        .join(", ");
      const extra =
        status.nonEmptyTables.length > 8 ? ` and ${status.nonEmptyTables.length - 8} more` : "";
      throw createHttpError(
        409,
        `Restore blocked: database is not empty. Clean all data first (only admin user may remain). Non-empty: ${summary}${extra}.`,
        { nonEmptyTables: status.nonEmptyTables },
      );
    }

    const currentTables = await listPublicTables(client);
    const currentTableSet = new Set(currentTables);
    const edges = await getForeignKeyEdges(client, currentTables);
    const insertOrder = topoSortTables(currentTables, edges);

    const adminRoleIds = new Set((await getAdminRoleIds(client)).map((id) => String(id)));

    let restoredTables = 0;
    let totalRowsRestored = 0;
    const skippedTables = [];
    const restoredTableNames = [];

    for (const tableName of insertOrder) {
      const entry = zip.file(`tables/${tableName}.json`);
      if (!entry) {
        if (!PRESERVED_RBAC_TABLES.has(tableName)) {
          skippedTables.push(tableName);
        }
        continue;
      }

      let rows;
      try {
        rows = JSON.parse(await entry.async("string"));
      } catch {
        throw createHttpError(400, `Invalid JSON data for table "${tableName}".`);
      }

      if (!Array.isArray(rows) || rows.length === 0) {
        continue;
      }

      // Never overwrite or duplicate admin users during restore.
      if (tableName === "users") {
        rows = rows.filter((row) => !adminRoleIds.has(String(row?.role_id)));
        if (rows.length === 0) continue;
      }

      const colMetaList = await getTableColumns(client, tableName);
      const colMetaMap = new Map(colMetaList.map((c) => [c.column_name, c]));
      const backupCols = Object.keys(rows[0]).filter((c) => colMetaMap.has(c));
      if (backupCols.length === 0) continue;

      const hasIdentityCol = backupCols.some((c) => colMetaMap.get(c)?.is_identity === "YES");
      const quotedTable = `public.${quoteIdent(tableName)}`;
      const quotedCols = backupCols.map(quoteIdent).join(", ");
      const overrideClause = hasIdentityCol ? " OVERRIDING SYSTEM VALUE" : "";
      const conflictClause =
        PRESERVED_RBAC_TABLES.has(tableName) || tableName === "users"
          ? " ON CONFLICT DO NOTHING"
          : "";

      let tableInserted = 0;
      for (let i = 0; i < rows.length; i += INSERT_BATCH_SIZE) {
        const batch = rows.slice(i, i + INSERT_BATCH_SIZE);
        const params = [];
        const valueTuples = batch.map((row) => {
          const placeholders = backupCols.map((col) => {
            params.push(serializeValueForColumn(row[col], colMetaMap.get(col)));
            return `$${params.length}`;
          });
          return `(${placeholders.join(", ")})`;
        });

        const sql = `INSERT INTO ${quotedTable} (${quotedCols})${overrideClause} VALUES ${valueTuples.join(", ")}${conflictClause}`;
        const res = await client.query(sql, params);
        tableInserted += Number(res.rowCount || 0);
      }

      restoredTables += 1;
      totalRowsRestored += tableInserted;
      restoredTableNames.push(tableName);
    }

    for (const tableName of restoredTableNames) {
      if (currentTableSet.has(tableName)) {
        await syncTableSequences(client, tableName);
      }
    }

    return {
      restoredTables,
      totalRowsRestored,
      skippedTables,
    };
  });
}


function parsePgConnectionConfig({ connectionUrl, username, password, ssl }) {
  const rawUrl = String(connectionUrl || "").trim();
  if (!rawUrl) {
    throw createHttpError(400, "Target PostgreSQL connection URL is required.");
  }

  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw createHttpError(
      400,
      "Invalid PostgreSQL URL. Expected format: postgresql://user:password@host:5432/database",
    );
  }

  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw createHttpError(400, "Connection URL must start with postgres:// or postgresql://");
  }

  const host = String(parsed.hostname || "").trim();
  const port = parsed.port ? Number(parsed.port) : 5432;
  const database = decodeURIComponent(String(parsed.pathname || "").replace(/^\/+/, "").trim());
  const resolvedUser =
    String(username || "").trim() || decodeURIComponent(String(parsed.username || "").trim());
  const resolvedPassword =
    password !== undefined && password !== null && String(password) !== ""
      ? String(password)
      : decodeURIComponent(String(parsed.password || ""));

  if (!host || !database) {
    throw createHttpError(400, "Target PostgreSQL URL must include a valid host and database name.");
  }

  const sslMode = String(ssl || "auto").trim().toLowerCase();
  const urlSslMode = String(parsed.searchParams.get("sslmode") || "").trim().toLowerCase();
  const isLocalHost = host === "localhost" || host === "127.0.0.1" || host === "::1";

  let sslOption = false;
  if (sslMode === "disable" || urlSslMode === "disable") {
    sslOption = false;
  } else if (sslMode === "require" || urlSslMode === "require" || urlSslMode === "verify-full" || !isLocalHost) {
    sslOption = { rejectUnauthorized: false };
  }

  return {
    clientConfig: {
      host,
      port: Number.isFinite(port) && port > 0 ? port : 5432,
      database,
      user: resolvedUser || undefined,
      password: resolvedPassword || undefined,
      ssl: sslOption,
      connectionTimeoutMillis: 15000,
      statement_timeout: 120000,
    },
    targetSummary: {
      host,
      port: Number.isFinite(port) && port > 0 ? port : 5432,
      database,
      user: resolvedUser || "",
    },
  };
}

function isSameDatabaseAsSource(targetSummary) {
  const sourceUrl = String(process.env.DATABASE_URL || "").trim();
  if (!sourceUrl) return false;
  try {
    const src = new URL(sourceUrl);
    const srcHost = String(src.hostname || "").trim().toLowerCase();
    const srcPort = src.port ? Number(src.port) : 5432;
    const srcDb = decodeURIComponent(String(src.pathname || "").replace(/^\/+/, "").trim()).toLowerCase();
    return (
      srcHost === String(targetSummary.host || "").toLowerCase() &&
      srcPort === Number(targetSummary.port || 5432) &&
      srcDb === String(targetSummary.database || "").toLowerCase()
    );
  } catch {
    return false;
  }
}

async function getSourceSequences() {
  const res = await q(
    `SELECT c.relname AS seq_name
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relkind = 'S'
      ORDER BY c.relname ASC`,
  );
  return res.rows.map((r) => r.seq_name);
}

async function getSourceTableDdlParts(tableName) {
  const colsRes = await q(
    `SELECT
        a.attname AS column_name,
        pg_catalog.format_type(a.atttypid, a.atttypmod) AS formatted_type,
        a.attnotnull AS not_null,
        a.attidentity AS att_identity,
        pg_catalog.pg_get_expr(ad.adbin, ad.adrelid) AS column_default
       FROM pg_catalog.pg_attribute a
       JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
       JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
       LEFT JOIN pg_catalog.pg_attrdef ad ON ad.adrelid = a.attrelid AND ad.adnum = a.attnum
      WHERE n.nspname = 'public'
        AND c.relname = $1
        AND a.attnum > 0
        AND NOT a.attisdropped
      ORDER BY a.attnum ASC`,
    [tableName],
  );

  const consRes = await q(
    `SELECT
        con.conname AS constraint_name,
        con.contype AS constraint_type,
        pg_catalog.pg_get_constraintdef(con.oid, true) AS constraint_def
       FROM pg_catalog.pg_constraint con
       JOIN pg_catalog.pg_class c ON c.oid = con.conrelid
       JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relname = $1
      ORDER BY con.contype ASC, con.conname ASC`,
    [tableName],
  );

  const idxRes = await q(
    `SELECT
        i.relname AS index_name,
        pg_catalog.pg_get_indexdef(ix.indexrelid) AS index_def
       FROM pg_catalog.pg_index ix
       JOIN pg_catalog.pg_class t ON t.oid = ix.indrelid
       JOIN pg_catalog.pg_class i ON i.oid = ix.indexrelid
       JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace
      WHERE n.nspname = 'public'
        AND t.relname = $1
        AND NOT ix.indisprimary
        AND NOT EXISTS (
          SELECT 1
            FROM pg_catalog.pg_constraint con
           WHERE con.conindid = ix.indexrelid
        )
      ORDER BY i.relname ASC`,
    [tableName],
  );

  const columnDefs = colsRes.rows.map((col) => {
    const parts = [quoteIdent(col.column_name), col.formatted_type];
    if (col.att_identity === "a") {
      parts.push("GENERATED ALWAYS AS IDENTITY");
    } else if (col.att_identity === "d") {
      parts.push("GENERATED BY DEFAULT AS IDENTITY");
    } else if (col.column_default !== null && col.column_default !== undefined) {
      parts.push(`DEFAULT ${col.column_default}`);
    }
    if (col.not_null) {
      parts.push("NOT NULL");
    }
    return parts.join(" ");
  });

  const inlineConstraints = [];
  const foreignKeyConstraints = [];
  for (const con of consRes.rows) {
    if (con.constraint_type === "f") {
      foreignKeyConstraints.push({
        name: con.constraint_name,
        def: con.constraint_def,
      });
    } else if (con.constraint_type === "p" || con.constraint_type === "u" || con.constraint_type === "c") {
      inlineConstraints.push(`CONSTRAINT ${quoteIdent(con.constraint_name)} ${con.constraint_def}`);
    }
  }

  const createSql = `CREATE TABLE public.${quoteIdent(tableName)} (\n  ${[
    ...columnDefs,
    ...inlineConstraints,
  ].join(",\n  ")}\n)`;

  return {
    createSql,
    foreignKeyConstraints,
    indexes: idxRes.rows,
  };
}

export async function cloneDatabaseToTarget({ connectionUrl, username, password, ssl = "auto" }) {
  const { clientConfig, targetSummary } = parsePgConnectionConfig({
    connectionUrl,
    username,
    password,
    ssl,
  });

  if (isSameDatabaseAsSource(targetSummary)) {
    throw createHttpError(
      400,
      "Target database matches the current source database. Please provide a different target database.",
    );
  }

  const startedAt = Date.now();
  const targetClient = new pg.Client(clientConfig);

  try {
    await targetClient.connect();
  } catch (err) {
    throw createHttpError(
      400,
      `Could not connect to target PostgreSQL database: ${err?.message || "Connection failed"}`,
    );
  }

  try {
    // 1. Drop all existing tables in target database (public schema)
    const targetTables = await listPublicTables(targetClient);
    const droppedTables = [];
    for (const tableName of targetTables) {
      await targetClient.query(`DROP TABLE IF EXISTS public.${quoteIdent(tableName)} CASCADE`);
      droppedTables.push(tableName);
    }

    // 2. Create all sequences from source in target database
    const sourceSequences = await getSourceSequences();
    for (const seqName of sourceSequences) {
      await targetClient.query(`CREATE SEQUENCE IF NOT EXISTS public.${quoteIdent(seqName)}`);
    }

    // 3. Introspect source tables in FK topological order
    const sourceTables = await listPublicTables({ query: q });
    const edges = await getForeignKeyEdges({ query: q }, sourceTables);
    const orderedTables = topoSortTables(sourceTables, edges);

    const ddlByTable = new Map();
    const tableReports = [];
    let succeededTables = 0;
    let failedTables = 0;
    let totalSourceRows = 0;
    let totalLoadedRows = 0;

    // 4. Create each table and load all rows from source to target
    for (const tableName of orderedTables) {
      const tableStart = Date.now();
      let sourceRowsCount = 0;
      let loadedRowsCount = 0;

      try {
        const ddl = await getSourceTableDdlParts(tableName);
        ddlByTable.set(tableName, ddl);

        await targetClient.query(ddl.createSql);

        const colMetaList = await getTableColumns({ query: q }, tableName);
        const colNames = colMetaList.map((c) => c.column_name);
        const colMetaMap = new Map(colMetaList.map((c) => [c.column_name, c]));

        const dataRes = await q(`SELECT * FROM public.${quoteIdent(tableName)}`);
        const rows = dataRes.rows || [];
        sourceRowsCount = rows.length;
        totalSourceRows += sourceRowsCount;

        if (rows.length > 0 && colNames.length > 0) {
          const hasIdentityCol = colMetaList.some((c) => c.is_identity === "YES");
          const quotedTable = `public.${quoteIdent(tableName)}`;
          const quotedCols = colNames.map(quoteIdent).join(", ");
          const overrideClause = hasIdentityCol ? " OVERRIDING SYSTEM VALUE" : "";

          for (let i = 0; i < rows.length; i += INSERT_BATCH_SIZE) {
            const batch = rows.slice(i, i + INSERT_BATCH_SIZE);
            const params = [];
            const valueTuples = batch.map((row) => {
              const placeholders = colNames.map((col) => {
                params.push(serializeValueForColumn(row[col], colMetaMap.get(col)));
                return `$${params.length}`;
              });
              return `(${placeholders.join(", ")})`;
            });

            const insertSql = `INSERT INTO ${quotedTable} (${quotedCols})${overrideClause} VALUES ${valueTuples.join(", ")}`;
            const insertRes = await targetClient.query(insertSql, params);
            loadedRowsCount += Number(insertRes.rowCount || 0);
          }
        }

        await syncTableSequences(targetClient, tableName);

        totalLoadedRows += loadedRowsCount;
        succeededTables += 1;
        tableReports.push({
          table: tableName,
          sourceRows: sourceRowsCount,
          loadedRows: loadedRowsCount,
          status: "success",
          durationMs: Date.now() - tableStart,
          error: null,
        });
      } catch (err) {
        failedTables += 1;
        tableReports.push({
          table: tableName,
          sourceRows: sourceRowsCount,
          loadedRows: loadedRowsCount,
          status: "failed",
          durationMs: Date.now() - tableStart,
          error: err?.message || "Failed to clone table",
        });
      }
    }

    // 5. Recreate secondary indexes and foreign keys on target
    const constraintWarnings = [];
    for (const tableName of orderedTables) {
      const ddl = ddlByTable.get(tableName);
      if (!ddl) continue;

      for (const idx of ddl.indexes) {
        try {
          await targetClient.query(idx.index_def);
        } catch (err) {
          constraintWarnings.push(`Index ${idx.index_name} on ${tableName}: ${err?.message || "failed"}`);
        }
      }

      for (const fk of ddl.foreignKeyConstraints) {
        try {
          await targetClient.query(
            `ALTER TABLE public.${quoteIdent(tableName)} ADD CONSTRAINT ${quoteIdent(fk.name)} ${fk.def}`,
          );
        } catch (err) {
          constraintWarnings.push(`FK ${fk.name} on ${tableName}: ${err?.message || "failed"}`);
        }
      }
    }

    return {
      target: targetSummary,
      droppedTablesCount: droppedTables.length,
      droppedTables,
      totalTables: orderedTables.length,
      succeededTables,
      failedTables,
      totalSourceRows,
      totalLoadedRows,
      durationMs: Date.now() - startedAt,
      constraintWarnings,
      tables: tableReports,
    };
  } finally {
    await targetClient.end().catch(() => {});
  }
}


function isValidHttpEndpoint(value) {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export async function moveProofsToNewBucket({
  targetBucket,
  targetEndpoint,
  targetRegion,
  targetAccessKeyId,
  targetSecretAccessKey,
  deleteFromSource = true,
  prefix = "",
}) {
  if (!isStorageConfigured()) {
    throw createHttpError(400, "Current source S3-compatible storage is not configured.");
  }

  const cleanBucket = String(targetBucket || "").trim();
  if (!cleanBucket) {
    throw createHttpError(400, "Target bucket name is required.");
  }
  if (
    cleanBucket.includes("/") ||
    /\s/.test(cleanBucket) ||
    /^https?:/i.test(cleanBucket)
  ) {
    throw createHttpError(
      400,
      "Target bucket name must be a plain bucket name without http(s)://, slashes, or spaces.",
    );
  }

  const rawEndpoint = String(targetEndpoint || "").trim();
  const resolvedEndpoint = rawEndpoint || env.s3Endpoint || "";
  if (resolvedEndpoint && !isValidHttpEndpoint(resolvedEndpoint)) {
    throw createHttpError(400, "Target S3 endpoint must be a valid http:// or https:// URL.");
  }

  const resolvedRegion = String(targetRegion || "").trim() || env.s3Region || "us-east-2";
  const resolvedAccessKeyId = String(targetAccessKeyId || "").trim() || env.s3AccessKeyId || "";
  const resolvedSecretAccessKey =
    targetSecretAccessKey !== undefined &&
    targetSecretAccessKey !== null &&
    String(targetSecretAccessKey).trim() !== ""
      ? String(targetSecretAccessKey).trim()
      : env.s3SecretAccessKey || "";

  if (!resolvedAccessKeyId || !resolvedSecretAccessKey) {
    throw createHttpError(400, "Target S3 access key ID and secret access key are required.");
  }

  const sameEndpoint =
    String(resolvedEndpoint || "").replace(/\/+$/, "").toLowerCase() ===
    String(env.s3Endpoint || "").replace(/\/+$/, "").toLowerCase();
  if (sameEndpoint && cleanBucket === String(env.s3Bucket || "").trim()) {
    throw createHttpError(
      400,
      "Target bucket matches the current source bucket. Please provide a different bucket.",
    );
  }

  const targetClient = new S3Client({
    region: resolvedRegion,
    endpoint: resolvedEndpoint || undefined,
    forcePathStyle: Boolean(resolvedEndpoint),
    credentials: {
      accessKeyId: resolvedAccessKeyId,
      secretAccessKey: resolvedSecretAccessKey,
    },
  });

  try {
    await targetClient.send(new HeadBucketCommand({ Bucket: cleanBucket }));
  } catch (err) {
    throw createHttpError(
      400,
      `Could not access target bucket "${cleanBucket}": ${err?.message || "Bucket not found or access denied"}`,
    );
  }

  const startedAt = Date.now();
  const cleanPrefix = String(prefix || "").trim();
  const shouldDelete = deleteFromSource !== false;
  const sourceObjects = await listAllObjects(cleanPrefix);

  const objectReports = [];
  let succeededCount = 0;
  let failedCount = 0;
  let deletedCount = 0;
  let totalBytes = 0;

  for (const obj of sourceObjects) {
    const itemStart = Date.now();
    const key = obj.key;
    const size = Number(obj.size || 0);
    try {
      const [meta, buffer] = await Promise.all([headObjectMeta(key), getObjectBuffer(key)]);
      const contentType =
        meta?.contentType ||
        (key.toLowerCase().endsWith(".pdf") ? "application/pdf" : "application/octet-stream");

      await targetClient.send(
        new PutObjectCommand({
          Bucket: cleanBucket,
          Key: key,
          Body: buffer,
          ContentType: contentType,
        }),
      );

      let deletedFromSource = false;
      let deleteWarning = null;
      if (shouldDelete) {
        try {
          await deleteObject(key);
          deletedFromSource = true;
          deletedCount += 1;
        } catch (delErr) {
          deleteWarning = `Copied to target, but failed to delete from source: ${delErr?.message || "delete failed"}`;
        }
      }

      totalBytes += buffer.length || size;
      succeededCount += 1;
      objectReports.push({
        key,
        size: buffer.length || size,
        status: shouldDelete ? (deletedFromSource ? "moved" : "copied_warn") : "copied",
        deletedFromSource,
        durationMs: Date.now() - itemStart,
        error: deleteWarning,
      });
    } catch (err) {
      failedCount += 1;
      objectReports.push({
        key,
        size,
        status: "failed",
        deletedFromSource: false,
        durationMs: Date.now() - itemStart,
        error: err?.message || "Transfer failed",
      });
    }
  }

  return {
    source: {
      bucket: env.s3Bucket || "",
      endpoint: env.s3Endpoint || "",
      region: env.s3Region || "us-east-2",
    },
    target: {
      bucket: cleanBucket,
      endpoint: resolvedEndpoint || "",
      region: resolvedRegion,
    },
    deleteFromSource: shouldDelete,
    prefix: cleanPrefix,
    totalObjects: sourceObjects.length,
    succeededCount,
    failedCount,
    deletedCount,
    totalBytes,
    durationMs: Date.now() - startedAt,
    objects: objectReports,
  };
}
