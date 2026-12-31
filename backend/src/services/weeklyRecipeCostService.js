/**
 * @file backend/src/services/weeklyRecipeCostService.js
 * @description Periodical diet-chart recipe cost calculation service.
 * @exports getSpecialMealMapping, saveSpecialMealMapping, getWeeklyRecipeCost
 */

import { q } from "../db/index.js";
import { todayIso } from "../utils/dates.js";
import {
  cleanPositiveId,
  convertRecipeUnitQty,
  getSpecialMealMapping,
  saveSpecialMealMapping,
} from "./weeklyRecipeCost/recipeCostHelpers.js";
import { buildPeriodCostSummary } from "./weeklyRecipeCost/recipeCostBucketing.js";

export { getSpecialMealMapping, saveSpecialMealMapping };

export async function getWeeklyRecipeCost({
  locationId = "",
  from = "",
  to = "",
  period = "weekly",
} = {}) {
  const cleanPeriod = ["daily", "weekly", "monthly", "yearly"].includes(
    String(period || "")
      .trim()
      .toLowerCase(),
  )
    ? String(period).trim().toLowerCase()
    : "weekly";
  const cleanLoc = /^\d+$/.test(String(locationId || "").trim()) ? String(locationId).trim() : "";
  const cleanFrom = /^\d{4}-\d{2}-\d{2}$/.test(String(from || "").trim())
    ? String(from).trim()
    : "";
  const cleanTo = /^\d{4}-\d{2}-\d{2}$/.test(String(to || "").trim()) ? String(to).trim() : "";

  const specialMapping = await getSpecialMealMapping();
  const mappedItemToMeal = new Map();
  if (specialMapping.breakfastItemId)
    mappedItemToMeal.set(String(specialMapping.breakfastItemId), "Breakfast");
  if (specialMapping.lunchItemId) mappedItemToMeal.set(String(specialMapping.lunchItemId), "Lunch");
  if (specialMapping.eveningSnacksItemId)
    mappedItemToMeal.set(String(specialMapping.eveningSnacksItemId), "Evening Snacks");
  if (specialMapping.dinnerItemId)
    mappedItemToMeal.set(String(specialMapping.dinnerItemId), "Dinner");
  const mappedItemIds = Array.from(mappedItemToMeal.keys()).map((id) => Number(id));
  const mappedCategoryId = cleanPositiveId(specialMapping.categoryId);

  const [
    stockOutBatchItemsRes,
    plannedStockOutItemsRes,
    purchasedApproxRes,
    expenseApproxRes,
    dietChartRes,
    specialMealExpensesRes,
  ] = await Promise.all([
    q(
      `WITH latest_batch AS (
           SELECT DISTINCT ON (LOWER(TRIM(recipe_name)))
                  LOWER(TRIM(recipe_name)) AS recipe_key,
                  txn_date,
                  COALESCE(food_timing, '') AS food_timing
             FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) inventory_transactions
            WHERE txn_type = 'stock_out'
              AND COALESCE(quantity, 0) > 0
              AND recipe_name IS NOT NULL
              AND TRIM(recipe_name) <> ''
            ORDER BY LOWER(TRIM(recipe_name)), txn_date DESC, id DESC
         )
         SELECT lb.recipe_key,
                t.item_id,
                SUM(t.quantity)::float8 AS qty,
                u.name AS unit_name
           FROM latest_batch lb
           JOIN (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) t
             ON LOWER(TRIM(t.recipe_name)) = lb.recipe_key
            AND t.txn_type = 'stock_out'
            AND COALESCE(t.quantity, 0) > 0
            AND t.txn_date = lb.txn_date
            AND COALESCE(t.food_timing, '') = lb.food_timing
           LEFT JOIN public.units u ON u.id = t.unit_id
          GROUP BY lb.recipe_key, t.item_id, u.name`,
    ).catch(() => ({ rows: [] })),
    q(
      `SELECT p.recipe_key,
              p.item_id,
              p.quantity::float8 AS qty,
              u.name AS unit_name
         FROM public.recipe_planned_stock_outs p
         LEFT JOIN public.units u ON u.id = p.unit_id`,
    ).catch(() => ({ rows: [] })),
    q(
      `SELECT DISTINCT ON (m.item_id)
                m.item_id,
                COALESCE(NULLIF(m.approximate_cost, 0), NULLIF(e.total_cost, 0))::float8 AS approx_cost,
                COALESCE(NULLIF(m.quantity, 0), NULLIF(m.purchased_quantity, 0), NULLIF(e.quantity, 0))::float8 AS qty,
                COALESCE(u.name, pu.name, eu.name) AS unit_name
           FROM (SELECT * FROM public.marketing_list_items WHERE COALESCE(is_deleted, FALSE) = FALSE) m
           LEFT JOIN (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e ON e.id = m.expense_id
           LEFT JOIN public.units pu ON pu.id = m.purchased_unit_id
           LEFT JOIN public.units u ON u.id = m.unit_id
           LEFT JOIN public.units eu ON eu.id = e.unit_id
          WHERE m.status = 'purchased'
            AND m.item_id IS NOT NULL
            AND COALESCE(NULLIF(m.approximate_cost, 0), NULLIF(e.total_cost, 0), 0) > 0
          ORDER BY m.item_id,
                   (COALESCE(NULLIF(m.quantity, 0), NULLIF(m.purchased_quantity, 0), NULLIF(e.quantity, 0), 0) > 0) DESC,
                   m.purchase_date DESC,
                   m.updated_at DESC,
                   m.id DESC`,
    ).catch(() => ({ rows: [] })),
    q(
      `SELECT DISTINCT ON (e.item_id)
                e.item_id,
                e.total_cost::float8 AS approx_cost,
                e.quantity::float8 AS qty,
                u.name AS unit_name
           FROM (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e
           LEFT JOIN public.units u ON u.id = e.unit_id
          WHERE e.item_id IS NOT NULL
            AND COALESCE(e.total_cost, 0) > 0
            AND COALESCE(e.quantity, 0) > 0
          ORDER BY e.item_id, e.expense_date DESC, e.id DESC`,
    ).catch(() => ({ rows: [] })),
    q(
      `SELECT chart_date::text AS chart_date,
                meal,
                LOWER(TRIM(COALESCE(recipe_snapshot->>'name', ''))) AS recipe_key,
                COALESCE(recipe_snapshot->>'name', '') AS recipe_name
           FROM (SELECT * FROM public.food_chart_entries WHERE COALESCE(is_deleted, FALSE) = FALSE) food_chart_entries
          WHERE ($1 = '' OR location_id = NULLIF($1, '')::bigint OR location_id IS NULL)
            AND ($2 = '' OR chart_date >= $2::date)
            AND ($3 = '' OR chart_date <= $3::date)
          ORDER BY chart_date ASC, id ASC`,
      [cleanLoc, cleanFrom, cleanTo],
    ).catch(() => ({ rows: [] })),
    mappedItemIds.length > 0
      ? q(
          `SELECT e.id,
                    e.item_id::text AS item_id,
                    e.expense_date::text AS expense_date,
                    e.total_cost::float8 AS total_cost,
                    COALESCE(NULLIF(TRIM(i.name), ''), NULLIF(TRIM(e.other_item), ''), '') AS item_name,
                    COALESCE(c.name, '') AS category_name,
                    COALESCE(e.comment, '') AS comment
               FROM (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e
               JOIN public.categories c ON c.id = e.category_id
               LEFT JOIN public.items i ON i.id = e.item_id
              WHERE ($1 = '' OR e.location_id = NULLIF($1, '')::bigint OR e.location_id IS NULL)
                AND ($2 = '' OR e.expense_date >= $2::date)
                AND ($3 = '' OR e.expense_date <= $3::date)
                AND COALESCE(e.total_cost, 0) > 0
                AND ($4::bigint IS NULL OR e.category_id = $4::bigint)
                AND e.item_id = ANY($5::bigint[])
              ORDER BY e.expense_date ASC, e.id ASC`,
          [cleanLoc, cleanFrom, cleanTo, mappedCategoryId, mappedItemIds],
        ).catch(() => ({ rows: [] }))
      : q(
          `SELECT e.id,
                    e.item_id::text AS item_id,
                    e.expense_date::text AS expense_date,
                    e.total_cost::float8 AS total_cost,
                    COALESCE(NULLIF(TRIM(i.name), ''), NULLIF(TRIM(e.other_item), ''), '') AS item_name,
                    COALESCE(c.name, '') AS category_name,
                    COALESCE(e.comment, '') AS comment
               FROM (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e
               JOIN public.categories c ON c.id = e.category_id
               LEFT JOIN public.items i ON i.id = e.item_id
              WHERE ($1 = '' OR e.location_id = NULLIF($1, '')::bigint OR e.location_id IS NULL)
                AND ($2 = '' OR e.expense_date >= $2::date)
                AND ($3 = '' OR e.expense_date <= $3::date)
                AND COALESCE(e.total_cost, 0) > 0
                AND ($4::bigint IS NULL OR e.category_id = $4::bigint)
                AND (
                  LOWER(COALESCE(NULLIF(TRIM(i.name), ''), e.other_item, '')) ~ '\m(breakfast|lunch|evening\s*snacks?|dinner)\M'
                  OR LOWER(TRIM(COALESCE(c.name, ''))) ~ '^(breakfast|lunch|evening\s*snacks?|dinner)$'
                )
              ORDER BY e.expense_date ASC, e.id ASC`,
          [cleanLoc, cleanFrom, cleanTo, mappedCategoryId],
        ).catch(() => ({ rows: [] })),
  ]);

  const approxPriceByItemId = new Map();
  for (const row of purchasedApproxRes?.rows || []) {
    const itemId = String(row.item_id || "");
    const approxCost = Number(row.approx_cost || 0);
    const qty = Number(row.qty || 0);
    if (itemId && approxCost > 0 && qty > 0) {
      approxPriceByItemId.set(itemId, {
        unitPrice: approxCost / qty,
        unitName: row.unit_name || "",
      });
    }
  }
  for (const row of expenseApproxRes?.rows || []) {
    const itemId = String(row.item_id || "");
    if (!itemId || approxPriceByItemId.has(itemId)) continue;
    const approxCost = Number(row.approx_cost || 0);
    const qty = Number(row.qty || 0);
    if (approxCost > 0 && qty > 0) {
      approxPriceByItemId.set(itemId, {
        unitPrice: approxCost / qty,
        unitName: row.unit_name || "",
      });
    }
  }

  const approxRecipePriceByKey = new Map();
  const recipeMatchedCount = new Map();
  const recipePriceSource = new Map();

  // 1) Actual stock-out data first (latest stock-out batch per recipe)
  for (const row of stockOutBatchItemsRes?.rows || []) {
    const rKey = String(row.recipe_key || "")
      .trim()
      .toLowerCase();
    const pInfo = approxPriceByItemId.get(String(row.item_id || ""));
    if (!rKey || !pInfo) continue;
    const converted = convertRecipeUnitQty(row.qty, row.unit_name, pInfo.unitName);
    if (converted === null) continue;
    const prev = approxRecipePriceByKey.get(rKey) || 0;
    approxRecipePriceByKey.set(rKey, prev + converted * pInfo.unitPrice);
    recipeMatchedCount.set(rKey, (recipeMatchedCount.get(rKey) || 0) + 1);
    recipePriceSource.set(rKey, "actual");
  }

  // 2) Fallback to planned stock-out data when a recipe has no usable actual stock-out cost
  const recipesWithUsableActual = new Set();
  for (const [rKey, count] of recipeMatchedCount.entries()) {
    if (count > 0) recipesWithUsableActual.add(rKey);
  }
  for (const row of plannedStockOutItemsRes?.rows || []) {
    const rKey = String(row.recipe_key || "")
      .trim()
      .toLowerCase();
    if (!rKey || recipesWithUsableActual.has(rKey)) continue;
    const pInfo = approxPriceByItemId.get(String(row.item_id || ""));
    if (!pInfo) continue;
    const converted = convertRecipeUnitQty(row.qty, row.unit_name, pInfo.unitName);
    if (converted === null) continue;
    const prev = approxRecipePriceByKey.get(rKey) || 0;
    approxRecipePriceByKey.set(rKey, prev + converted * pInfo.unitPrice);
    recipeMatchedCount.set(rKey, (recipeMatchedCount.get(rKey) || 0) + 1);
    recipePriceSource.set(rKey, "planned");
  }

  const normalizeMealLabel = (rawMeal) => {
    const m = String(rawMeal || "")
      .trim()
      .toLowerCase();
    if (m === "breakfast") return "Breakfast";
    if (m === "lunch") return "Lunch";
    if (m === "evening snacks" || m === "evening_snacks") return "Evening Snacks";
    if (m === "dinner") return "Dinner";
    return String(rawMeal || "Other").trim() || "Other";
  };

  // Group food_chart_entries by date first (matching FoodChart dayRecipeSummary)
  const dayMap = new Map();
  for (const row of dietChartRes?.rows || []) {
    const d = String(row.chart_date || "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
    if (!dayMap.has(d)) {
      dayMap.set(d, {
        date: d,
        totalCost: 0,
        breakfastCost: 0,
        lunchCost: 0,
        eveningSnacksCost: 0,
        dinnerCost: 0,
        totalRecipes: 0,
        pricedRecipes: 0,
        recipes: [],
      });
    }
    const dayObj = dayMap.get(d);
    dayObj.totalRecipes += 1;
    const rKey = String(row.recipe_key || "")
      .trim()
      .toLowerCase();
    const rName = String(row.recipe_name || "").trim() || "Recipe";
    const mealLabel = normalizeMealLabel(row.meal);
    const isPriced = Boolean(rKey && recipeMatchedCount.get(rKey));
    const price = isPriced ? Math.round((approxRecipePriceByKey.get(rKey) || 0) * 100) / 100 : 0;

    dayObj.recipes.push({
      meal: mealLabel,
      recipeName: rName,
      recipeKey: rKey,
      cost: price,
      priced: isPriced,
    });

    if (isPriced) {
      dayObj.totalCost += price;
      dayObj.pricedRecipes += 1;
      if (mealLabel === "Breakfast") {
        dayObj.breakfastCost += price;
      } else if (mealLabel === "Lunch") {
        dayObj.lunchCost += price;
      } else if (mealLabel === "Evening Snacks") {
        dayObj.eveningSnacksCost += price;
      } else if (mealLabel === "Dinner") {
        dayObj.dinnerCost += price;
      }
    }
  }

  const detectMealFromExpense = (itemName, categoryName) => {
    const candidates = [String(itemName || "").trim(), String(categoryName || "").trim()];
    for (const text of candidates) {
      const lower = text.toLowerCase();
      if (!lower) continue;
      if (/\bbreakfast\b/.test(lower)) return "Breakfast";
      if (/\blunch\b/.test(lower)) return "Lunch";
      if (/\bevening\s*snacks?\b/.test(lower)) return "Evening Snacks";
      if (/\bdinner\b/.test(lower)) return "Dinner";
    }
    return null;
  };

  for (const row of specialMealExpensesRes?.rows || []) {
    const d = String(row.expense_date || "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
    const cost = Math.round(Number(row.total_cost || 0) * 100) / 100;
    if (!(cost > 0)) continue;
    const mealLabel =
      (row.item_id && mappedItemToMeal.get(String(row.item_id))) ||
      detectMealFromExpense(row.item_name, row.category_name);
    if (!mealLabel) continue;

    if (!dayMap.has(d)) {
      dayMap.set(d, {
        date: d,
        totalCost: 0,
        breakfastCost: 0,
        lunchCost: 0,
        eveningSnacksCost: 0,
        dinnerCost: 0,
        totalRecipes: 0,
        pricedRecipes: 0,
        recipes: [],
      });
    }
    const dayObj = dayMap.get(d);
    const rawItemName = String(row.item_name || "").trim();
    const rawComment = String(row.comment || "").trim();
    const displayName = rawComment
      ? `${rawItemName || mealLabel} (${rawComment})`
      : rawItemName || `${mealLabel} (Special Expense)`;

    dayObj.totalRecipes += 1;
    dayObj.pricedRecipes += 1;
    dayObj.totalCost += cost;
    if (mealLabel === "Breakfast") {
      dayObj.breakfastCost += cost;
    } else if (mealLabel === "Lunch") {
      dayObj.lunchCost += cost;
    } else if (mealLabel === "Evening Snacks") {
      dayObj.eveningSnacksCost += cost;
    } else if (mealLabel === "Dinner") {
      dayObj.dinnerCost += cost;
    }

    dayObj.recipes.push({
      meal: mealLabel,
      recipeName: displayName,
      recipeKey: `special-expense::${displayName.toLowerCase()}`,
      cost,
      priced: true,
      isSpecialExpense: true,
    });
  }


  return buildPeriodCostSummary({ dayMap, cleanPeriod, specialMapping, cleanFrom });
}
