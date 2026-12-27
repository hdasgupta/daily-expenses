/**
 * @file frontend/src/lib/offlineJobQueue.js
 * @description Persistent sequential FIFO job queue for offline mutations, auto-flushing when online.
 * @exports OFFLINE_QUEUE_EVENT, canQueueOfflineMutation, enqueueOfflineJob, listOfflineJobs, removeOfflineJob, retryOfflineJob, retryAllFailedJobs, clearFailedJobs, flushOfflineQueue, initOfflineSync
 */

import { QUEUE_STORE, openOfflineDb } from "./offlineDb";
import { invalidateOfflineCacheForMutation } from "./offlineCache";
import { invalidateCacheForMutation } from "./apiCache";

export const OFFLINE_QUEUE_EVENT = "app:offline-queue-changed";

const NON_QUEUEABLE_PREFIXES = [
  "/auth/",
  "/scheduler/tick",
  "/client-errors",
  "/me/last-page",
  "/marketing-locations/track-selection",
];

let isFlushing = false;
let initialized = false;
let resolvedBaseUrl = "/api";

function emitToast(type, message) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("app:toast", { detail: { type, message } }));
}

function emitQueueChange(extra = {}) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(OFFLINE_QUEUE_EVENT, {
      detail: { syncing: isFlushing, ...extra },
    }),
  );
}

export function canQueueOfflineMutation(path, method, options = {}) {
  if (options.skipOfflineQueue) return false;
  if (options.body instanceof FormData) return false;
  const upper = String(method || "GET").toUpperCase();
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(upper)) return false;
  const clean = String(path || "")
    .split("?")[0]
    .toLowerCase();
  if (NON_QUEUEABLE_PREFIXES.some((prefix) => clean.startsWith(prefix))) return false;
  return true;
}

function buildJobLabel(method, path) {
  const clean = String(path || "").split("?")[0];
  return `${String(method || "POST").toUpperCase()} ${clean}`;
}

