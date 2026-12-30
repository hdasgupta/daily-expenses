/**
 * @file backend/src/services/ingredientMapping/ingredientMatcher.js
 * @description Recipe ingredients catalog loading, fuzzy token matching, and missing-mapping sync.
 */

import { readFileSync } from "node:fs";
import { q } from "../../db/index.js";

const staticRecipes = JSON.parse(
  readFileSync(new URL("../../data/recipes.json", import.meta.url), "utf8"),
);

function buildUniqueIngredientsCatalog() {
  const byKey = new Map();
  for (const recipe of staticRecipes) {
    const ingredients = Array.isArray(recipe?.ingredients) ? recipe.ingredients : [];
    const seenInRecipe = new Set();
    for (const ing of ingredients) {
      const rawName = String(ing?.name || "").trim();
      if (!rawName) continue;
      const key = rawName.toLowerCase().replace(/\s+/g, " ");
      if (!byKey.has(key)) {
        byKey.set(key, {
          ingredientKey: key,
          ingredientName: rawName,
          recipeCount: 0,
          units: new Set(),
        });
      }
      const entry = byKey.get(key);
      if (!seenInRecipe.has(key)) {
        entry.recipeCount += 1;
        seenInRecipe.add(key);
      }
      const unit = String(ing?.unit || "").trim();
      if (unit) entry.units.add(unit);
    }
  }
  return Array.from(byKey.values()).map((entry) => ({
    ingredientKey: entry.ingredientKey,
    ingredientName: entry.ingredientName,
    recipeCount: entry.recipeCount,
    units: Array.from(entry.units).slice(0, 5),
  }));
}

export const UNIQUE_INGREDIENTS = buildUniqueIngredientsCatalog();
export const UNIQUE_INGREDIENTS_BY_KEY = new Map(
  UNIQUE_INGREDIENTS.map((item) => [item.ingredientKey, item]),
);

let schemaPromise = null;

export async function ensureIngredientMappingSchema() {
  if (!schemaPromise) {
    schemaPromise = (async () => {
      await q(`
        ALTER TABLE public.categories
          ADD COLUMN IF NOT EXISTS show_in_ingredient_mapping BOOLEAN NOT NULL DEFAULT true
      `);
      await q(`
        CREATE TABLE IF NOT EXISTS public.recipe_ingredient_item_mappings (
          id BIGSERIAL PRIMARY KEY,
          ingredient_key VARCHAR(255) NOT NULL UNIQUE,
          ingredient_name VARCHAR(255) NOT NULL,
          item_id BIGINT REFERENCES public.items(id) ON DELETE SET NULL,
          mapping_status VARCHAR(20) NOT NULL DEFAULT 'unmapped'
            CHECK (mapping_status IN ('auto', 'manual', 'skipped', 'unmapped')),
          updated_by BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
      `);
      await q(`
        CREATE INDEX IF NOT EXISTS idx_recipe_ing_map_status
          ON public.recipe_ingredient_item_mappings(mapping_status)
      `);
    })().catch((err) => {
      schemaPromise = null;
      throw err;
    });
  }
  return schemaPromise;
}

export function normalizeMatchText(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[()\[\],./-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function singularizeToken(token) {
  if (token.length <= 3) return token;
  if (token.endsWith("ies") && token.length > 4) return `${token.slice(0, -3)}y`;
  if (token.endsWith("es") && token.length > 4) return token.slice(0, -2);
  if (token.endsWith("s") && !token.endsWith("ss")) return token.slice(0, -1);
  return token;
}

function buildVariants(rawName) {
  const variants = new Set();
  const base = normalizeMatchText(rawName);
  if (base) variants.add(base);

  const withoutParens = normalizeMatchText(String(rawName || "").replace(/\([^)]*\)/g, " "));
  if (withoutParens) variants.add(withoutParens);

  const parenMatches = String(rawName || "").match(/\(([^)]+)\)/g) || [];
  for (const m of parenMatches) {
    const inner = normalizeMatchText(m.slice(1, -1));
    if (inner) variants.add(inner);
  }

  for (const v of [...variants]) {
    const singular = v.split(" ").map(singularizeToken).join(" ").trim();
    if (singular) variants.add(singular);
  }

  return [...variants].filter(Boolean);
}

function findBestAutoMatch(ingredientName, dbItems) {
  const ingVariants = buildVariants(ingredientName);
  if (!ingVariants.length || !dbItems.length) return null;

  // 1. Exact variant match
  for (const item of dbItems) {
    for (const iv of ingVariants) {
      if (item.variants.includes(iv)) {
        return item;
      }
    }
  }

  // 2. Word-boundary containment / overlap scoring
  const ingTokens = new Set(ingVariants[0].split(" ").map(singularizeToken).filter(Boolean));
  let bestItem = null;
  let bestScore = 0;

  for (const item of dbItems) {
    const itemNorm = item.normName;
    if (!itemNorm || itemNorm.length < 3) continue;

    for (const iv of ingVariants) {
      if (iv.length < 3) continue;
      if (iv === itemNorm) return item;

      // Check full token match where all tokens of shorter phrase appear in longer phrase
      const itemTokens = new Set(itemNorm.split(" ").map(singularizeToken).filter(Boolean));
      if (!itemTokens.size || !ingTokens.size) continue;

      let common = 0;
      for (const t of itemTokens) {
        if (ingTokens.has(t)) common += 1;
      }
      if (common === 0) continue;

      const minLen = Math.min(itemTokens.size, ingTokens.size);
      const maxLen = Math.max(itemTokens.size, ingTokens.size);
      if (common === minLen) {
        const score = common / maxLen + common * 0.05;
        if (score > bestScore && score >= 0.5) {
          bestScore = score;
          bestItem = item;
        }
      }
    }
  }

  return bestItem;
}

