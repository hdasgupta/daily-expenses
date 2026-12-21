/**
 * @file backend/src/db/index.js
 * @description PostgreSQL database helper for Index.
 * @exports pool, q, checkDbConnection, withTransaction, initDb
 */

import pg from "pg";
import { env } from "../config/env.js";
import { schemaSql, transactionSql } from "../../scripts/sql/schemaSql.js";

const { Pool, types } = pg;

// Return PostgreSQL DATE columns (OID 1082) as YYYY-MM-DD strings rather than
// JavaScript Date objects so backend services and PDF builders never corrupt
// dates via Date.prototype.toString().slice(0, 10).
types.setTypeParser(1082, (value) => value);

export const pool = new Pool({
  connectionString: env.databaseUrl,
  options: "-c timezone=Asia/Kolkata",
  ssl: env.databaseUrl.includes("sslmode=require") ? { rejectUnauthorized: false } : undefined,
  // Vercel may create many short-lived instances concurrently. A large pool
  // per instance can exhaust the database connection limit and make pool.connect
  // time out during startup. Keep the serverless default small; allow an explicit
  // DB_POOL_MAX override when the database plan supports it.
  max: Number(process.env.DB_POOL_MAX || (process.env.VERCEL === "1" ? 2 : 10)),
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: Number(process.env.DB_CONNECTION_TIMEOUT_MS || 10000),
  statement_timeout: Number(process.env.DB_STATEMENT_TIMEOUT_MS || 30000),
});

pool.on("error", (error) => {
  console.error(
    JSON.stringify({
      event: "database_pool_error",
      message: error?.message || String(error),
      stack: error?.stack,
    }),
  );
});

const RETRYABLE_DB_CODES = new Set(["40P01", "40001"]);

function isRetryableDbError(error) {
  if (!error) return false;
  if (RETRYABLE_DB_CODES.has(error.code)) return true;
  return /deadlock detected/i.test(String(error.message || ""));
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function q(text, params = []) {
  const maxAttempts = 4;
  let lastError;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await pool.query(text, params);
    } catch (error) {
      lastError = error;
      if (!isRetryableDbError(error) || attempt === maxAttempts) {
        throw error;
      }
      const delayMs = 60 * 2 ** (attempt - 1) + Math.floor(Math.random() * 50);
      await sleep(delayMs);
    }
  }
  throw lastError;
}

export async function checkDbConnection() {
  const startedAt = Date.now();
  try {
    await pool.query("SELECT 1");
    return {
      ok: true,
      durationMs: Date.now() - startedAt,
    };
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "database_health_check_failed",
        durationMs: Date.now() - startedAt,
        message: error?.message || String(error),
      }),
    );
    return {
      ok: false,
      durationMs: Date.now() - startedAt,
      error: error?.message || String(error),
    };
  }
}

export async function withTransaction(work) {
  const maxAttempts = 3;
  let lastError;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const client = await pool.connect();
    try {
      await client.query(transactionSql.begin);
      const result = await work(client);
      await client.query(transactionSql.commit);
      return result;
    } catch (error) {
      await client.query(transactionSql.rollback).catch(() => {});
      lastError = error;
      if (!isRetryableDbError(error) || attempt === maxAttempts) {
        throw error;
      }
      const delayMs = 75 * 2 ** (attempt - 1) + Math.floor(Math.random() * 60);
      await sleep(delayMs);
    } finally {
      client.release();
    }
  }
  throw lastError;
}

export async function initDb() {
  await q(schemaSql);
}
