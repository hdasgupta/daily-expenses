/**
 * @file backend/src/controllers/recipeRequest/recipeRequestHelpers.js
 * @description Schema bootstrap, diet-timing availability computation, and diet-chart reconciliation.
 */

import { q } from "../../db/index.js";
import { ensureInventorySchema } from "../../services/inventoryService.js";
import {
  doesLocationMatch,
  doesRequestMatchRecipe,
  isWithinThreeDayRequestWindow,
} from "../../utils/recipeMatch.js";

export const VALID_DIET_TIMINGS = ["Breakfast", "Lunch", "Evening Snacks", "Dinner"];

let tableEnsured = false;

export async function ensureRecipeRequestsTable() {
  if (tableEnsured) return;
  await q(`
    CREATE TABLE IF NOT EXISTS public.recipe_requests (
      id BIGSERIAL PRIMARY KEY,
      request_date DATE NOT NULL,
      location_id BIGINT REFERENCES public.marketing_locations(id) ON DELETE SET NULL,
      location_name TEXT,
      diet_timing TEXT NOT NULL,
      recipe_id TEXT,
      recipe_name TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'free_text',
      notes TEXT,
      requested_by_user_id BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
      requested_by_name TEXT,
      requested_by_email TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      acknowledged_at TIMESTAMPTZ,
      rejection_reason TEXT,
      acknowledged_by_user_id BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_recipe_requests_status_created
      ON public.recipe_requests (status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_recipe_requests_date
      ON public.recipe_requests (request_date DESC, created_at DESC);
    ALTER TABLE public.recipe_requests ADD COLUMN IF NOT EXISTS rejection_reason TEXT;
  `);
  tableEnsured = true;
}

export function getRoleLower(user) {
  return String(user?.role || "")
    .trim()
    .toLowerCase();
}

export function isManagerOrAdmin(user) {
  const role = getRoleLower(user);
  return role === "admin" || role === "manager";
}

export function formatRow(row) {
  if (!row) return null;
  const reqDate =
    row.request_date instanceof Date
      ? row.request_date.toISOString().slice(0, 10)
      : String(row.request_date || "").slice(0, 10);
  return {
    id: row.id,
    requestDate: reqDate,
    locationId: row.location_id != null ? String(row.location_id) : "",
    locationName: row.location_name || row.live_location_name || "",
    dietTiming: row.diet_timing || "",
    recipeId: row.recipe_id || "",
    recipeName: row.recipe_name || "",
    source: row.source || "free_text",
    notes: row.notes || "",
    requestedByUserId: row.requested_by_user_id != null ? String(row.requested_by_user_id) : "",
    requestedByName: row.requested_by_name || "",
    requestedByEmail: row.requested_by_email || "",
    status: row.status || "pending",
    rejectionReason: row.rejection_reason || "",
    acknowledgedAt: row.acknowledged_at || null,
    acknowledgedByUserId:
      row.acknowledged_by_user_id != null ? String(row.acknowledged_by_user_id) : null,
    createdAt: row.created_at || null,
  };
}



export function todayIsoKolkata() {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function addDaysIso(isoDate, days) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate || "").trim());
  if (!m) return isoDate;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  dt.setUTCDate(dt.getUTCDate() + Number(days || 0));
  return dt.toISOString().slice(0, 10);
}

