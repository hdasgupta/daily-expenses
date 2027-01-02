/**
 * @file frontend/src/lite/offlineWarmupShim.js
 * @description No-op offlineWarmup replacement for Lite Mode APK (no background offline warmup).
 */

export async function warmOfflineMasterData() {}

export async function getAllCachedItemUnitPrices() {
  return {};
}

export async function getCachedItemUnitPrice() {
  return null;
}

export async function getCachedSurvivors() {
  return [];
}
