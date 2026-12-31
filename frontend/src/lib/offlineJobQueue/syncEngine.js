/**
 * @file frontend/src/lib/offlineJobQueue/syncEngine.js
 * @description Sequential FIFO offline queue replay, delta-sync reconnect refresh, and network reachability probes.
 */

import { invalidateOfflineCacheForMutation } from "../offlineCache";
import { invalidateCacheForMutation, responseCache } from "../apiCache";
import {
  TEMP_ID_REGEX,
  emitQueueChange,
  emitToast,
  listOfflineJobs,
  loadTempIdMap,
  putJob,
  removeOfflineJob,
  replaceTempIdsInString,
  saveTempIdMap,
  setQueueSyncingState,
} from "./storage";

let isFlushing = false;
  setQueueSyncingState(false);
let initialized = false;
let resolvedBaseUrl = "/api";

function extractCreatedId(parsed) {
  if (!parsed || typeof parsed !== "object") return null;
  const candidate =
    parsed.id ?? parsed.row?.id ?? parsed.item?.id ?? parsed.expense?.id ?? parsed.data?.id ?? null;
  return candidate != null && candidate !== "" ? String(candidate) : null;
}

const SYNC_TIMEOUT_MS = 20000;
let activeSyncAbortController = null;
let syncCancelRequested = false;

export function cancelOfflineSync() {
  if (!isFlushing) return;
  syncCancelRequested = true;
  try {
    activeSyncAbortController?.abort();
  } catch {
    // ignore abort errors
  }
}

export async function forceStopOfflineSync() {
  syncCancelRequested = true;
  try {
    activeSyncAbortController?.abort();
  } catch {
    // ignore abort errors
  }
  activeSyncAbortController = null;
  isFlushing = false;
  setQueueSyncingState(false);

  try {
    const jobs = await listOfflineJobs();
    const stuck = jobs.filter((j) => j.status === "syncing");
    for (const job of stuck) {
      await putJob({
        ...job,
        status: "pending",
        lastError: "Force stopped by user",
      });
    }
  } catch {
    // ignore IDB errors during force stop
  }

  emitQueueChange({ syncing: false, forceStopped: true });
  emitToast("information", "Offline sync force stopped. Jobs reset to pending.");
}

export async function forceStopOfflineJob(jobId) {
  syncCancelRequested = true;
  try {
    activeSyncAbortController?.abort();
  } catch {
    // ignore abort errors
  }
  activeSyncAbortController = null;
  isFlushing = false;
  setQueueSyncingState(false);

  try {
    const jobs = await listOfflineJobs();
    const target = jobs.find((j) => j.id === jobId);
    if (target && target.status === "syncing") {
      await putJob({
        ...target,
        status: "pending",
        lastError: "Force stopped by user",
      });
    }
  } catch {
    // ignore IDB errors during force stop
  }

  emitQueueChange({ syncing: false, forceStopped: true });
  emitToast("information", "Offline job force stopped.");
}

