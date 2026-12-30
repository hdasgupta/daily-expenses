/**
 * @file backend/src/services/databaseBackup/cloneTargetDb.js
 * @description Clones all public base tables and sequences to a target PostgreSQL database.
 */

import pg from "pg";
import { env } from "../../config/env.js";
import { q } from "../../db/index.js";
import {
  createHttpError,
  getForeignKeyEdges,
  getTableColumns,
  listPublicTables,
  quoteIdent,
  serializeValueForColumn,
  syncTableSequences,
  topoSortTables,
} from "./dbMetadataHelpers.js";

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


