/**
 * @file backend/src/services/auditPack/auditPackData.js
 * @description Audit pack data fetching, formatting helpers, and S3 proof link resolution.
 */

import { q } from "../../db/index.js";
import { ensureExpenseLocationSchema } from "../../models/expenseModel.js";
import { isStorageConfigured, signedObjectUrl } from "../storageService.js";
import { getSurvivorMonthlyReport } from "../survivorMonthlyReportService.js";
import { todayIso } from "../../utils/dates.js";

const PROOF_LINK_TTL_SECONDS = 604800; // 7 days (SigV4 max)

export function normalizeMonth(value) {
  const clean = String(value || "").trim();
  if (/^\d{4}-\d{2}$/.test(clean)) return clean;
  return todayIso().slice(0, 7);
}

export function round2(val) {
  const n = Number(val || 0);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

export function formatMonthLabel(ym) {
  const [y, m] = ym.split("-").map(Number);
  return new Intl.DateTimeFormat("en-IN", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, 15, 12)));
}

export function formatInr(amount) {
  return `Rs. ${Number(amount || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function cleanLocationSlug(name) {
  const s = String(name || "")
    .toLowerCase()
    .trim();
  if (!s || s === "all locations") return "";
  return s
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 24);
}

export async function fetchAuditData({ month = "", locationId = "" } = {}) {
  await ensureExpenseLocationSchema();
  const ym = normalizeMonth(month);
  const monthStart = `${ym}-01`;
  const cleanLoc = /^\d+$/.test(String(locationId || "").trim()) ? String(locationId).trim() : "";

  const boundsRes = await q(
    `SELECT (DATE_TRUNC('month', $1::date) + INTERVAL '1 month - 1 day')::date::text AS month_end`,
    [monthStart],
  );
  const monthEnd = boundsRes.rows?.[0]?.month_end || monthStart;

  const [expRes, locRes, dietRes, stockOutRes, survivorReport] = await Promise.all([
    q(
      `SELECT e.id,
              e.expense_date::text AS "expenseDate",
              c.name AS category,
              COALESCE(i.name, e.other_item, 'Total') AS item,
              e.quantity::float8 AS quantity,
              COALESCE(u.name, '') AS unit,
              e.total_cost::float8 AS "totalCost",
              e.expense_type AS "expenseType",
              COALESCE(ml.name, 'No Location') AS "locationName",
              COALESCE(e.comment, '') AS comment,
              COALESCE(e.proof_key, '') AS "proofKey",
              COALESCE(usr.full_name, usr.email, '') AS "createdBy"
         FROM (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e
         JOIN public.categories c ON c.id = e.category_id
         LEFT JOIN public.items i ON i.id = e.item_id
         LEFT JOIN public.units u ON u.id = e.unit_id
         LEFT JOIN public.marketing_locations ml ON ml.id = e.location_id
         LEFT JOIN public.users usr ON usr.id = e.created_by
        WHERE e.expense_date BETWEEN $1::date AND $2::date
          AND ($3 = '' OR e.location_id = NULLIF($3, '')::bigint)
        ORDER BY e.expense_date ASC, e.id ASC`,
      [monthStart, monthEnd, cleanLoc],
    ),
    cleanLoc
      ? q(`SELECT name FROM public.marketing_locations WHERE id = $1`, [cleanLoc])
      : Promise.resolve({ rows: [] }),
    q(
      `SELECT chart_date::text AS "chartDate",
              meal,
              COALESCE(recipe_snapshot->>'name', 'Recipe') AS "recipeName",
              servings::float8 AS servings
         FROM (SELECT * FROM public.food_chart_entries WHERE COALESCE(is_deleted, FALSE) = FALSE) food_chart_entries
        WHERE chart_date BETWEEN $1::date AND $2::date
          AND ($3 = '' OR location_id = NULLIF($3, '')::bigint OR location_id IS NULL)
        ORDER BY chart_date ASC, meal ASC, sort_order ASC, id ASC`,
      [monthStart, monthEnd, cleanLoc],
    ),
    q(
      `SELECT i.name AS item,
              COALESCE(u.name, '') AS unit,
              COUNT(*)::int AS "txnCount",
              COALESCE(SUM(t.quantity), 0)::float8 AS "totalQty"
         FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) t
         JOIN public.items i ON i.id = t.item_id
         LEFT JOIN public.units u ON u.id = t.unit_id
        WHERE t.txn_type = 'stock_out'
          AND t.txn_date BETWEEN $1::date AND $2::date
          AND ($3 = '' OR t.location_id = NULLIF($3, '')::bigint OR t.location_id IS NULL)
        GROUP BY i.name, COALESCE(u.name, '')
        ORDER BY "totalQty" DESC, i.name ASC`,
      [monthStart, monthEnd, cleanLoc],
    ),
    getSurvivorMonthlyReport({ month: ym, locationId: cleanLoc }).catch(() => ({
      survivors: [],
      categoryTotals: [],
    })),
  ]);

  const rawExpenses = (expRes.rows || []).map((r) => ({
    ...r,
    totalCost: round2(r.totalCost),
  }));

  const sharesByExpenseId = new Map();
  const expenseIds = rawExpenses
    .map((e) => String(e.id || "").trim())
    .filter((id) => /^\d+$/.test(id));
  if (expenseIds.length) {
    const sharesRes = await q(
      `SELECT es.expense_id::text AS "expenseId",
              s.full_name AS "survivorName",
              es.share_type AS "shareType",
              es.amount::float8 AS amount
         FROM public.expense_shares es
         JOIN public.survivors s ON s.id = es.survivor_id
        WHERE es.expense_id = ANY($1::bigint[])
        ORDER BY s.full_name ASC, es.id ASC`,
      [expenseIds],
    );
    for (const sh of sharesRes.rows || []) {
      const key = String(sh.expenseId);
      if (!sharesByExpenseId.has(key)) sharesByExpenseId.set(key, []);
      sharesByExpenseId.get(key).push({
        survivorName: sh.survivorName,
        shareType: sh.shareType || "",
        amount: round2(sh.amount),
      });
    }
  }

  const expenses = rawExpenses.map((r) => ({
    ...r,
    survivorShares: sharesByExpenseId.get(String(r.id)) || [],
  }));

  const locationName = cleanLoc ? locRes.rows?.[0]?.name || "Selected Location" : "All Locations";

  let totalSpend = 0;
  let cashSpend = 0;
  let onlineSpend = 0;
  let proofsAttached = 0;
  const categoryMap = new Map();

  for (const e of expenses) {
    totalSpend += e.totalCost;
    if (String(e.expenseType || "").toLowerCase() === "online") onlineSpend += e.totalCost;
    else cashSpend += e.totalCost;
    if (e.proofKey) proofsAttached += 1;
    const cat = categoryMap.get(e.category) || { category: e.category, count: 0, total: 0 };
    cat.count += 1;
    cat.total = round2(cat.total + e.totalCost);
    categoryMap.set(e.category, cat);
  }

  const categoryBreakdown = Array.from(categoryMap.values()).sort((a, b) => b.total - a.total);
  const survivorBreakdown = Array.isArray(survivorReport?.survivors)
    ? survivorReport.survivors.map((s) => ({
        survivorId: s.survivorId ?? s.id,
        survivorName: s.survivorName ?? s.fullName ?? s.name ?? "Survivor",
        expenseCount: Number(s.expenseCount || 0),
        totalAmount: round2(s.totalAmount ?? s.total ?? 0),
      }))
    : [];

  const dietEntries = dietRes.rows || [];
  const stockOutSummary = (stockOutRes.rows || []).map((r) => ({
    ...r,
    totalQty: Math.round(Number(r.totalQty || 0) * 1000) / 1000,
  }));

  const mealCounts = {};
  for (const d of dietEntries) {
    mealCounts[d.meal] = (mealCounts[d.meal] || 0) + 1;
  }

  return {
    month: ym,
    monthLabel: formatMonthLabel(ym),
    monthStart,
    monthEnd,
    locationId: cleanLoc,
    locationName,
    storageConfigured: isStorageConfigured(),
    summary: {
      totalSpend: round2(totalSpend),
      cashSpend: round2(cashSpend),
      onlineSpend: round2(onlineSpend),
      expenseCount: expenses.length,
      survivorCount: survivorBreakdown.length,
      proofsAttached,
      proofsMissing: Math.max(0, expenses.length - proofsAttached),
      dietMealCount: dietEntries.length,
      stockOutItemsCount: stockOutSummary.length,
      mealCounts,
    },
    expenses,
    categoryBreakdown,
    survivorBreakdown,
    dietEntries,
    stockOutSummary,
  };
}

export async function resolveProofLinks(expenses, storageConfigured) {
  const urlCache = new Map();
  const uniqueKeys = [...new Set(expenses.map((e) => e.proofKey).filter(Boolean))];

  if (storageConfigured && uniqueKeys.length) {
    const batchSize = 8;
    for (let i = 0; i < uniqueKeys.length; i += batchSize) {
      const slice = uniqueKeys.slice(i, i + batchSize);
      const pairs = await Promise.all(
        slice.map(async (key) => [
          key,
          await signedObjectUrl(key, { expiresIn: PROOF_LINK_TTL_SECONDS }),
        ]),
      );
      for (const [key, url] of pairs) {
        urlCache.set(key, url || null);
      }
    }
  }

  let linkedProofs = 0;
  let linkErrors = 0;

  const proofIndex = expenses.map((exp) => {
    if (!exp.proofKey) {
      return {
        expenseId: exp.id,
        expenseDate: exp.expenseDate,
        totalCost: exp.totalCost,
        category: exp.category,
        item: exp.item,
        proofKey: "",
        proofUrl: null,
        status: "no_proof",
      };
    }
    if (!storageConfigured) {
      return {
        expenseId: exp.id,
        expenseDate: exp.expenseDate,
        totalCost: exp.totalCost,
        category: exp.category,
        item: exp.item,
        proofKey: exp.proofKey,
        proofUrl: null,
        status: "storage_not_configured",
      };
    }
    const url = urlCache.get(exp.proofKey) || null;
    if (url) linkedProofs += 1;
    else linkErrors += 1;
    return {
      expenseId: exp.id,
      expenseDate: exp.expenseDate,
      totalCost: exp.totalCost,
      category: exp.category,
      item: exp.item,
      proofKey: exp.proofKey,
      proofUrl: url,
      status: url ? "linked" : "link_failed",
    };
  });

  const proofUrlByExpenseId = new Map(proofIndex.map((p) => [String(p.expenseId), p.proofUrl]));
  return { proofIndex, proofUrlByExpenseId, linkedProofs, linkErrors };
}

