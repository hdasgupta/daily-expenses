/**
 * @file backend/src/controllers/dietChart/recipeCatalog.js
 * @description Static recipe catalog loading, snapshot normalization, unit conversion, feedback schema, and listRecipes.
 */

import { q } from "../../db/index.js";
import { todayIso } from "../../utils/dates.js";
import {
  STATIC_RECIPES_VERSION,
  ensureMongoRecipesLoaded,
  getStaticRecipesVersion,
  refreshMongoRecipeCache,
  searchRecipesInMongo,
  staticRecipes,
  staticRecipesById,
  staticRecipesByName,
  staticRecipesLowerNames,
} from "../../services/mongoRecipeStore.js";
import {
  isPaginatedRecipeRequest,
  parseRecipeQueryParams,
  sortAndPaginateEnrichedRecipes,
} from "./recipeCatalogPagination.js";
import {
  enrichRecipeItem,
  getRecipeEnrichment,
  invalidateRecipeEnrichmentCache,
} from "./recipeEnrichmentCache.js";

export {
  STATIC_RECIPES_VERSION,
  ensureMongoRecipesLoaded,
  getStaticRecipesVersion,
  refreshMongoRecipeCache,
  staticRecipes,
  staticRecipesById,
  staticRecipesByName,
  staticRecipesLowerNames,
  invalidateRecipeEnrichmentCache,
};

export function normalizeRecipeSnapshot(snapshot, recipeId = null) {
  let parsed = snapshot;
  if (typeof parsed === "string") {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      parsed = null;
    }
  }
  if (parsed && typeof parsed === "object" && parsed.name) {
    const fallback =
      (parsed.id && staticRecipesById.get(String(parsed.id))) ||
      staticRecipesByName.get(
        String(parsed.name || "")
          .trim()
          .toLowerCase(),
      ) ||
      null;
    if (fallback) {
      return {
        ...fallback,
        ...parsed,
        ingredients:
          Array.isArray(parsed.ingredients) && parsed.ingredients.length
            ? parsed.ingredients
            : fallback.ingredients || [],
        steps:
          Array.isArray(parsed.steps) && parsed.steps.length ? parsed.steps : fallback.steps || [],
      };
    }
    return parsed;
  }
  if (recipeId && staticRecipesById.has(String(recipeId))) {
    return staticRecipesById.get(String(recipeId));
  }
  return (
    parsed || { name: "Recipe", category: "Other", region: "Indian", ingredients: [], steps: [] }
  );
}

export const RECIPE_UNIT_FAMILY = {
  kg: { family: "mass", toBase: 1000 },
  kilogram: { family: "mass", toBase: 1000 },
  kilograms: { family: "mass", toBase: 1000 },
  kilo: { family: "mass", toBase: 1000 },
  g: { family: "mass", toBase: 1 },
  gm: { family: "mass", toBase: 1 },
  gms: { family: "mass", toBase: 1 },
  gram: { family: "mass", toBase: 1 },
  grams: { family: "mass", toBase: 1 },
  l: { family: "volume", toBase: 1000 },
  ltr: { family: "volume", toBase: 1000 },
  liter: { family: "volume", toBase: 1000 },
  liters: { family: "volume", toBase: 1000 },
  litre: { family: "volume", toBase: 1000 },
  litres: { family: "volume", toBase: 1000 },
  ml: { family: "volume", toBase: 1 },
  milliliter: { family: "volume", toBase: 1 },
  millilitre: { family: "volume", toBase: 1 },
  milliliters: { family: "volume", toBase: 1 },
  millilitres: { family: "volume", toBase: 1 },
};

export function convertRecipeUnitQty(qty, fromUnitName, toUnitName) {
  const n = Number(qty);
  if (!Number.isFinite(n) || n <= 0) return null;
  const fNorm = String(fromUnitName || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z]/g, "");
  const tNorm = String(toUnitName || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z]/g, "");
  if (!fNorm && !tNorm) return n;
  if (fNorm === tNorm) return n;
  const fMeta = RECIPE_UNIT_FAMILY[fNorm];
  const tMeta = RECIPE_UNIT_FAMILY[tNorm];
  if (fMeta && tMeta && fMeta.family === tMeta.family) {
    return (n * fMeta.toBase) / tMeta.toBase;
  }
  return null;
}

let recipeFeedbackTableReady = false;
export async function ensureRecipeFeedbackTable() {
  if (recipeFeedbackTableReady) return;
  await q(`
    CREATE TABLE IF NOT EXISTS public.recipe_feedback (
      recipe_id TEXT PRIMARY KEY,
      recipe_name TEXT NOT NULL,
      status VARCHAR(16) NOT NULL DEFAULT 'none' CHECK (status IN ('none', 'like', 'dislike')),
      updated_by BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
  recipeFeedbackTableReady = true;
}

export async function listRecipes(req, res) {
  res.set("Cache-Control", "private, no-cache");
  try {
    const userId = req.user?.id || null;
    const forceFresh = req.query.fresh === "1" || req.query.fresh === "true";
    const paginatedMode = isPaginatedRecipeRequest(req.query);

    const [enrichment, mongoRes] = await Promise.all([
      getRecipeEnrichment(userId, ensureRecipeFeedbackTable, convertRecipeUnitQty, { forceFresh }),
      paginatedMode
        ? searchRecipesInMongo(parseRecipeQueryParams(req.query))
        : ensureMongoRecipesLoaded().then(() => null),
    ]);

    if (paginatedMode) {
      const params = parseRecipeQueryParams(req.query);
      const enriched = mongoRes.items.map((r) =>
        enrichRecipeItem(r, String(r.name || "").trim().toLowerCase(), enrichment),
      );
      return res.json(sortAndPaginateEnrichedRecipes(enriched, params, mongoRes));
    }

    const etag = `W/"recipes-${STATIC_RECIPES_VERSION}-${userId || "anon"}-${enrichment.usageRowCount}-${enrichment.stockOutRecipeSet.size}-${enrichment.plannedStockOutSet.size}-${enrichment.feedbackHash >>> 0}-${enrichment.approxSig >>> 0}-${enrichment.signatureHash >>> 0}"`;
    res.set("ETag", etag);
    if (req.headers["if-none-match"] === etag) {
      return res.status(304).end();
    }

    const used = [];
    const unused = [];
    for (let i = 0; i < staticRecipes.length; i += 1) {
      const item = enrichRecipeItem(staticRecipes[i], staticRecipesLowerNames[i], enrichment);
      if (item.usageCount > 0 || item.userUsageCount > 0) {
        used.push(item);
      } else {
        unused.push(item);
      }
    }

    if (used.length > 1) {
      used.sort((a, b) => {
        if (b.usageCount !== a.usageCount) return b.usageCount - a.usageCount;
        if (b.userUsageCount !== a.userUsageCount) return b.userUsageCount - a.userUsageCount;
        return String(a.name || "").localeCompare(String(b.name || ""));
      });
    }

    return res.json(used.length ? [...used, ...unused] : unused);
  } catch {
    return res.json(staticRecipes);
  }
}

const readOnlyRecipeResponse = (_req, res) =>
  res.status(405).json({
    error:
      "The recipe catalogue is read-only. Update backend/src/data/recipes.json and redeploy to change recipes.",
  });
export const createRecipe = readOnlyRecipeResponse;
export const updateRecipe = readOnlyRecipeResponse;
export const deleteRecipe = readOnlyRecipeResponse;
