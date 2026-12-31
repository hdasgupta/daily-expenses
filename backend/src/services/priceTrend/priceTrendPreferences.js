/**
 * @file backend/src/services/priceTrend/priceTrendPreferences.js
 * @description Smart default unit selection, user price-trend preferences, and item listing.
 */

import { q } from "../../db/index.js";
import { getEquivalentItemIds } from "../itemEquivalenceService.js";
import { normalizeUnitName } from "../priceTrendService.js";

let prefTableReadyPromise = null;

async function ensurePriceTrendPreferencesTable() {
  if (!prefTableReadyPromise) {
    prefTableReadyPromise = q(
      `CREATE TABLE IF NOT EXISTS public.price_trend_user_preferences (
        user_id BIGINT PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
        location_id VARCHAR(50) NOT NULL DEFAULT '',
        category_id VARCHAR(50) NOT NULL DEFAULT '',
        item_id VARCHAR(50) NOT NULL DEFAULT '',
        unit_id VARCHAR(50) NOT NULL DEFAULT '',
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`,
    ).catch((err) => {
      prefTableReadyPromise = null;
      console.error("Failed to ensure public.price_trend_user_preferences table", err);
    });
  }
  await prefTableReadyPromise;
}

const GRAM_NAMES = new Set(["g", "gm", "gms", "gram", "grams"]);
const KG_NAMES = new Set(["kg", "kilo", "kilos", "kilogram", "kilograms"]);
const ML_NAMES = new Set(["ml", "milliliter", "millilitre", "milliliters", "millilitres"]);
const LITRE_NAMES = new Set(["l", "ltr", "liter", "litre", "liters", "litres"]);

export async function getSmartUnitForItem({ locationId = "", categoryId = "", itemId = "" }) {
  const cleanCategoryId = /^\d+$/.test(String(categoryId || "").trim())
    ? String(categoryId).trim()
    : "";
  const cleanItemId = /^\d+$/.test(String(itemId || "").trim()) ? String(itemId).trim() : "";
  const cleanLocationId = /^\d+$/.test(String(locationId || "").trim())
    ? String(locationId).trim()
    : "";

  if (!cleanItemId) {
    return { unitId: "", unitName: "" };
  }

  const [itemRes, unitsRes, equivalentItemIds] = await Promise.all([
    q(`SELECT id, name, category_id FROM public.items WHERE id = $1`, [cleanItemId]),
    q(`SELECT id, name FROM public.units ORDER BY id ASC`),
    getEquivalentItemIds(cleanItemId),
  ]);

  const itemRow = itemRes.rows[0];
  const allUnits = unitsRes.rows || [];
  const itemName = itemRow?.name || "";
  const resolvedCatId = cleanCategoryId || String(itemRow?.category_id || "");

  const findMostUsed = async (locId) => {
    const res = locId
      ? await q(
          `SELECT m.unit_id, u.name AS unit_name, COUNT(*)::int AS usage_count
             FROM (SELECT * FROM public.marketing_list_items WHERE COALESCE(is_deleted, FALSE) = FALSE) m
             JOIN public.units u ON u.id = m.unit_id
            WHERE m.location_id = $1::bigint
              AND m.status <> 'removed'
              AND m.unit_id IS NOT NULL
              AND (
                m.item_id = ANY($2::bigint[])
                OR ($3 <> '' AND m.category_id = $3::bigint AND lower(trim(m.item_name)) = lower(trim($4)))
              )
            GROUP BY m.unit_id, u.name
            ORDER BY usage_count DESC, MAX(m.purchase_date) DESC
            LIMIT 1`,
          [locId, equivalentItemIds, resolvedCatId, itemName],
        )
      : await q(
          `SELECT m.unit_id, u.name AS unit_name, COUNT(*)::int AS usage_count
             FROM (SELECT * FROM public.marketing_list_items WHERE COALESCE(is_deleted, FALSE) = FALSE) m
             JOIN public.units u ON u.id = m.unit_id
            WHERE m.status <> 'removed'
              AND m.unit_id IS NOT NULL
              AND (
                m.item_id = ANY($1::bigint[])
                OR ($2 <> '' AND m.category_id = $2::bigint AND lower(trim(m.item_name)) = lower(trim($3)))
              )
            GROUP BY m.unit_id, u.name
            ORDER BY usage_count DESC, MAX(m.purchase_date) DESC
            LIMIT 1`,
          [equivalentItemIds, resolvedCatId, itemName],
        );
    return res.rows[0] || null;
  };

  let top = cleanLocationId ? await findMostUsed(cleanLocationId) : null;
  if (!top) {
    top = await findMostUsed("");
  }

  // Fallback to expenses table if no marketing list unit history exists
  if (!top) {
    const expRes = await q(
      `SELECT e.unit_id, u.name AS unit_name, COUNT(*)::int AS usage_count
         FROM (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e
         JOIN public.units u ON u.id = e.unit_id
        WHERE e.item_id = ANY($1::bigint[])
          AND e.unit_id IS NOT NULL
        GROUP BY e.unit_id, u.name
        ORDER BY usage_count DESC, MAX(e.expense_date) DESC
        LIMIT 1`,
      [equivalentItemIds],
    );
    top = expRes.rows[0] || null;
  }

  if (!top) {
    return { unitId: "", unitName: "" };
  }

  let chosenId = String(top.unit_id);
  let chosenName = top.unit_name;
  const norm = normalizeUnitName(chosenName);

  // Prefer Kilogram over Gram
  if (GRAM_NAMES.has(norm)) {
    const kgUnit = allUnits.find((u) => KG_NAMES.has(normalizeUnitName(u.name)));
    if (kgUnit) {
      chosenId = String(kgUnit.id);
      chosenName = kgUnit.name;
    }
  }

  // Prefer Litre over Millilitre
  if (ML_NAMES.has(norm)) {
    const litreUnit = allUnits.find((u) => LITRE_NAMES.has(normalizeUnitName(u.name)));
    if (litreUnit) {
      chosenId = String(litreUnit.id);
      chosenName = litreUnit.name;
    }
  }

  return { unitId: chosenId, unitName: chosenName };
}

