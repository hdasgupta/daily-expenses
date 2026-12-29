/**
 * @file backend/src/services/recipeFrequencyService.js
 * @description Backend business-logic service for Recipe Frequency Service.
 * @exports listItemsWithRecipeUsage, getRecipeIngredientFrequency, getUserRecipeFrequencyPreferences, saveUserRecipeFrequencyPreferences
 */

import { q } from "../db/index.js";
import { getEquivalentItemIds } from "./itemEquivalenceService.js";

const UNIT_FAMILY = {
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
  doz: { family: "count", toBase: 12 },
  dozen: { family: "count", toBase: 12 },
  dozens: { family: "count", toBase: 12 },
  pc: { family: "count", toBase: 1 },
  pcs: { family: "count", toBase: 1 },
  piece: { family: "count", toBase: 1 },
  pieces: { family: "count", toBase: 1 },
  no: { family: "count", toBase: 1 },
  nos: { family: "count", toBase: 1 },
  unit: { family: "count", toBase: 1 },
  units: { family: "count", toBase: 1 },
};

function normalizeUnitName(name) {
  return String(name || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z]/g, "");
}

function convertQuantityToTargetUnit(
  quantity,
  sourceUnitId,
  sourceUnitName,
  targetUnitId,
  targetUnitName,
) {
  const qty = Number(quantity);
  if (!Number.isFinite(qty) || qty <= 0) return null;

  if (String(sourceUnitId || "") === String(targetUnitId || "")) {
    return qty;
  }

  const srcMeta = UNIT_FAMILY[normalizeUnitName(sourceUnitName)];
  const tgtMeta = UNIT_FAMILY[normalizeUnitName(targetUnitName)];
  if (srcMeta && tgtMeta && srcMeta.family === tgtMeta.family) {
    return (qty * srcMeta.toBase) / tgtMeta.toBase;
  }

  return null;
}

function todayKolkataIso() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function addDaysIso(isoDate, days) {
  const [y, m, d] = String(isoDate).split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function formatShortDate(isoDate) {
  const [y, m, d] = String(isoDate).split("-").map(Number);
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, d, 12)));
}

function getLastFourSundayToSaturdayWeeks() {
  const today = todayKolkataIso();
  const [y, m, d] = today.split("-").map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sun ... 6 = Sat
  const currentWeekStart = addDaysIso(today, -dow);
  const weekStarts = [
    addDaysIso(currentWeekStart, -21),
    addDaysIso(currentWeekStart, -14),
    addDaysIso(currentWeekStart, -7),
    currentWeekStart,
  ];
  return weekStarts.map((weekStart) => {
    const weekEnd = addDaysIso(weekStart, 6);
    return {
      weekStart,
      weekEnd,
      weekLabel: formatShortDate(weekStart),
      weekRange: `${formatShortDate(weekStart)} – ${formatShortDate(weekEnd)}`,
    };
  });
}

export async function listItemsWithRecipeUsage({ categoryId = "", locationId = "" }) {
  const cleanCategoryId = /^\d+$/.test(String(categoryId || "").trim())
    ? String(categoryId).trim()
    : "";
  const cleanLocationId = /^\d+$/.test(String(locationId || "").trim())
    ? String(locationId).trim()
    : "";

  if (!cleanCategoryId) return [];

  const res = await q(
    `SELECT DISTINCT i.id, i.name
       FROM public.items i
      WHERE i.category_id = $1::bigint
        AND COALESCE(i.show_in_inventory, true) = true
        AND (
          EXISTS (
            SELECT 1
              FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) t
             WHERE t.item_id = i.id
               AND t.txn_type = 'stock_out'
               AND NULLIF(TRIM(COALESCE(t.recipe_name, '')), '') IS NOT NULL
               AND ($2 = '' OR t.location_id = NULLIF($2, '')::bigint OR t.location_id IS NULL)
          )
          OR EXISTS (
            SELECT 1
              FROM public.ingredient_mappings im
             WHERE im.item_id = i.id
               AND im.mapping_status = 'mapped'
          )
        )
      ORDER BY i.name ASC`,
    [cleanCategoryId, cleanLocationId],
  );

  if (res.rows?.length) {
    return res.rows.map((r) => ({ id: String(r.id), name: r.name }));
  }

  const fallback = await q(
    `SELECT id, name
       FROM public.items
      WHERE category_id = $1::bigint
        AND COALESCE(show_in_inventory, true) = true
      ORDER BY name ASC`,
    [cleanCategoryId],
  );
  return (fallback.rows || []).map((r) => ({ id: String(r.id), name: r.name }));
}

