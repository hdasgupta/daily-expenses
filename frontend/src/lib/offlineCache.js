/**
 * @file frontend/src/lib/offlineCache.js
 * @description Persistent IndexedDB cache for GET API responses used in offline mode.
 * @exports isCacheableOfflinePath, getOfflineCache, setOfflineCache, invalidateOfflineCacheForMutation, clearOfflineCache
 */

import { CACHE_STORE, openOfflineDb } from "./offlineDb";

const NON_CACHEABLE_PREFIXES = [
  "/auth/",
  "/scheduler/tick",
  "/client-errors",
  "/me/last-page",
  "/marketing-locations/track-selection",
];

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
  const db = await openOfflineDb();
  if (!db) return null;
  const normKey = normalizeOfflineCacheKey(key);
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
  const db = await openOfflineDb();
  if (!db) return;
  const normKey = normalizeOfflineCacheKey(key);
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
