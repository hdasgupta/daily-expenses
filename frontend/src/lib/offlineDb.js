/**
 * @file frontend/src/lib/offlineDb.js
 * @description Shared IndexedDB helper for persistent offline API cache and sequential job queue.
 * @exports openOfflineDb, CACHE_STORE, QUEUE_STORE
 */

const DB_NAME = "daily-expenses-offline-db";
const DB_VERSION = 1;
export const CACHE_STORE = "api_cache";
export const QUEUE_STORE = "job_queue";

let dbPromise = null;

export function openOfflineDb() {
  if (typeof window === "undefined" || !("indexedDB" in window)) {
    return Promise.resolve(null);
  }
  if (!dbPromise) {
    dbPromise = new Promise((resolve) => {
      try {
        const req = window.indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (event) => {
          const db = event.target.result;
          if (!db.objectStoreNames.contains(CACHE_STORE)) {
            db.createObjectStore(CACHE_STORE, { keyPath: "key" });
          }
          if (!db.objectStoreNames.contains(QUEUE_STORE)) {
            const store = db.createObjectStore(QUEUE_STORE, { keyPath: "id" });
            store.createIndex("createdAt", "createdAt", { unique: false });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
        req.onblocked = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }
  return dbPromise;
}
