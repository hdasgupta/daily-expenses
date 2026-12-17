import { q } from "../db/index.js";
import { ensureExpenseLocationSchema } from "../models/expenseModel.js";

function round2(val) {
  const n = Number(val || 0);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

export async function getActiveHeadcount() {
  const res = await q(`SELECT COUNT(*)::int AS cnt FROM public.survivors`);
  return Number(res.rows?.[0]?.cnt || 0);
}

export async function checkExpenseAnomalies({
  expenseDate = "",
  totalCost = 0,
  locationId = null,
  survivorIds = [],
  excludeId = null,
} = {}) {
  await ensureExpenseLocationSchema();
  const cleanDate = String(expenseDate || "").trim();
  const cleanAmount = round2(totalCost);
  const cleanLoc = /^\d+$/.test(String(locationId || "").trim())
    ? String(locationId).trim()
    : null;
  const cleanExcludeId = /^\d+$/.test(String(excludeId || "").trim())
    ? String(excludeId).trim()
    : null;
  const uniqueSurvivorCount = new Set(
    (Array.isArray(survivorIds) ? survivorIds : [])
      .map((id) => String(id || "").trim())
      .filter(Boolean),
  ).size;

  const [dupRes, activeHeadcount] = await Promise.all([
    /^\d{4}-\d{2}-\d{2}$/.test(cleanDate) && cleanAmount > 0
      ? q(
          `SELECT e.id,
                  e.expense_date::text AS "expenseDate",
                  e.total_cost::float8 AS "totalCost",
                  e.expense_type AS "expenseType",
                  e.comment,
                  c.name AS category,
                  COALESCE(i.name, e.other_item, 'Total') AS item,
                  ml.name AS "locationName"
             FROM public.expenses e
             JOIN public.categories c ON c.id = e.category_id
             LEFT JOIN public.items i ON i.id = e.item_id
             LEFT JOIN public.marketing_locations ml ON ml.id = e.location_id
            WHERE e.expense_date = $1::date
              AND ROUND(e.total_cost::numeric, 2) = ROUND($2::numeric, 2)
              AND COALESCE(e.location_id, 0) = COALESCE($3::bigint, 0)
              AND ($4::bigint IS NULL OR e.id <> $4::bigint)
            ORDER BY e.id DESC
            LIMIT 25`,
          [cleanDate, cleanAmount, cleanLoc, cleanExcludeId],
        )
      : Promise.resolve({ rows: [] }),
    getActiveHeadcount(),
  ]);

  const duplicates = (dupRes.rows || []).map((r) => ({
    ...r,
    totalCost: round2(r.totalCost),
  }));
  const headcountMismatch =
    activeHeadcount > 0 && uniqueSurvivorCount > 0 && uniqueSurvivorCount !== activeHeadcount;

  return {
    hasAnomalies: duplicates.length > 0 || headcountMismatch,
    duplicates,
    activeHeadcount,
    allocatedCount: uniqueSurvivorCount,
    headcountMismatch,
  };
}

export async function scanPastExpenseAnomalies() {
  await ensureExpenseLocationSchema();
  const activeHeadcount = await getActiveHeadcount();

  const [dupRes, headcountRes, totalRes] = await Promise.all([
    q(
      `WITH dup_keys AS (
         SELECT expense_date,
                ROUND(total_cost::numeric, 2) AS amt,
                COALESCE(location_id, 0) AS loc_key,
                COUNT(*)::int AS cnt
           FROM public.expenses
          GROUP BY expense_date, ROUND(total_cost::numeric, 2), COALESCE(location_id, 0)
         HAVING COUNT(*) > 1
       )
       SELECT e.id,
              e.expense_date::text AS "expenseDate",
              e.total_cost::float8 AS "totalCost",
              ROUND(e.total_cost::numeric, 2)::float8 AS "amtKey",
              COALESCE(e.location_id, 0)::text AS "locKey",
              e.expense_type AS "expenseType",
              e.comment,
              c.name AS category,
              COALESCE(i.name, e.other_item, 'Total') AS item,
              ml.name AS "locationName"
         FROM public.expenses e
         JOIN dup_keys dk
           ON dk.expense_date = e.expense_date
          AND dk.amt = ROUND(e.total_cost::numeric, 2)
          AND dk.loc_key = COALESCE(e.location_id, 0)
         JOIN public.categories c ON c.id = e.category_id
         LEFT JOIN public.items i ON i.id = e.item_id
         LEFT JOIN public.marketing_locations ml ON ml.id = e.location_id
        ORDER BY e.expense_date DESC, ROUND(e.total_cost::numeric, 2) DESC, COALESCE(e.location_id, 0) ASC, e.id ASC
        LIMIT 500`,
    ),
    activeHeadcount > 0
      ? q(
          `SELECT e.id,
                  e.expense_date::text AS "expenseDate",
                  e.total_cost::float8 AS "totalCost",
                  e.expense_type AS "expenseType",
                  c.name AS category,
                  COALESCE(i.name, e.other_item, 'Total') AS item,
                  ml.name AS "locationName",
                  COUNT(DISTINCT es.survivor_id)::int AS "allocatedCount"
             FROM public.expenses e
             JOIN public.categories c ON c.id = e.category_id
             LEFT JOIN public.items i ON i.id = e.item_id
             LEFT JOIN public.marketing_locations ml ON ml.id = e.location_id
             LEFT JOIN public.expense_shares es ON es.expense_id = e.id
            GROUP BY e.id, c.name, i.name, ml.name
           HAVING COUNT(DISTINCT es.survivor_id) <> $1
            ORDER BY e.expense_date DESC, e.id DESC
            LIMIT 300`,
          [activeHeadcount],
        )
      : Promise.resolve({ rows: [] }),
    q(`SELECT COUNT(*)::int AS cnt FROM public.expenses`),
  ]);

  const groupMap = new Map();
  for (const row of dupRes.rows || []) {
    const key = `${row.expenseDate}|${Number(row.amtKey || 0).toFixed(2)}|${row.locKey}`;
    if (!groupMap.has(key)) {
      groupMap.set(key, {
        key,
        expenseDate: row.expenseDate,
        totalCost: round2(row.amtKey),
        locationName: row.locationName || "No Location",
        expenses: [],
      });
    }
    groupMap.get(key).expenses.push({
      id: row.id,
      expenseDate: row.expenseDate,
      totalCost: round2(row.totalCost),
      expenseType: row.expenseType,
      comment: row.comment,
      category: row.category,
      item: row.item,
      locationName: row.locationName || "No Location",
    });
  }

  const duplicateGroups = Array.from(groupMap.values());
  const totalDuplicateExpenses = duplicateGroups.reduce((s, g) => s + g.expenses.length, 0);
  const headcountAnomalies = (headcountRes.rows || []).map((r) => ({
    ...r,
    totalCost: round2(r.totalCost),
    locationName: r.locationName || "No Location",
    expectedHeadcount: activeHeadcount,
    delta: Number(r.allocatedCount || 0) - activeHeadcount,
  }));

  return {
    scannedExpenses: Number(totalRes.rows?.[0]?.cnt || 0),
    activeHeadcount,
    duplicateGroups,
    totalDuplicateExpenses,
    headcountAnomalies,
  };
}
