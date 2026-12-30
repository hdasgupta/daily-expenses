/**
 * @file frontend/src/lib/offlineJobQueue.js
 * @description Persistent sequential FIFO job queue for offline mutations (including FormData proofs and relational temp-ID resolution).
 * @exports OFFLINE_QUEUE_EVENT, makeOfflineTempId, isOfflineTempId, canQueueOfflineMutation, enqueueOfflineJob, listOfflineJobs, removeOfflineJob, retryOfflineJob, retryAllFailedJobs, clearFailedJobs, flushOfflineQueue, initOfflineSync
 */

import { QUEUE_STORE, openOfflineDb } from "./offlineDb";
import { getNativeRdbmsPlugin } from "./nativeRdbmsPlugin";
import {
  clearOfflineCache,
  getOfflineCache,
  invalidateOfflineCacheForMutation,
  setOfflineCache,
} from "./offlineCache";
import { invalidateCacheForMutation, responseCache } from "./apiCache";

export const OFFLINE_QUEUE_EVENT = "app:offline-queue-changed";
const TEMP_ID_MAP_KEY = "offline:temp-id-map";
const TEMP_ID_REGEX = /offline_temp:[a-z]+:[a-z0-9-]+/gi;

const NON_QUEUEABLE_PREFIXES = [
  "/auth/",
  "/scheduler/tick",
  "/client-errors",
  "/me/last-page",
  "/marketing-locations/track-selection",
  "/expenses/check-anomalies",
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

export function isOfflineTempId(value) {
  return typeof value === "string" && value.startsWith("offline_temp:");
}

function inferResourceTag(path, method) {
  if (String(method || "").toUpperCase() !== "POST") return null;
  const clean = String(path || "")
    .split("?")[0]
    .toLowerCase();
  if (clean === "/categories") return "cat";
  if (clean === "/items") return "item";
  if (clean === "/marketing-list") return "ml";
  if (clean === "/expenses") return "exp";
  if (clean === "/inventory") return "inv";
  if (clean === "/recipe-requests") return "rr";
  return null;
}

export function makeOfflineTempId(tag, jobId) {
  return `offline_temp:${tag}:${jobId}`;
}

export function canQueueOfflineMutation(path, method, options = {}) {
  if (options.skipOfflineQueue) return false;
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

async function loadTempIdMap() {
  const hit = await getOfflineCache(TEMP_ID_MAP_KEY);
  return hit?.data && typeof hit.data === "object" ? { ...hit.data } : {};
}

async function saveTempIdMap(map) {
  await setOfflineCache(TEMP_ID_MAP_KEY, map);
}

function replaceTempIdsInString(input, idMap) {
  if (typeof input !== "string" || !input.includes("offline_temp:")) return input;
  return input.replace(TEMP_ID_REGEX, (match) => (idMap[match] ? String(idMap[match]) : match));
}

function serializeFormData(fd) {
  const fields = [];
  const files = [];
  for (const [key, value] of fd.entries()) {
    if (typeof Blob !== "undefined" && value instanceof Blob) {
      files.push({
        key,
        name: value.name || "proof",
        type: value.type || "application/octet-stream",
        blob: value,
      });
    } else {
      fields.push({ key, value: String(value ?? "") });
    }
  }
  return { fields, files };
}

function getAndroidJobBridge() {
  if (typeof window === "undefined") return null;
  const b = window.DailyExpensesLocalRdbms;
  if (
    b &&
    typeof b.jobListJson === "function" &&
    typeof b.jobPut === "function" &&
    typeof b.jobDelete === "function"
  ) {
    return b;
  }
  return null;
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    try {
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = String(reader.result || "");
        const commaIdx = result.indexOf(",");
        resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
      };
      reader.onerror = () => reject(reader.error || new Error("Blob read failed"));
      reader.readAsDataURL(blob);
    } catch (err) {
      reject(err);
    }
  });
}

function base64ToBlob(base64, type) {
  try {
    const binary = atob(String(base64 || ""));
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: type || "application/octet-stream" });
  } catch {
    return null;
  }
}

async function serializeJobForSqlite(job) {
  if (!Array.isArray(job?.files) || !job.files.length) return job;
  const files = [];
  for (const f of job.files) {
    if (f?.blob && typeof Blob !== "undefined" && f.blob instanceof Blob) {
      const base64 = await blobToBase64(f.blob).catch(() => "");
      files.push({
        key: f.key,
        name: f.name || "proof",
        type: f.type || f.blob.type || "application/octet-stream",
        base64,
      });
    } else if (f) {
      files.push(f);
    }
  }
  return { ...job, files };
}