export async function getUserPriceTrendPreferences(userId) {
  await ensurePriceTrendPreferencesTable();
  const res = await q(
    `SELECT location_id, category_id, item_id, unit_id
       FROM public.price_trend_user_preferences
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

export async function saveUserPriceTrendPreferences(userId, payload = {}) {
  await ensurePriceTrendPreferencesTable();
  const cleanId = (v) => (/^\d+$/.test(String(v || "").trim()) ? String(v).trim() : "");
  const locationId = cleanId(payload.locationId);
  const categoryId = cleanId(payload.categoryId);
  const itemId = cleanId(payload.itemId);
  const unitId = cleanId(payload.unitId);

  await q(
    `INSERT INTO public.price_trend_user_preferences (user_id, location_id, category_id, item_id, unit_id, updated_at)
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

export async function getItemsWithPriceTrendData({ categoryId = "", locationId = "" }) {
  const cleanCategoryId = /^\d+$/.test(String(categoryId || "").trim())
    ? String(categoryId).trim()
    : "";
  const cleanLocationId = /^\d+$/.test(String(locationId || "").trim())
    ? String(locationId).trim()
    : "";

  if (!cleanCategoryId) {
    return [];
  }

  const res = await q(
    `SELECT i.id, i.name
       FROM public.items i
      WHERE i.category_id = $1::bigint
        AND (
          EXISTS (
            SELECT 1
              FROM (SELECT * FROM public.marketing_list_items WHERE COALESCE(is_deleted, FALSE) = FALSE) m
             WHERE ($2 = '' OR m.location_id = NULLIF($2, '')::bigint OR m.location_id IS NULL)
               AND m.status <> 'removed'
               AND (
                 m.item_id = i.id
                 OR (
                   m.category_id = i.category_id
                   AND lower(trim(m.item_name)) = lower(trim(i.name))
                 )
               )
          )
          OR EXISTS (
            SELECT 1
              FROM (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e
             WHERE ($2 = '' OR e.location_id = NULLIF($2, '')::bigint OR e.location_id IS NULL)
               AND (
                 e.item_id = i.id
                 OR (
                   e.category_id = i.category_id
                   AND e.item_id IS NULL
                   AND lower(trim(COALESCE(e.other_item, ''))) = lower(trim(i.name))
                 )
               )
          )
        )
      ORDER BY LOWER(i.name) ASC, i.id ASC`,
    [cleanCategoryId, cleanLocationId],
  );
  return res.rows || [];
}
