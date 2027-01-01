/**
 * @file backend/src/services/mongoRecipeDedupeService.js
 * @description Boot-time MongoDB recipe deduplication that removes exact-name and known
 *              canonical duplicate recipes while strictly preserving any recipe used in
 *              the Daily Diet page (public.food_chart_entries).
 * @exports RECIPE_DEDUPE_MIGRATION_ID, CANONICAL_DUPLICATE_GROUPS, dedupeRecipesInMongo
 */

import { env } from "../config/env.js";
import { q } from "../db/index.js";
import { getMongoDb, resolveMongoConnection } from "../db/mongo.js";

export const RECIPE_DEDUPE_MIGRATION_ID = "dedupe_recipes_v1";
const MIGRATIONS_COLLECTION = "app_migrations";

// Verified duplicate dish groups (first ID is preferred canonical entry if none are used in Daily Diet).
export const CANONICAL_DUPLICATE_GROUPS = [
  ["static-0306", "static-0296"], // Aloo Paratha / Tawa Aloo Paratha
  ["static-0127", "static-0117"], // Chapati / Tawa Chapati
  ["static-0366", "static-0356"], // Gobi Paratha / Tawa Gobi Paratha
  ["static-0705", "static-0696"], // Kulcha / Tawa Kulcha
  ["static-0486", "static-0476"], // Lachha Paratha / Tawa Lachha Paratha
  ["static-0010", "static-0534"], // Luchi / Tawa Luchi
  ["static-0426", "static-0416"], // Methi Paratha (Homestyle) / Tawa Methi Paratha
  ["static-0651", "static-0642"], // Naan (Homestyle) / Tawa Naan
  ["static-0246", "static-0236"], // Paratha (Homestyle) / Tawa Paratha
  ["static-0187", "static-0177"], // Phulka (Homestyle) / Tawa Phulka
  ["static-0597", "static-0588"], // Poori (Homestyle) / Tawa Poori
  ["static-0068", "static-0058"], // Roti (Homestyle) / Tawa Roti
  ["static-0505", "static-0067"], // Dim Kosha / Egg Kosha
  ["static-2065", "static-0515"], // Dimer Devil / Egg Devil
  ["static-0980", "static-0004"], // Begun Bharta / Baingan Bharta
  ["static-0048", "static-0107", "static-0167"], // Masala Roti / Chapati / Phulka
  ["static-0038", "static-0097", "static-0157"], // Stuffed Roti / Chapati / Phulka
  ["static-0028", "static-0087", "static-0147"], // Whole Wheat Roti / Chapati / Phulka
  ["static-1423", "static-1285"], // Egg Chowmin / Kolkata Street-Style Egg Chowmein
];

let inFlightPromise = null;
let completedInProcess = false;

async function fetchDailyDietProtectedRecipes() {
  const res = await q(`
    SELECT DISTINCT
      NULLIF(TRIM(recipe_id::text), '') AS recipe_id,
      NULLIF(TRIM(recipe_snapshot->>'id'), '') AS snap_id,
      LOWER(TRIM(COALESCE(recipe_snapshot->>'name', recipe_snapshot->>'title', ''))) AS snap_name_lower
    FROM public.food_chart_entries
    WHERE COALESCE(is_deleted, FALSE) = FALSE
  `);

  const protectedIds = new Set();
  const protectedNames = new Set();

  for (const row of res.rows || []) {
    if (row.recipe_id) protectedIds.add(String(row.recipe_id).trim());
    if (row.snap_id) protectedIds.add(String(row.snap_id).trim());
    if (row.snap_name_lower) protectedNames.add(String(row.snap_name_lower).trim());
  }

  return { protectedIds, protectedNames };
}

function docScore(doc) {
  const ingCount = Array.isArray(doc?.ingredients) ? doc.ingredients.length : 0;
  const stepCount = Array.isArray(doc?.steps) ? doc.steps.length : 0;
  const notesLen = String(doc?.notes || "").trim().length;
  return ingCount * 10 + stepCount * 5 + (notesLen > 20 ? 3 : 0);
}

function isProtectedDoc(doc, protectedIds, protectedNames) {
  const idA = String(doc?.id || "").trim();
  const idB = String(doc?._id || "").trim();
  const nameLower = String(doc?.nameLower || doc?.name || "").trim().toLowerCase();
  if (idA && protectedIds.has(idA)) return true;
  if (idB && protectedIds.has(idB)) return true;
  if (nameLower && protectedNames.has(nameLower)) return true;
  return false;
}

function selectDeletionsForGroup(docs, protectedIds, protectedNames, preferredOrder = null) {
  if (!Array.isArray(docs) || docs.length <= 1) return [];

  const protectedDocs = docs.filter((d) => isProtectedDoc(d, protectedIds, protectedNames));

  // If one or more recipes in the duplicate group are used in Daily Diet,
  // keep ALL used recipes and only delete unused duplicates.
  if (protectedDocs.length > 0) {
    return docs.filter((d) => !isProtectedDoc(d, protectedIds, protectedNames));
  }

  // Otherwise keep the preferred canonical recipe (or highest-detail recipe).
  let winner = docs[0];
  if (Array.isArray(preferredOrder) && preferredOrder.length > 0) {
    const rank = (d) => {
      const id = String(d?.id || d?._id || "").trim();
      const idx = preferredOrder.indexOf(id);
      return idx === -1 ? 9999 : idx;
    };
    const sorted = [...docs].sort((a, b) => rank(a) - rank(b) || docScore(b) - docScore(a));
    winner = sorted[0];
  } else {
    const sorted = [...docs].sort((a, b) => docScore(b) - docScore(a));
    winner = sorted[0];
  }

  return docs.filter((d) => d._id !== winner._id);
}

