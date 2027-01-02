/**
 * @file backend/src/controllers/dietChart/dietChartCrud.js
 * @description Diet chart list, add, update, remove, and reset handlers.
 */

import { assertEditorCanModifyRecord, assertEditorCanModifyRecords } from "../../middleware/auth.js";
import { isOneWeekOldOrOlder } from "../../utils/dates.js";
import { q } from "../../db/index.js";
import {
  doesLocationMatch,
  doesRequestMatchRecipe,
  isWithinThreeDayRequestWindow,
} from "../../utils/recipeMatch.js";
import { recordLocationGpsSelection } from "../marketingController.js";
import { getSpecialMealMapping } from "../../services/weeklyRecipeCost/recipeCostHelpers.js";
import {
  normalizeRecipeSnapshot,
  staticRecipes,
  staticRecipesById,
  staticRecipesByName,
} from "./recipeCatalog.js";

export async function listDietChart(req, res) {
  res.set("Cache-Control", "private, no-cache");
  const date = String(req.query.date || "").slice(0, 10);
  const startDate = String(req.query.startDate || "").slice(0, 10);
  const endDate = String(req.query.endDate || "").slice(0, 10);
  const hasRange = /^\d{4}-\d{2}-\d{2}$/.test(startDate) && /^\d{4}-\d{2}-\d{2}$/.test(endDate);
  const locationId = String(req.query.locationId || "").trim();
  const strictLocation = String(req.query.strictLocation || "") === "true";

  if (!hasRange && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return res.status(400).json({ error: "A valid chart date or date range is required" });
  }

  const orderClause = `ORDER BY chart_date ASC,
               CASE meal
                 WHEN 'Breakfast' THEN 1
                 WHEN 'Lunch' THEN 2
                 WHEN 'Evening Snacks' THEN 3
                 ELSE 4
               END,
               sort_order,
               id`;

  const dateWhere = hasRange ? "chart_date BETWEEN $1::date AND $2::date" : "chart_date = $1::date";
  const locationParamIdx = hasRange ? "$3" : "$2";
  const baseParams = hasRange ? [startDate, endDate, locationId] : [date, locationId];

  const fceDateWhere = hasRange
    ? "fce.chart_date BETWEEN $1::date AND $2::date"
    : "fce.chart_date = $1::date";
  const fceOrderClause = orderClause.replace(/\b(chart_date|meal|sort_order|id)\b/g, "fce.$1");

  let result = await q(
    `SELECT fce.id,
            fce.chart_date::text AS date,
            fce.meal,
            fce.location_id AS "locationId",
            fce.recipe_id AS "recipeId",
            fce.recipe_snapshot AS recipe,
            fce.servings,
            fce.sort_order AS "sortOrder",
            cr.name AS "createdByRole"
       FROM (SELECT * FROM public.food_chart_entries WHERE COALESCE(is_deleted, FALSE) = FALSE) fce
       LEFT JOIN public.users cu ON cu.id = fce.user_id
       LEFT JOIN public.roles cr ON cr.id = cu.role_id
      WHERE ${fceDateWhere}
        AND (${locationParamIdx} = '' OR fce.location_id = NULLIF(${locationParamIdx}, '')::bigint OR fce.location_id IS NULL)
      ${fceOrderClause}`,
    baseParams,
  );

  // If the client auto-selected a different default location on Android vs Web
  // and that location has no entries for this date, fall back to showing all
  // planned entries for the date unless strictLocation=true was explicitly passed.
  if (!result.rows.length && locationId && !strictLocation) {
    result = await q(
      `SELECT fce.id,
              fce.chart_date::text AS date,
              fce.meal,
              fce.location_id AS "locationId",
              fce.recipe_id AS "recipeId",
              fce.recipe_snapshot AS recipe,
              fce.servings,
              fce.sort_order AS "sortOrder",
              cr.name AS "createdByRole"
         FROM (SELECT * FROM public.food_chart_entries WHERE COALESCE(is_deleted, FALSE) = FALSE) fce
         LEFT JOIN public.users cu ON cu.id = fce.user_id
         LEFT JOIN public.roles cr ON cr.id = cu.role_id
        WHERE ${fceDateWhere}
        ${fceOrderClause}`,
      hasRange ? [startDate, endDate] : [date],
    );
  }

  let acknowledgedRequests = [];
  let actualStockOutRows = [];
  if (result.rows.length > 0) {
    const rangeStart = hasRange ? startDate : date;
    const rangeEnd = hasRange ? endDate : date;
    try {
      const rrRes = await q(
        `SELECT rr.id,
                rr.request_date::text AS request_date,
                to_char((COALESCE(rr.acknowledged_at, rr.created_at) AT TIME ZONE 'Asia/Kolkata')::date, 'YYYY-MM-DD') AS ack_date,
                rr.diet_timing,
                rr.location_id,
                rr.recipe_id,
                rr.recipe_name,
                rr.source,
                rr.requested_by_name
           FROM public.recipe_requests rr
          WHERE rr.status = 'acknowledged'
            AND (
              rr.request_date BETWEEN ($1::date - INTERVAL '2 days')::date AND $2::date
              OR (COALESCE(rr.acknowledged_at, rr.created_at) AT TIME ZONE 'Asia/Kolkata')::date
                 BETWEEN ($1::date - INTERVAL '2 days')::date AND $2::date
            )
          ORDER BY rr.acknowledged_at DESC NULLS LAST, rr.id DESC`,
        [rangeStart, rangeEnd],
      );
      acknowledgedRequests = rrRes.rows || [];
    } catch {
      // Non-fatal if recipe_requests table does not exist yet
    }
    try {
      const soRes = await q(
        `SELECT t.txn_date::text AS txn_date,
                LOWER(TRIM(t.recipe_name)) AS recipe_name_lower,
                LOWER(TRIM(COALESCE(t.food_timing, ''))) AS food_timing_lower,
                t.location_id
           FROM public.inventory_transactions t
          WHERE COALESCE(t.is_deleted, FALSE) = FALSE
            AND t.txn_type = 'stock_out'
            AND t.txn_date BETWEEN $1::date AND $2::date
            AND NULLIF(TRIM(COALESCE(t.recipe_name, '')), '') IS NOT NULL`,
        [rangeStart, rangeEnd],
      );
      actualStockOutRows = soRes.rows || [];
    } catch {
      // Non-fatal if inventory_transactions table is unavailable
    }
  }

  const rows = result.rows.map((row) => {
    const normalizedRecipe = normalizeRecipeSnapshot(row.recipe, row.recipeId);
    const rowDate = String(row.date || "").slice(0, 10);
    const rowMeal = String(row.meal || "").trim().toLowerCase();
    const rowLoc = row.locationId != null ? String(row.locationId) : "";
    const entryRec = {
      recipeId: String(normalizedRecipe?.id || row.recipeId || "").trim(),
      recipeName: String(normalizedRecipe?.name || "").trim(),
    };

    const matchedReq = acknowledgedRequests.find((gr) => {
      if (!doesLocationMatch(gr.location_id, rowLoc)) return false;
      if (!doesRequestMatchRecipe(gr, entryRec)) return false;

      const reqDate = String(gr.request_date || "").slice(0, 10);
      const ackDate = String(gr.ack_date || "").slice(0, 10);
      const reqMeal = String(gr.diet_timing || "").trim().toLowerCase();

      // Match either exact requested (date, meal) OR any existing Diet Chart recipe within 3 days including today
      if (reqDate === rowDate && reqMeal === rowMeal) return true;
      return isWithinThreeDayRequestWindow(rowDate, { requestDate: reqDate, ackDate });
    });

    const entryNameLower = entryRec.recipeName.toLowerCase();
    const hasActualStockOut = Boolean(
      entryNameLower &&
        actualStockOutRows.some((so) => {
          if (String(so.txn_date || "").slice(0, 10) !== rowDate) return false;
          if (so.recipe_name_lower !== entryNameLower) return false;
          if (!doesLocationMatch(so.location_id, rowLoc)) return false;
          if (so.food_timing_lower && so.food_timing_lower !== rowMeal) return false;
          return true;
        }),
    );

    return {
      ...row,
      recipe: normalizedRecipe,
      hasActualStockOut,
      requestedByGuest: Boolean(matchedReq),
      requestedByName: matchedReq?.requested_by_name || "",
      requestedRecipeName: matchedReq?.recipe_name || "",
    };
  });

  // Append purchased Marketing List items mapped in Diet Cost Special Meal Mapping as "(Outside Food)"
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
    if (mappedItemIds.length > 0) {
      const mliDateWhere = hasRange
        ? "m.purchase_date BETWEEN $1::date AND $2::date"
        : "m.purchase_date = $1::date";
      const mliLocIdx = hasRange ? "$3" : "$2";
      const mliIdsIdx = hasRange ? "$4" : "$3";
      const mliParams = hasRange
        ? [startDate, endDate, locationId, mappedItemIds]
        : [date, locationId, mappedItemIds];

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
            AND ${mliDateWhere}
            AND (${mliLocIdx} = '' OR m.location_id = NULLIF(${mliLocIdx}, '')::bigint OR m.location_id IS NULL)
            AND m.item_id = ANY(${mliIdsIdx}::bigint[])
          ORDER BY m.purchase_date ASC, m.id ASC`,
        mliParams,
      );

      for (const m of mliRes.rows || []) {
        const mealsForItem = mealByItemId.get(String(m.itemId || "")) || [];
        const label = String(m.itemName || "Outside Food").trim();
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

      const mealRank = (m) =>
        m === "Breakfast" ? 1 : m === "Lunch" ? 2 : m === "Evening Snacks" ? 3 : 4;
      rows.sort((a, b) => {
        const d = String(a.date || "").localeCompare(String(b.date || ""));
        if (d !== 0) return d;
        const mr = mealRank(a.meal) - mealRank(b.meal);
        if (mr !== 0) return mr;
        return Number(a.sortOrder || 0) - Number(b.sortOrder || 0);
      });
    }
  } catch {
    // Non-fatal if special meal mapping table or marketing_list_items is unavailable
  }

  res.json(rows);
}

export const ONE_WEEK_DIET_CHART_LOCK_ERROR =
  "Food chart entries that are 1 week old or older cannot be edited.";

export async function addDietChartEntry(req, res) {
  const b = req.body || {};
  const date = String(b.date || "").slice(0, 10);
  const meal = String(b.meal || "");
  const locationId = /^\d+$/.test(String(b.locationId || "").trim())
    ? String(b.locationId).trim()
    : "";
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !["Breakfast", "Lunch", "Evening Snacks", "Dinner"].includes(meal) ||
    !b.recipeId
  ) {
    return res.status(400).json({ error: "Date, meal and recipe are required" });
  }
  if (isOneWeekOldOrOlder(date)) {
    return res.status(403).json({ error: ONE_WEEK_DIET_CHART_LOCK_ERROR });
  }
  const snapshot = staticRecipes.find((recipe) => String(recipe.id) === String(b.recipeId));
  if (!snapshot) {
    return res.status(404).json({ error: "Recipe not found in the static catalogue" });
  }

  // Validate that no duplicate recipe is entered for the same date, meal timing, and location
  const numericRecipeId = /^\d+$/.test(String(b.recipeId || "").trim())
    ? String(b.recipeId).trim()
    : null;
  const duplicateCheck = await q(
    `SELECT id, recipe_snapshot->>'name' AS name
       FROM (SELECT * FROM public.food_chart_entries WHERE COALESCE(is_deleted, FALSE) = FALSE) food_chart_entries
      WHERE chart_date = $1::date
        AND meal = $2
        AND location_id IS NOT DISTINCT FROM NULLIF($3, '')::bigint
        AND (
          recipe_snapshot->>'id' = $4
          OR LOWER(TRIM(recipe_snapshot->>'name')) = LOWER(TRIM($5))
          OR ($6::bigint IS NOT NULL AND recipe_id = $6::bigint)
        )
      LIMIT 1`,
    [date, meal, locationId, String(snapshot.id), String(snapshot.name), numericRecipeId],
  );

  if (duplicateCheck.rowCount > 0) {
    return res.status(409).json({
      error: `"${snapshot.name}" is already scheduled for ${meal} on this date and location. Duplicate recipes are not allowed for the same timing.`,
    });
  }

  const servings = Math.max(0.25, Number(b.servings) || Number(snapshot.servings) || 2);
  const order = await q(
    "SELECT COALESCE(MAX(sort_order),-1)+1 AS n FROM (SELECT * FROM public.food_chart_entries WHERE COALESCE(is_deleted, FALSE) = FALSE) food_chart_entries WHERE chart_date=$1::date AND meal=$2",
    [date, meal],
  );
  const result = await q(
    `INSERT INTO public.food_chart_entries(user_id,chart_date,meal,location_id,recipe_id,recipe_snapshot,servings,sort_order)
     VALUES($1,$2::date,$3,NULLIF($4,'')::bigint,NULL,$5::jsonb,$6,$7)
     RETURNING id,chart_date::text AS date,meal,location_id AS "locationId",recipe_id AS "recipeId",recipe_snapshot AS recipe,servings,sort_order AS "sortOrder"`,
    [req.user.id, date, meal, locationId, JSON.stringify(snapshot), servings, order.rows[0].n],
  );

  if (locationId) {
    void recordLocationGpsSelection({
      locationId,
      userId: req.user?.id,
      latitude: b.latitude ?? b.lat,
      longitude: b.longitude ?? b.lng,
      source: "diet-chart-add",
    }).catch(() => {});
  }

  const row = result.rows[0];
  res.status(201).json({
    ...row,
    recipe: normalizeRecipeSnapshot(row.recipe, row.recipeId),
  });
}

export async function updateDietChartEntry(req, res) {
  const swapRecipeId = String(req.body?.recipeId || "").trim();
  if (!swapRecipeId) {
    try {
      await assertEditorCanModifyRecord(q, {
        table: "public.food_chart_entries",
        id: req.params.id,
        user: req.user,
        ownerColumn: "user_id",
      });
    } catch (err) {
      return res.status(err.status || 403).json({ error: err.message });
    }
  }
  const existing = await q(
    "SELECT chart_date, meal, location_id, recipe_id, recipe_snapshot, servings FROM (SELECT * FROM public.food_chart_entries WHERE COALESCE(is_deleted, FALSE) = FALSE) food_chart_entries WHERE id = $1",
    [req.params.id],
  );
  if (!existing.rowCount) return res.status(404).json({ error: "Food chart entry not found" });
  const prevRow = existing.rows[0];
  if (isOneWeekOldOrOlder(prevRow.chart_date)) {
    return res.status(403).json({ error: ONE_WEEK_DIET_CHART_LOCK_ERROR });
  }
  if (swapRecipeId) {
    const snapshot = staticRecipes.find((recipe) => String(recipe.id) === swapRecipeId);
    if (!snapshot) {
      return res.status(404).json({ error: "Recipe not found in the static catalogue" });
    }
    const numericRecipeId = /^\d+$/.test(swapRecipeId) ? swapRecipeId : null;
    const duplicateCheck = await q(
      `SELECT id
         FROM (SELECT * FROM public.food_chart_entries WHERE COALESCE(is_deleted, FALSE) = FALSE) food_chart_entries
        WHERE id <> $1::bigint
          AND chart_date = $2::date
          AND meal = $3
          AND location_id IS NOT DISTINCT FROM $4::bigint
          AND (
            recipe_snapshot->>'id' = $5
            OR LOWER(TRIM(recipe_snapshot->>'name')) = LOWER(TRIM($6))
            OR ($7::bigint IS NOT NULL AND recipe_id = $7::bigint)
          )
        LIMIT 1`,
      [
        req.params.id,
        prevRow.chart_date,
        prevRow.meal,
        prevRow.location_id ?? null,
        String(snapshot.id),
        String(snapshot.name),
        numericRecipeId,
      ],
    );
    if (duplicateCheck.rowCount > 0) {
      return res.status(409).json({
        error: `"${snapshot.name}" is already scheduled for ${prevRow.meal} on this date and location.`,
      });
    }
    const nextServings = Math.max(
      0.25,
      Number(req.body?.servings) || Number(prevRow.servings) || Number(snapshot.servings) || 2,
    );
    const swapRes = await q(
      `UPDATE public.food_chart_entries
          SET recipe_id = NULL,
              recipe_snapshot = $2::jsonb,
              servings = $3,
              updated_by = $4,
              updated_at = now()
        WHERE id = $1
          AND COALESCE(is_deleted, FALSE) = FALSE
        RETURNING id,chart_date::text AS date,meal,location_id AS "locationId",recipe_id AS "recipeId",recipe_snapshot AS recipe,servings,sort_order AS "sortOrder"`,
      [req.params.id, JSON.stringify(snapshot), nextServings, req.user?.id ?? null],
    );
    if (!swapRes.rowCount) return res.status(404).json({ error: "Food chart entry not found" });
    const swapped = swapRes.rows[0];
    return res.json({
      ...swapped,
      recipe: normalizeRecipeSnapshot(swapped.recipe, swapped.recipeId),
    });
  }

  const servings = Math.max(0.25, Number(req.body?.servings) || 0);
  if (!servings) return res.status(400).json({ error: "A valid serving quantity is required" });
  const result = await q(
    `UPDATE public.food_chart_entries
        SET servings = $2,
            updated_by = $3,
            updated_at = now()
      WHERE id = $1
        AND COALESCE(is_deleted, FALSE) = FALSE
      RETURNING id,chart_date::text AS date,meal,location_id AS "locationId",recipe_id AS "recipeId",recipe_snapshot AS recipe,servings,sort_order AS "sortOrder"`,
    [req.params.id, servings, req.user?.id ?? null],
  );
  if (!result.rowCount) return res.status(404).json({ error: "Food chart entry not found" });
  const row = result.rows[0];
  res.json({
    ...row,
    recipe: normalizeRecipeSnapshot(row.recipe, row.recipeId),
  });
}

export async function removeDietChartEntry(req, res) {
  try {
    await assertEditorCanModifyRecord(q, {
      table: "public.food_chart_entries",
      id: req.params.id,
      user: req.user,
      ownerColumn: "user_id",
    });
  } catch (err) {
    return res.status(err.status || 403).json({ error: err.message });
  }
  const existing = await q(
    `SELECT chart_date::text AS chart_date, meal, location_id, recipe_id, recipe_snapshot
       FROM (SELECT * FROM public.food_chart_entries WHERE COALESCE(is_deleted, FALSE) = FALSE) food_chart_entries
      WHERE id = $1`,
    [req.params.id],
  );
  if (!existing.rowCount) return res.status(404).json({ error: "Food chart entry not found" });
  if (isOneWeekOldOrOlder(existing.rows[0].chart_date)) {
    return res.status(403).json({ error: ONE_WEEK_DIET_CHART_LOCK_ERROR });
  }
  const result = await q(
    `UPDATE public.food_chart_entries
        SET is_deleted = TRUE,
            deleted_by = $2,
            deleted_at = now(),
            updated_by = $2,
            updated_at = now()
      WHERE id = $1
        AND COALESCE(is_deleted, FALSE) = FALSE
      RETURNING id`,
    [req.params.id, req.user?.id ?? null],
  );
  if (!result.rowCount) return res.status(404).json({ error: "Food chart entry not found" });
  try {
    const info = existing.rows[0];
    const deletedEntry = {
      recipeId: String(info.recipe_snapshot?.id || info.recipe_id || "").trim(),
      recipeName: String(info.recipe_snapshot?.name || "").trim(),
    };
    const chartDate = String(info.chart_date || "").slice(0, 10);
    const meal = String(info.meal || "").trim().toLowerCase();
    const locId = info.location_id != null ? String(info.location_id) : "";

    if (chartDate && (deletedEntry.recipeId || deletedEntry.recipeName)) {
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
          WHERE status = 'acknowledged'
            AND (
              request_date BETWEEN ($1::date - INTERVAL '2 days')::date AND $1::date
              OR (COALESCE(acknowledged_at, created_at) AT TIME ZONE 'Asia/Kolkata')::date
                 BETWEEN ($1::date - INTERVAL '2 days')::date AND $1::date
            )`,
        [chartDate],
      );

      const candidates = (ackRes.rows || []).filter((rr) => {
        if (!doesLocationMatch(rr.location_id, locId)) return false;
        if (!doesRequestMatchRecipe(rr, deletedEntry)) return false;
        const reqDate = String(rr.request_date || "").slice(0, 10);
        const ackDate = String(rr.ack_date || "").slice(0, 10);
        const reqMeal = String(rr.diet_timing || "").trim().toLowerCase();
        return (
          (reqDate === chartDate && reqMeal === meal) ||
          isWithinThreeDayRequestWindow(chartDate, { requestDate: reqDate, ackDate })
        );
      });

      if (candidates.length > 0) {
        const activeRes = await q(
          `SELECT chart_date::text AS chart_date,
                  meal,
                  location_id,
                  COALESCE(recipe_snapshot->>'id', '') AS recipe_id,
                  COALESCE(recipe_snapshot->>'name', '') AS recipe_name
             FROM public.food_chart_entries
            WHERE COALESCE(is_deleted, FALSE) = FALSE
              AND chart_date BETWEEN ($1::date - INTERVAL '2 days')::date AND ($1::date + INTERVAL '2 days')::date`,
          [chartDate],
        );
        const activeEntries = activeRes.rows || [];

        for (const rr of candidates) {
          const reqDate = String(rr.request_date || "").slice(0, 10);
          const ackDate = String(rr.ack_date || "").slice(0, 10);
          const reqMeal = String(rr.diet_timing || "").trim().toLowerCase();

          const stillHasActive = activeEntries.some((ae) => {
            if (!doesLocationMatch(rr.location_id, ae.location_id)) return false;
            if (!doesRequestMatchRecipe(rr, ae)) return false;
            const aeDate = String(ae.chart_date || "").slice(0, 10);
            const aeMeal = String(ae.meal || "").trim().toLowerCase();
            return (
              (aeDate === reqDate && aeMeal === reqMeal) ||
              isWithinThreeDayRequestWindow(aeDate, { requestDate: reqDate, ackDate })
            );
          });

          if (!stillHasActive) {
            await q(
              `UPDATE public.recipe_requests
                  SET status = 'rejected',
                      rejection_reason = COALESCE(NULLIF(TRIM(rejection_reason), ''), 'Removed from Diet Chart')
                WHERE id = $1::bigint
                  AND status = 'acknowledged'`,
              [rr.id],
            );
          }
        }
      }
    }
  } catch {
    // Non-fatal
  }
  res.json({ ok: true, id: result.rows[0].id });
}

