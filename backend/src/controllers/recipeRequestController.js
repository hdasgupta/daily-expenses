/**
 * @file backend/src/controllers/recipeRequestController.js
 * @description Express controller for guest/user recipe requests and immediate admin/manager alert notifications.
 * @exports listRecipeRequests, getPendingRecipeRequestAlerts, getTodayDietTimingAvailability, createRecipeRequest, acknowledgeRecipeRequest, rejectRecipeRequest, deleteRecipeRequest
 */

import { q } from "../db/index.js";
import { ensureInventorySchema } from "../services/inventoryService.js";
import {
  doesLocationMatch,
  doesRequestMatchRecipe,
  isWithinThreeDayRequestWindow,
} from "../utils/recipeMatch.js";

const VALID_DIET_TIMINGS = ["Breakfast", "Lunch", "Evening Snacks", "Dinner"];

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

function getRoleLower(user) {
  return String(user?.role || "")
    .trim()
    .toLowerCase();
}

function isManagerOrAdmin(user) {
  const role = getRoleLower(user);
  return role === "admin" || role === "manager";
}

function formatRow(row) {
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



function todayIsoKolkata() {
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

function addDaysIso(isoDate, days) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate || "").trim());
  if (!m) return isoDate;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  dt.setUTCDate(dt.getUTCDate() + Number(days || 0));
  return dt.toISOString().slice(0, 10);
}

async function computeDietTimingAvailability({ date, locationId = "" } = {}) {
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

async function reconcileAcknowledgedRequestsWithDietChart() {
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

export async function listRecipeRequests(req, res) {
  res.set("Cache-Control", "private, no-cache");
  try {
    await ensureRecipeRequestsTable();
    await reconcileAcknowledgedRequestsWithDietChart();
    const role = getRoleLower(req.user);
    const privileged = isManagerOrAdmin(req.user);
    if (!privileged && role !== "guest") {
      const perms = Array.isArray(req.user?.permissions) ? req.user.permissions : [];
      if (!perms.includes("recipe-request")) {
        return res.status(403).json({ error: "Access denied" });
      }
    }

    const statusParam = String(req.query.status || "all")
      .trim()
      .toLowerCase();
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 100));

    const where = [];
    const params = [];

    if (!privileged) {
      params.push(req.user.id);
      where.push(`rr.requested_by_user_id = $${params.length}`);
    }

    if (statusParam === "pending" || statusParam === "acknowledged" || statusParam === "rejected") {
      params.push(statusParam);
      where.push(`rr.status = $${params.length}`);
    }

    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    params.push(limit);

    const rowsRes = await q(
      `SELECT rr.*, ml.name AS live_location_name
         FROM public.recipe_requests rr
         LEFT JOIN public.marketing_locations ml ON ml.id = rr.location_id
         ${whereSql}
         ORDER BY CASE WHEN rr.status = 'pending' THEN 0 ELSE 1 END, rr.created_at DESC
         LIMIT $${params.length}`,
      params,
    );

    const pendingCountRes = privileged
      ? await q(`SELECT COUNT(*)::int AS cnt FROM public.recipe_requests WHERE status = 'pending'`)
      : await q(
          `SELECT COUNT(*)::int AS cnt FROM public.recipe_requests WHERE status = 'pending' AND requested_by_user_id = $1`,
          [req.user.id],
        );

    return res.json({
      requests: rowsRes.rows.map(formatRow),
      pendingCount: pendingCountRes.rows[0]?.cnt || 0,
    });
  } catch (err) {
    return res.status(500).json({ error: err?.message || "Failed to load recipe requests." });
  }
}

export async function getPendingRecipeRequestAlerts(req, res) {
  res.set("Cache-Control", "private, no-cache");
  try {
    await ensureRecipeRequestsTable();
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
    const rowsRes = await q(
      `SELECT rr.*, ml.name AS live_location_name
         FROM public.recipe_requests rr
         LEFT JOIN public.marketing_locations ml ON ml.id = rr.location_id
         WHERE rr.status = 'pending'
         ORDER BY rr.created_at DESC
         LIMIT $1`,
      [limit],
    );
    const countRes = await q(
      `SELECT COUNT(*)::int AS cnt FROM public.recipe_requests WHERE status = 'pending'`,
    );
    return res.json({
      pendingCount: countRes.rows[0]?.cnt || 0,
      requests: rowsRes.rows.map(formatRow),
    });
  } catch (err) {
    return res
      .status(500)
      .json({ error: err?.message || "Failed to load pending recipe request alerts." });
  }
}

