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

export async function getSurvivorMonthlyReport({ month = "" } = {}) {
  const ym = normalizeMonth(month);
  const monthStart = `${ym}-01`;

  const boundsRes = await q(
    `SELECT ($1::date)::text AS month_start,
            (DATE_TRUNC('month', $1::date) + INTERVAL '1 month - 1 day')::date::text AS month_end`,
    [monthStart],
  );
  const monthEnd = boundsRes.rows[0]?.month_end || monthStart;

  const [shareRes, mealRes] = await Promise.all([
    q(
      `SELECT s.id AS survivor_id,
              s.full_name AS survivor_name,
              c.name AS category_name,
              COUNT(DISTINCT e.id)::int AS expense_count,
              COALESCE(SUM(es.amount), 0)::float8 AS total_amount
         FROM public.survivors s
         JOIN public.expense_shares es ON es.survivor_id = s.id
         JOIN public.expenses e ON e.id = es.expense_id
         LEFT JOIN public.categories c ON c.id = e.category_id
        WHERE e.expense_date BETWEEN $1::date AND $2::date
        GROUP BY s.id, s.full_name, c.name
        ORDER BY LOWER(s.full_name) ASC, total_amount DESC`,
      [monthStart, monthEnd],
    ),
    q(
      `SELECT chart_date::text AS chart_date,
              meal,
              COALESCE(recipe_snapshot->>'name', 'Recipe') AS recipe_name,
              servings::float8 AS servings
         FROM public.food_chart_entries
        WHERE chart_date BETWEEN $1::date AND $2::date
        ORDER BY chart_date ASC, meal ASC, sort_order ASC, id ASC`,
      [monthStart, monthEnd],
    ),
  ]);

  const survivorMap = new Map();
  let totalSpend = 0;

  for (const row of shareRes.rows || []) {
    const sid = String(row.survivor_id);
    const amt = Number(row.total_amount || 0);
    totalSpend += amt;
    if (!survivorMap.has(sid)) {
      survivorMap.set(sid, {
        survivorId: sid,
        survivorName: row.survivor_name,
        totalAmount: 0,
        expenseCount: 0,
        categories: [],
      });
    }
    const entry = survivorMap.get(sid);
    entry.totalAmount += amt;
    entry.expenseCount += Number(row.expense_count || 0);
    entry.categories.push({
      categoryName: row.category_name || "Uncategorized",
      amount: Math.round(amt * 100) / 100,
    });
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

  const mealDates = new Set();
  const byMeal = {
    Breakfast: 0,
    Lunch: 0,
    "Evening Snacks": 0,
    Dinner: 0,
  };
  const recipeCounts = new Map();

  for (const m of mealRes.rows || []) {
    mealDates.add(m.chart_date);
    if (Object.prototype.hasOwnProperty.call(byMeal, m.meal)) {
      byMeal[m.meal] += 1;
    }
    const rName = String(m.recipe_name || "Recipe").trim();
    recipeCounts.set(rName, (recipeCounts.get(rName) || 0) + 1);
  }

  const topRecipes = [...recipeCounts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, 15);

  return {
    month: ym,
    monthLabel: formatMonthLabel(ym),
    monthStart,
    monthEnd,
    totalSpend: Math.round(totalSpend * 100) / 100,
    survivorCount: survivors.length,
    survivors,
    meals: {
      plannedDays: mealDates.size,
      totalEntries: (mealRes.rows || []).length,
      byMeal,
      topRecipes,
    },
  };
}