function hydrateJobFromSqlite(job) {
  if (!job || !Array.isArray(job.files) || !job.files.length) return job;
  const files = job.files.map((f) => {
    if (f && !f.blob && f.base64) {
      const blob = base64ToBlob(f.base64, f.type);
      return { ...f, blob };
    }
    return f;
  });
  return { ...job, files };
}

export async function listOfflineJobs() {
  const plugin = getNativeRdbmsPlugin();
  if (plugin) {
    try {
      const res = await plugin.jobListJson();
      const raw = res?.json;
      const jsonStrings = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(jsonStrings)) return [];
      const items = [];
      for (const s of jsonStrings) {
        try {
          const parsed = typeof s === "string" ? JSON.parse(s) : s;
          if (parsed && parsed.id) items.push(hydrateJobFromSqlite(parsed));
        } catch {
          // skip corrupt row
        }
      }
      items.sort((a, b) => Number(a.createdAt || 0) - Number(b.createdAt || 0));
      return items;
    } catch {
      return [];
    }
  }

  const bridge = getAndroidJobBridge();
  if (bridge) {
    try {
      const raw = bridge.jobListJson();
      const jsonStrings = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(jsonStrings)) return [];
      const items = [];
      for (const s of jsonStrings) {
        try {
          const parsed = typeof s === "string" ? JSON.parse(s) : s;
          if (parsed && parsed.id) items.push(hydrateJobFromSqlite(parsed));
        } catch {
          // skip corrupt row
        }
      }
      items.sort((a, b) => Number(a.createdAt || 0) - Number(b.createdAt || 0));
      return items;
    } catch {
      return [];
    }
  }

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
  const plugin = getNativeRdbmsPlugin();
  if (plugin) {
    try {
      const serializable = await serializeJobForSqlite(job);
      await plugin.jobPut({
        id: String(job.id),
        createdAt: Number(job.createdAt || Date.now()),
        status: String(job.status || "pending"),
        jobJson: JSON.stringify(serializable),
      });
    } catch {
      // ignore
    }
    return;
  }

  const bridge = getAndroidJobBridge();
  if (bridge) {
    try {
      const serializable = await serializeJobForSqlite(job);
      bridge.jobPut(
        String(job.id),
        Number(job.createdAt || Date.now()),
        String(job.status || "pending"),
        JSON.stringify(serializable),
      );
    } catch {
      // ignore
    }
    return;
  }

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
  const plugin = getNativeRdbmsPlugin();
  if (plugin) {
    try {
      await plugin.jobDelete({ id: String(id) });
    } catch {
      // ignore
    }
    emitQueueChange();
    return;
  }

  const bridge = getAndroidJobBridge();
  if (bridge) {
    try {
      bridge.jobDelete(String(id));
    } catch {
      // ignore
    }
    emitQueueChange();
    return;
  }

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

export async function removeOfflineJobWithDependents(id) {
  const jobs = await listOfflineJobs();
  const target = jobs.find((j) => j.id === id);
  if (!target) return;
  await removeOfflineJob(id);
  if (target.tempId) {
    for (const job of jobs) {
      if (job.id === id) continue;
      const inPath = String(job.path || "").includes(target.tempId);
      const inBody = String(job.body || "").includes(target.tempId);
      const inFields =
        Array.isArray(job.fields) &&
        job.fields.some((f) => String(f.value || "").includes(target.tempId));
      if (inPath || inBody || inFields) {
        await removeOfflineJob(job.id);
      }
    }
  }
}

function normalizeComparableValue(val) {
  if (val === undefined || val === null) return "";
  if (typeof val === "number") return Number.isFinite(val) ? String(val) : "";
  if (typeof val === "boolean") return val ? "true" : "false";
  return String(val).trim();
}

function camelToSnakeKey(key) {
  return String(key || "").replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);
}