export async function createRecipeRequest(req, res) {
  try {
    await ensureRecipeRequestsTable();
    const role = getRoleLower(req.user);
    const privileged = isManagerOrAdmin(req.user);
    if (!privileged && role !== "guest") {
      const perms = Array.isArray(req.user?.permissions) ? req.user.permissions : [];
      if (!perms.includes("recipe-request")) {
        return res.status(403).json({ error: "Access denied" });
      }
    }

    const body = req.body || {};
    const requestDate = String(body.requestDate || "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(requestDate)) {
      return res.status(400).json({ error: "Please select a valid request date (YYYY-MM-DD)." });
    }

    const dietTiming = String(body.dietTiming || "").trim();
    if (!VALID_DIET_TIMINGS.includes(dietTiming)) {
      return res.status(400).json({
        error: `Please select a valid diet timing (${VALID_DIET_TIMINGS.join(", ")}).`,
      });
    }

    const recipeName = String(body.recipeName || "").trim();
    if (!recipeName) {
      return res.status(400).json({ error: "Please enter or select a recipe name." });
    }

    const recipeId = body.recipeId ? String(body.recipeId).trim() : null;
    const source = recipeId ? "recipe_master" : "free_text";
    const notes = String(body.notes || "").trim() || null;

    let locationId = null;
    let locationName = String(body.locationName || "").trim() || null;
    if (body.locationId && /^\d+$/.test(String(body.locationId).trim())) {
      locationId = String(body.locationId).trim();
      const locRes = await q(
        `SELECT name FROM public.marketing_locations WHERE id = $1::bigint LIMIT 1`,
        [locationId],
      );
      if (locRes.rows[0]?.name) {
        locationName = locRes.rows[0].name;
      }
    } else {
      return res.status(400).json({ error: "Please select a location." });
    }

    const todayIso = todayIsoKolkata();
    if (requestDate === todayIso) {
      const availability = await computeDietTimingAvailability({ date: todayIso, locationId });
      if (availability.allTimingsDisabled) {
        return res.status(409).json({
          error:
            "All diet timings for today already have actual stock-out data at this location. Please select tomorrow or a later date.",
        });
      }
      if (availability.timings[dietTiming]?.disabled) {
        return res.status(409).json({
          error: `${dietTiming} for today already has actual stock-out data at this location. Please choose another diet timing.`,
        });
      }
    }

    const requesterName =
      String(req.user?.full_name || req.user?.fullName || req.user?.name || "").trim() ||
      String(req.user?.email || "Guest").trim();
    const requesterEmail = String(req.user?.email || "").trim() || null;

    const inserted = await q(
      `INSERT INTO public.recipe_requests (
         request_date,
         location_id,
         location_name,
         diet_timing,
         recipe_id,
         recipe_name,
         source,
         notes,
         requested_by_user_id,
         requested_by_name,
         requested_by_email,
         status
       ) VALUES ($1::date, $2::bigint, $3, $4, $5, $6, $7, $8, $9::bigint, $10, $11, 'pending')
       RETURNING *`,
      [
        requestDate,
        locationId,
        locationName,
        dietTiming,
        recipeId,
        recipeName,
        source,
        notes,
        req.user?.id || null,
        requesterName,
        requesterEmail,
      ],
    );

    return res.status(201).json({ request: formatRow(inserted.rows[0]) });
  } catch (err) {
    return res.status(500).json({ error: err?.message || "Failed to submit recipe request." });
  }
}

