/**
 * @file frontend/src/lite/deltaSyncShim.js
 * @description No-op deltaSync replacement for Lite Mode APK.
 */

export const DELTA_SYNC_EVENT = "app:delta-sync-completed";

export function getDeltaCursor() {
  return null;
}

export function setDeltaCursor() {}

export async function seedDeltaCursorFromServer() {}

export async function syncDeltaOnReconnect() {
  return { synced: false, skipped: true };
}
