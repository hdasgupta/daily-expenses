/**
 * @file frontend/src/lib/offlineJobQueue/storage.js
 * @description Persistent job storage (Android Room / SQLite bridge / IndexedDB), FormData serialization, and temp-ID helpers.
 */

import { QUEUE_STORE, openOfflineDb } from "../offlineDb";
import { getNativeRdbmsPlugin } from "../nativeRdbmsPlugin";
import { getOfflineCache, setOfflineCache } from "../offlineCache";

export const OFFLINE_QUEUE_EVENT = "app:offline-queue-changed";
export const TEMP_ID_MAP_KEY = "offline:temp-id-map";
export const TEMP_ID_REGEX = /offline_temp:[a-z]+:[a-z0-9-]+/gi;

const NON_QUEUEABLE_PREFIXES = [
  "/auth/",
  "/scheduler/tick",
  "/client-errors",
  "/me/last-page",
  "/marketing-locations/track-selection",
  "/expenses/check-anomalies",
];

export function emitToast(type, message) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("app:toast", { detail: { type, message } }));
}

let syncingState = false;
export function setQueueSyncingState(value) {
  syncingState = Boolean(value);
}

export function emitQueueChange(extra = {}) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(OFFLINE_QUEUE_EVENT, {
      detail: { syncing: syncingState, ...extra },
    }),
  );
}

export function isOfflineTempId(value) {
  return typeof value === "string" && value.startsWith("offline_temp:");
}

export function inferResourceTag(path, method) {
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

export function buildJobLabel(method, path) {
  const clean = String(path || "").split("?")[0];
  return `${String(method || "POST").toUpperCase()} ${clean}`;
}

export async function loadTempIdMap() {
  const hit = await getOfflineCache(TEMP_ID_MAP_KEY);
  return hit?.data && typeof hit.data === "object" ? { ...hit.data } : {};
}

export async function saveTempIdMap(map) {
  await setOfflineCache(TEMP_ID_MAP_KEY, map);
}

export function replaceTempIdsInString(input, idMap) {
  if (typeof input !== "string" || !input.includes("offline_temp:")) return input;
  return input.replace(TEMP_ID_REGEX, (match) => (idMap[match] ? String(idMap[match]) : match));
}

export function serializeFormData(fd) {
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

export async function putJob(job) {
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

