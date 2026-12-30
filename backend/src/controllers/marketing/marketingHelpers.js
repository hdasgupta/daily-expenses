/**
 * @file backend/src/controllers/marketing/marketingHelpers.js
 * @description Shared SQL select, cost estimation, unit conversion, and GPS location tracking helpers.
 */

import { q } from "../../db/index.js";

export const itemSelect = `SELECT m.*, c.name AS category_name, u.name AS unit_name,
 l.name AS location_name, pu.name AS purchased_unit_name,
 cu.full_name AS created_by_name, cr.name AS created_by_role, uu.full_name AS purchased_by_name,
 e.expense_date::text AS expense_date, e.total_cost AS expense_total_cost,
 e.expense_type AS expense_type, e.comment AS expense_comment,
 e.quantity AS expense_quantity, e.other_item AS expense_other_item,
 e.proof_key AS expense_proof_key, e.created_at AS expense_created_at,
 ec.name AS expense_category_name, ei.name AS expense_item_name,
 eu.name AS expense_unit_name, ecu.full_name AS expense_created_by_name,
 (
   SELECT COUNT(*)::int
     FROM (SELECT * FROM public.marketing_list_items WHERE COALESCE(is_deleted, FALSE) = FALSE) s
    WHERE s.expense_id IS NOT NULL
      AND s.expense_id = m.expense_id
 ) AS expense_linked_item_count,
 COALESCE(
   (
     SELECT json_agg(
       json_build_object(
         'survivorId', s.id,
         'survivorName', s.full_name,
         'shareType', es.share_type,
         'amount', es.amount
       )
       ORDER BY s.full_name
     )
     FROM public.expense_shares es
     JOIN public.survivors s ON s.id = es.survivor_id
     WHERE es.expense_id = m.expense_id
   ),
   '[]'::json
 ) AS expense_shares
 FROM (SELECT * FROM public.marketing_list_items WHERE COALESCE(is_deleted, FALSE) = FALSE) m
 LEFT JOIN public.categories c ON c.id=m.category_id
 LEFT JOIN public.units u ON u.id=m.unit_id
 LEFT JOIN public.marketing_locations l ON l.id=m.location_id
 LEFT JOIN public.units pu ON pu.id=m.purchased_unit_id
 LEFT JOIN public.users cu ON cu.id=m.created_by
 LEFT JOIN public.roles cr ON cr.id=cu.role_id
 LEFT JOIN public.users uu ON uu.id=m.updated_by
 LEFT JOIN (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e ON e.id=m.expense_id
 LEFT JOIN public.categories ec ON ec.id=e.category_id
 LEFT JOIN public.items ei ON ei.id=e.item_id
 LEFT JOIN public.units eu ON eu.id=e.unit_id
 LEFT JOIN public.users ecu ON ecu.id=e.created_by`;

let locationGpsSchemaReady = false;
let marketingItemCostSchemaReady = false;

export async function ensureMarketingItemCostSchema() {
  if (marketingItemCostSchemaReady) return;
  try {
    await q(`
      ALTER TABLE public.marketing_list_items
        ADD COLUMN IF NOT EXISTS approximate_cost NUMERIC(14, 2)
    `);
    marketingItemCostSchemaReady = true;
  } catch (error) {
    console.error("Failed to ensure marketing item approximate_cost schema", error);
  }
}

export function normalizeApproximateCost(rawValue) {
  if (rawValue === null || rawValue === undefined || String(rawValue).trim() === "") {
    return "";
  }
  const parsed = Number(rawValue);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return "";
  }
  return String(Number(parsed.toFixed(2)));
}

