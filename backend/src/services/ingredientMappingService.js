/**
 * @file backend/src/services/ingredientMappingService.js
 * @description Ingredient-to-item mapping CRUD, auto-map runner, and lookup helpers.
 */

import { q } from "../db/index.js";
import { getEquivalenceMaps } from "./itemEquivalenceService.js";
import {
  UNIQUE_INGREDIENTS,
  UNIQUE_INGREDIENTS_BY_KEY,
  ensureIngredientMappingSchema,
  loadAllCategoriesForMapping,
  loadPreparedDbItems,
  normalizeMatchText,
  syncMissingIngredientMappings,
} from "./ingredientMapping/ingredientMatcher.js";

export { ensureIngredientMappingSchema };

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
