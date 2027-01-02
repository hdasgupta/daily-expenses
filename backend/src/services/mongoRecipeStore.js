/**
 * @file backend/src/services/mongoRecipeStore.js
 * @description MongoDB-backed recipe catalog store and live in-memory cache.
 *              Replaces the obsolete backend/src/data/recipes.json file.
 * @exports staticRecipes, staticRecipesById, staticRecipesByName, staticRecipesLowerNames,
 *          STATIC_RECIPES_VERSION, UNIQUE_INGREDIENTS, UNIQUE_INGREDIENTS_BY_KEY,
 *          refreshMongoRecipeCache, ensureMongoRecipesLoaded, isMongoRecipeCacheLoaded,
 *          getStaticRecipesVersion
 */

import { env } from "../config/env.js";
import { getMongoDb } from "../db/mongo.js";

// Live mutable collections preserved by reference for existing consumers.
export const staticRecipes = [];
export const staticRecipesById = new Map();
export const staticRecipesLowerNames = [];
export const staticRecipesByName = new Map();
export const UNIQUE_INGREDIENTS = [];
export const UNIQUE_INGREDIENTS_BY_KEY = new Map();
export const RECIPE_CATEGORIES = [];
export const RECIPE_REGIONS = [];

export let STATIC_RECIPES_VERSION = "0-0";

export function getRecipeFilterFacets() {
  return {
    categories: ["All", ...RECIPE_CATEGORIES],
    regions: ["All", ...RECIPE_REGIONS],
  };
}

let cacheLoaded = false;
let inFlightLoadPromise = null;
let lastLoadedAt = null;

export function isMongoRecipeCacheLoaded() {
  return cacheLoaded;
}

export function getStaticRecipesVersion() {
  return STATIC_RECIPES_VERSION;
}

function rebuildIndexes(docs) {
  staticRecipes.length = 0;
  staticRecipesById.clear();
  staticRecipesLowerNames.length = 0;
  staticRecipesByName.clear();
  UNIQUE_INGREDIENTS.length = 0;
  UNIQUE_INGREDIENTS_BY_KEY.clear();
  RECIPE_CATEGORIES.length = 0;
  RECIPE_REGIONS.length = 0;

  const ingByKey = new Map();
  const catSet = new Set();
  const regSet = new Set();

  for (const doc of docs) {
    if (!doc || typeof doc !== "object") continue;
    const { _id, nameLower, source, createdAt, updatedAt, ...rest } = doc;
    const id = String(rest.id || _id || "").trim();
    const name = String(rest.name || "").trim();
    if (!id || !name) continue;

    const clean = { ...rest, id, name };
    const lower = name.toLowerCase();

    staticRecipes.push(clean);
    staticRecipesById.set(id, clean);
    staticRecipesLowerNames.push(lower);
    staticRecipesByName.set(lower, clean);
    if (clean.category) catSet.add(String(clean.category).trim());
    if (clean.region) regSet.add(String(clean.region).trim());

    const ingredients = Array.isArray(clean.ingredients) ? clean.ingredients : [];
    const seenInRecipe = new Set();
    for (const ing of ingredients) {
      const rawName = String(ing?.name || "").trim();
      if (!rawName) continue;
      const key = rawName.toLowerCase().replace(/\s+/g, " ");
      if (!ingByKey.has(key)) {
        ingByKey.set(key, {
          ingredientKey: key,
          ingredientName: rawName,
          recipeCount: 0,
          units: new Set(),
        });
      }
      const entry = ingByKey.get(key);
      if (!seenInRecipe.has(key)) {
        entry.recipeCount += 1;
        seenInRecipe.add(key);
      }
      const unit = String(ing?.unit || "").trim();
      if (unit) entry.units.add(unit);
    }
  }

  for (const entry of ingByKey.values()) {
    const normalized = {
      ingredientKey: entry.ingredientKey,
      ingredientName: entry.ingredientName,
      recipeCount: entry.recipeCount,
      units: Array.from(entry.units).slice(0, 5),
    };
    UNIQUE_INGREDIENTS.push(normalized);
    UNIQUE_INGREDIENTS_BY_KEY.set(normalized.ingredientKey, normalized);
  }

  RECIPE_CATEGORIES.push(...Array.from(catSet).sort((a, b) => a.localeCompare(b)));
  RECIPE_REGIONS.push(...Array.from(regSet).sort((a, b) => a.localeCompare(b)));

  const lastId = staticRecipes[staticRecipes.length - 1]?.id || "0";
  STATIC_RECIPES_VERSION = `${staticRecipes.length}-${lastId}`;
}