export async function getRecipeIngredientFrequency({
  locationId = "",
  categoryId = "",
  itemId = "",
  unitId = "",
}) {
  const cleanCategoryId = /^\d+$/.test(String(categoryId || "").trim())
    ? String(categoryId).trim()
    : "";
  const cleanItemId = /^\d+$/.test(String(itemId || "").trim()) ? String(itemId).trim() : "";
  const cleanUnitId = /^\d+$/.test(String(unitId || "").trim()) ? String(unitId).trim() : "";
  const cleanLocationId = /^\d+$/.test(String(locationId || "").trim())
    ? String(locationId).trim()
    : "";

  if (!cleanCategoryId || !cleanItemId || !cleanUnitId) {
    const err = new Error("Category, item, and unit are required.");
    err.statusCode = 400;
    throw err;
  }

  const [itemRes, unitRes, locRes] = await Promise.all([
    q(
      `SELECT i.id, i.name, c.name AS category_name
         FROM public.items i
         JOIN public.categories c ON c.id = i.category_id
        WHERE i.id = $1::bigint AND i.category_id = $2::bigint`,
      [cleanItemId, cleanCategoryId],
    ),
    q(`SELECT id, name FROM public.units WHERE id = $1::bigint`, [cleanUnitId]),
    cleanLocationId
      ? q(`SELECT id, name FROM public.marketing_locations WHERE id = $1::bigint`, [
          cleanLocationId,
        ])
      : Promise.resolve({ rows: [] }),
  ]);

  const itemRow = itemRes.rows?.[0];
  const unitRow = unitRes.rows?.[0];
  if (!itemRow || !unitRow) {
    const err = new Error("Selected item or unit was not found.");
    err.statusCode = 404;
    throw err;
  }

  const targetUnitName = unitRow.name;
  const locationName = locRes.rows?.[0]?.name || "All locations";
  const equivalentItemIds = await getEquivalentItemIds(cleanItemId);

  const fourWeeks = getLastFourSundayToSaturdayWeeks();
  const rangeStart = fourWeeks[0].weekStart;
  const rangeEnd = fourWeeks[fourWeeks.length - 1].weekEnd;

  const txnRes = await q(
    `SELECT t.id,
            t.recipe_name,
            t.food_timing,
            t.txn_date::text AS txn_date,
            (DATE_TRUNC('week', (t.txn_date + INTERVAL '1 day'))::date - 1)::text AS week_start,
            t.quantity::float8 AS quantity,
            t.unit_id,
            u.name AS unit_name
       FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) t
       LEFT JOIN public.units u ON u.id = t.unit_id
      WHERE t.txn_type = 'stock_out'
        AND t.item_id = ANY($1::bigint[])
        AND t.txn_date >= $2::date
        AND t.txn_date <= $3::date
        AND NULLIF(TRIM(COALESCE(t.recipe_name, '')), '') IS NOT NULL
        AND ($4 = '' OR t.location_id = NULLIF($4, '')::bigint OR t.location_id IS NULL)
      ORDER BY t.txn_date DESC, t.id DESC`,
    [equivalentItemIds, rangeStart, rangeEnd, cleanLocationId],
  );

  const weekMap = new Map(
    fourWeeks.map((w) => [
      w.weekStart,
      {
        ...w,
        totalQuantity: 0,
        usageCount: 0,
      },
    ]),
  );

  const recipeMap = new Map();
  let totalQuantity = 0;
  let totalUses = 0;

  for (const row of txnRes.rows || []) {
    const converted = convertQuantityToTargetUnit(
      row.quantity,
      row.unit_id,
      row.unit_name,
      cleanUnitId,
      targetUnitName,
    );
    if (!converted || !Number.isFinite(converted) || converted <= 0) continue;

    const weekStart = String(row.week_start || "").slice(0, 10);
    const weekEntry = weekMap.get(weekStart);
    if (weekEntry) {
      weekEntry.totalQuantity += converted;
      weekEntry.usageCount += 1;
    }

    const rawRecipe = String(row.recipe_name || "").trim();
    const recKey = rawRecipe.toLowerCase();
    const txnDate = String(row.txn_date || "").slice(0, 10);

    let rec = recipeMap.get(recKey);
    if (!rec) {
      rec = {
        recipeName: rawRecipe,
        frequency: 0,
        totalQuantity: 0,
        lastUsedDate: txnDate,
        weeklyQuantities: Object.fromEntries(fourWeeks.map((w) => [w.weekStart, 0])),
      };
      recipeMap.set(recKey, rec);
    }
    rec.frequency += 1;
    rec.totalQuantity += converted;
    if (txnDate && (!rec.lastUsedDate || txnDate > rec.lastUsedDate)) {
      rec.lastUsedDate = txnDate;
    }
    if (weekStart && Object.prototype.hasOwnProperty.call(rec.weeklyQuantities, weekStart)) {
      rec.weeklyQuantities[weekStart] += converted;
    }

    totalQuantity += converted;
    totalUses += 1;
  }

  const weeks = Array.from(weekMap.values()).map((w) => ({
    ...w,
    totalQuantity: Math.round(w.totalQuantity * 1000) / 1000,
  }));

  const recipes = Array.from(recipeMap.values())
    .map((r) => ({
      ...r,
      totalQuantity: Math.round(r.totalQuantity * 1000) / 1000,
      weeklyQuantities: Object.fromEntries(
        Object.entries(r.weeklyQuantities).map(([wk, val]) => [wk, Math.round(val * 1000) / 1000]),
      ),
    }))
    .sort((a, b) => {
      if (b.frequency !== a.frequency) return b.frequency - a.frequency;
      if (b.totalQuantity !== a.totalQuantity) return b.totalQuantity - a.totalQuantity;
      return a.recipeName.localeCompare(b.recipeName);
    });

  return {
    itemId: String(itemRow.id),
    itemName: itemRow.name,
    categoryName: itemRow.category_name,
    unitId: String(unitRow.id),
    unitName: targetUnitName,
    locationName,
    rangeStart,
    rangeEnd,
    weeks,
    recipes,
    summary: {
      totalQuantity: Math.round(totalQuantity * 1000) / 1000,
      avgPerWeek: Math.round((totalQuantity / 4) * 1000) / 1000,
      totalUses,
      uniqueRecipes: recipes.length,
    },
  };
}

