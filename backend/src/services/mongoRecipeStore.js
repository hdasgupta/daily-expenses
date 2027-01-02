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
let mutationSeq = 0;

export function normalizeRecipeIngredientKey(name) {
  return String(name || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function hydrateIngredientImportance(doc) {
  const roles = {};
  const rawIngredients = Array.isArray(doc?.ingredients) ? doc.ingredients : [];
  for (const ing of rawIngredients) {
    const key = normalizeRecipeIngredientKey(ing?.name);
    const imp = String(ing?.importance || "").trim().toLowerCase();
    if (key && (imp === "main" || imp === "optional")) {
      roles[key] = imp;
    }
  }
  const classifications = Array.isArray(doc?.ingredientClassifications)
    ? doc.ingredientClassifications
    : [];
  for (const entry of classifications) {
    const key = normalizeRecipeIngredientKey(entry?.ingredientKey || entry?.ingredientName);
    const imp = String(entry?.importance || "").trim().toLowerCase();
    if (key && (imp === "main" || imp === "optional")) {
      roles[key] = imp;
    }
  }
  const ingredients = rawIngredients.map((ing) => {
    if (!ing || typeof ing !== "object") return ing;
    const key = normalizeRecipeIngredientKey(ing.name);
    const imp = key ? roles[key] : undefined;
    if (imp) {
      return { ...ing, importance: imp };
    }
    if ("importance" in ing) {
      const { importance: _drop, ...restIng } = ing;
      return restIng;
    }
    return ing;
  });
  return { ingredientRoles: roles, ingredients };
}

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
    const { _id, nameLower, source, createdAt, updatedAt, ingredientClassifications: _ic, ...rest } = doc;
    const id = String(rest.id || _id || "").trim();
    const name = String(rest.name || "").trim();
    if (!id || !name) continue;

    const { ingredientRoles, ingredients: hydratedIngredients } = hydrateIngredientImportance(doc);
    const clean = { ...rest, id, name, ingredients: hydratedIngredients, ingredientRoles };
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
  STATIC_RECIPES_VERSION = `${staticRecipes.length}-${lastId}-${mutationSeq}`;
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

function matchesFilterInMemory(recipe, { cleanCat, cleanReg, cleanIngsLower }) {
  if (cleanCat && String(recipe.category || "").trim().toLowerCase() !== cleanCat) {
    return false;
  }
  if (cleanReg && String(recipe.region || "").trim().toLowerCase() !== cleanReg) {
    return false;
  }
  if (cleanIngsLower.length > 0) {
    const ings = Array.isArray(recipe.ingredients) ? recipe.ingredients : [];
    for (let i = 0; i < cleanIngsLower.length; i += 1) {
      const target = cleanIngsLower[i];
      let found = false;
      for (let j = 0; j < ings.length; j += 1) {
        if (String(ings[j]?.name || "").toLowerCase().includes(target)) {
          found = true;
          break;
        }
      }
      if (!found) return false;
    }
  }
  return true;
}

export async function searchRecipesInMongo({
  q = "",
  category = "",
  region = "",
  ingredients = [],
} = {}) {
  await ensureMongoRecipesLoaded();

  const cleanQ = String(q || "").trim();
  const cleanCatRaw = String(category || "").trim();
  const cleanRegRaw = String(region || "").trim();
  const cleanCat = cleanCatRaw && cleanCatRaw.toLowerCase() !== "all" ? cleanCatRaw.toLowerCase() : "";
  const cleanReg = cleanRegRaw && cleanRegRaw.toLowerCase() !== "all" ? cleanRegRaw.toLowerCase() : "";
  const cleanIngsLower = (Array.isArray(ingredients) ? ingredients : [])
    .map((s) => String(s || "").trim().toLowerCase())
    .filter(Boolean);

  // Fast path: no text query -> filter live MongoDB in-memory store in <1ms (0 Atlas round-trips)
  if (!cleanQ) {
    if (!cleanCat && !cleanReg && cleanIngsLower.length === 0) {
      return { items: staticRecipes, usedTextIndex: false, fromMongo: true };
    }
    const items = staticRecipes.filter((r) =>
      matchesFilterInMemory(r, { cleanCat, cleanReg, cleanIngsLower }),
    );
    return { items, usedTextIndex: false, fromMongo: true };
  }

  // Text query path: use MongoDB $text index with tiny { id, score } projection, hydrate from staticRecipesById
  const db = await getMongoDb().catch(() => null);
  if (db) {
    try {
      const collectionName = env.mongodbRecipesCollection || "recipes";
      const col = db.collection(collectionName);
      const textFilter = { $text: { $search: cleanQ } };
      if (cleanCatRaw && cleanCatRaw.toLowerCase() !== "all") textFilter.category = cleanCatRaw;
      if (cleanRegRaw && cleanRegRaw.toLowerCase() !== "all") textFilter.region = cleanRegRaw;

      const textHits = await col
        .find(textFilter, { projection: { _id: 0, id: 1, score: { $meta: "textScore" } } })
        .sort({ score: { $meta: "textScore" }, nameLower: 1 })
        .toArray();

      if (textHits.length > 0) {
        const items = [];
        for (let i = 0; i < textHits.length; i += 1) {
          const hit = textHits[i];
          const recipe = staticRecipesById.get(String(hit.id || ""));
          if (!recipe) continue;
          if (cleanIngsLower.length > 0 && !matchesFilterInMemory(recipe, { cleanCat: "", cleanReg: "", cleanIngsLower })) {
            continue;
          }
          items.push({ ...recipe, _textScore: typeof hit.score === "number" ? hit.score : 0 });
        }
        if (items.length > 0) {
          return { items, usedTextIndex: true, fromMongo: true };
        }
      }
    } catch {
      // Fallback to instant in-memory substring match below
    }
  }

  // Instant in-memory partial/prefix substring fallback (<2ms, avoids unindexed Atlas scan)
  const qLower = cleanQ.toLowerCase();
  const items = [];
  for (let i = 0; i < staticRecipes.length; i += 1) {
    const recipe = staticRecipes[i];
    if (!matchesFilterInMemory(recipe, { cleanCat, cleanReg, cleanIngsLower })) continue;
    const nameMatch = staticRecipesLowerNames[i].includes(qLower);
    let matched = nameMatch;
    if (!matched) {
      if (String(recipe.category || "").toLowerCase().includes(qLower)) matched = true;
      else if (String(recipe.region || "").toLowerCase().includes(qLower)) matched = true;
      else if (Array.isArray(recipe.ingredients)) {
        for (let j = 0; j < recipe.ingredients.length; j += 1) {
          if (String(recipe.ingredients[j]?.name || "").toLowerCase().includes(qLower)) {
            matched = true;
            break;
          }
        }
      }
    }
    if (matched) items.push(recipe);
  }
  return { items, usedTextIndex: false, fromMongo: true };
}

export async function updateRecipeIngredientImportanceInMongo({
  recipeId,
  ingredientKey,
  ingredientName = "",
  importance = "none",
  itemId = null,
  itemName = "",
  userId = null,
}) {
  const cleanRecipeId = String(recipeId || "").trim();
  const cleanKey = normalizeRecipeIngredientKey(ingredientKey || ingredientName);
  const cleanImportance = String(importance || "none").trim().toLowerCase();

  if (!cleanRecipeId || !cleanKey) {
    const err = new Error("Valid recipeId and ingredient are required.");
    err.status = 400;
    throw err;
  }
  if (!["main", "optional", "none"].includes(cleanImportance)) {
    const err = new Error("Importance must be main, optional, or none.");
    err.status = 400;
    throw err;
  }

  const db = await getMongoDb();
  if (!db) {
    const err = new Error("MongoDB is not configured; cannot save ingredient classification.");
    err.status = 503;
    throw err;
  }

  await ensureMongoRecipesLoaded();
  const collectionName = env.mongodbRecipesCollection || "recipes";
  const col = db.collection(collectionName);

  const doc = await col.findOne({ $or: [{ _id: cleanRecipeId }, { id: cleanRecipeId }] });
  if (!doc) {
    const err = new Error("Recipe not found in MongoDB.");
    err.status = 404;
    throw err;
  }

  const now = new Date();
  const existingClassifications = Array.isArray(doc.ingredientClassifications)
    ? doc.ingredientClassifications
    : [];
  const nextClassifications = existingClassifications.filter(
    (entry) => normalizeRecipeIngredientKey(entry?.ingredientKey || entry?.ingredientName) !== cleanKey,
  );

  const matchedRawIng = (Array.isArray(doc.ingredients) ? doc.ingredients : []).find(
    (ing) => normalizeRecipeIngredientKey(ing?.name) === cleanKey,
  );
  const displayIngName = String(ingredientName || matchedRawIng?.name || cleanKey).trim();

  if (cleanImportance === "main" || cleanImportance === "optional") {
    nextClassifications.push({
      ingredientKey: cleanKey,
      ingredientName: displayIngName,
      importance: cleanImportance,
      itemId: itemId != null && Number.isFinite(Number(itemId)) ? Number(itemId) : null,
      itemName: String(itemName || "").trim(),
      updatedBy: userId ?? null,
      updatedAt: now,
    });
  }

  const { ingredientRoles, ingredients: nextIngredients } = hydrateIngredientImportance({
    ...doc,
    ingredientClassifications: nextClassifications,
    ingredients: (Array.isArray(doc.ingredients) ? doc.ingredients : []).map((ing) => {
      if (!ing || typeof ing !== "object") return ing;
      if (normalizeRecipeIngredientKey(ing.name) !== cleanKey) return ing;
      if (cleanImportance === "none") {
        const { importance: _drop, ...restIng } = ing;
        return restIng;
      }
      return { ...ing, importance: cleanImportance };
    }),
  });

  await col.updateOne(
    { _id: doc._id },
    {
      $set: {
        ingredientClassifications: nextClassifications,
        ingredients: nextIngredients,
        updatedAt: now,
      },
    },
  );

  // Sync live in-memory store immediately
  const resolvedId = String(doc.id || doc._id || cleanRecipeId).trim();
  const cached = staticRecipesById.get(resolvedId);
  if (cached) {
    cached.ingredients = nextIngredients;
    cached.ingredientRoles = ingredientRoles;
  }
  mutationSeq += 1;
  const lastId = staticRecipes[staticRecipes.length - 1]?.id || "0";
  STATIC_RECIPES_VERSION = `${staticRecipes.length}-${lastId}-${mutationSeq}`;

  return {
    recipeId: resolvedId,
    ingredientKey: cleanKey,
    ingredientName: displayIngName,
    importance: cleanImportance,
    ingredientRoles,
    ingredients: nextIngredients,
  };
}