export async function resetDietChartEntries(req, res) {
  const date = String(req.query?.date ?? req.body?.date ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return res.status(400).json({ error: "A valid date (YYYY-MM-DD) is required" });
  }
  if (isOneWeekOldOrOlder(date)) {
    return res.status(403).json({ error: ONE_WEEK_DIET_CHART_LOCK_ERROR });
  }
  const rawLocationId = String(req.query?.locationId ?? req.body?.locationId ?? "").trim();
  const locationId = /^\d+$/.test(rawLocationId) ? rawLocationId : "";
  const meals = ["Breakfast", "Lunch", "Evening Snacks", "Dinner"];

  const actorId = req.user?.id ?? null;
  const result = locationId
    ? await q(
        `UPDATE public.food_chart_entries
            SET is_deleted = TRUE,
                deleted_by = $4,
                deleted_at = now(),
                updated_by = $4,
                updated_at = now()
          WHERE chart_date = $1::date
            AND meal = ANY($2::text[])
            AND (location_id = $3::bigint OR location_id IS NULL)
            AND COALESCE(is_deleted, FALSE) = FALSE
          RETURNING id`,
        [date, meals, locationId, actorId],
      )
    : await q(
        `UPDATE public.food_chart_entries
            SET is_deleted = TRUE,
                deleted_by = $3,
                deleted_at = now(),
                updated_by = $3,
                updated_at = now()
          WHERE chart_date = $1::date
            AND meal = ANY($2::text[])
            AND COALESCE(is_deleted, FALSE) = FALSE
          RETURNING id`,
        [date, meals, actorId],
      );

  res.json({
    ok: true,
    deletedCount: result.rowCount,
    deletedIds: result.rows.map((r) => r.id),
  });
}