let recipeFreqPrefsSchemaPromise = null;

async function ensureRecipeFrequencyPreferencesTable() {
  if (!recipeFreqPrefsSchemaPromise) {
    recipeFreqPrefsSchemaPromise = q(`
      CREATE TABLE IF NOT EXISTS public.recipe_frequency_user_preferences (
        user_id BIGINT PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
        location_id VARCHAR(32) NOT NULL DEFAULT '',
        category_id VARCHAR(32) NOT NULL DEFAULT '',
        item_id VARCHAR(128) NOT NULL DEFAULT '',
        unit_id VARCHAR(32) NOT NULL DEFAULT '',
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `).catch((err) => {
      recipeFreqPrefsSchemaPromise = null;
      throw err;
    });
  }
  await recipeFreqPrefsSchemaPromise;
}

export async function getUserRecipeFrequencyPreferences(userId) {
  await ensureRecipeFrequencyPreferencesTable();
  const res = await q(
    `SELECT location_id, category_id, item_id, unit_id
       FROM public.recipe_frequency_user_preferences
      WHERE user_id = $1`,
    [userId],
  );
  const row = res.rows[0];
  if (!row) return { preferences: null };
  return {
    preferences: {
      locationId: String(row.location_id || ""),
      categoryId: String(row.category_id || ""),
      itemId: String(row.item_id || ""),
      unitId: String(row.unit_id || ""),
    },
  };
}

export async function saveUserRecipeFrequencyPreferences(userId, payload = {}) {
  await ensureRecipeFrequencyPreferencesTable();
  const cleanId = (v) => (/^\d+$/.test(String(v || "").trim()) ? String(v).trim() : "");
  const locationId = cleanId(payload.locationId);
  const categoryId = cleanId(payload.categoryId);
  const itemId = cleanId(payload.itemId);
  const unitId = cleanId(payload.unitId);

  await q(
    `INSERT INTO public.recipe_frequency_user_preferences (user_id, location_id, category_id, item_id, unit_id, updated_at)
     VALUES ($1, $2, $3, $4, $5, now())
     ON CONFLICT (user_id)
     DO UPDATE SET
       location_id = EXCLUDED.location_id,
       category_id = EXCLUDED.category_id,
       item_id = EXCLUDED.item_id,
       unit_id = EXCLUDED.unit_id,
       updated_at = now()`,
    [userId, locationId, categoryId, itemId, unitId],
  );

  return {
    preferences: { locationId, categoryId, itemId, unitId },
  };
}