export async function flushOfflineQueue() {
  if (isFlushing) return;
  if (typeof navigator !== "undefined" && !navigator.onLine) return;

  const jobs = await listOfflineJobs();
  const pending = jobs.filter((j) => j.status === "pending");
  if (!pending.length) return;

  isFlushing = true;
  setQueueSyncingState(true);
  syncCancelRequested = false;
  let timedOut = false;
  activeSyncAbortController = new AbortController();
  const timeoutId = setTimeout(() => {
    timedOut = true;
    try {
      activeSyncAbortController?.abort();
    } catch {
      // ignore abort errors
    }
  }, SYNC_TIMEOUT_MS);

  emitQueueChange({ syncing: true });

  const idMap = await loadTempIdMap();
  let idMapDirty = false;
  let succeeded = 0;
  let failed = 0;
  let pausedForOffline = false;
  let pausedForAuth = false;
  let cancelled = false;
  let skippedForTimeout = false;

  try {
    for (const job of pending) {
      if (syncCancelRequested) {
        cancelled = true;
        break;
      }
      if (timedOut) {
        skippedForTimeout = true;
        break;
      }
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        pausedForOffline = true;
        break;
      }

      await putJob({ ...job, status: "syncing" });
      emitQueueChange({ syncing: true });

      const resolvedPath = replaceTempIdsInString(job.path, idMap);
      const token =
        typeof localStorage !== "undefined" ? String(localStorage.getItem("token") || "").trim() : "";
      if (!token) {
        await putJob({ ...job, status: "pending", lastError: "Sign in required to sync" });
        pausedForAuth = true;
        emitToast("error", "Offline sync paused: sign in to sync queued changes.");
        break;
      }
      const reqHeaders = { ...(job.headers || {}) };
      if (!job.isFormData && !reqHeaders["Content-Type"]) {
        reqHeaders["Content-Type"] = "application/json";
      }
      if (token) {
        reqHeaders.Authorization = `Bearer ${token}`;
      }

      let reqBody = undefined;
      if (job.method !== "GET" && job.method !== "HEAD") {
        if (job.isFormData) {
          const fd = new FormData();
          for (const f of job.fields || []) {
            fd.append(f.key, replaceTempIdsInString(String(f.value ?? ""), idMap));
          }
          for (const file of job.files || []) {
            if (file?.blob) {
              fd.append(file.key, file.blob, file.name || "proof");
            }
          }
          reqBody = fd;
        } else if (job.body != null) {
          reqBody = replaceTempIdsInString(job.body, idMap);
          if (
            (job.method === "PUT" || job.method === "PATCH") &&
            (job.baseUpdatedAt || (Array.isArray(job.changedFields) && job.changedFields.length > 0))
          ) {
            if (job.baseUpdatedAt) {
              reqHeaders["X-Base-Updated-At"] = String(job.baseUpdatedAt);
            }
            try {
              const parsedReq = JSON.parse(reqBody);
              if (parsedReq && typeof parsedReq === "object" && !Array.isArray(parsedReq)) {
                parsedReq._conflictMeta = {
                  base_updated_at: job.baseUpdatedAt || null,
                  changed_fields: Array.isArray(job.changedFields) ? job.changedFields : undefined,
                  field_diff: job.fieldDiff || undefined,
                };
                reqBody = JSON.stringify(parsedReq);
              }
            } catch {
              // keep original reqBody if not JSON
            }
          }
        }
      }

      // Guard: if a dependent job still references an unresolved offline_temp ID, fail loudly with clear message
      const unresolvedMatch =
        resolvedPath.match(TEMP_ID_REGEX) ||
        (typeof reqBody === "string" ? reqBody.match(TEMP_ID_REGEX) : null);
      if (unresolvedMatch) {
        failed += 1;
        const msg = `Dependency (${unresolvedMatch[0]}) did not finish syncing yet.`;
        await putJob({
          ...job,
          status: "failed",
          attempts: Number(job.attempts || 0) + 1,
          lastError: msg,
        });
        emitToast("error", `Offline job failed (${job.label}): ${msg}`);
        continue;
      }

      try {
        const res = await fetch(`${resolvedBaseUrl}${resolvedPath}`, {
          method: job.method,
          headers: reqHeaders,
          body: reqBody,
          signal: activeSyncAbortController?.signal,
        });

        if (res.status === 401) {
          const isPreferenceSync = /\/preferences(\?|$)/i.test(resolvedPath);
          if (isPreferenceSync) {
            await removeOfflineJob(job.id);
            continue;
          }
          await putJob({
            ...job,
            status: "pending",
            lastError: "Authentication expired. Sign in and retry.",
          });
          pausedForAuth = true;
          emitToast("error", `Offline sync paused: sign in again to sync ${job.label}.`);
          break;
        }

        const text = await res.text();
        let parsed = null;
        try {
          parsed = text ? JSON.parse(text) : null;
        } catch {
          parsed = null;
        }

        if (!res.ok) {
          const errMsg = parsed?.error || parsed?.message || `HTTP ${res.status}`;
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

        // Record tempId -> real server ID mapping for downstream relational jobs
        if (job.tempId) {
          const realId = extractCreatedId(parsed);
          if (realId) {
            idMap[job.tempId] = realId;
            idMapDirty = true;
          }
        }

        if (parsed?.conflictMerged) {
          const kept =
            Array.isArray(parsed.preservedServerFields) && parsed.preservedServerFields.length
              ? ` (kept server ${parsed.preservedServerFields.join(", ")})`
              : "";
          emitToast("information", `Auto-merged offline edit for ${job.label}${kept}.`);
        }
        await removeOfflineJob(job.id);
        invalidateCacheForMutation(resolvedPath);
        await invalidateOfflineCacheForMutation(resolvedPath);
        succeeded += 1;
      } catch (err) {
        const reason = syncCancelRequested
          ? "Sync cancelled by user"
          : timedOut
            ? "Sync timed out after 20s"
            : err?.message || "Network unavailable";
        try {
          await putJob({
            ...job,
            status: "pending",
            lastError: reason,
          });
        } catch {
          // ignore IDB write error while offline
        }
        if (syncCancelRequested) {
          cancelled = true;
        } else if (timedOut) {
          skippedForTimeout = true;
        } else {
          pausedForOffline = true;
        }
        break;
      }
    }
  } finally {
    clearTimeout(timeoutId);
    activeSyncAbortController = null;
    if (idMapDirty) {
      await saveTempIdMap(idMap);
    }
    isFlushing = false;
  setQueueSyncingState(false);
    emitQueueChange({
      syncing: false,
      succeeded,
      failed,
      pausedForOffline,
      pausedForAuth,
      cancelled,
      skippedForTimeout,
    });
  }

  if (cancelled) {
    emitToast("information", "Offline sync cancelled. Pending changes remain queued.");
  } else if (skippedForTimeout) {
    emitToast(
      "information",
      "Offline sync timed out after 20 seconds. Tap 'Sync now' to retry.",
    );
  } else if (succeeded > 0 && failed === 0 && !pausedForOffline && !pausedForAuth) {
    emitToast("success", `Synced ${succeeded} offline change${succeeded === 1 ? "" : "s"}.`);
  } else if (succeeded > 0 && failed > 0) {
    emitToast(
      "error",
      `Synced ${succeeded} offline change${succeeded === 1 ? "" : "s"}; ${failed} failed. Open the sync bar to retry.`,
    );
  }
}

