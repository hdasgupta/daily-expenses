/**
 * @file backend/src/controllers/marketing/marketingLocations.js
 * @description Location management, GPS selection tracking, and weekday schedules.
 */

import { q } from "../../db/index.js";
import { assertEditorCanModifyRecord } from "../../middleware/auth.js";
import {
  ensureLocationGpsSchema,
  haversineDistanceKm,
  normalizeMarketingWeekdays,
  parseValidCoordinates,
  recordLocationGpsSelection,
} from "./marketingHelpers.js";

export async function listLocations(req, res) {
  await ensureLocationGpsSchema();
  const callerCoords = parseValidCoordinates(
    req.query?.lat ?? req.query?.latitude,
    req.query?.lng ?? req.query?.longitude,
  );
  const userId = req.user?.id || null;

  const r = await q(
    `SELECT l.id,
            l.name,
            l.address,
            cr.name AS created_by_role,
            COALESCE(l.latitude, gps_stats.avg_lat) AS latitude,
            COALESCE(l.longitude, gps_stats.avg_lng) AS longitude,
            COALESCE(l.marketing_weekdays, '{}'::integer[]) AS marketing_weekdays,
            (
              COALESCE(item_stats.total_items, 0) +
              COALESCE(chart_stats.total_charts, 0) +
              COALESCE(gps_stats.total_logs, 0)
            )::int AS usage_count,
            (
              COALESCE(item_stats.user_items, 0) +
              COALESCE(chart_stats.user_charts, 0) +
              COALESCE(gps_stats.user_logs, 0)
            )::int AS user_usage_count
       FROM public.marketing_locations l
       LEFT JOIN public.users cu ON cu.id = l.created_by
       LEFT JOIN public.roles cr ON cr.id = cu.role_id
       LEFT JOIN (
         SELECT location_id,
                COUNT(*)::int AS total_items,
                COUNT(*) FILTER (WHERE created_by = $1)::int AS user_items
           FROM (SELECT * FROM public.marketing_list_items WHERE COALESCE(is_deleted, FALSE) = FALSE) marketing_list_items
          WHERE location_id IS NOT NULL
          GROUP BY location_id
       ) item_stats ON item_stats.location_id = l.id
       LEFT JOIN (
         SELECT location_id,
                COUNT(*)::int AS total_charts,
                COUNT(*) FILTER (WHERE user_id = $1)::int AS user_charts
           FROM (SELECT * FROM public.food_chart_entries WHERE COALESCE(is_deleted, FALSE) = FALSE) food_chart_entries
          WHERE location_id IS NOT NULL
          GROUP BY location_id
       ) chart_stats ON chart_stats.location_id = l.id
       LEFT JOIN (
         SELECT location_id,
                COUNT(*)::int AS total_logs,
                COUNT(*) FILTER (WHERE user_id = $1)::int AS user_logs,
                AVG(latitude) FILTER (WHERE latitude IS NOT NULL AND longitude IS NOT NULL) AS avg_lat,
                AVG(longitude) FILTER (WHERE latitude IS NOT NULL AND longitude IS NOT NULL) AS avg_lng
           FROM public.marketing_location_gps_logs
          GROUP BY location_id
       ) gps_stats ON gps_stats.location_id = l.id
      ORDER BY l.name`,
    [userId],
  );

  let nearbyCountsByLocation = new Map();
  if (callerCoords) {
    // Count historical GPS selections within ~1.5 km of the caller's current GPS position
    const recentGpsLogs = await q(
      `SELECT location_id, latitude, longitude
         FROM public.marketing_location_gps_logs
        WHERE latitude IS NOT NULL
          AND longitude IS NOT NULL
        ORDER BY created_at DESC
        LIMIT 500`,
    );
    for (const log of recentGpsLogs.rows) {
      const distKm = haversineDistanceKm(
        callerCoords.lat,
        callerCoords.lng,
        Number(log.latitude),
        Number(log.longitude),
      );
      if (Number.isFinite(distKm) && distKm <= 1.5) {
        const key = String(log.location_id);
        nearbyCountsByLocation.set(key, (nearbyCountsByLocation.get(key) || 0) + 1);
      }
    }
  }

  const enriched = r.rows.map((row) => {
    const locCoords = parseValidCoordinates(row.latitude, row.longitude);
    const distanceKm =
      callerCoords && locCoords
        ? Number(
            haversineDistanceKm(
              callerCoords.lat,
              callerCoords.lng,
              locCoords.lat,
              locCoords.lng,
            ).toFixed(3),
          )
        : null;
    const nearbyUsageCount = nearbyCountsByLocation.get(String(row.id)) || 0;
    return {
      ...row,
      latitude: locCoords ? Number(locCoords.lat.toFixed(6)) : null,
      longitude: locCoords ? Number(locCoords.lng.toFixed(6)) : null,
      marketing_weekdays: normalizeMarketingWeekdays(row.marketing_weekdays),
      usage_count: Number(row.usage_count || 0),
      user_usage_count: Number(row.user_usage_count || 0),
      nearby_usage_count: nearbyUsageCount,
      distance_km: distanceKm,
    };
  });

  // Determine nearest location and most frequent location
  let nearestId = null;
  let minDistanceKm = Infinity;
  let mostFrequentId = null;
  let maxUsageScore = -1;

  for (const loc of enriched) {
    if (loc.distance_km !== null && loc.distance_km < minDistanceKm) {
      minDistanceKm = loc.distance_km;
      nearestId = loc.id;
    }
    const usageScore = loc.user_usage_count * 2 + loc.usage_count;
    if (usageScore > maxUsageScore) {
      maxUsageScore = usageScore;
      mostFrequentId = loc.id;
    }
  }

  // Score each location combining:
  // 1) Selections made near current GPS (within 1.5 km)
  // 2) Proximity to current GPS (nearest GPS location)
  // 3) Overall selection frequency (user + global usage count)
  let bestLocationId = null;
  let bestScore = -Infinity;

  for (const loc of enriched) {
    let score = loc.user_usage_count * 3 + loc.usage_count;
    if (callerCoords) {
      if (loc.nearby_usage_count > 0) {
        score += 1000 + loc.nearby_usage_count * 50;
      }
      if (loc.distance_km !== null) {
        if (loc.distance_km <= 0.5) {
          score += 900 - loc.distance_km * 200;
        } else if (loc.distance_km <= 2.0) {
          score += 600 - loc.distance_km * 150;
        } else if (loc.distance_km <= 10.0) {
          score += Math.max(50, 300 - loc.distance_km * 25);
        } else {
          score += Math.max(0, 50 - loc.distance_km);
        }
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestLocationId = loc.id;
    }
  }

  const finalRows = enriched.map((loc) => ({
    ...loc,
    is_nearest: nearestId !== null && String(loc.id) === String(nearestId),
    is_most_frequent:
      maxUsageScore > 0 && mostFrequentId !== null && String(loc.id) === String(mostFrequentId),
    auto_recommended: bestLocationId !== null && String(loc.id) === String(bestLocationId),
  }));

  const rawPage = req.query?.page;
  if (rawPage === undefined || rawPage === "") {
    return res.json(finalRows);
  }

  const term = String(req.query?.search || "")
    .trim()
    .toLowerCase();
  const filtered = term
    ? finalRows.filter((row) =>
        `${row.name || ""} ${row.address || ""}`.toLowerCase().includes(term),
      )
    : finalRows;

  const sortCol = String(req.query?.sortColumn || "").trim();
  const sortDir = String(req.query?.sortDirection || "asc").toLowerCase() === "desc" ? -1 : 1;
  const sorted = sortCol
    ? [...filtered].sort((a, b) => {
        if (sortCol === "distance_km") {
          const leftDist =
            a.distance_km === null || a.distance_km === undefined
              ? Infinity
              : Number(a.distance_km);
          const rightDist =
            b.distance_km === null || b.distance_km === undefined
              ? Infinity
              : Number(b.distance_km);
          return (leftDist - rightDist) * sortDir;
        }
        if (sortCol === "usage_count") {
          return (Number(a.usage_count || 0) - Number(b.usage_count || 0)) * sortDir;
        }
        const left = String(a[sortCol] ?? "").toLowerCase();
        const right = String(b[sortCol] ?? "").toLowerCase();
        return left.localeCompare(right, undefined, { numeric: true }) * sortDir;
      })
    : filtered;

  const pageSize = Math.min(100000, Math.max(5, Number(req.query?.pageSize) || 10));
  const page = Math.max(1, Number(rawPage) || 1);
  const start = (page - 1) * pageSize;

  return res.json({
    rows: sorted.slice(start, start + pageSize),
    total: sorted.length,
  });
}

export async function createLocation(req, res) {
  await ensureLocationGpsSchema();
  const name = String(req.body?.name || "").trim();
  if (!name) return res.status(400).json({ error: "Location name is required" });
  const coords = parseValidCoordinates(
    req.body?.latitude ?? req.body?.lat,
    req.body?.longitude ?? req.body?.lng,
  );
  const marketingWeekdays = normalizeMarketingWeekdays(
    req.body?.marketingWeekdays ?? req.body?.marketing_weekdays,
  );
  const r = await q(
    "INSERT INTO public.marketing_locations(name,address,latitude,longitude,marketing_weekdays,created_by) VALUES($1,$2,$3,$4,$5::integer[],$6) RETURNING *",
    [
      name,
      String(req.body?.address || "").trim() || null,
      coords ? coords.lat : null,
      coords ? coords.lng : null,
      marketingWeekdays,
      req.user.id,
    ],
  );
  if (coords && r.rows[0]?.id) {
    void recordLocationGpsSelection({
      locationId: r.rows[0].id,
      userId: req.user?.id,
      latitude: coords.lat,
      longitude: coords.lng,
      source: "location-create",
      pinLocationCoordinates: true,
    }).catch(() => {});
  }
  res.status(201).json(r.rows[0]);
}

export async function updateLocation(req, res) {
  try {
    await assertEditorCanModifyRecord(q, {
      table: "public.marketing_locations",
      id: req.params.id,
      user: req.user,
    });
  } catch (err) {
    return res.status(err.status || 403).json({ error: err.message });
  }
  await ensureLocationGpsSchema();
  const name = String(req.body?.name || "").trim();
  if (!name) return res.status(400).json({ error: "Location name is required" });
  const coords = parseValidCoordinates(
    req.body?.latitude ?? req.body?.lat,
    req.body?.longitude ?? req.body?.lng,
  );
  const clearCoordinates = req.body?.clearCoordinates === true;
  const hasWeekdaysField =
    Object.prototype.hasOwnProperty.call(req.body || {}, "marketingWeekdays") ||
    Object.prototype.hasOwnProperty.call(req.body || {}, "marketing_weekdays");
  const marketingWeekdays = hasWeekdaysField
    ? normalizeMarketingWeekdays(req.body?.marketingWeekdays ?? req.body?.marketing_weekdays)
    : null;

  const r = await q(
    `UPDATE public.marketing_locations
        SET name = $2,
            address = $3,
            latitude = CASE WHEN $6::boolean THEN NULL ELSE COALESCE($4::double precision, latitude) END,
            longitude = CASE WHEN $6::boolean THEN NULL ELSE COALESCE($5::double precision, longitude) END,
            marketing_weekdays = CASE WHEN $7::boolean THEN $8::integer[] ELSE marketing_weekdays END,
            updated_at = now()
      WHERE id = $1
      RETURNING *`,
    [
      req.params.id,
      name,
      String(req.body?.address || "").trim() || null,
      coords ? coords.lat : null,
      coords ? coords.lng : null,
      clearCoordinates,
      hasWeekdaysField,
      marketingWeekdays || [],
    ],
  );
  if (!r.rowCount) return res.status(404).json({ error: "Location not found" });

  if (coords) {
    void recordLocationGpsSelection({
      locationId: req.params.id,
      userId: req.user?.id,
      latitude: coords.lat,
      longitude: coords.lng,
      source: "location-update",
      pinLocationCoordinates: true,
    }).catch(() => {});
  }

  res.json(r.rows[0]);
}

export async function trackLocationSelection(req, res) {
  const b = req.body || {};
  const locationId = Number(b.locationId);
  if (!Number.isInteger(locationId) || locationId <= 0) {
    return res.status(400).json({ error: "Valid locationId is required" });
  }
  await recordLocationGpsSelection({
    locationId,
    userId: req.user?.id,
    latitude: b.latitude ?? b.lat,
    longitude: b.longitude ?? b.lng,
    source: b.source || "selection",
    pinLocationCoordinates: Boolean(b.pinLocationCoordinates),
  });
  res.json({ ok: true, locationId });
}

export async function updateLocationMarketingWeekdays(req, res) {
  await ensureLocationGpsSchema();
  const weekdays = normalizeMarketingWeekdays(
    req.body?.marketingWeekdays ?? req.body?.marketing_weekdays ?? req.body?.weekdays,
  );
  const r = await q(
    `UPDATE public.marketing_locations
        SET marketing_weekdays = $2::integer[],
            updated_at = now()
      WHERE id = $1
      RETURNING id, name, COALESCE(marketing_weekdays, '{}'::integer[]) AS marketing_weekdays`,
    [req.params.id, weekdays],
  );
  if (!r.rowCount) return res.status(404).json({ error: "Location not found" });
  return res.json({
    id: r.rows[0].id,
    name: r.rows[0].name,
    marketing_weekdays: normalizeMarketingWeekdays(r.rows[0].marketing_weekdays),
  });
}

export async function deleteLocation(req, res) {
  try {
    await assertEditorCanModifyRecord(q, {
      table: "public.marketing_locations",
      id: req.params.id,
      user: req.user,
    });
  } catch (err) {
    return res.status(err.status || 403).json({ error: err.message });
  }
  const r = await q("DELETE FROM public.marketing_locations WHERE id=$1", [req.params.id]);
  res.json({ ok: true, deleted: r.rowCount });
}

