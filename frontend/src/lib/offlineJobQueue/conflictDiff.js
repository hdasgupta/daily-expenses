/**
 * @file frontend/src/lib/offlineJobQueue/conflictDiff.js
 * @description Field-level offline conflict diffing, job enqueueing, and retry/clear actions.
 */

import { flushOfflineQueue } from "./syncEngine";
import {
  buildJobLabel,
  emitQueueChange,
  inferResourceTag,
  listOfflineJobs,
  makeOfflineTempId,
  putJob,
  removeOfflineJob,
  serializeFormData,
} from "./storage";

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

