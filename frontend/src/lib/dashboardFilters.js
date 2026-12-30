/**
 * @file frontend/src/lib/dashboardFilters.js
 * @description Frontend helper library for Dashboard Filters.
 * @exports readCachedDashboardFilters, writeCachedDashboardFilters, readCachedDashboardPresets, writeCachedDashboardPresets, findMatchingPresetId
 */

function dashboardFilterCacheKey(userId, reportKey) {
  return `dashboard_filters:${userId || "anon"}:${reportKey || ""}`;
}

function dashboardPresetsCacheKey(userId) {
  return `dashboard_filter_presets:${userId || "anon"}`;
}

export function readCachedDashboardFilters(userId, reportKey) {
  if (!reportKey) return { categories: [], survivors: [], locations: [] };
  try {
    const raw = localStorage.getItem(dashboardFilterCacheKey(userId, reportKey));
    if (!raw) return { categories: [], survivors: [], locations: [] };
    const parsed = JSON.parse(raw);
    return {
      categories: Array.isArray(parsed?.categories)
        ? parsed.categories.map(String).filter(Boolean)
        : [],
      survivors: Array.isArray(parsed?.survivors)
        ? parsed.survivors.map(String).filter(Boolean)
        : [],
      locations: Array.isArray(parsed?.locations)
        ? parsed.locations.map(String).filter(Boolean)
        : [],
    };
  } catch {
    return { categories: [], survivors: [], locations: [] };
  }
}

export function writeCachedDashboardFilters(userId, reportKey, filters) {
  if (!reportKey) return;
  try {
    localStorage.setItem(
      dashboardFilterCacheKey(userId, reportKey),
      JSON.stringify({
        categories: Array.isArray(filters?.categories)
          ? filters.categories.map(String).filter(Boolean)
          : [],
        survivors: Array.isArray(filters?.survivors)
          ? filters.survivors.map(String).filter(Boolean)
          : [],
        locations: Array.isArray(filters?.locations)
          ? filters.locations.map(String).filter(Boolean)
          : [],
      }),
    );
  } catch {
    // ignore storage errors
  }
}

export function readCachedDashboardPresets(userId) {
  try {
    const raw = localStorage.getItem(dashboardPresetsCacheKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function writeCachedDashboardPresets(userId, presets) {
  try {
    localStorage.setItem(
      dashboardPresetsCacheKey(userId),
      JSON.stringify(Array.isArray(presets) ? presets : []),
    );
  } catch {
    // ignore storage errors
  }
}

function normalizedIdKey(list) {
  return [...new Set((Array.isArray(list) ? list : []).map(String).filter(Boolean))]
    .sort()
    .join(",");
}

export function findMatchingPresetId(presets, categories, survivors, locations = []) {
  if (!Array.isArray(presets) || !presets.length) return "";
  const catKey = normalizedIdKey(categories);
  const survKey = normalizedIdKey(survivors);
  const locKey = normalizedIdKey(locations);
  if (!catKey && !survKey && !locKey) return "";
  const match = presets.find(
    (p) =>
      normalizedIdKey(p?.categories) === catKey &&
      normalizedIdKey(p?.survivors) === survKey &&
      normalizedIdKey(p?.locations) === locKey,
  );
  return match?.id != null ? String(match.id) : "";
}
