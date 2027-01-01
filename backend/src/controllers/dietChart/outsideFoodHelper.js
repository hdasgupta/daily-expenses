/**
 * @file backend/src/controllers/dietChart/outsideFoodHelper.js
 * @description Queries purchased Marketing List items mapped in Diet Cost Special Meal Mapping
 *              and appends them as non-editable "(Outside Food)" entries to diet chart rows.
 */

import { q } from "../../db/index.js";
import { getSpecialMealMapping } from "../../services/weeklyRecipeCost/recipeCostHelpers.js";

const MEAL_RANK = (m) =>
  m === "Breakfast" ? 1 : m === "Lunch" ? 2 : m === "Evening Snacks" ? 3 : 4;

export async function appendOutsideFoodEntries(rows, { startDate, endDate, locationId = "" }) {
  try {
    const mapping = await getSpecialMealMapping();
    const mealByItemId = new Map();
    const registerMap = (itemId, mealName) => {
      const idStr = String(itemId || "").trim();
      if (!/^\d+$/.test(idStr)) return;
      if (!mealByItemId.has(idStr)) mealByItemId.set(idStr, []);
      mealByItemId.get(idStr).push(mealName);
    };
    registerMap(mapping?.breakfastItemId, "Breakfast");
    registerMap(mapping?.lunchItemId, "Lunch");
    registerMap(mapping?.eveningSnacksItemId, "Evening Snacks");
    registerMap(mapping?.dinnerItemId, "Dinner");

    const mappedItemIds = [...mealByItemId.keys()];
    if (!mappedItemIds.length) return rows;

    const mliRes = await q(
      `SELECT m.id,
              m.purchase_date::text AS date,
              m.location_id AS "locationId",
              m.item_id AS "itemId",
              COALESCE(NULLIF(TRIM(m.item_name), ''), NULLIF(TRIM(i.name), ''), 'Outside Food') AS "itemName"
         FROM public.marketing_list_items m
         LEFT JOIN public.items i ON i.id = m.item_id
        WHERE COALESCE(m.is_deleted, FALSE) = FALSE
          AND LOWER(COALESCE(m.status, '')) = 'purchased'
          AND m.purchase_date BETWEEN $1::date AND $2::date
          AND ($3 = '' OR m.location_id = NULLIF($3, '')::bigint OR m.location_id IS NULL)
          AND m.item_id = ANY($4::bigint[])
        ORDER BY m.purchase_date ASC, m.id ASC`,
      [startDate, endDate, String(locationId || ""), mappedItemIds],
    );

    for (const m of mliRes.rows || []) {
      const mealsForItem = mealByItemId.get(String(m.itemId || "")) || [];
      const label = `${String(m.itemName || "Outside Food").trim()} (Outside Food)`;
      for (const mealName of mealsForItem) {
        rows.push({
          id: `outside_food_${m.id}_${mealName.toLowerCase().replace(/\s+/g, "_")}`,
          date: String(m.date || "").slice(0, 10),
          meal: mealName,
          locationId: m.locationId ?? null,
          recipeId: null,
          isOutsideFood: true,
          recipe: {
            id: null,
            name: label,
            category: "Outside Food",
            servings: 1,
            ingredients: [],
            steps: [],
            isOutsideFood: true,
          },
          servings: 1,
          sortOrder: 9999,
          createdByRole: null,
          requestedByGuest: false,
          requestedByName: "",
          requestedRecipeName: "",
        });
      }
    }

    rows.sort((a, b) => {
      const d = String(a.date || "").localeCompare(String(b.date || ""));
      if (d !== 0) return d;
      const mr = MEAL_RANK(a.meal) - MEAL_RANK(b.meal);
      if (mr !== 0) return mr;
      return Number(a.sortOrder || 0) - Number(b.sortOrder || 0);
    });
  } catch {
    // Non-fatal if special meal mapping or marketing_list_items is unavailable
  }
  return rows;
}
