// Deduplicate concurrent identical GET requests and cache static/semi-static metadata.
export const inFlightGetRequests = new Map();
export const responseCache = new Map();
export const MAX_RESPONSE_CACHE_ENTRIES = 40;

export function getCacheTtlMs(path, options) {
  if (options.noCache || options.cache === false) return 0;
  const cleanPath = String(path || "")
    .split("?")[0]
    .toLowerCase();
  if (cleanPath === "/recipes") return 5 * 60 * 1000;
  if (
    cleanPath === "/meta/categories" ||
    cleanPath === "/meta/units" ||
    cleanPath === "/meta/survivors" ||
    cleanPath.startsWith("/meta/items/") ||
    cleanPath === "/categories" ||
    cleanPath === "/marketing-locations"
  ) {
    return 5 * 60 * 1000;
  }
  return 0;
}

export function invalidateCacheForMutation(path) {
  const cleanPath = String(path || "")
    .split("?")[0]
    .toLowerCase();
  if (cleanPath.startsWith("/auth/")) {
    responseCache.clear();
    return;
  }
  if (
    cleanPath.startsWith("/diet-chart") ||
    cleanPath.startsWith("/recipes") ||
    cleanPath.startsWith("/inventory")
  ) {
    for (const key of responseCache.keys()) {
      if (key.includes(":/recipes")) responseCache.delete(key);
    }
  }
  if (
    cleanPath.startsWith("/meta") ||
    cleanPath.startsWith("/categories") ||
    cleanPath.startsWith("/items") ||
    cleanPath.startsWith("/units") ||
    cleanPath.startsWith("/survivors") ||
    cleanPath.startsWith("/expenses") ||
    cleanPath.startsWith("/marketing-list") ||
    cleanPath.startsWith("/marketing-locations") ||
    cleanPath.startsWith("/bulk-upload") ||
    cleanPath.startsWith("/inventory/recipe-categories") ||
    cleanPath.startsWith("/ingredient-mappings")
  ) {
    for (const key of responseCache.keys()) {
      if (
        key.includes(":/meta/categories") ||
        key.includes(":/meta/units") ||
        key.includes(":/meta/survivors") ||
        key.includes(":/meta/items/") ||
        key.includes(":/categories") ||
        key.includes(":/marketing-locations")
      ) {
        responseCache.delete(key);
      }
    }
  }
}

export function cloneCachedData(data) {
  if (data === null || typeof data !== "object") return data;
  if (typeof structuredClone === "function") {
    return structuredClone(data);
  }
  return JSON.parse(JSON.stringify(data));
}
