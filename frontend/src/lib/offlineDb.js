/**
 * @file frontend/src/lib/offlineDb.js
 * @description Shared IndexedDB helper for persistent offline API cache and sequential job queue, with retry and notification when WebView IndexedDB is blocked.
 * @exports openOfflineDb, CACHE_STORE, QUEUE_STORE
 */

const DB_NAME = "daily-expenses-offline-db";
const DB_VERSION = 1;
export const CACHE_STORE = "api_cache";
export const QUEUE_STORE = "job_queue";

let dbPromise = null;
let lastDbErrorToastAt = 0;

function notifyDbIssue(message) {
  if (typeof window === "undefined") return;
  const now = Date.now();
  if (now - lastDbErrorToastAt < 30000) return;
  lastDbErrorToastAt = now;
  window.dispatchEvent(
    new CustomEvent("app:toast", {
      detail: { type: "warning", message },
    }),
  );
}

function openOnce() {
  return new Promise((resolve) => {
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
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          try {
            db.close();
          } catch {
            // ignore
          }
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export function openOfflineDb() {
  if (typeof window === "undefined" || !("indexedDB" in window)) {
    return Promise.resolve(null);
  }
  if (!dbPromise) {
    dbPromise = (async () => {
      let db = await openOnce();
      if (!db) {
        await new Promise((r) => setTimeout(r, 250));
        db = await openOnce();
      }
      if (!db) {
        notifyDbIssue("Offline storage is unavailable in this WebView; using memory fallback.");
        dbPromise = null;
      }
      return db;
    })();
  }
  return dbPromise;
}