export async function loadAllCategoriesForMapping() {
  const res = await q(
    `SELECT id,
            name,
            CASE
              WHEN EXISTS (SELECT 1 FROM public.categories WHERE COALESCE(is_recipe_category, false) = true)
                THEN COALESCE(is_recipe_category, false)
              ELSE COALESCE(show_in_ingredient_mapping, true)
            END AS accepted
       FROM public.categories
      ORDER BY LOWER(name) ASC, id ASC`,
  );
  return (res.rows || []).map((row) => ({
    id: Number(row.id),
    name: row.name,
    accepted: row.accepted !== false,
  }));
}

export async function loadPreparedDbItems() {
  const res = await q(
    `SELECT i.id, i.name, i.category_id, c.name AS category_name
       FROM public.items i
       JOIN public.categories c ON c.id = i.category_id
      WHERE (
        CASE
          WHEN EXISTS (SELECT 1 FROM public.categories WHERE COALESCE(is_recipe_category, false) = true)
            THEN COALESCE(c.is_recipe_category, false)
          ELSE COALESCE(c.show_in_ingredient_mapping, true)
        END
      ) = true
      ORDER BY LOWER(i.name) ASC, i.id ASC`,
  );
  return (res.rows || []).map((row) => ({
    id: Number(row.id),
    name: row.name,
    categoryId: Number(row.category_id),
    categoryName: row.category_name,
    normName: normalizeMatchText(row.name),
    variants: buildVariants(row.name),
  }));
}

export async function syncMissingIngredientMappings(
  dbItems,
  { reRunAuto = false, userId = null, existingRows = null } = {},
) {
  const existingRes = existingRows
    ? { rows: existingRows }
    : await q(
        `SELECT ingredient_key, ingredient_name, item_id, mapping_status, updated_at
           FROM public.recipe_ingredient_item_mappings`,
      );
  const existingByKey = new Map();
  for (const row of existingRes.rows || []) {
    existingByKey.set(row.ingredient_key, row);
  }

  const toInsert = [];
  const toAutoUpdate = [];

  for (const ing of UNIQUE_INGREDIENTS) {
    const existing = existingByKey.get(ing.ingredientKey);
    if (!existing) {
      const matched = findBestAutoMatch(ing.ingredientName, dbItems);
      toInsert.push({
        ingredientKey: ing.ingredientKey,
        ingredientName: ing.ingredientName,
        itemId: matched ? matched.id : null,
        mappingStatus: matched ? "auto" : "unmapped",
      });
    } else if (reRunAuto && existing.mapping_status === "unmapped") {
      const matched = findBestAutoMatch(ing.ingredientName, dbItems);
      const nextItemId = matched ? matched.id : null;
      const nextStatus = matched ? "auto" : "unmapped";
      if (
        Number(existing.item_id || 0) !== Number(nextItemId || 0) ||
        existing.mapping_status !== nextStatus
      ) {
        toAutoUpdate.push({
          ingredientKey: ing.ingredientKey,
          itemId: nextItemId,
          mappingStatus: nextStatus,
        });
      }
    }
  }

  if (toInsert.length > 0) {
    const chunkSize = 250;
    for (let i = 0; i < toInsert.length; i += chunkSize) {
      const chunk = toInsert.slice(i, i + chunkSize);
      const values = [];
      const placeholders = chunk.map((row, idx) => {
        const base = idx * 5;
        values.push(row.ingredientKey, row.ingredientName, row.itemId, row.mappingStatus, userId);
        return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5})`;
      });
      await q(
        `INSERT INTO public.recipe_ingredient_item_mappings
           (ingredient_key, ingredient_name, item_id, mapping_status, updated_by)
         VALUES ${placeholders.join(", ")}
         ON CONFLICT (ingredient_key) DO NOTHING`,
        values,
      );
    }
  }

  for (const row of toAutoUpdate) {
    await q(
      `UPDATE public.recipe_ingredient_item_mappings
          SET item_id = $2,
              mapping_status = $3,
              updated_by = $4,
              updated_at = now()
        WHERE ingredient_key = $1
          AND mapping_status = 'unmapped'`,
      [row.ingredientKey, row.itemId, row.mappingStatus, userId],
    );
  }

  return {
    insertedCount: toInsert.length,
    updatedAutoCount: toAutoUpdate.length,
    rows: existingRes.rows || [],
  };
}

