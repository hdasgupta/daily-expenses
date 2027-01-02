/**
 * @file backend/src/controllers/dietChart/recipeCatalogPagination.js
 * @description Server-side sorting & pagination helper for MongoDB-backed GET /recipes queries.
 * @exports isPaginatedRecipeRequest, parseRecipeQueryParams, sortAndPaginateEnrichedRecipes
 */

import { getRecipeFilterFacets } from "../../services/mongoRecipeStore.js";

export function isPaginatedRecipeRequest(query = {}) {
  return (
    query.paginated === "1" ||
    query.paginated === "true" ||
    query.page !== undefined ||
    query.limit !== undefined
  );
}

export function parseRecipeQueryParams(query = {}) {
  const q = String(query.q || query.search || "").trim();
  const category = String(query.category || "").trim();
  const region = String(query.region || "").trim();
  const rawIng = String(query.ingredients || "").trim();
  const ingredients = rawIng
    ? rawIng.split(",").map((s) => s.trim()).filter(Boolean)
    : [];
  const sortColumn = String(query.sortColumn || "usageCount").trim();
  const sortDirection = String(query.sortDirection || "desc").trim().toLowerCase() === "asc" ? "asc" : "desc";
  const page = Math.max(1, Number.parseInt(String(query.page || "1"), 10) || 1);
  const limit = Math.min(100, Math.max(10, Number.parseInt(String(query.limit || "30"), 10) || 30));
  return { q, category, region, ingredients, sortColumn, sortDirection, page, limit };
}

function getTotalTime(r) {
  return (Number(r?.prepTimeMinutes || 0) || 0) + (Number(r?.cookTimeMinutes || 0) || 0);
}

export function sortAndPaginateEnrichedRecipes(enriched, params, meta = {}) {
  const { q, sortColumn, sortDirection, page, limit } = params;
  const dir = sortDirection === "asc" ? 1 : -1;
  const list = [...enriched];

  list.sort((a, b) => {
    if (q && meta.usedTextIndex && (b._textScore || 0) !== (a._textScore || 0)) {
      return (b._textScore || 0) - (a._textScore || 0);
    }
    if (sortColumn === "name") {
      return String(a.name || "").localeCompare(String(b.name || "")) * dir;
    }
    if (sortColumn === "totalTime") {
      const diff = getTotalTime(a) - getTotalTime(b);
      if (diff !== 0) return diff * dir;
      return String(a.name || "").localeCompare(String(b.name || ""));
    }
    if (sortColumn === "ingredientCount") {
      const ac = Array.isArray(a.ingredients) ? a.ingredients.length : 0;
      const bc = Array.isArray(b.ingredients) ? b.ingredients.length : 0;
      if (ac !== bc) return (ac - bc) * dir;
      return String(a.name || "").localeCompare(String(b.name || ""));
    }
    const diff = (Number(a.usageCount) || 0) - (Number(b.usageCount) || 0);
    if (diff !== 0) return diff * dir;
    const uDiff = (Number(a.userUsageCount) || 0) - (Number(b.userUsageCount) || 0);
    if (uDiff !== 0) return uDiff * dir;
    return String(a.name || "").localeCompare(String(b.name || ""));
  });

  const total = list.length;
  const start = (page - 1) * limit;
  const items = list.slice(start, start + limit).map(({ _textScore, ...rest }) => rest);
  const { categories, regions } = getRecipeFilterFacets();

  return {
    items,
    total,
    page,
    limit,
    hasMore: start + items.length < total,
    categories,
    regions,
    source: meta.fromMongo ? "mongodb" : "cache",
  };
}
