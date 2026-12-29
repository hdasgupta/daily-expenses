/**
 * @file frontend/src/lib/localDb.js
 * @description Local RDBMS cache layer. Uses native SQLite (@capacitor-community/sqlite) on Android when installed,
 * with a normalized IndexedDB fallback on Web/fallback so the exact same relational API works everywhere without breaking builds.
 * @exports getLocalDb, saveMasterCategories, saveMasterItems, getItemsByCategory, saveRecipeStockOutSnapshot, getRecipeStockOutSnapshot
 */

import { Capacitor } from "@capacitor/core";
import { getOfflineCache, setOfflineCache } from "./offlineCache";
import { getNativeRdbmsPlugin } from "./nativeRdbmsPlugin";

const DB_NAME = "daily_expenses_cache";
const IDB_ITEMS_KEY = "rdbms:items-by-cat";
const IDB_CATS_KEY = "rdbms:categories";

let sqliteInstance = null;
let dbInstance = null;
let initPromise = null;
let sqliteUnavailable = false;

export async function getLocalDb() {
  if (dbInstance) return dbInstance;
  if (sqliteUnavailable) return null;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      // 1a. Prefer async Android Jetpack Room Capacitor plugin (LocalRdbmsPlugin.kt)
      const nativePlugin = getNativeRdbmsPlugin();
      if (nativePlugin) {
        dbInstance = {
          async execute(sql) {
            const parts = String(sql || "")
              .split(";")
              .map((s) => s.trim())
              .filter(Boolean);
            if (!parts.length) return;
            await nativePlugin.executeBatch({
              statementsJson: JSON.stringify(parts.map((statement) => ({ statement, values: [] }))),
            });
          },
          async executeSet(statements = []) {
            await nativePlugin.executeBatch({
              statementsJson: JSON.stringify(statements || []),
            });
          },
          async run(sql, values = []) {
            await nativePlugin.runSql({
              sql: String(sql || ""),
              paramsJson: JSON.stringify(values || []),
            });
          },
          async query(sql, values = []) {
            const res = await nativePlugin.querySql({
              sql: String(sql || ""),
              paramsJson: JSON.stringify(values || []),
            });
            const raw = res?.rowsJson;
            const parsed = raw ? JSON.parse(raw) : [];
            return { values: Array.isArray(parsed) ? parsed : [] };
          },
        };
        return dbInstance;
      }

      // 1b. Legacy fallback: built-in Android WebView JS bridge (LocalRdbmsBridge.kt)
      const nativeBridge =
        typeof window !== "undefined" ? window.DailyExpensesLocalRdbms : null;
      if (nativeBridge && typeof nativeBridge.querySql === "function") {
        dbInstance = {
          async execute(sql) {
            const parts = String(sql || "")
              .split(";")
              .map((s) => s.trim())
              .filter(Boolean);
            for (const stmt of parts) {
              nativeBridge.runSql(stmt, "[]");
            }
          },
          async executeSet(statements = []) {
            nativeBridge.executeBatch(JSON.stringify(statements));
          },
          async run(sql, values = []) {
            nativeBridge.runSql(String(sql || ""), JSON.stringify(values || []));
          },
          async query(sql, values = []) {
            const raw = nativeBridge.querySql(String(sql || ""), JSON.stringify(values || []));
            const parsed = raw ? JSON.parse(raw) : [];
            return { values: Array.isArray(parsed) ? parsed : [] };
          },
        };
        return dbInstance;
      }

      if (!Capacitor.isNativePlatform()) {
        sqliteUnavailable = true;
        return null;
      }
      // 2. Fallback: dynamic import of @capacitor-community/sqlite if installed
      const mod = await import(/* @vite-ignore */ "@capacitor-community/sqlite");
      const { CapacitorSQLite, SQLiteConnection } = mod;
      if (!CapacitorSQLite || !SQLiteConnection) {
        sqliteUnavailable = true;
        return null;
      }

      sqliteInstance = new SQLiteConnection(CapacitorSQLite);
      const ret = await sqliteInstance.checkConnectionsConsistency();
      const isConn = (await sqliteInstance.isConnection(DB_NAME, false)).result;
      dbInstance =
        ret.result && isConn
          ? await sqliteInstance.retrieveConnection(DB_NAME, false)
          : await sqliteInstance.createConnection(DB_NAME, false, "no-encryption", 1, false);

      await dbInstance.open();
      await runMigrations(dbInstance);
      return dbInstance;
    } catch {
      sqliteUnavailable = true;
      return null;
    } finally {
      initPromise = null;
    }
  })();

  return initPromise;
}

async function runMigrations(db) {
  await db.execute(`
    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      show_in_inventory INTEGER DEFAULT 1,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS items (
      id INTEGER PRIMARY KEY,
      category_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      unit_id INTEGER,
      show_in_inventory INTEGER DEFAULT 1,
      latest_price_per_unit REAL,
      latest_total_cost REAL,
      latest_quantity REAL,
      latest_unit_name TEXT,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_items_category ON items(category_id);

    CREATE TABLE IF NOT EXISTS recipe_stock_out_snapshots (
      recipe_key TEXT NOT NULL,
      location_id TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL,
      snapshot_date TEXT,
      items_json TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (recipe_key, location_id, source)
    );

    CREATE TABLE IF NOT EXISTS api_cache (
      cache_key TEXT PRIMARY KEY,
      data_json TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS offline_jobs (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      id TEXT UNIQUE NOT NULL,
      method TEXT NOT NULL,
      path TEXT NOT NULL,
      body_json TEXT,
      resource_tag TEXT,
      temp_id TEXT,
      status TEXT DEFAULT 'pending',
      error_message TEXT,
      created_at INTEGER NOT NULL
    );
  `);
}

