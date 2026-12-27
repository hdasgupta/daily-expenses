/**
 * @file backend/src/services/ingredientMappingService.js
 * @description Backend business-logic service for Ingredient Mapping Service.
 * @exports ensureIngredientMappingSchema, listIngredientMappings, setIngredientMappingCategoryAccepted, updateIngredientMapping, runAutoMapIngredients, getIngredientMappingLookup, +2 more
 */

import { readFileSync } from "node:fs";
import { q } from "../db/index.js";
import { getEquivalenceMaps } from "./itemEquivalenceService.js";

const staticRecipes = JSON.parse(
  readFileSync(new URL("../data/recipes.json", import.meta.url), "utf8"),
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

const UNIQUE_INGREDIENTS = buildUniqueIngredientsCatalog();
const UNIQUE_INGREDIENTS_BY_KEY = new Map(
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

function normalizeMatchText(value) {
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

async function loadAllCategoriesForMapping() {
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

async function loadPreparedDbItems() {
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

async function syncMissingIngredientMappings(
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

export async function listIngredientMappings({
  page = 1,
  pageSize = 20,
  search = "",
  status = "all",
  sortColumn = "recipe_count",
  sortDirection = "desc",
  includeMeta = true,
  userId = null,
} = {}) {
  await ensureIngredientMappingSchema();
  const [dbItems, categories, storedRes] = await Promise.all([
    loadPreparedDbItems(),
    includeMeta ? loadAllCategoriesForMapping() : Promise.resolve(null),
    q(
      `SELECT ingredient_key, ingredient_name, item_id, mapping_status, updated_at
         FROM public.recipe_ingredient_item_mappings`,
    ),
  ]);

  let storedRows = storedRes.rows || [];
  if (storedRows.length < UNIQUE_INGREDIENTS.length) {
    const syncResult = await syncMissingIngredientMappings(dbItems, {
      reRunAuto: false,
      userId,
      existingRows: storedRows,
    });
    if (syncResult.insertedCount > 0 || syncResult.updatedAutoCount > 0) {
      const refreshed = await q(
        `SELECT ingredient_key, ingredient_name, item_id, mapping_status, updated_at
           FROM public.recipe_ingredient_item_mappings`,
      );
      storedRows = refreshed.rows || [];
    }
  }

  const dbItemById = new Map(dbItems.map((it) => [it.id, it]));
  const storedByKey = new Map();
  for (const row of storedRows) {
    storedByKey.set(row.ingredient_key, row);
  }

  const summary = {
    totalUnique: UNIQUE_INGREDIENTS.length,
    autoMapped: 0,
    manualMapped: 0,
    skipped: 0,
    unmapped: 0,
  };

  const merged = UNIQUE_INGREDIENTS.map((ing) => {
    const stored = storedByKey.get(ing.ingredientKey);
    const itemId = stored?.item_id ? Number(stored.item_id) : null;
    const mappedItem = itemId ? dbItemById.get(itemId) || null : null;
    let mappingStatus = stored?.mapping_status || "unmapped";
    if ((mappingStatus === "auto" || mappingStatus === "manual") && !mappedItem) {
      mappingStatus = "unmapped";
    }

    if (mappingStatus === "auto") summary.autoMapped += 1;
    else if (mappingStatus === "manual") summary.manualMapped += 1;
    else if (mappingStatus === "skipped") summary.skipped += 1;
    else summary.unmapped += 1;

    return {
      ingredientKey: ing.ingredientKey,
      ingredientName: ing.ingredientName,
      recipeCount: ing.recipeCount,
      units: ing.units,
      mappingStatus,
      itemId: mappedItem ? mappedItem.id : null,
      itemName: mappedItem ? mappedItem.name : null,
      categoryId: mappedItem ? mappedItem.categoryId : null,
      categoryName: mappedItem ? mappedItem.categoryName : null,
      updatedAt: stored?.updated_at || null,
    };
  });

  const cleanSearch = String(search || "")
    .trim()
    .toLowerCase();
  const cleanStatus = String(status || "all")
    .trim()
    .toLowerCase();

  const filtered = merged.filter((row) => {
    if (cleanStatus && cleanStatus !== "all" && row.mappingStatus !== cleanStatus) {
      return false;
    }
    if (cleanSearch) {
      const hay =
        `${row.ingredientName} ${row.itemName || ""} ${row.categoryName || ""}`.toLowerCase();
      if (!hay.includes(cleanSearch)) return false;
    }
    return true;
  });

  const dir = String(sortDirection || "desc").toLowerCase() === "asc" ? 1 : -1;
  const col = String(sortColumn || "recipe_count");
  filtered.sort((a, b) => {
    let cmp = 0;
    if (col === "ingredient_name") {
      cmp = a.ingredientName.localeCompare(b.ingredientName);
    } else if (col === "mapping_status") {
      cmp = a.mappingStatus.localeCompare(b.mappingStatus);
    } else if (col === "item_name") {
      cmp = String(a.itemName || "~~~").localeCompare(String(b.itemName || "~~~"));
    } else {
      cmp = a.recipeCount - b.recipeCount;
    }
    if (cmp !== 0) return cmp * dir;
    return a.ingredientName.localeCompare(b.ingredientName);
  });

  const safePageSize = Math.min(100000, Math.max(5, Number(pageSize) || 20));
  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / safePageSize));
  const safePage = Math.min(Math.max(1, Number(page) || 1), totalPages);
  const start = (safePage - 1) * safePageSize;

  const payload = {
    rows: filtered.slice(start, start + safePageSize),
    total,
    page: safePage,
    pageSize: safePageSize,
    summary,
  };
  if (includeMeta) {
    payload.items = dbItems.map((it) => ({
      id: it.id,
      name: it.name,
      categoryId: it.categoryId,
      categoryName: it.categoryName,
    }));
    payload.categories = categories || [];
  }
  return payload;
}

export async function setIngredientMappingCategoryAccepted({
  categoryId,
  accepted,
  userId = null,
}) {
  await ensureIngredientMappingSchema();
  const cleanCatId = /^\d+$/.test(String(categoryId || "").trim()) ? Number(categoryId) : null;
  if (!cleanCatId) {
    const err = new Error("Valid category is required.");
    err.status = 400;
    throw err;
  }
  const nextAccepted = Boolean(accepted);
  const catRes = await q(
    `UPDATE public.categories
        SET show_in_ingredient_mapping = $2,
            is_recipe_category = $2
      WHERE id = $1
      RETURNING id, name, show_in_ingredient_mapping AS accepted`,
    [cleanCatId, nextAccepted],
  );
  if (!catRes.rows?.length) {
    const err = new Error("Category not found.");
    err.status = 404;
    throw err;
  }
  if (!nextAccepted) {
    await q(
      `UPDATE public.recipe_ingredient_item_mappings m
          SET item_id = NULL,
              mapping_status = 'unmapped',
              updated_by = $2,
              updated_at = now()
         FROM public.items i
        WHERE m.item_id = i.id
          AND i.category_id = $1
          AND m.mapping_status = 'auto'`,
      [cleanCatId, userId],
    );
  }
  return {
    categoryId: Number(catRes.rows[0].id),
    name: catRes.rows[0].name,
    accepted: catRes.rows[0].accepted !== false,
  };
}

export async function updateIngredientMapping({
  ingredientKey,
  action,
  itemId = null,
  userId = null,
}) {
  await ensureIngredientMappingSchema();
  const cleanKey = String(ingredientKey || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
  const catalogEntry = UNIQUE_INGREDIENTS_BY_KEY.get(cleanKey);
  if (!catalogEntry) {
    const err = new Error("Ingredient not found in Recipe Master.");
    err.status = 404;
    throw err;
  }

  const cleanAction = String(action || "")
    .trim()
    .toLowerCase();
  let nextStatus = "unmapped";
  let nextItemId = null;

  if (cleanAction === "skip" || cleanAction === "skipped") {
    nextStatus = "skipped";
    nextItemId = null;
  } else if (cleanAction === "manual") {
    const parsedItemId = /^\d+$/.test(String(itemId || "").trim()) ? Number(itemId) : null;
    if (!parsedItemId) {
      const err = new Error("Please select a valid database item.");
      err.status = 400;
      throw err;
    }
    const itemCheck = await q(`SELECT id FROM public.items WHERE id = $1`, [parsedItemId]);
    if (!itemCheck.rows?.length) {
      const err = new Error("Selected item does not exist.");
      err.status = 404;
      throw err;
    }
    nextStatus = "manual";
    nextItemId = parsedItemId;
  } else if (cleanAction === "unmap" || cleanAction === "clear") {
    nextStatus = "unmapped";
    nextItemId = null;
  } else {
    const err = new Error("Invalid mapping action.");
    err.status = 400;
    throw err;
  }

  await q(
    `INSERT INTO public.recipe_ingredient_item_mappings
       (ingredient_key, ingredient_name, item_id, mapping_status, updated_by, updated_at)
     VALUES ($1, $2, $3, $4, $5, now())
     ON CONFLICT (ingredient_key) DO UPDATE SET
       ingredient_name = EXCLUDED.ingredient_name,
       item_id = EXCLUDED.item_id,
       mapping_status = EXCLUDED.mapping_status,
       updated_by = EXCLUDED.updated_by,
       updated_at = now()`,
    [cleanKey, catalogEntry.ingredientName, nextItemId, nextStatus, userId],
  );

  return {
    ingredientKey: cleanKey,
    ingredientName: catalogEntry.ingredientName,
    mappingStatus: nextStatus,
    itemId: nextItemId,
  };
}

export async function runAutoMapIngredients({ userId = null } = {}) {
  await ensureIngredientMappingSchema();
  const dbItems = await loadPreparedDbItems();
  const res = await syncMissingIngredientMappings(dbItems, { reRunAuto: true, userId });
  return res;
}

export async function getIngredientMappingLookup() {
  await ensureIngredientMappingSchema();
  const res = await q(
    `SELECT m.ingredient_key, m.item_id, m.mapping_status, i.name AS item_name
       FROM public.recipe_ingredient_item_mappings m
       LEFT JOIN public.items i ON i.id = m.item_id`,
  );
  const byKey = new Map();
  for (const row of res.rows || []) {
    byKey.set(row.ingredient_key, {
      itemId: row.item_id ? Number(row.item_id) : null,
      itemName: row.item_name || null,
      mappingStatus: row.mapping_status,
    });
  }
  return byKey;
}

export async function getRecipeSearchIngredientMeta() {
  await ensureIngredientMappingSchema();
  const [res, stockRes, eqMaps] = await Promise.all([
    q(
      `SELECT m.ingredient_key,
              m.mapping_status,
              m.item_id,
              i.name AS item_name,
              i.category_id,
              c.name AS category_name
         FROM public.recipe_ingredient_item_mappings m
         LEFT JOIN public.items i ON i.id = m.item_id
         LEFT JOIN public.categories c ON c.id = i.category_id
        WHERE m.mapping_status = 'skipped'
           OR (m.mapping_status IN ('auto', 'manual') AND i.id IS NOT NULL)`,
    ),
    q(
      `SELECT b.item_id,
              LOWER(i.name) AS item_name,
              SUM(b.quantity_on_hand)::numeric AS total_qty,
              MAX(b.reorder_level)::numeric AS max_reorder,
              MAX(u.name) AS unit_name
         FROM public.inventory_balances b
         JOIN public.items i ON i.id = b.item_id
         JOIN public.categories c ON c.id = i.category_id
         LEFT JOIN public.units u ON u.id = b.unit_id
        WHERE COALESCE(c.show_in_inventory, true) = true
          AND COALESCE(i.show_in_inventory, true) = true
        GROUP BY b.item_id, LOWER(i.name)`,
    ).catch(() => ({ rows: [] })),
    getEquivalenceMaps().catch(() => ({ memberIdsByItemId: new Map() })),
  ]);

  const skippedKeys = [];
  const mappedItems = {};
  for (const row of res.rows || []) {
    if (row.mapping_status === "skipped") {
      skippedKeys.push(row.ingredient_key);
    } else if (row.item_id && row.item_name) {
      mappedItems[row.ingredient_key] = {
        itemId: Number(row.item_id),
        itemName: row.item_name,
        categoryId: row.category_id ? Number(row.category_id) : null,
        categoryName: row.category_name || "",
      };
    }
  }
  const inStockItemIds = [];
  const inStockItemNames = [];
  const stockStatusByItemId = {};
  const stockStatusByItemName = {};
  try {
    for (const r of stockRes.rows || []) {
      const itemId = Number(r.item_id);
      const itemName = String(r.item_name || "").trim();
      const totalQty = Number(r.total_qty || 0);
      const maxReorder = Number(r.max_reorder || 0);
      const status =
        totalQty <= 0
          ? "out_of_stock"
          : maxReorder > 0 && totalQty <= maxReorder
            ? "low_stock"
            : "in_stock";
      const info = { status, totalQty, unitName: r.unit_name || "" };
      stockStatusByItemId[String(itemId)] = info;
      if (itemName) stockStatusByItemName[itemName] = info;
      if (totalQty > 0) {
        inStockItemIds.push(itemId);
        if (itemName) inStockItemNames.push(itemName);
      }
    }
    const { memberIdsByItemId } = eqMaps;
    for (const [itemId, eqIds] of memberIdsByItemId.entries()) {
      const existing = stockStatusByItemId[String(itemId)];
      if (!existing) {
        const siblingWithStock =
          eqIds
            .map((id) => stockStatusByItemId[String(id)])
            .find((info) => info && Number(info.totalQty || 0) > 0) ||
          eqIds.map((id) => stockStatusByItemId[String(id)]).find(Boolean);
        if (siblingWithStock) {
          stockStatusByItemId[String(itemId)] = siblingWithStock;
          if (Number(siblingWithStock.totalQty || 0) > 0 && !inStockItemIds.includes(itemId)) {
            inStockItemIds.push(itemId);
          }
        }
      }
    }
  } catch {
    // inventory_balances may not exist yet on fresh DBs before Inventory is opened
  }
  return {
    skippedKeys,
    mappedItems,
    inStockItemIds,
    inStockItemNames,
    stockStatusByItemId,
    stockStatusByItemName,
  };
}

export async function getSkippedIngredientKeys() {
  const { skippedKeys } = await getRecipeSearchIngredientMeta();
  return skippedKeys;
}
