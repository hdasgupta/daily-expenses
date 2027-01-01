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

export let STATIC_RECIPES_VERSION = "0-0";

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

  const ingByKey = new Map();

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