export function computeFieldDiff(baseRecord, nextPayload) {
  if (!baseRecord || typeof baseRecord !== "object" || !nextPayload || typeof nextPayload !== "object") {
    return { fieldDiff: null, changedFields: null };
  }
  const fieldDiff = {};
  const changedFields = [];
  const skipKeys = new Set([
    "_conflictMeta",
    "base_updated_at",
    "baseUpdatedAt",
    "autoCalculateCost",
    "latitude",
    "longitude",
    "lat",
    "lng",
  ]);
  for (const [key, nextVal] of Object.entries(nextPayload)) {
    if (skipKeys.has(key)) continue;
    const snakeKey = camelToSnakeKey(key);
    const hasBaseKey = Object.prototype.hasOwnProperty.call(baseRecord, key);
    const hasSnakeKey = Object.prototype.hasOwnProperty.call(baseRecord, snakeKey);
    if (!hasBaseKey && !hasSnakeKey) {
      changedFields.push(key);
      fieldDiff[key] = nextVal;
      continue;
    }
    const baseVal = hasBaseKey ? baseRecord[key] : baseRecord[snakeKey];
    if (normalizeComparableValue(baseVal) !== normalizeComparableValue(nextVal)) {
      changedFields.push(key);
      fieldDiff[key] = nextVal;
    }
  }
  return { fieldDiff, changedFields };
}

export async function enqueueOfflineJob({
  path,
  method,
  body,
  headers,
  label,
  baseUpdatedAt = null,
  baseRecord = null,
  changedFields = null,
}) {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const upperMethod = String(method || "POST").toUpperCase();
  const tag = inferResourceTag(path, upperMethod);
  const tempId = tag ? makeOfflineTempId(tag, id) : null;

  const isFormData = typeof FormData !== "undefined" && body instanceof FormData;
  const serializedFd = isFormData ? serializeFormData(body) : null;

  const safeHeaders = {};
  if (headers && typeof headers === "object") {
    for (const [k, v] of Object.entries(headers)) {
      const lower = k.toLowerCase();
      if (lower === "authorization") continue; // always read fresh token on replay
      if (isFormData && lower === "content-type") continue; // let browser set multipart boundary
      safeHeaders[k] = String(v);
    }
  }

  const serializedBody = isFormData
    ? null
    : typeof body === "string"
      ? body
      : body != null
        ? JSON.stringify(body)
        : null;

  let resolvedBaseUpdatedAt =
    baseUpdatedAt || baseRecord?.updated_at || baseRecord?.updatedAt || null;
  let computedFieldDiff = null;
  let computedChangedFields = Array.isArray(changedFields) ? changedFields : null;

  if ((upperMethod === "PUT" || upperMethod === "PATCH") && !isFormData && serializedBody) {
    try {
      const parsedBody = JSON.parse(serializedBody);
      if (parsedBody && typeof parsedBody === "object" && !Array.isArray(parsedBody)) {
        if (!resolvedBaseUpdatedAt) {
          resolvedBaseUpdatedAt = parsedBody.base_updated_at || parsedBody.baseUpdatedAt || null;
        }
        if (baseRecord && !computedChangedFields) {
          const diff = computeFieldDiff(baseRecord, parsedBody);
          computedFieldDiff = diff.fieldDiff;
          computedChangedFields = diff.changedFields;
        }
      }
    } catch {
      // ignore non-JSON body
    }
  }

  const job = {
    id,
    tempId,
    path: String(path || ""),
    method: upperMethod,
    isFormData,
    body: serializedBody,
    fields: serializedFd ? serializedFd.fields : [],
    files: serializedFd ? serializedFd.files : [],
    headers: safeHeaders,
    baseUpdatedAt: resolvedBaseUpdatedAt ? String(resolvedBaseUpdatedAt) : null,
    fieldDiff: computedFieldDiff,
    changedFields: computedChangedFields,
    label: label || buildJobLabel(upperMethod, path),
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

function extractCreatedId(parsed) {
  if (!parsed || typeof parsed !== "object") return null;
  const candidate =
    parsed.id ?? parsed.row?.id ?? parsed.item?.id ?? parsed.expense?.id ?? parsed.data?.id ?? null;
  return candidate != null && candidate !== "" ? String(candidate) : null;
}

const SYNC_TIMEOUT_MS = 5000;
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
        await putJob({ ...job, status: "pending" });
        pausedForAuth = true;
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
            ? "Sync skipped after 5s timeout"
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
      "Offline sync took longer than 5 seconds and was skipped. Tap 'Sync now' to retry.",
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
    const { syncDeltaOnReconnect } = await import("./deltaSync");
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
      const { warmOfflineMasterData } = await import("./offlineWarmup");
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
