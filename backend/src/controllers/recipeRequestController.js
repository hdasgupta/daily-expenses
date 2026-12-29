/**
 * @file backend/src/controllers/recipeRequestController.js
 * @description Express controller for guest/user recipe requests and immediate admin/manager alert notifications.
 * @exports listRecipeRequests, getPendingRecipeRequestAlerts, createRecipeRequest, acknowledgeRecipeRequest, rejectRecipeRequest, deleteRecipeRequest
 */

import { q } from "../db/index.js";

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


async function reconcileAcknowledgedRequestsWithDietChart() {
  // 1. Mark past-due acknowledged requests that were never added to Diet Chart as rejected.
  // 2. Mark acknowledged requests whose matching Diet Chart entry was soft-deleted (and no active entry remains) as rejected.
  try {
    await q(
      `UPDATE public.recipe_requests rr
          SET status = 'rejected',
              rejection_reason = COALESCE(NULLIF(TRIM(rr.rejection_reason), ''), 'Not added to Diet Chart')
        WHERE rr.status = 'acknowledged'
          AND rr.request_date < (NOW() AT TIME ZONE 'Asia/Kolkata')::date
          AND NOT EXISTS (
            SELECT 1
              FROM public.food_chart_entries fce
             WHERE COALESCE(fce.is_deleted, FALSE) = FALSE
               AND fce.chart_date = rr.request_date
               AND LOWER(TRIM(COALESCE(fce.meal, ''))) = LOWER(TRIM(rr.diet_timing))
               AND (rr.location_id IS NULL OR fce.location_id IS NOT DISTINCT FROM rr.location_id)
               AND (
                 (COALESCE(rr.recipe_id, '') <> '' AND COALESCE(fce.recipe_snapshot->>'id', '') = rr.recipe_id)
                 OR (COALESCE(rr.recipe_name, '') <> '' AND LOWER(TRIM(COALESCE(fce.recipe_snapshot->>'name', ''))) = LOWER(TRIM(rr.recipe_name)))
               )
          )`,
    );
    await q(
      `UPDATE public.recipe_requests rr
          SET status = 'rejected',
              rejection_reason = COALESCE(NULLIF(TRIM(rr.rejection_reason), ''), 'Removed from Diet Chart')
        WHERE rr.status = 'acknowledged'
          AND EXISTS (
            SELECT 1
              FROM public.food_chart_entries del_fce
             WHERE COALESCE(del_fce.is_deleted, FALSE) = TRUE
               AND del_fce.chart_date = rr.request_date
               AND LOWER(TRIM(COALESCE(del_fce.meal, ''))) = LOWER(TRIM(rr.diet_timing))
               AND (rr.location_id IS NULL OR del_fce.location_id IS NOT DISTINCT FROM rr.location_id)
               AND (
                 (COALESCE(rr.recipe_id, '') <> '' AND COALESCE(del_fce.recipe_snapshot->>'id', '') = rr.recipe_id)
                 OR (COALESCE(rr.recipe_name, '') <> '' AND LOWER(TRIM(COALESCE(del_fce.recipe_snapshot->>'name', ''))) = LOWER(TRIM(rr.recipe_name)))
               )
          )
          AND NOT EXISTS (
            SELECT 1
              FROM public.food_chart_entries act_fce
             WHERE COALESCE(act_fce.is_deleted, FALSE) = FALSE
               AND act_fce.chart_date = rr.request_date
               AND LOWER(TRIM(COALESCE(act_fce.meal, ''))) = LOWER(TRIM(rr.diet_timing))
               AND (rr.location_id IS NULL OR act_fce.location_id IS NOT DISTINCT FROM rr.location_id)
               AND (
                 (COALESCE(rr.recipe_id, '') <> '' AND COALESCE(act_fce.recipe_snapshot->>'id', '') = rr.recipe_id)
                 OR (COALESCE(rr.recipe_name, '') <> '' AND LOWER(TRIM(COALESCE(act_fce.recipe_snapshot->>'name', ''))) = LOWER(TRIM(rr.recipe_name)))
               )
          )`,
    );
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
      const [exactRes, upcomingRes, slotRes] = await Promise.all([
        reqDate && reqTiming && (reqRecipeId || reqRecipeName)
          ? q(
              `SELECT fce.id,
                      fce.chart_date::text AS chart_date,
                      fce.meal,
                      COALESCE(ml.name, '') AS location_name
                 FROM public.food_chart_entries fce
                 LEFT JOIN public.marketing_locations ml ON ml.id = fce.location_id
                WHERE COALESCE(fce.is_deleted, FALSE) = FALSE
                  AND fce.chart_date = $1::date
                  AND LOWER(TRIM(COALESCE(fce.meal, ''))) = LOWER(TRIM($2))
                  AND ($3 = '' OR fce.location_id IS NOT DISTINCT FROM NULLIF($3, '')::bigint)
                  AND (
                    ($4 <> '' AND COALESCE(fce.recipe_snapshot->>'id', '') = $4)
                    OR ($5 <> '' AND LOWER(TRIM(COALESCE(fce.recipe_snapshot->>'name', ''))) = LOWER(TRIM($5)))
                  )
                LIMIT 1`,
              [reqDate, reqTiming, reqLocId, reqRecipeId, reqRecipeName],
            )
          : Promise.resolve({ rows: [] }),
        reqRecipeId || reqRecipeName
          ? q(
              `SELECT fce.id,
                      fce.chart_date::text AS chart_date,
                      fce.meal,
                      COALESCE(ml.name, 'All / Unspecified') AS location_name
                 FROM public.food_chart_entries fce
                 LEFT JOIN public.marketing_locations ml ON ml.id = fce.location_id
                WHERE COALESCE(fce.is_deleted, FALSE) = FALSE
                  AND fce.chart_date >= (NOW() AT TIME ZONE 'Asia/Kolkata')::date
                  AND fce.chart_date <= ((NOW() AT TIME ZONE 'Asia/Kolkata')::date + INTERVAL '2 days')::date
                  AND (
                    ($1 <> '' AND COALESCE(fce.recipe_snapshot->>'id', '') = $1)
                    OR ($2 <> '' AND LOWER(TRIM(COALESCE(fce.recipe_snapshot->>'name', ''))) = LOWER(TRIM($2)))
                  )
                ORDER BY fce.chart_date ASC, fce.id ASC`,
              [reqRecipeId, reqRecipeName],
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
                  AND ($3 = '' OR fce.location_id IS NOT DISTINCT FROM NULLIF($3, '')::bigint)
                ORDER BY fce.sort_order ASC, fce.id ASC`,
              [reqDate, reqTiming, reqLocId],
            )
          : Promise.resolve({ rows: [] }),
      ]);
      alreadyAdded = (exactRes.rows || []).length > 0;
      upcomingMatches = (upcomingRes.rows || []).map((r) => ({
        id: Number(r.id),
        date: String(r.chart_date || "").slice(0, 10),
        meal: r.meal || "",
        locationName: r.location_name || "Unspecified",
      }));
      slotRecipes = (slotRes.rows || [])
        .map((r) => ({
          id: Number(r.id),
          recipeId: r.recipe_id || "",
          recipeName: r.recipe_name || "",
          category: r.category || "",
        }))
        .filter((r) => r.recipeName);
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