export async function computeDietTimingAvailability({ date, locationId = "" } = {}) {
  await ensureInventorySchema();
  const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test(String(date || "").slice(0, 10))
    ? String(date).slice(0, 10)
    : todayIsoKolkata();
  const cleanLoc = /^\d+$/.test(String(locationId || "").trim())
    ? String(locationId).trim()
    : "";

  const [dietRes, stockOutRes] = await Promise.all([
    q(
      `SELECT f.id,
              f.meal,
              f.location_id,
              LOWER(TRIM(COALESCE(f.recipe_snapshot->>'name', ''))) AS recipe_key,
              COALESCE(f.recipe_snapshot->>'name', '') AS recipe_name
         FROM (SELECT * FROM public.food_chart_entries WHERE COALESCE(is_deleted, FALSE) = FALSE) f
        WHERE f.chart_date::date = $1::date
          AND ($2 = '' OR f.location_id = NULLIF($2, '')::bigint OR f.location_id IS NULL)
          AND NULLIF(TRIM(COALESCE(f.recipe_snapshot->>'name', '')), '') IS NOT NULL
        ORDER BY f.sort_order ASC, f.id ASC`,
      [cleanDate, cleanLoc],
    ),
    q(
      `SELECT DISTINCT
              COALESCE(t.location_id, 0)::text AS loc_key,
              LOWER(TRIM(COALESCE(t.food_timing, ''))) AS timing_key,
              LOWER(TRIM(COALESCE(t.recipe_name, ''))) AS recipe_key
         FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) t
        WHERE t.txn_type = 'stock_out'
          AND t.txn_date::date = $1::date
          AND ($2 = '' OR t.location_id = NULLIF($2, '')::bigint OR t.location_id IS NULL)
          AND COALESCE(t.quantity, 0) > 0
          AND NULLIF(TRIM(COALESCE(t.recipe_name, '')), '') IS NOT NULL`,
      [cleanDate, cleanLoc],
    ),
  ]);

  const exactSet = new Set();
  const anyTimingSet = new Set();
  const anyLocExactSet = new Set();
  const anyLocAnyTimingSet = new Set();
  const selectedScopeExactSet = new Set();
  const selectedScopeAnyTimingSet = new Set();

  for (const row of stockOutRes.rows || []) {
    const lk = String(row.loc_key || "0");
    const tk = String(row.timing_key || "")
      .trim()
      .toLowerCase();
    const rk = String(row.recipe_key || "")
      .trim()
      .toLowerCase();
    if (!rk) continue;
    exactSet.add(`${lk}|${tk}|${rk}`);
    if (!tk) anyTimingSet.add(`${lk}|${rk}`);
    if (lk === "0") {
      anyLocExactSet.add(`${tk}|${rk}`);
      if (!tk) anyLocAnyTimingSet.add(rk);
    }
    selectedScopeExactSet.add(`${tk}|${rk}`);
    if (!tk) selectedScopeAnyTimingSet.add(rk);
  }

  const byTiming = {};
  for (const timing of VALID_DIET_TIMINGS) {
    byTiming[timing] = {
      timing,
      recipeCount: 0,
      stockedOutRecipes: [],
      hasStockOut: false,
      disabled: false,
    };
  }

  for (const entry of dietRes.rows || []) {
    const timing = VALID_DIET_TIMINGS.find(
      (t) => t.toLowerCase() === String(entry.meal || "").trim().toLowerCase(),
    );
    if (!timing) continue;
    const lk = entry.location_id ? String(entry.location_id) : "0";
    const tk = timing.toLowerCase();
    const rk = String(entry.recipe_key || "")
      .trim()
      .toLowerCase();
    const recipeName = String(entry.recipe_name || "").trim();
    if (!rk) continue;

    const bucket = byTiming[timing];
    bucket.recipeCount += 1;

    const matched =
      exactSet.has(`${lk}|${tk}|${rk}`) ||
      anyTimingSet.has(`${lk}|${rk}`) ||
      anyLocExactSet.has(`${tk}|${rk}`) ||
      anyLocAnyTimingSet.has(rk) ||
      (lk === "0" &&
        (selectedScopeExactSet.has(`${tk}|${rk}`) || selectedScopeAnyTimingSet.has(rk)));

    if (matched) {
      bucket.hasStockOut = true;
      bucket.disabled = true;
      if (recipeName && !bucket.stockedOutRecipes.includes(recipeName)) {
        bucket.stockedOutRecipes.push(recipeName);
      }
    }
  }

  const disabledTimings = VALID_DIET_TIMINGS.filter((t) => byTiming[t].disabled);
  const availableTimings = VALID_DIET_TIMINGS.filter((t) => !byTiming[t].disabled);
  const allTimingsDisabled = disabledTimings.length === VALID_DIET_TIMINGS.length;

  return {
    date: cleanDate,
    tomorrowDate: addDaysIso(cleanDate, 1),
    locationId: cleanLoc,
    timings: byTiming,
    disabledTimings,
    availableTimings,
    allTimingsDisabled,
    defaultTiming: availableTimings[0] || null,
  };
}

