/**
 * @file frontend/src/lite/offlineCacheShim.js
 * @description No-op offlineCache replacement for Lite Mode APK (no IndexedDB/SQLite cache).
 */

export function isCacheableOfflinePath() {
  return false;
}

export async function getOfflineCache() {
  return null;
}

export async function setOfflineCache() {}

export async function invalidateOfflineCacheForMutation() {}

export async function clearOfflineCache() {}
