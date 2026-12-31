/**
 * @file backend/src/controllers/recipeRequestController.js
 * @description Express controller for guest/user recipe requests and admin/manager alert handling.
 */

import { q } from "../db/index.js";
import { doesLocationMatch, doesRequestMatchRecipe } from "../utils/recipeMatch.js";
import { appendApprovalAuditLog } from "../services/approvalQueueService.js";
import {
  VALID_DIET_TIMINGS,
  addDaysIso,
  computeDietTimingAvailability,
  ensureRecipeRequestsTable,
  formatRow,
  getRoleLower,
  getTodayDietTimingAvailability,
  isManagerOrAdmin,
  reconcileAcknowledgedRequestsWithDietChart,
  todayIsoKolkata,
} from "./recipeRequest/recipeRequestHelpers.js";

export { ensureRecipeRequestsTable, getTodayDietTimingAvailability };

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
    void appendApprovalAuditLog({
      requestType: "recipe_request",
      action: "recipe_acknowledged",
      user: req.user,
      biometricVerified: Boolean(req.body?.biometricVerified),
      biometricMethod: String(req.body?.biometricMethod || ""),
      entityId: String(id),
      details: {
        recipeName: formatted.recipeName,
        requestDate: formatted.requestDate,
        dietTiming: formatted.dietTiming,
      },
    }).catch(() => {});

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
    const formattedRejected = formatRow(updated.rows[0]);
    void appendApprovalAuditLog({
      requestType: "recipe_request",
      action: "recipe_rejected",
      user: req.user,
      biometricVerified: Boolean(req.body?.biometricVerified),
      biometricMethod: String(req.body?.biometricMethod || ""),
      entityId: String(id),
      details: {
        recipeName: formattedRejected.recipeName,
        reason,
      },
    }).catch(() => {});
    return res.json({ request: formattedRejected });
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
