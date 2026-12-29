/**
 * @file backend/src/services/survivorMonthlyReportService.js
 * @description Backend business-logic service for Survivor Monthly Report Service.
 * @exports getSurvivorMonthlyReport
 */

import { q } from "../db/index.js";
import { todayIso } from "../utils/dates.js";

function normalizeMonth(value) {
  const clean = String(value || "").trim();
  if (/^\d{4}-\d{2}$/.test(clean)) return clean;
  return todayIso().slice(0, 7);
}

function formatMonthLabel(ym) {
  const [y, m] = ym.split("-").map(Number);
  return new Intl.DateTimeFormat("en-IN", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, 15, 12)));
}

export async function getSurvivorMonthlyReport({ month = "", locationId = "" } = {}) {
  const ym = normalizeMonth(month);
  const monthStart = `${ym}-01`;
  const cleanLoc = /^\d+$/.test(String(locationId || "").trim()) ? String(locationId).trim() : "";

  const boundsRes = await q(
    `SELECT ($1::date)::text AS month_start,
            (DATE_TRUNC('month', $1::date) + INTERVAL '1 month - 1 day')::date::text AS month_end`,
    [monthStart],
  );
  const monthEnd = boundsRes.rows[0]?.month_end || monthStart;

  const today = todayIso();

  const [shareRes, mealRes, stockOutRes, locRes] = await Promise.all([
    q(
      `SELECT s.id AS survivor_id,
              s.full_name AS survivor_name,
              COALESCE(c.name, 'Uncategorized') AS category_name,
              COUNT(DISTINCT e.id)::int AS expense_count,
              COALESCE(SUM(es.amount), 0)::float8 AS total_amount
         FROM public.survivors s
         JOIN public.expense_shares es ON es.survivor_id = s.id
         JOIN (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e ON e.id = es.expense_id
         LEFT JOIN public.categories c ON c.id = e.category_id
        WHERE e.expense_date BETWEEN $1::date AND $2::date
          AND ($3 = '' OR e.location_id = NULLIF($3, '')::bigint)
        GROUP BY s.id, s.full_name, COALESCE(c.name, 'Uncategorized')
        ORDER BY LOWER(s.full_name) ASC, total_amount DESC`,
      [monthStart, monthEnd, cleanLoc],
    ),
    q(
      `SELECT chart_date::text AS chart_date,
              meal,
              COALESCE(recipe_snapshot->>'name', 'Recipe') AS recipe_name,
              servings::float8 AS servings
         FROM (SELECT * FROM public.food_chart_entries WHERE COALESCE(is_deleted, FALSE) = FALSE) food_chart_entries
        WHERE chart_date BETWEEN $1::date AND $2::date
          AND ($3 = '' OR location_id = NULLIF($3, '')::bigint OR location_id IS NULL)
        ORDER BY chart_date ASC, meal ASC, sort_order ASC, id ASC`,
      [monthStart, monthEnd, cleanLoc],
    ),
    q(
      `SELECT t.txn_date::text AS txn_date,
              LOWER(TRIM(COALESCE(t.food_timing, ''))) AS food_timing,
              LOWER(TRIM(COALESCE(t.recipe_name, ''))) AS recipe_name
         FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) t
        WHERE t.txn_type = 'stock_out'
          AND t.txn_date BETWEEN $1::date AND $2::date
          AND TRIM(COALESCE(t.recipe_name, '')) <> ''
          AND ($3 = '' OR t.location_id = NULLIF($3, '')::bigint OR t.location_id IS NULL)`,
      [monthStart, monthEnd, cleanLoc],
    ),
    cleanLoc
      ? q(`SELECT name FROM public.marketing_locations WHERE id = $1`, [cleanLoc])
      : Promise.resolve({ rows: [] }),
  ]);

  const locationName = locRes.rows[0]?.name || "All locations";

  const survivorMap = new Map();
  const categoryTotals = new Map();
  let totalSpend = 0;

  for (const row of shareRes.rows || []) {
    const sid = String(row.survivor_id);
    const amt = Number(row.total_amount || 0);
    const catName = row.category_name || "Uncategorized";
    totalSpend += amt;
    categoryTotals.set(catName, (categoryTotals.get(catName) || 0) + amt);

    if (!survivorMap.has(sid)) {
      survivorMap.set(sid, {
        survivorId: sid,
        survivorName: row.survivor_name,
        totalAmount: 0,
        expenseCount: 0,
        categories: [],
        categoryMap: {},
      });
    }
    const entry = survivorMap.get(sid);
    entry.totalAmount += amt;
    entry.expenseCount += Number(row.expense_count || 0);
    const roundedAmt = Math.round(amt * 100) / 100;
    entry.categories.push({
      categoryName: catName,
      amount: roundedAmt,
    });
    entry.categoryMap[catName] = Math.round(((entry.categoryMap[catName] || 0) + amt) * 100) / 100;
  }

  const survivors = [...survivorMap.values()]
    .map((s) => {
      s.categories.sort((a, b) => b.amount - a.amount);
      const roundedTotal = Math.round(s.totalAmount * 100) / 100;
      return {
        ...s,
        totalAmount: roundedTotal,
        sharePct: totalSpend > 0 ? Math.round((roundedTotal / totalSpend) * 1000) / 10 : 0,
        topCategory: s.categories[0]?.categoryName || "—",
      };
    })
    .sort((a, b) => b.totalAmount - a.totalAmount);

  const matrixCategories = [...categoryTotals.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([name]) => name);

  const matrixColumnTotals = {};
  for (const cat of matrixCategories) {
    matrixColumnTotals[cat] = Math.round((categoryTotals.get(cat) || 0) * 100) / 100;
  }

  const mealDates = new Set();
  const byMeal = {
    Breakfast: 0,
    Lunch: 0,
    "Evening Snacks": 0,
    Dinner: 0,
  };
  const recipeCounts = new Map();
  const recipeCountsByMeal = {
    Breakfast: new Map(),
    Lunch: new Map(),
    "Evening Snacks": new Map(),
    Dinner: new Map(),
  };

  const mealCanonical = {
    breakfast: "Breakfast",
    lunch: "Lunch",
    "evening snacks": "Evening Snacks",
    dinner: "Dinner",
  };

  const alreadyDeductedKeys = new Set(
    (stockOutRes.rows || []).map((r) => `${r.txn_date}|${r.food_timing}|${r.recipe_name}`),
  );
  let filteredMealEntries = 0;

  for (const m of mealRes.rows || []) {
    const canonicalMeal =
      mealCanonical[
        String(m.meal || "")
          .trim()
          .toLowerCase()
      ] || String(m.meal || "").trim();
    const rName = String(m.recipe_name || "Recipe").trim();
    const dateStr = String(m.chart_date || "");
    const mealLower = canonicalMeal.toLowerCase();
    const recLower = rName.toLowerCase();
    const isPast = Boolean(dateStr && dateStr < today);
    const hasStockOut =
      alreadyDeductedKeys.has(`${dateStr}|${mealLower}|${recLower}`) ||
      alreadyDeductedKeys.has(`${dateStr}||${recLower}`);
    if (!isPast && !hasStockOut) continue;

    filteredMealEntries += 1;
    mealDates.add(m.chart_date);
    if (Object.prototype.hasOwnProperty.call(byMeal, canonicalMeal)) {
      byMeal[canonicalMeal] += 1;
    }
    recipeCounts.set(rName, (recipeCounts.get(rName) || 0) + 1);
    if (Object.prototype.hasOwnProperty.call(recipeCountsByMeal, canonicalMeal)) {
      const mealMap = recipeCountsByMeal[canonicalMeal];
      mealMap.set(rName, (mealMap.get(rName) || 0) + 1);
    }
  }

  const toTopList = (map) =>
    [...map.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
      .slice(0, 15);

  const topRecipes = toTopList(recipeCounts);
  const topRecipesByMeal = Object.fromEntries(
    Object.entries(recipeCountsByMeal).map(([mealName, map]) => [mealName, toTopList(map)]),
  );

  return {
    month: ym,
    monthLabel: formatMonthLabel(ym),
    monthStart,
    monthEnd,
    locationId: cleanLoc,
    locationName,
    totalSpend: Math.round(totalSpend * 100) / 100,
    survivorCount: survivors.length,
    survivors,
    matrix: {
      categories: matrixCategories,
      columnTotals: matrixColumnTotals,
    },
    meals: {
      plannedDays: mealDates.size,
      totalEntries: filteredMealEntries,
      byMeal,
      topRecipes,
      topRecipesByMeal,
    },
  };
}
