/**
 * @file backend/src/services/databaseBackup/backupRestoreOps.js
 * @description Backup ZIP export, reset PIN management, clean database (preserving admins), and ZIP restore.
 */

import bcrypt from "bcryptjs";
import { q, withTransaction } from "../../db/index.js";
import { env } from "../../config/env.js";
import { isStorageConfigured } from "../storageService.js";
import {
  BACKUP_FORMAT,
  BACKUP_VERSION,
  FOUR_DIGIT_PIN_RE,
  PRESERVED_RBAC_TABLES,
  RESET_PIN_SETTING_KEY,
  createHttpError,
  ensureAppSettingsTable,
  formatBackupTimestamp,
  getAdminRoleIds,
  getForeignKeyEdges,
  getTableColumns,
  getTableRowCounts,
  listPublicTables,
  quoteIdent,
  readResetPinRow,
  serializeValueForColumn,
  syncTableSequences,
  topoSortTables,
} from "./dbMetadataHelpers.js";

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