export async function getTodayDietTimingAvailability(req, res) {
  res.set("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  try {
    const role = getRoleLower(req.user);
    const privileged = isManagerOrAdmin(req.user);
    if (!privileged && role !== "guest") {
      const perms = Array.isArray(req.user?.permissions) ? req.user.permissions : [];
      if (!perms.includes("recipe-request")) {
        return res.status(403).json({ error: "Access denied" });
      }
    }
    const today = todayIsoKolkata();
    const locationId = String(req.query.locationId || "").trim();
    const payload = await computeDietTimingAvailability({ date: today, locationId });
    return res.json(payload);
  } catch (err) {
    return res
      .status(500)
      .json({ error: err?.message || "Failed to check today's diet timing availability." });
  }
}

export async function reconcileAcknowledgedRequestsWithDietChart() {
  // 1. Mark past-due acknowledged requests that have no active matching Diet Chart entry (exact slot or 3-day window) as rejected.
  // 2. Mark acknowledged requests whose matching Diet Chart entry was soft-deleted (and no active entry remains) as rejected.
  try {
    const today = todayIsoKolkata();
    const ackRes = await q(
      `SELECT id,
              request_date::text AS request_date,
              to_char((COALESCE(acknowledged_at, created_at) AT TIME ZONE 'Asia/Kolkata')::date, 'YYYY-MM-DD') AS ack_date,
              diet_timing,
              location_id,
              recipe_id,
              recipe_name,
              source
         FROM public.recipe_requests
        WHERE status = 'acknowledged'`,
    );
    const ackRows = ackRes.rows || [];
    if (!ackRows.length) return;

    let minDate = today;
    let maxDate = today;
    for (const rr of ackRows) {
      const rd = String(rr.request_date || "").slice(0, 10);
      const ad = String(rr.ack_date || "").slice(0, 10);
      for (const candidate of [rd, ad]) {
        if (/^\d{4}-\d{2}-\d{2}$/.test(candidate)) {
          if (candidate < minDate) minDate = candidate;
          const plus2 = addDaysIso(candidate, 2);
          if (plus2 > maxDate) maxDate = plus2;
        }
      }
    }

    const chartRes = await q(
      `SELECT chart_date::text AS chart_date,
              meal,
              location_id,
              COALESCE(is_deleted, FALSE) AS is_deleted,
              COALESCE(recipe_snapshot->>'id', '') AS recipe_id,
              COALESCE(recipe_snapshot->>'name', '') AS recipe_name
         FROM public.food_chart_entries
        WHERE chart_date BETWEEN $1::date AND $2::date`,
      [minDate, maxDate],
    );
    const chartRows = chartRes.rows || [];

    for (const rr of ackRows) {
      const reqDate = String(rr.request_date || "").slice(0, 10);
      const ackDate = String(rr.ack_date || "").slice(0, 10);
      const reqMeal = String(rr.diet_timing || "").trim().toLowerCase();

      const matchesSlotOrWindow = (fce) => {
        if (!doesLocationMatch(rr.location_id, fce.location_id)) return false;
        if (!doesRequestMatchRecipe(rr, fce)) return false;
        const fd = String(fce.chart_date || "").slice(0, 10);
        const fm = String(fce.meal || "").trim().toLowerCase();
        return (
          (fd === reqDate && fm === reqMeal) ||
          isWithinThreeDayRequestWindow(fd, { requestDate: reqDate, ackDate })
        );
      };

      const hasActive = chartRows.some((fce) => !fce.is_deleted && matchesSlotOrWindow(fce));
      if (hasActive) continue;

      const hasDeleted = chartRows.some((fce) => Boolean(fce.is_deleted) && matchesSlotOrWindow(fce));
      if (hasDeleted) {
        await q(
          `UPDATE public.recipe_requests
              SET status = 'rejected',
                  rejection_reason = COALESCE(NULLIF(TRIM(rejection_reason), ''), 'Removed from Diet Chart')
            WHERE id = $1::bigint AND status = 'acknowledged'`,
          [rr.id],
        );
        continue;
      }

      if (reqDate && reqDate < today) {
        await q(
          `UPDATE public.recipe_requests
              SET status = 'rejected',
                  rejection_reason = COALESCE(NULLIF(TRIM(rejection_reason), ''), 'Not added to Diet Chart')
            WHERE id = $1::bigint AND status = 'acknowledged'`,
          [rr.id],
        );
      }
    }
  } catch {
    // Non-fatal
  }
}

