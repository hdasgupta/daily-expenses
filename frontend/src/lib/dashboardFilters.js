function dashboardFilterCacheKey(userId, reportKey) {
  return `dashboard_filters:${userId || "anon"}:${reportKey || ""}`;
}

export function readCachedDashboardFilters(userId, reportKey) {
  try {
    const raw = localStorage.getItem(dashboardFilterCacheKey(userId, reportKey));
    if (!raw) return { categories: [], survivors: [] };
    const parsed = JSON.parse(raw);
    return {
      categories: Array.isArray(parsed?.categories)
        ? parsed.categories.map(String).filter(Boolean)
        : [],
      survivors: Array.isArray(parsed?.survivors)
        ? parsed.survivors.map(String).filter(Boolean)
        : [],
    };
  } catch {
    return { categories: [], survivors: [] };
  }
}

export function writeCachedDashboardFilters(userId, reportKey, filters) {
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
      }),
    );
  } catch {
    // ignore storage errors
  }
}
