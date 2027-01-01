/**
 * @file backend/src/services/mongoRecipeSeedService.js
 * @description Hash-based boot migration that syncs backend/src/data/recipes.json into MongoDB
 *              whenever the file content hash changes. If recipes.json is unchanged, MongoDB is untouched.
 * @exports RECIPE_SEED_MIGRATION_ID, seedRecipesToMongoOnce
 */

import crypto from "node:crypto";
import { readFile } from "node:fs/promises";
import { env } from "../config/env.js";
import { getMongoDb, resolveMongoConnection } from "../db/mongo.js";

export const RECIPE_SEED_MIGRATION_ID = "sync_recipes_from_json";
const MIGRATIONS_COLLECTION = "app_migrations";
const BATCH_SIZE = 250;
const STALE_LOCK_MS = 2 * 60 * 1000;

let inFlightSeedPromise = null;
let lastCheckedHashInProcess = null;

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
    console.warn(
      JSON.stringify({
        event: "mongodb_recipe_text_index_warning",
        message: error?.message || String(error),
      }),
    );
  }
}

async function claimMigrationLock(migrations, collectionName, contentHash) {
  const now = new Date();
  const existing = await migrations.findOne({ _id: RECIPE_SEED_MIGRATION_ID });

  if (existing?.status === "completed" && existing.contentHash === contentHash) {
    return {
      claimed: false,
      result: {
        skipped: true,
        reason: "unchanged_hash",
        contentHash,
        collectionName: existing.collectionName || collectionName,
        sourceCount: existing.sourceCount ?? null,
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
        contentHash,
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
        pendingContentHash: contentHash,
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

async function runRecipeSync() {
  const connectionMeta = resolveMongoConnection(env);
  if (!connectionMeta) {
    return { skipped: true, reason: "not_configured" };
  }

  let rawJson;
  try {
    rawJson = await readFile(new URL("../data/recipes.json", import.meta.url), "utf8");
  } catch (readErr) {
    if (readErr?.code === "ENOENT") {
      return { skipped: true, reason: "recipes_json_missing" };
    }
    throw readErr;
  }

  const contentHash = crypto.createHash("sha256").update(rawJson).digest("hex");
  if (lastCheckedHashInProcess === contentHash) {
    return { skipped: true, reason: "unchanged_in_process", contentHash };
  }

  const db = await getMongoDb();
  if (!db) {
    return { skipped: true, reason: "not_configured" };
  }

  const collectionName = env.mongodbRecipesCollection || "recipes";
  const migrations = db.collection(MIGRATIONS_COLLECTION);
  const lock = await claimMigrationLock(migrations, collectionName, contentHash);

  if (!lock.claimed) {
    if (lock.result?.reason === "unchanged_hash") {
      lastCheckedHashInProcess = contentHash;
    }
    return { dbName: connectionMeta.dbName, ...lock.result };
  }

  console.log(
    JSON.stringify({
      event: "mongodb_recipe_sync_started",
      dbName: connectionMeta.dbName,
      host: connectionMeta.host,
      collectionName,
      contentHash: contentHash.slice(0, 12),
    }),
  );

  try {
    const recipes = JSON.parse(rawJson);
    if (!Array.isArray(recipes)) {
      throw new Error("recipes.json must contain a JSON array");
    }

    const collection = db.collection(collectionName);
    await ensureRecipeIndexes(collection);

    const now = new Date();
    let upsertedCount = 0;
    let modifiedCount = 0;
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
              $set: {
                ...recipe,
                id: recipeId,
                name: recipeName,
                nameLower: recipeName.toLowerCase(),
                source: "recipes.json",
                updatedAt: now,
              },
              $setOnInsert: {
                createdAt: now,
              },
            },
            upsert: true,
          },
        });
      }

      if (ops.length > 0) {
        const writeResult = await collection.bulkWrite(ops, { ordered: false });
        upsertedCount += Number(writeResult?.upsertedCount || 0);
        modifiedCount += Number(writeResult?.modifiedCount || 0);
      }

      await migrations.updateOne(
        { _id: RECIPE_SEED_MIGRATION_ID },
        {
          $set: {
            updatedAt: new Date(),
            processedCount: Math.min(offset + BATCH_SIZE, recipes.length),
          },
        },
      );
    }

    const totalInCollection = await collection.countDocuments();
    const completedAt = new Date();

    await migrations.updateOne(
      { _id: RECIPE_SEED_MIGRATION_ID },
      {
        $set: {
          status: "completed",
          contentHash,
          collectionName,
          sourceCount: recipes.length,
          upsertedCount,
          modifiedCount,
          skippedCount: skippedInvalid,
          totalInCollection,
          completedAt,
          updatedAt: completedAt,
        },
        $unset: { error: "", pendingContentHash: "" },
      },
    );

    lastCheckedHashInProcess = contentHash;
    return {
      skipped: false,
      status: "completed",
      dbName: connectionMeta.dbName,
      collectionName,
      contentHash: contentHash.slice(0, 12),
      sourceCount: recipes.length,
      upsertedCount,
      modifiedCount,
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
  if (inFlightSeedPromise) {
    return inFlightSeedPromise;
  }

  inFlightSeedPromise = runRecipeSync().finally(() => {
    inFlightSeedPromise = null;
  });

  return inFlightSeedPromise;
}
