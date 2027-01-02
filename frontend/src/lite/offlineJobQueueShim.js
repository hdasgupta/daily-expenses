/**
 * @file frontend/src/lite/offlineJobQueueShim.js
 * @description No-op offlineJobQueue replacement for Lite Mode APK (no offline mutation queue).
 */

export const OFFLINE_QUEUE_EVENT = "app:offline-queue-changed";

export function isOfflineTempId() {
  return false;
}

export function makeOfflineTempId(prefix = "tmp") {
  return `${prefix}-${Date.now()}`;
}

export function canQueueOfflineMutation() {
  return false;
}

export async function listOfflineJobs() {
  return [];
}

export async function removeOfflineJob() {}

export async function removeOfflineJobWithDependents() {}

export function computeFieldDiff() {
  return [];
}

export async function enqueueOfflineJob() {
  throw new Error("Offline mode is not available in Lite Mode.");
}

export async function retryOfflineJob() {}

export async function retryAllFailedJobs() {}

export async function clearFailedJobs() {}

export function cancelOfflineSync() {}

export function forceStopOfflineSync() {}

export async function forceStopOfflineJob() {}

export async function flushOfflineQueue() {
  return { processed: 0, failed: 0 };
}

export async function refreshAllCachesOnReconnect() {}

export function initOfflineSync() {}
