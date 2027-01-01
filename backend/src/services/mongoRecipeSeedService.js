/**
 * @file backend/src/services/mongoRecipeSeedService.js
 * @description One-time boot migration that transfers all recipes from backend/src/data/recipes.json
 *              into MongoDB as individual documents, tracked in the app_migrations collection.
 * @exports RECIPE_SEED_MIGRATION_ID, seedRecipesToMongoOnce
 */

import { readFile } from "node:fs/promises";
import { env } from "../config/env.js";
import { getMongoDb, resolveMongoConnection } from "../db/mongo.js";

export const RECIPE_SEED_MIGRATION_ID = "seed_recipes_from_json_v1";
const MIGRATIONS_COLLECTION = "app_migrations";
const BATCH_SIZE = 250;
const STALE_LOCK_MS = 2 * 60 * 1000;

let inFlightSeedPromise = null;
let completedInProcess = false;

async function ensureRecipeIndexes(collection) {
  await Promise.all([
    collection.createIndex({ id: 1 }, { unique: true, sparse: true, name: "recipes_id_unique" }),
    collection.createIndex({ nameLower: 1 }, { sparse: true, name: "recipes_name_lower_idx" }),
    collection.createIndex({ category: 1, region: 1 }, { name: "recipes_category_region_idx" }),
  ]);

  try {
    await collection.createIndex(
      { name: "text", category: "text", region: "text", "ingredients.name": "text" },
      { name: "recipes_text_search_idx" },
    );
  } catch (error) {
    // Non-fatal if a different text index already exists on the collection.
    console.warn(
      JSON.stringify({
        event: "mongodb_recipe_text_index_warning",
        message: error?.message || String(error),
      }),
    );
  }
}

async function claimMigrationLock(migrations, collectionName) {
  const now = new Date();
  const existing = await migrations.findOne({ _id: RECIPE_SEED_MIGRATION_ID });

  if (existing?.status === "completed") {
    return {
      claimed: false,
      result: {
        skipped: true,
        reason: "already_completed",
        collectionName: existing.collectionName || collectionName,
        sourceCount: existing.sourceCount ?? null,
        upsertedCount: existing.upsertedCount ?? 0,
        totalInCollection: existing.totalInCollection ?? null,
        completedAt: existing.completedAt || null,
      },
    };
  }

  if (!existing) {
    try {
      await migrations.insertOne({
        _id: RECIPE_SEED_MIGRATION_ID,
        status: "in_progress",
        collectionName,
        startedAt: now,
        updatedAt: now,
      });
      return { claimed: true };
    } catch (error) {
      if (error?.code === 11000) {
        return { claimed: false, result: { skipped: true, reason: "concurrent_run" } };
      }
      throw error;
    }
  }

  const lastUpdatedMs = existing.updatedAt ? new Date(existing.updatedAt).getTime() : 0;
  const isStale = existing.status === "in_progress" && Date.now() - lastUpdatedMs >= STALE_LOCK_MS;

  if (existing.status === "in_progress" && !isStale) {
    return { claimed: false, result: { skipped: true, reason: "in_progress" } };
  }

  const reclaim = await migrations.updateOne(
    {
      _id: RECIPE_SEED_MIGRATION_ID,
      status: existing.status,
      updatedAt: existing.updatedAt,
    },
    {
      $set: {
        status: "in_progress",
        collectionName,
        startedAt: now,
        updatedAt: now,
      },
      $unset: { error: "" },
    },
  );

  if (reclaim.matchedCount === 0) {
    return { claimed: false, result: { skipped: true, reason: "concurrent_run" } };
  }

  return { claimed: true };
}

async function runRecipeSeed() {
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
  const lock = await claimMigrationLock(migrations, collectionName);

  if (!lock.claimed) {
    if (lock.result?.reason === "already_completed") {
      completedInProcess = true;
    }
    return { dbName: connectionMeta.dbName, ...lock.result };
  }

  console.log(
    JSON.stringify({
      event: "mongodb_recipe_seed_started",
      dbName: connectionMeta.dbName,
      host: connectionMeta.host,
      collectionName,
    }),
  );

  try {
    let rawJson;
    try {
      rawJson = await readFile(new URL("../data/recipes.json", import.meta.url), "utf8");
    } catch (readErr) {
      if (readErr?.code === "ENOENT") {
        completedInProcess = true;
        return { skipped: true, reason: "recipes_json_obsolete" };
      }
      throw readErr;
    }
    const recipes = JSON.parse(rawJson);
    if (!Array.isArray(recipes)) {
      throw new Error("recipes.json must contain a JSON array");
    }

    const collection = db.collection(collectionName);
    await ensureRecipeIndexes(collection);

    const now = new Date();
    let upsertedCount = 0;
    let skippedInvalid = 0;

    for (let offset = 0; offset < recipes.length; offset += BATCH_SIZE) {
      const slice = recipes.slice(offset, offset + BATCH_SIZE);
      const ops = [];

      for (const recipe of slice) {
        if (!recipe || typeof recipe !== "object") {
          skippedInvalid += 1;
          continue;
        }
        const recipeId = String(recipe.id || "").trim();
        const recipeName = String(recipe.name || "").trim();
        if (!recipeId || !recipeName) {
          skippedInvalid += 1;
          continue;
        }
        ops.push({
          updateOne: {
            filter: { _id: recipeId },
            update: {
              $setOnInsert: {
                ...recipe,
                _id: recipeId,
                id: recipeId,
                name: recipeName,
                nameLower: recipeName.toLowerCase(),
                source: "recipes.json",
                createdAt: now,
                updatedAt: now,
              },
            },
            upsert: true,
          },
        });
      }

      if (ops.length > 0) {
        const writeResult = await collection.bulkWrite(ops, { ordered: false });
        upsertedCount += Number(writeResult?.upsertedCount || 0);
      }

      await migrations.updateOne(
        { _id: RECIPE_SEED_MIGRATION_ID },
        { $set: { updatedAt: new Date(), processedCount: Math.min(offset + BATCH_SIZE, recipes.length) } },
      );
    }

    const totalInCollection = await collection.countDocuments();
    const completedAt = new Date();

    await migrations.updateOne(
      { _id: RECIPE_SEED_MIGRATION_ID },
      {
        $set: {
          status: "completed",
          collectionName,
          sourceCount: recipes.length,
          upsertedCount,
          skippedCount: skippedInvalid,
          totalInCollection,
          completedAt,
          updatedAt: completedAt,
        },
        $unset: { error: "" },
      },
    );

    completedInProcess = true;
    return {
      skipped: false,
      status: "completed",
      dbName: connectionMeta.dbName,
      collectionName,
      sourceCount: recipes.length,
      upsertedCount,
      skippedCount: skippedInvalid,
      totalInCollection,
      completedAt: completedAt.toISOString(),
    };
  } catch (error) {
    await migrations
      .updateOne(
        { _id: RECIPE_SEED_MIGRATION_ID },
        {
          $set: {
            status: "failed",
            error: error?.message || String(error),
            updatedAt: new Date(),
          },
        },
      )
      .catch(() => {});
    throw error;
  }
}

export async function seedRecipesToMongoOnce() {
  if (completedInProcess) {
    return { skipped: true, reason: "already_completed_in_process" };
  }
  if (inFlightSeedPromise) {
    return inFlightSeedPromise;
  }

  inFlightSeedPromise = runRecipeSeed().finally(() => {
    inFlightSeedPromise = null;
  });

  return inFlightSeedPromise;
}