export async function saveMasterCategories(categories = []) {
  if (!Array.isArray(categories) || !categories.length) return;
  const now = Date.now();
  const db = await getLocalDb();
  if (db) {
    const statements = categories.map((c) => ({
      statement:
        "INSERT OR REPLACE INTO categories (id, name, show_in_inventory, updated_at) VALUES (?, ?, ?, ?)",
      values: [
        Number(c.id),
        String(c.name || ""),
        c.show_in_inventory === false ? 0 : 1,
        now,
      ],
    }));
    await db.executeSet(statements);
    return;
  }
  await setOfflineCache(IDB_CATS_KEY, categories);
}

export async function saveMasterItems(categoryId, items = []) {
  const catIdNum = Number(categoryId);
  if (!Number.isFinite(catIdNum) || !Array.isArray(items) || !items.length) return;
  const now = Date.now();
  const db = await getLocalDb();
  if (db) {
    const statements = items.map((it) => ({
      statement: `INSERT OR REPLACE INTO items
        (id, category_id, name, unit_id, show_in_inventory, latest_price_per_unit, latest_total_cost, latest_quantity, latest_unit_name, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      values: [
        Number(it.id),
        catIdNum,
        String(it.name || ""),
        it.unit_id != null ? Number(it.unit_id) : null,
        it.show_in_inventory === false ? 0 : 1,
        it.latest_price_per_unit != null ? Number(it.latest_price_per_unit) : null,
        it.latest_total_cost != null ? Number(it.latest_total_cost) : null,
        it.latest_quantity != null ? Number(it.latest_quantity) : null,
        it.latest_unit_name != null ? String(it.latest_unit_name) : null,
        now,
      ],
    }));
    await db.executeSet(statements);
    return;
  }

  const prevHit = await getOfflineCache(IDB_ITEMS_KEY);
  const byCat = prevHit?.data && typeof prevHit.data === "object" ? { ...prevHit.data } : {};
  byCat[String(catIdNum)] = items;
  await setOfflineCache(IDB_ITEMS_KEY, byCat);
}

export async function getItemsByCategory(categoryId) {
  const catIdNum = Number(categoryId);
  if (!Number.isFinite(catIdNum)) return [];
  const db = await getLocalDb();
  if (db) {
    const res = await db.query(
      "SELECT * FROM items WHERE category_id = ? AND show_in_inventory = 1 ORDER BY name ASC",
      [catIdNum],
    );
    return Array.isArray(res?.values) ? res.values : [];
  }
  const hit = await getOfflineCache(IDB_ITEMS_KEY);
  const list = hit?.data?.[String(catIdNum)];
  return Array.isArray(list) ? list.filter((it) => it.show_in_inventory !== false) : [];
}

export async function saveRecipeStockOutSnapshot({
  recipeName,
  locationId = "",
  source = "last_stock_out",
  snapshotDate = "",
  items = [],
}) {
  const key = String(recipeName || "").trim().toLowerCase();
  if (!key) return;
  const loc = String(locationId || "");
  const db = await getLocalDb();
  const payload = {
    source: source === "planned_stock_out" ? "recipe_planned" : "last_stock_out",
    date: String(snapshotDate || ""),
    items: Array.isArray(items) ? items : [],
  };

  if (db) {
    await db.run(
      `INSERT OR REPLACE INTO recipe_stock_out_snapshots
         (recipe_key, location_id, source, snapshot_date, items_json, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [key, loc, source, payload.date, JSON.stringify(payload.items), Date.now()],
    );
    return;
  }

  const cacheKey =
    source === "planned_stock_out"
      ? `inventory:recipe-planned-stock-out:${key}`
      : loc
        ? `inventory:recipe-last-stock-out:${key}:${loc}`
        : `inventory:recipe-last-stock-out:${key}`;
  await setOfflineCache(cacheKey, payload);
}

export async function getRecipeStockOutSnapshot(recipeName, locationId = "") {
  const key = String(recipeName || "").trim().toLowerCase();
  if (!key) return null;
  const loc = String(locationId || "");
  const db = await getLocalDb();

  if (db) {
    const res = await db.query(
      `SELECT source, snapshot_date, items_json
       FROM recipe_stock_out_snapshots
       WHERE recipe_key = ?
         AND (location_id = ? OR location_id = '')
       ORDER BY
         CASE
           WHEN source = 'last_stock_out' AND location_id = ? AND ? != '' THEN 1
           WHEN source = 'last_stock_out' AND location_id = '' THEN 2
           WHEN source = 'planned_stock_out' THEN 3
           ELSE 4
         END ASC
       LIMIT 1`,
      [key, loc, loc, loc],
    );
    const row = res?.values?.[0];
    if (!row) return null;
    try {
      const items = JSON.parse(row.items_json || "[]");
      return {
        source: row.source === "planned_stock_out" ? "recipe_planned" : "last_stock_out",
        date: row.snapshot_date,
        items: Array.isArray(items) ? items : [],
      };
    } catch {
      return null;
    }
  }

  const candidates = [
    loc ? `inventory:recipe-last-stock-out:${key}:${loc}` : null,
    `inventory:recipe-last-stock-out:${key}`,
    `inventory:recipe-planned-stock-out:${key}`,
  ].filter(Boolean);

  for (const ck of candidates) {
    const hit = await getOfflineCache(ck);
    if (Array.isArray(hit?.data?.items) && hit.data.items.length > 0) {
      return hit.data;
    }
  }
  return null;
}
