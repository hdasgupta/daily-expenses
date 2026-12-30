/**
 * @file frontend/src/lib/offlineCache.js
 * @description Persistent cache for GET API responses used in offline mode.
 * Uses native Android SQLite (window.DailyExpensesLocalRdbms -> api_cache table) on Android
 * and falls back to IndexedDB on Web.
 * @exports isCacheableOfflinePath, getOfflineCache, setOfflineCache, invalidateOfflineCacheForMutation, clearOfflineCache
 */

import { CACHE_STORE, openOfflineDb } from "./offlineDb";
import { getNativeRdbmsPlugin } from "./nativeRdbmsPlugin";

const NON_CACHEABLE_PREFIXES = [
  "/auth/",
  "/scheduler/tick",
  "/client-errors",
  "/me/last-page",
  "/marketing-locations/track-selection",
  "/sync/delta",
];

function getAndroidRdbmsBridge() {
  if (typeof window === "undefined") return null;
  const b = window.DailyExpensesLocalRdbms;
  if (b && typeof b.cacheGet === "function" && typeof b.cacheSet === "function") {
    return b;
  }
  return null;
}

export function isCacheableOfflinePath(path) {
  const clean = String(path || "")
    .split("?")[0]
    .toLowerCase();
  if (!clean) return false;
  return !NON_CACHEABLE_PREFIXES.some((prefix) => clean.startsWith(prefix));
}

function normalizeOfflineCacheKey(key) {
  const raw = String(key || "");
  if (!raw.includes("_t=")) return raw;
  return raw.replace(/([?&])_t=[^&]*(&?)/g, (_, sep, trailing) => {
    if (sep === "?" && trailing) return "?";
    if (sep === "&" && trailing) return "&";
    return "";
  });
}

export async function getOfflineCache(key) {
  const normKey = normalizeOfflineCacheKey(key);
  const plugin = getNativeRdbmsPlugin();
  if (plugin) {
    try {
      const res = await plugin.cacheGet({ cacheKey: normKey });
      if (!res?.found) return null;
      return {
        key: res.key || normKey,
        data: res.dataJson != null ? JSON.parse(res.dataJson) : null,
        updatedAt: Number(res.updatedAt || 0),
      };
    } catch {
      return null;
    }
  }

  const bridge = getAndroidRdbmsBridge();
  if (bridge) {
    try {
      const raw = bridge.cacheGet(normKey);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return {
        key: parsed.key || normKey,
        data: parsed.dataJson != null ? JSON.parse(parsed.dataJson) : null,
        updatedAt: Number(parsed.updatedAt || 0),
      };
    } catch {
      return null;
    }
  }

  const db = await openOfflineDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(CACHE_STORE, "readonly");
      const store = tx.objectStore(CACHE_STORE);
      const req = store.get(normKey);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function setOfflineCache(key, data) {
  const normKey = normalizeOfflineCacheKey(key);
  const plugin = getNativeRdbmsPlugin();
  if (plugin) {
    try {
      await plugin.cacheSet({
        cacheKey: normKey,
        dataJson: JSON.stringify(data === undefined ? null : data),
        updatedAt: Date.now(),
      });
    } catch {
      // ignore serialization/storage errors
    }
    return;
  }

  const bridge = getAndroidRdbmsBridge();
  if (bridge) {
    try {
      bridge.cacheSet(normKey, JSON.stringify(data === undefined ? null : data), Date.now());
    } catch {
      // ignore serialization/storage errors
    }
    return;
  }

  const db = await openOfflineDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(CACHE_STORE, "readwrite");
      const store = tx.objectStore(CACHE_STORE);
      store.put({ key: normKey, data, updatedAt: Date.now() });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function invalidateOfflineCacheForMutation(path) {
  const clean = String(path || "")
    .split("?")[0]
    .toLowerCase();
  if (!clean) return;
  if (clean.startsWith("/auth/")) {
    await clearOfflineCache();
    return;
  }
  const resource = "/" + (clean.split("/").filter(Boolean)[0] || "");
  if (resource === "/") return;

  const plugin = getNativeRdbmsPlugin();
  if (plugin) {
    try {
      await plugin.cacheDeleteBySubstring({ needle: `:${resource}` });
    } catch {
      // ignore
    }
    return;
  }

  const bridge = getAndroidRdbmsBridge();
  if (bridge && typeof bridge.cacheDeleteBySubstring === "function") {
    try {
      bridge.cacheDeleteBySubstring(`:${resource}`);
    } catch {
      // ignore
    }
    return;
  }

  const db = await openOfflineDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(CACHE_STORE, "readwrite");
      const store = tx.objectStore(CACHE_STORE);
      const req = store.openCursor();
      req.onsuccess = (event) => {
        const cursor = event.target.result;
        if (!cursor) return;
        const keyStr = String(cursor.key || "").toLowerCase();
        if (keyStr.includes(`:${resource}`)) {
          cursor.delete();
        }
        cursor.continue();
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function clearOfflineCache() {
  const plugin = getNativeRdbmsPlugin();
  if (plugin) {
    try {
      await plugin.cacheClear();
    } catch {
      // ignore
    }
    return;
  }

  const bridge = getAndroidRdbmsBridge();
  if (bridge && typeof bridge.cacheClear === "function") {
    try {
      bridge.cacheClear();
    } catch {
      // ignore
    }
    return;
  }

  const db = await openOfflineDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(CACHE_STORE, "readwrite");
      tx.objectStore(CACHE_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