let isRefreshingCache = false;
let lastCacheRefreshAt = 0;
const CACHE_REFRESH_COOLDOWN_MS = 60 * 1000;

export async function refreshAllCachesOnReconnect() {
  if (isRefreshingCache) return;
  if (typeof navigator !== "undefined" && !navigator.onLine) return;
  const now = Date.now();
  if (lastCacheRefreshAt && now - lastCacheRefreshAt < CACHE_REFRESH_COOLDOWN_MS) return;
  isRefreshingCache = true;
  lastCacheRefreshAt = now;
  try {
    const { syncDeltaOnReconnect } = await import("../deltaSync");
    const deltaSummary = await syncDeltaOnReconnect();
    emitQueueChange({
      online: true,
      cacheRefreshed: true,
      deltaSync: deltaSummary,
    });
  } catch {
    // Fallback to full warmup only if delta sync failed
    try {
      responseCache.clear();
      const { warmOfflineMasterData } = await import("../offlineWarmup");
      await warmOfflineMasterData({ force: true });
      emitQueueChange({ online: true, cacheRefreshed: true });
    } catch {
      // Non-fatal: keep existing offline cache intact
    }
  } finally {
    isRefreshingCache = false;
  }
}

let detectedOffline = typeof navigator !== "undefined" && navigator.onLine === false;
let probingOnline = false;
let lastOnlineProbeDispatchAt = 0;
const ONLINE_PROBE_COOLDOWN_MS = 15 * 1000;

async function probeServerReachability() {
  if (probingOnline || !detectedOffline || !resolvedBaseUrl) return;
  if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
  if (Date.now() - lastOnlineProbeDispatchAt < ONLINE_PROBE_COOLDOWN_MS) return;
  probingOnline = true;
  const ctrl = new AbortController();
  const timer = setTimeout(() => {
    try {
      ctrl.abort();
    } catch {
      // ignore
    }
  }, 3000);
  try {
    const res = await fetch(`${resolvedBaseUrl}/health`, {
      method: "GET",
      cache: "no-store",
      signal: ctrl.signal,
    });
    if (res && res.ok) {
      detectedOffline = false;
      lastOnlineProbeDispatchAt = Date.now();
      window.dispatchEvent(new CustomEvent("app:network-restored"));
      window.dispatchEvent(new Event("online"));
    }
  } catch {
    // still offline
  } finally {
    clearTimeout(timer);
    probingOnline = false;
  }
}

export function initOfflineSync(apiBaseUrl) {
  if (apiBaseUrl) {
    resolvedBaseUrl = String(apiBaseUrl).replace(/\/$/, "");
  }
  if (initialized || typeof window === "undefined") return;
  initialized = true;

  window.addEventListener("online", () => {
    const wasOffline = detectedOffline;
    detectedOffline = false;
    emitQueueChange({ online: true });
    void (async () => {
      await flushOfflineQueue();
      if (wasOffline) {
        await refreshAllCachesOnReconnect();
      }
    })();
  });
  window.addEventListener("offline", () => {
    detectedOffline = true;
    emitQueueChange({ online: false });
    emitToast("information", "You are offline. Cached data is shown and changes will be queued.");
  });
  window.addEventListener("app:network-failure", () => {
    if (!detectedOffline) {
      detectedOffline = true;
      emitQueueChange({ online: false });
    }
  });
  window.addEventListener("app:network-restored", () => {
    if (detectedOffline) {
      detectedOffline = false;
      lastOnlineProbeDispatchAt = Date.now();
      emitQueueChange({ online: true });
      void (async () => {
        await flushOfflineQueue();
        await refreshAllCachesOnReconnect();
      })();
    }
  });

  // Auto-detect return to online mode on Android WebView / mobile browsers where window "online" may not fire reliably
  window.addEventListener("focus", () => {
    if (detectedOffline) void probeServerReachability();
  });
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && detectedOffline) {
        void probeServerReachability();
      }
    });
  }
  window.setInterval(() => {
    if (detectedOffline) {
      void probeServerReachability();
    }
  }, 8000);

  if (typeof navigator !== "undefined" && navigator.onLine) {
    void flushOfflineQueue();
  }
}