export async function listOfflineJobs() {
  const db = await openOfflineDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(QUEUE_STORE, "readonly");
      const req = tx.objectStore(QUEUE_STORE).getAll();
      req.onsuccess = () => {
        const items = Array.isArray(req.result) ? req.result : [];
        items.sort((a, b) => Number(a.createdAt || 0) - Number(b.createdAt || 0));
        resolve(items);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

async function putJob(job) {
  const db = await openOfflineDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(QUEUE_STORE, "readwrite");
      tx.objectStore(QUEUE_STORE).put(job);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function removeOfflineJob(id) {
  const db = await openOfflineDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(QUEUE_STORE, "readwrite");
      tx.objectStore(QUEUE_STORE).delete(id);
      tx.oncomplete = () => {
        emitQueueChange();
        resolve();
      };
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function enqueueOfflineJob({ path, method, body, headers, label }) {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const safeHeaders = {};
  if (headers && typeof headers === "object") {
    for (const [k, v] of Object.entries(headers)) {
      if (k.toLowerCase() === "authorization") continue; // always read fresh token on replay
      safeHeaders[k] = String(v);
    }
  }
  const job = {
    id,
    path: String(path || ""),
    method: String(method || "POST").toUpperCase(),
    body: typeof body === "string" ? body : body != null ? JSON.stringify(body) : null,
    headers: safeHeaders,
    label: label || buildJobLabel(method, path),
    createdAt: Date.now(),
    status: "pending",
    attempts: 0,
    lastError: null,
  };
  await putJob(job);
  emitQueueChange({ enqueued: job });
  return job;
}

export async function retryOfflineJob(id) {
  const jobs = await listOfflineJobs();
  const target = jobs.find((j) => j.id === id);
  if (!target) return;
  await putJob({ ...target, status: "pending", lastError: null });
  emitQueueChange();
  if (typeof navigator !== "undefined" && navigator.onLine) {
    await flushOfflineQueue();
  }
}

export async function retryAllFailedJobs() {
  const jobs = await listOfflineJobs();
  const failed = jobs.filter((j) => j.status === "failed");
  if (!failed.length) return;
  for (const job of failed) {
    await putJob({ ...job, status: "pending", lastError: null });
  }
  emitQueueChange();
  if (typeof navigator !== "undefined" && navigator.onLine) {
    await flushOfflineQueue();
  }
}

export async function clearFailedJobs() {
  const jobs = await listOfflineJobs();
  const failed = jobs.filter((j) => j.status === "failed");
  for (const job of failed) {
    await removeOfflineJob(job.id);
  }
}

export async function flushOfflineQueue() {
  if (isFlushing) return;
  if (typeof navigator !== "undefined" && !navigator.onLine) return;

  const jobs = await listOfflineJobs();
  const pending = jobs.filter((j) => j.status === "pending");
  if (!pending.length) return;

  isFlushing = true;
  emitQueueChange({ syncing: true });

  let succeeded = 0;
  let failed = 0;
  let pausedForOffline = false;
  let pausedForAuth = false;

  try {
    for (const job of pending) {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        pausedForOffline = true;
        break;
      }

      await putJob({ ...job, status: "syncing" });
      emitQueueChange({ syncing: true });

      const token =
        typeof localStorage !== "undefined" ? localStorage.getItem("token") : null;
      const reqHeaders = {
        "Content-Type": "application/json",
        ...(job.headers || {}),
      };
      if (token) {
        reqHeaders.Authorization = `Bearer ${token}`;
      }

      try {
        const res = await fetch(`${resolvedBaseUrl}${job.path}`, {
          method: job.method,
          headers: reqHeaders,
          body:
            job.method === "GET" || job.method === "HEAD" ? undefined : job.body ?? undefined,
        });

        if (res.status === 401) {
          await putJob({
            ...job,
            status: "pending",
            lastError: "Authentication expired. Sign in and retry.",
          });
          pausedForAuth = true;
          emitToast(
            "error",
            `Offline sync paused: sign in again to sync ${job.label}.`,
          );
          break;
        }

        if (!res.ok) {
          let errMsg = `HTTP ${res.status}`;
          try {
            const text = await res.text();
            const parsed = text ? JSON.parse(text) : null;
            if (parsed?.error) errMsg = parsed.error;
            else if (parsed?.message) errMsg = parsed.message;
          } catch {
            // keep HTTP status message
          }
          failed += 1;
          await putJob({
            ...job,
            status: "failed",
            attempts: Number(job.attempts || 0) + 1,
            lastError: errMsg,
          });
          emitToast("error", `Offline job failed (${job.label}): ${errMsg}`);
          continue;
        }

        // Success: remove job and invalidate stale caches
        await removeOfflineJob(job.id);
        invalidateCacheForMutation(job.path);
        await invalidateOfflineCacheForMutation(job.path);
        succeeded += 1;
      } catch (err) {
        // Network error / went offline again — stop and keep job pending in order
        await putJob({
          ...job,
          status: "pending",
          lastError: err?.message || "Network unavailable",
        });
        pausedForOffline = true;
        break;
      }
    }
  } finally {
    isFlushing = false;
    emitQueueChange({ syncing: false, succeeded, failed, pausedForOffline, pausedForAuth });
  }

  if (succeeded > 0 && failed === 0 && !pausedForOffline && !pausedForAuth) {
    emitToast(
      "success",
      `Synced ${succeeded} offline change${succeeded === 1 ? "" : "s"}.`,
    );
  } else if (succeeded > 0 && failed > 0) {
    emitToast(
      "error",
      `Synced ${succeeded} offline change${succeeded === 1 ? "" : "s"}; ${failed} failed. Open the sync bar to retry.`,
    );
  }
}

export function initOfflineSync(apiBaseUrl) {
  if (apiBaseUrl) {
    resolvedBaseUrl = String(apiBaseUrl).replace(/\/$/, "");
  }
  if (initialized || typeof window === "undefined") return;
  initialized = true;

  window.addEventListener("online", () => {
    emitQueueChange({ online: true });
    void flushOfflineQueue();
  });
  window.addEventListener("offline", () => {
    emitQueueChange({ online: false });
    emitToast("information", "You are offline. Cached data is shown and changes will be queued.");
  });

  if (typeof navigator !== "undefined" && navigator.onLine) {
    void flushOfflineQueue();
  }
}
