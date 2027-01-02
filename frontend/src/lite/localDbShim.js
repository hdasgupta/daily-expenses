/**
 * @file frontend/src/lite/localDbShim.js
 * @description No-op localDb replacement for Lite Mode APK (no local IndexedDB/Room mirror).
 */

export async function getLocalDb() {
  return null;
}

export async function saveMasterCategories() {}

export async function saveMasterItems() {}

export async function getItemsByCategory() {
  return [];
}

export async function saveRecipeStockOutSnapshot() {}

export async function getRecipeStockOutSnapshot() {
  return null;
}
