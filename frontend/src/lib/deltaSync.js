/**
 * @file frontend/src/lib/deltaSync.js
 * @description Monotonic cursor-based delta sync client. Pulls only inserted, updated, and
 * soft-deleted rows since the device's last cursor via GET /sync/delta?since=<timestamp>,
 * upserts/purges them directly in Jetpack Room (daily_expenses_local.db) on Android,
 * and surgically patches or invalidates affected offline caches.
 * @exports DELTA_SYNC_EVENT, getDeltaCursor, setDeltaCursor, seedDeltaCursorFromServer, syncDeltaOnReconnect
 */

import { api } from "./api";
import { invalidateCacheForMutation } from "./apiCache";
import { getOfflineCache, invalidateOfflineCacheForMutation, setOfflineCache } from "./offlineCache";
import { getNativeRdbmsPlugin } from "./nativeRdbmsPlugin";

export const DELTA_SYNC_EVENT = "app:delta-synced";
const CURSOR_KEY = "sync:delta_cursor";

const TABLE_TO_API_PATH = {
  expenses: "/expenses",
  marketing_list_items: "/marketing-list",
  inventory_balances: "/inventory",
  inventory_transactions: "/inventory",
  food_chart_entries: "/diet-chart",
};

export async function getDeltaCursor() {
  const plugin = getNativeRdbmsPlugin();
  if (plugin && typeof plugin.kvGet === "function") {
    try {
      const res = await plugin.kvGet({ key: CURSOR_KEY });
      if (res?.value && typeof res.value === "string") {
        return res.value.trim() || null;
      }
    } catch {
      // fall through to localStorage
    }
  }
  if (typeof window !== "undefined") {
    try {
      const val = window.localStorage.getItem(CURSOR_KEY);
      return val ? val.trim() : null;
    } catch {
      return null;
    }
  }
  return null;
}

export async function setDeltaCursor(cursor) {
  const clean = String(cursor || "").trim();
  if (!clean) return;
  const plugin = getNativeRdbmsPlugin();
  if (plugin && typeof plugin.kvSet === "function") {
    try {
      await plugin.kvSet({ key: CURSOR_KEY, value: clean });
    } catch {
      // ignore native KV write errors
    }
  }
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(CURSOR_KEY, clean);
    } catch {
      // ignore storage errors
    }
  }
}

export async function seedDeltaCursorFromServer() {
  if (typeof window === "undefined" || !window.localStorage.getItem("token")) return null;
  try {
    const res = await api("/sync/delta", { silent: true, silentToast: true });
    if (res?.cursor) {
      await setDeltaCursor(res.cursor);
      return res.cursor;
    }
  } catch {
    // non-fatal
  }
  return null;
}

function mergeArrayCacheById(existingList, upserts = [], tombstones = []) {
  if (!Array.isArray(existingList)) return null;
  const tombstoneSet = new Set(tombstones.map((id) => String(id)));
  const upsertMap = new Map();
  for (const row of upserts) {
    if (row?.id != null) {
      upsertMap.set(String(row.id), row);
    }
  }
  const merged = [];
  for (const item of existingList) {
    const key = item?.id != null ? String(item.id) : null;
    if (key && tombstoneSet.has(key)) {
      continue;
    }
    if (key && upsertMap.has(key)) {
      merged.push({ ...item, ...upsertMap.get(key) });
      upsertMap.delete(key);
    } else {
      merged.push(item);
    }
  }
  for (const remaining of upsertMap.values()) {
    merged.unshift(remaining);
  }
  return merged;
}

async function applyDeltaToApiCache(tables = {}) {
  const mktDelta = tables.marketing_list_items;
  if (mktDelta && (mktDelta.upserts?.length || mktDelta.tombstones?.length)) {
    const cached = await getOfflineCache("/marketing-list");
    if (Array.isArray(cached?.data)) {
      const patched = mergeArrayCacheById(cached.data, mktDelta.upserts, mktDelta.tombstones);
      if (patched) {
        await setOfflineCache("/marketing-list", patched);
      }
    } else if (Array.isArray(cached?.data?.rows)) {
      const patchedRows = mergeArrayCacheById(
        cached.data.rows,
        mktDelta.upserts,
        mktDelta.tombstones,
      );
      if (patchedRows) {
        await setOfflineCache("/marketing-list", { ...cached.data, rows: patchedRows });
      }
    }
  }

  // Selectively invalidate in-memory + stale filtered caches only for tables that actually changed
  const invalidatedPaths = new Set();
  for (const [tableName, diff] of Object.entries(tables)) {
    const count = (diff?.upserts?.length || 0) + (diff?.tombstones?.length || 0);
    if (count === 0) continue;
    const apiPath = TABLE_TO_API_PATH[tableName];
    if (!apiPath || invalidatedPaths.has(apiPath)) continue;
    invalidatedPaths.add(apiPath);
    invalidateCacheForMutation(apiPath);
    if (tableName !== "marketing_list_items") {
      await invalidateOfflineCacheForMutation(apiPath);
    }
  }
}

/**
 * Pulls incremental changes since the stored monotonic cursor and upserts/purges them in
 * Jetpack Room (Android) and the offline API cache.
 * Falls back to a one-time full warmup only if no cursor exists yet.
 */
export async function syncDeltaOnReconnect() {
  if (typeof window === "undefined" || !window.localStorage.getItem("token")) {
    return { skipped: true };
  }

  const since = await getDeltaCursor();
  if (!since) {
    // First-time bootstrap: seed server cursor, then perform initial warmup once
    const initialCursor = await seedDeltaCursorFromServer();
    const { warmOfflineMasterData } = await import("./offlineWarmup");
    await warmOfflineMasterData({ force: true });
    return {
      mode: "bootstrap",
      cursor: initialCursor,
      totalChanges: 0,
      hasChanges: false,
    };
  }

  const delta = await api(`/sync/delta?since=${encodeURIComponent(since)}`, {
    silent: true,
    silentToast: true,
  });

  if (!delta || !delta.cursor) {
    return { skipped: true };
  }

  const tables = delta.tables || {};
  const plugin = getNativeRdbmsPlugin();
  let roomResult = null;

  if (plugin && typeof plugin.applyDeltaBatch === "function") {
    try {
      roomResult = await plugin.applyDeltaBatch({
        cursor: delta.cursor,
        tablesJson: JSON.stringify(tables),
      });
    } catch {
      roomResult = null;
    }
  }

  if (delta.hasChanges) {
    await applyDeltaToApiCache(tables);
  }

  await setDeltaCursor(delta.cursor);

  const summary = {
    mode: "delta",
    since,
    cursor: delta.cursor,
    hasChanges: Boolean(delta.hasChanges),
    totalChanges: Number(delta.totalChanges || 0),
    roomUpserted: Number(roomResult?.upserted || 0),
    roomDeleted: Number(roomResult?.deleted || 0),
  };

  try {
    window.dispatchEvent(new CustomEvent(DELTA_SYNC_EVENT, { detail: summary }));
  } catch {
    // ignore
  }

  return summary;
}