export async function refreshMongoRecipeCache({ force = false } = {}) {
  if (cacheLoaded && !force) {
    return {
      skipped: true,
      count: staticRecipes.length,
      version: STATIC_RECIPES_VERSION,
      lastLoadedAt,
    };
  }
  if (inFlightLoadPromise && !force) {
    return inFlightLoadPromise;
  }

  inFlightLoadPromise = (async () => {
    const db = await getMongoDb();
    if (!db) {
      return { skipped: true, reason: "mongodb_not_configured", count: staticRecipes.length };
    }
    const collectionName = env.mongodbRecipesCollection || "recipes";
    const docs = await db
      .collection(collectionName)
      .find({})
      .sort({ nameLower: 1, id: 1 })
      .toArray();

    rebuildIndexes(docs);
    cacheLoaded = true;
    lastLoadedAt = new Date().toISOString();

    return {
      skipped: false,
      count: staticRecipes.length,
      uniqueIngredients: UNIQUE_INGREDIENTS.length,
      version: STATIC_RECIPES_VERSION,
      collectionName,
      lastLoadedAt,
    };
  })().finally(() => {
    inFlightLoadPromise = null;
  });

  return inFlightLoadPromise;
}

export async function ensureMongoRecipesLoaded() {
  if (cacheLoaded && staticRecipes.length > 0) return;
  await refreshMongoRecipeCache({ force: false });
}

function escapeRegex(str) {
  return String(str || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function cleanMongoDoc(doc) {
  if (!doc || typeof doc !== "object") return null;
  const { _id, nameLower, source, createdAt, updatedAt, score, ...rest } = doc;
  const id = String(rest.id || _id || "").trim();
  const name = String(rest.name || "").trim();
  if (!id || !name) return null;
  return { ...rest, id, name, _textScore: typeof score === "number" ? score : 0 };
}

export async function searchRecipesInMongo({
  q = "",
  category = "",
  region = "",
  ingredients = [],
} = {}) {
  const cleanQ = String(q || "").trim();
  const cleanCat = String(category || "").trim();
  const cleanReg = String(region || "").trim();
  const cleanIngs = (Array.isArray(ingredients) ? ingredients : [])
    .map((s) => String(s || "").trim())
    .filter(Boolean);

  const db = await getMongoDb().catch(() => null);
  if (!db) {
    return { items: staticRecipes, usedTextIndex: false, fromMongo: false };
  }

  const collectionName = env.mongodbRecipesCollection || "recipes";
  const col = db.collection(collectionName);
  const baseFilter = {};
  if (cleanCat && cleanCat.toLowerCase() !== "all") {
    baseFilter.category = cleanCat;
  }
  if (cleanReg && cleanReg.toLowerCase() !== "all") {
    baseFilter.region = cleanReg;
  }
  if (cleanIngs.length > 0) {
    baseFilter.$and = cleanIngs.map((ing) => ({
      "ingredients.name": { $regex: escapeRegex(ing), $options: "i" },
    }));
  }

  if (cleanQ) {
    // 1. Try MongoDB compound text index first
    try {
      const textDocs = await col
        .find({ ...baseFilter, $text: { $search: cleanQ } }, { projection: { score: { $meta: "textScore" } } })
        .sort({ score: { $meta: "textScore" }, nameLower: 1 })
        .toArray();
      if (textDocs.length > 0) {
        return {
          items: textDocs.map(cleanMongoDoc).filter(Boolean),
          usedTextIndex: true,
          fromMongo: true,
        };
      }
    } catch {
      // Text index unavailable or query syntax fallback below
    }

    // 2. Fallback to partial/prefix regex on nameLower & ingredients.name
    const rx = new RegExp(escapeRegex(cleanQ), "i");
    const regexFilter = {
      ...baseFilter,
      $or: [
        { nameLower: { $regex: escapeRegex(cleanQ.toLowerCase()) } },
        { "ingredients.name": rx },
        { category: rx },
        { region: rx },
      ],
    };
    const regexDocs = await col.find(regexFilter).sort({ nameLower: 1, id: 1 }).toArray();
    return {
      items: regexDocs.map(cleanMongoDoc).filter(Boolean),
      usedTextIndex: false,
      fromMongo: true,
    };
  }

  const docs = await col.find(baseFilter).sort({ nameLower: 1, id: 1 }).toArray();
  return {
    items: docs.map(cleanMongoDoc).filter(Boolean),
    usedTextIndex: false,
    fromMongo: true,
  };
}