function normalizeUnitFamily(unitName) {
  const raw = String(unitName || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
  if (!raw) return null;
  if (["kg", "kgs", "kilogram", "kilograms", "kilo", "kilos"].includes(raw)) {
    return { family: "mass", factor: 1000 };
  }
  if (["g", "gm", "gms", "gram", "grams"].includes(raw)) {
    return { family: "mass", factor: 1 };
  }
  if (["mg", "milligram", "milligrams"].includes(raw)) {
    return { family: "mass", factor: 0.001 };
  }
  if (["l", "ltr", "ltrs", "litre", "litres", "liter", "liters"].includes(raw)) {
    return { family: "volume", factor: 1000 };
  }
  if (["ml", "millilitre", "millilitres", "milliliter", "milliliters"].includes(raw)) {
    return { family: "volume", factor: 1 };
  }
  if (["doz", "dozen", "dozens"].includes(raw)) {
    return { family: "count", factor: 12 };
  }
  if (
    ["pc", "pcs", "piece", "pieces", "no", "nos", "number", "numbers", "unit", "units"].includes(
      raw,
    )
  ) {
    return { family: "count", factor: 1 };
  }
  return { family: `exact:${raw}`, factor: 1 };
}

function computeUnitConversionRatio(fromUnitId, fromUnitName, toUnitId, toUnitName) {
  if (fromUnitId && toUnitId && String(fromUnitId) === String(toUnitId)) {
    return 1;
  }
  const fromNorm = normalizeUnitFamily(fromUnitName);
  const toNorm = normalizeUnitFamily(toUnitName);
  if (fromNorm && toNorm && fromNorm.family === toNorm.family && fromNorm.factor > 0) {
    return toNorm.factor / fromNorm.factor;
  }
  return null;
}

export async function estimateCostFromLastItem({ itemId, itemName, quantity, unitId }) {
  const qty = Number(quantity);
  const cleanUnitId = String(unitId || "").trim();
  const cleanName = String(itemName || "").trim();
  if (!Number.isFinite(qty) || qty <= 0 || !cleanUnitId || !cleanName) {
    return "";
  }

  try {
    const targetUnitRes = await q(
      "SELECT id, name FROM public.units WHERE id = NULLIF($1, '')::bigint",
      [cleanUnitId],
    );
    const targetUnitName = targetUnitRes.rows[0]?.name || "";

    const historyRes = await q(
      `SELECT m.id,
              m.quantity,
              m.unit_id,
              u.name AS unit_name,
              m.purchased_quantity,
              m.purchased_unit_id,
              pu.name AS purchased_unit_name,
              m.approximate_cost,
              CASE
                WHEN m.expense_id IS NOT NULL
                 AND (SELECT COUNT(*) FROM (SELECT * FROM public.marketing_list_items WHERE COALESCE(is_deleted, FALSE) = FALSE) s WHERE s.expense_id = m.expense_id) = 1
                THEN COALESCE(m.expense_price, e.total_cost)
                ELSE NULL
              END AS single_expense_price
         FROM (SELECT * FROM public.marketing_list_items WHERE COALESCE(is_deleted, FALSE) = FALSE) m
         LEFT JOIN public.units u ON u.id = m.unit_id
         LEFT JOIN public.units pu ON pu.id = m.purchased_unit_id
         LEFT JOIN (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e ON e.id = m.expense_id
        WHERE (
                (NULLIF($1, '')::bigint IS NOT NULL AND m.item_id = NULLIF($1, '')::bigint)
                OR LOWER(TRIM(m.item_name)) = LOWER(TRIM($2))
              )
          AND COALESCE(m.approximate_cost, m.expense_price, e.total_cost, 0) > 0
          AND COALESCE(m.quantity, m.purchased_quantity, 0) > 0
        ORDER BY m.purchase_date DESC, m.id DESC
        LIMIT 25`,
      [String(itemId || ""), cleanName],
    );

    for (const row of historyRes.rows) {
      const refCost =
        Number(row.approximate_cost) > 0
          ? Number(row.approximate_cost)
          : Number(row.single_expense_price) > 0
            ? Number(row.single_expense_price)
            : 0;
      if (!(refCost > 0)) continue;

      const refQty =
        Number(row.approximate_cost) > 0 && Number(row.quantity) > 0
          ? Number(row.quantity)
          : Number(row.purchased_quantity) > 0
            ? Number(row.purchased_quantity)
            : Number(row.quantity);
      const refUnitId =
        Number(row.approximate_cost) > 0 && row.unit_id
          ? row.unit_id
          : row.purchased_unit_id || row.unit_id;
      const refUnitName =
        Number(row.approximate_cost) > 0 && row.unit_name
          ? row.unit_name
          : row.purchased_unit_name || row.unit_name;

      if (!(refQty > 0) || !refUnitId) continue;

      const ratio = computeUnitConversionRatio(refUnitId, refUnitName, cleanUnitId, targetUnitName);
      if (ratio === null) continue;

      const estimated = (refCost / refQty) * (qty * ratio);
      if (Number.isFinite(estimated) && estimated > 0) {
        return String(Number(estimated.toFixed(2)));
      }
    }
  } catch (error) {
    console.error("Failed to estimate approximate cost from last item", error);
  }

  return "";
}

export async function ensureLocationGpsSchema() {
  if (locationGpsSchemaReady) return;
  try {
    await q(`
      ALTER TABLE public.marketing_locations
        ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS marketing_weekdays INTEGER[] NOT NULL DEFAULT '{}'::integer[]
    `);
    await q(`
      CREATE TABLE IF NOT EXISTS public.marketing_location_gps_logs (
        id BIGSERIAL PRIMARY KEY,
        location_id BIGINT NOT NULL REFERENCES public.marketing_locations(id) ON DELETE CASCADE,
        user_id BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
        latitude DOUBLE PRECISION,
        longitude DOUBLE PRECISION,
        source VARCHAR(50) NOT NULL DEFAULT 'selection',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    await q(`
      CREATE INDEX IF NOT EXISTS idx_marketing_location_gps_logs_loc
        ON public.marketing_location_gps_logs(location_id, created_at DESC)
    `);
    locationGpsSchemaReady = true;
  } catch (error) {
    console.error("Failed to ensure location GPS schema", error);
  }
}

export function normalizeMarketingWeekdays(raw) {
  if (raw === null || raw === undefined || raw === "") return [];
  const list = Array.isArray(raw)
    ? raw
    : String(raw)
        .split(",")
        .map((v) => v.trim())
        .filter(Boolean);
  const valid = new Set();
  for (const item of list) {
    const n = Number(item);
    if (Number.isInteger(n) && n >= 0 && n <= 6) valid.add(n);
  }
  return [...valid].sort((a, b) => a - b);
}

export function parseValidCoordinates(rawLat, rawLng) {
  if (rawLat === null || rawLat === undefined || rawLat === "") return null;
  if (rawLng === null || rawLng === undefined || rawLng === "") return null;
  const lat = Number(rawLat);
  const lng = Number(rawLng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  if (lat === 0 && lng === 0) return null;
  return { lat, lng };
}

export function haversineDistanceKm(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371; // Earth radius in km
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export async function recordLocationGpsSelection({
  locationId,
  userId = null,
  latitude = null,
  longitude = null,
  source = "selection",
  pinLocationCoordinates = false,
}) {
  const numericLocationId = Number(locationId);
  if (!Number.isInteger(numericLocationId) || numericLocationId <= 0) return;

  await ensureLocationGpsSchema();
  const coords = parseValidCoordinates(latitude, longitude);

  await q(
    `INSERT INTO public.marketing_location_gps_logs (location_id, user_id, latitude, longitude, source)
     VALUES ($1, $2, $3, $4, $5)`,
    [
      numericLocationId,
      userId || null,
      coords ? coords.lat : null,
      coords ? coords.lng : null,
      String(source || "selection").slice(0, 50),
    ],
  );

  if (coords) {
    if (pinLocationCoordinates) {
      await q(
        `UPDATE public.marketing_locations
            SET latitude = $2,
                longitude = $3,
                updated_at = now()
          WHERE id = $1`,
        [numericLocationId, coords.lat, coords.lng],
      );
    } else {
      // Automatically populate or refine the location's coordinates from the
      // rolling centroid of GPS selections if explicit coordinates are not set.
      await q(
        `UPDATE public.marketing_locations l
            SET latitude = COALESCE(
                  l.latitude,
                  (
                    SELECT AVG(g.latitude)
                      FROM (
                        SELECT latitude
                          FROM public.marketing_location_gps_logs
                         WHERE location_id = $1
                           AND latitude IS NOT NULL
                           AND longitude IS NOT NULL
                         ORDER BY created_at DESC
                         LIMIT 25
                      ) g
                  ),
                  $2
                ),
                longitude = COALESCE(
                  l.longitude,
                  (
                    SELECT AVG(g.longitude)
                      FROM (
                        SELECT longitude
                          FROM public.marketing_location_gps_logs
                         WHERE location_id = $1
                           AND latitude IS NOT NULL
                           AND longitude IS NOT NULL
                         ORDER BY created_at DESC
                         LIMIT 25
                      ) g
                  ),
                  $3
                )
          WHERE l.id = $1`,
        [numericLocationId, coords.lat, coords.lng],
      );
    }
  }
}

const dateIST = (date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);

export function nextDayIST(baseDate = new Date()) {
  const todayText = dateIST(baseDate);
  const [year, month, day] = todayText.split("-").map(Number);
  const tomorrow = new Date(Date.UTC(year, month - 1, day + 1));
  return tomorrow.toISOString().slice(0, 10);
}


export const ONE_WEEK_MARKETING_LOCK_ERROR =
  "Marketing list items that are 1 week old or older are locked and cannot be added or modified.";