export async function acknowledgeRecipeRequest(req, res) {
  try {
    await ensureRecipeRequestsTable();
    const id = String(req.params.id || "").trim();
    if (!/^\d+$/.test(id)) {
      return res.status(400).json({ error: "Invalid request ID." });
    }
    const updated = await q(
      `UPDATE public.recipe_requests
          SET status = 'acknowledged',
              acknowledged_at = NOW(),
              acknowledged_by_user_id = $2::bigint
        WHERE id = $1::bigint
        RETURNING *`,
      [id, req.user?.id || null],
    );
    if (!updated.rows[0]) {
      return res.status(404).json({ error: "Recipe request not found." });
    }
    const formatted = formatRow(updated.rows[0]);

    // Check Diet Chart: (1) already added for requested slot, (2) scheduled within next 3 days (including today)
    const reqDate = String(formatted.requestDate || formatted.requestedDate || "").slice(0, 10);
    const reqTiming = String(formatted.dietTiming || "").trim();
    const reqLocId =
      formatted.locationId && /^\d+$/.test(String(formatted.locationId))
        ? String(formatted.locationId)
        : "";
    const reqRecipeId = String(formatted.recipeId || "").trim();
    const reqRecipeName = String(formatted.recipeName || "").trim();

    let alreadyAdded = false;
    let upcomingMatches = [];
    let slotRecipes = [];
    try {
      const reqMatchTarget = {
        recipeId: reqRecipeId,
        recipeName: reqRecipeName,
        source: formatted.source,
      };
      const [upcomingRes, slotRes] = await Promise.all([
        reqRecipeId || reqRecipeName
          ? q(
              `SELECT fce.id,
                      fce.chart_date::text AS chart_date,
                      fce.meal,
                      fce.location_id,
                      COALESCE(ml.name, 'All / Unspecified') AS location_name,
                      COALESCE(fce.recipe_snapshot->>'id', '') AS recipe_id,
                      COALESCE(fce.recipe_snapshot->>'name', '') AS recipe_name
                 FROM public.food_chart_entries fce
                 LEFT JOIN public.marketing_locations ml ON ml.id = fce.location_id
                WHERE COALESCE(fce.is_deleted, FALSE) = FALSE
                  AND fce.chart_date >= (NOW() AT TIME ZONE 'Asia/Kolkata')::date
                  AND fce.chart_date <= ((NOW() AT TIME ZONE 'Asia/Kolkata')::date + INTERVAL '2 days')::date
                ORDER BY fce.chart_date ASC, fce.id ASC`,
            )
          : Promise.resolve({ rows: [] }),
        reqDate && reqTiming
          ? q(
              `SELECT fce.id,
                      COALESCE(fce.recipe_snapshot->>'id', '') AS recipe_id,
                      COALESCE(fce.recipe_snapshot->>'name', '') AS recipe_name,
                      COALESCE(fce.recipe_snapshot->>'category', '') AS category
                 FROM public.food_chart_entries fce
                WHERE COALESCE(fce.is_deleted, FALSE) = FALSE
                  AND fce.chart_date = $1::date
                  AND LOWER(TRIM(COALESCE(fce.meal, ''))) = LOWER(TRIM($2))
                  AND ($3 = '' OR fce.location_id IS NULL OR fce.location_id IS NOT DISTINCT FROM NULLIF($3, '')::bigint)
                ORDER BY fce.sort_order ASC, fce.id ASC`,
              [reqDate, reqTiming, reqLocId],
            )
          : Promise.resolve({ rows: [] }),
      ]);

      slotRecipes = (slotRes.rows || [])
        .map((r) => {
          const item = {
            id: Number(r.id),
            recipeId: r.recipe_id || "",
            recipeName: r.recipe_name || "",
            category: r.category || "",
          };
          return {
            ...item,
            isMatch: doesRequestMatchRecipe(reqMatchTarget, item),
          };
        })
        .filter((r) => r.recipeName);

      alreadyAdded = slotRecipes.some((r) => r.isMatch);

      upcomingMatches = (upcomingRes.rows || [])
        .filter(
          (r) =>
            doesLocationMatch(reqLocId, r.location_id) &&
            doesRequestMatchRecipe(reqMatchTarget, {
              recipeId: r.recipe_id || "",
              recipeName: r.recipe_name || "",
            }),
        )
        .map((r) => ({
          id: Number(r.id),
          date: String(r.chart_date || "").slice(0, 10),
          meal: r.meal || "",
          locationName: r.location_name || "Unspecified",
          recipeName: r.recipe_name || "",
        }));
    } catch {
      // Non-fatal: still return acknowledged request
    }

    return res.json({
      request: formatted,
      dietChartCheck: {
        alreadyAdded,
        upcomingMatches,
        slotRecipes,
      },
    });
  } catch (err) {
    return res.status(500).json({ error: err?.message || "Failed to acknowledge recipe request." });
  }
}

export async function rejectRecipeRequest(req, res) {
  try {
    await ensureRecipeRequestsTable();
    const id = String(req.params.id || "").trim();
    if (!/^\d+$/.test(id)) {
      return res.status(400).json({ error: "Invalid request ID." });
    }
    const reason = String(req.body?.reason || req.body?.rejectionReason || "").trim() || null;
    const updated = await q(
      `UPDATE public.recipe_requests
          SET status = 'rejected',
              rejection_reason = $3,
              acknowledged_at = NOW(),
              acknowledged_by_user_id = $2::bigint
        WHERE id = $1::bigint
        RETURNING *`,
      [id, req.user?.id || null, reason],
    );
    if (!updated.rows[0]) {
      return res.status(404).json({ error: "Recipe request not found." });
    }
    return res.json({ request: formatRow(updated.rows[0]) });
  } catch (err) {
    return res.status(500).json({ error: err?.message || "Failed to reject recipe request." });
  }
}

export async function deleteRecipeRequest(req, res) {
  try {
    await ensureRecipeRequestsTable();
    const id = String(req.params.id || "").trim();
    if (!/^\d+$/.test(id)) {
      return res.status(400).json({ error: "Invalid request ID." });
    }
    const existing = await q(
      `SELECT id, requested_by_user_id, status FROM public.recipe_requests WHERE id = $1::bigint`,
      [id],
    );
    const row = existing.rows[0];
    if (!row) {
      return res.status(404).json({ error: "Recipe request not found." });
    }

    const privileged = isManagerOrAdmin(req.user);
    if (!privileged) {
      if (String(row.requested_by_user_id) !== String(req.user?.id)) {
        return res.status(403).json({ error: "You can only delete your own recipe requests." });
      }
      if (row.status !== "pending" && row.status !== "rejected") {
        return res.status(400).json({ error: "Acknowledged requests cannot be deleted." });
      }
    }

    await q(`DELETE FROM public.recipe_requests WHERE id = $1::bigint`, [id]);
    return res.json({ deleted: true, id });
  } catch (err) {
    return res.status(500).json({ error: err?.message || "Failed to delete recipe request." });
  }
}