async function runDedupe({ force = false } = {}) {
  const connectionMeta = resolveMongoConnection(env);
  if (!connectionMeta) {
    return { skipped: true, reason: "not_configured" };
  }

  const db = await getMongoDb();
  if (!db) {
    return { skipped: true, reason: "not_configured" };
  }

  const collectionName = env.mongodbRecipesCollection || "recipes";
  const migrations = db.collection(MIGRATIONS_COLLECTION);

  if (!force) {
    const existing = await migrations.findOne({ _id: RECIPE_DEDUPE_MIGRATION_ID });
    if (existing?.status === "completed") {
      completedInProcess = true;
      return {
        skipped: true,
        reason: "already_completed",
        deletedCount: existing.deletedCount ?? 0,
        protectedCount: existing.protectedCount ?? 0,
        completedAt: existing.completedAt || null,
      };
    }
  }

  // Strictly fetch Daily Diet usage first; if PostgreSQL fails, abort without deleting anything.
  const { protectedIds, protectedNames } = await fetchDailyDietProtectedRecipes();

  const collection = db.collection(collectionName);
  const allDocs = await collection
    .find(
      {},
      {
        projection: {
          _id: 1,
          id: 1,
          name: 1,
          nameLower: 1,
          ingredients: 1,
          steps: 1,
          notes: 1,
        },
      },
    )
    .toArray();

  const deleteByKey = new Map();
  const markDelete = (doc) => {
    const k = String(doc._id);
    if (!deleteByKey.has(k)) deleteByKey.set(k, doc);
  };

  // Pass 1: Exact lowercase name duplicates in MongoDB.
  const byNameLower = new Map();
  for (const doc of allDocs) {
    const key = String(doc.nameLower || doc.name || "").trim().toLowerCase();
    if (!key) continue;
    if (!byNameLower.has(key)) byNameLower.set(key, []);
    byNameLower.get(key).push(doc);
  }
  for (const group of byNameLower.values()) {
    if (group.length <= 1) continue;
    for (const del of selectDeletionsForGroup(group, protectedIds, protectedNames)) {
      markDelete(del);
    }
  }

  // Pass 2: Known canonical duplicate dish groups (only among surviving docs).
  const byId = new Map();
  for (const doc of allDocs) {
    if (deleteByKey.has(String(doc._id))) continue;
    const id = String(doc.id || doc._id || "").trim();
    if (id) byId.set(id, doc);
  }

  for (const idGroup of CANONICAL_DUPLICATE_GROUPS) {
    const present = idGroup.map((id) => byId.get(id)).filter(Boolean);
    if (present.length <= 1) continue;
    for (const del of selectDeletionsForGroup(present, protectedIds, protectedNames, idGroup)) {
      markDelete(del);
    }
  }

  const docsToDelete = Array.from(deleteByKey.values());
  const rawIdsToDelete = docsToDelete.map((d) => d._id);
  const deletedLabels = docsToDelete.map((d) => `${String(d.id || d._id)}:${String(d.name || "")}`);

  let deletedCount = 0;
  if (rawIdsToDelete.length > 0) {
    const delRes = await collection.deleteMany({ _id: { $in: rawIdsToDelete } });
    deletedCount = Number(delRes?.deletedCount || 0);
  }

  const totalRemaining = await collection.countDocuments();
  const completedAt = new Date();

  await migrations.updateOne(
    { _id: RECIPE_DEDUPE_MIGRATION_ID },
    {
      $set: {
        status: "completed",
        collectionName,
        groupsChecked: CANONICAL_DUPLICATE_GROUPS.length,
        protectedCount: protectedIds.size + protectedNames.size,
        deletedCount,
        deletedRecipes: deletedLabels,
        totalRemaining,
        completedAt,
        updatedAt: completedAt,
      },
      $unset: { error: "" },
    },
    { upsert: true },
  );

  completedInProcess = true;
  return {
    skipped: false,
    status: "completed",
    dbName: connectionMeta.dbName,
    collectionName,
    protectedDailyDietRefs: protectedIds.size + protectedNames.size,
    deletedCount,
    deletedRecipes: deletedLabels,
    totalRemaining,
    completedAt: completedAt.toISOString(),
  };
}

export async function dedupeRecipesInMongo({ force = false } = {}) {
  if (completedInProcess && !force) {
    return { skipped: true, reason: "already_completed_in_process" };
  }
  if (inFlightPromise) {
    return inFlightPromise;
  }

  inFlightPromise = runDedupe({ force }).finally(() => {
    inFlightPromise = null;
  });

  return inFlightPromise;
}
