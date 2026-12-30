/**
 * @file backend/src/controllers/marketingController.js
 * @description Express request controller for Marketing Controller.
 * @exports normalizeMarketingWeekdays, parseValidCoordinates, haversineDistanceKm, recordLocationGpsSelection, nextDayIST, listItems, +17 more
 */

import { assertEditorCanModifyRecord, assertEditorCanModifyRecords } from "../middleware/auth.js";
import { autoRecordPurchaseStockIn } from "../services/inventoryService.js";
import { isOneWeekOldOrOlder, todayIso } from "../utils/dates.js";
import crypto from "node:crypto";
import { q } from "../db/index.js";
import { extractConflictMeta, resolveFieldLevelMerge } from "../utils/conflictMerge.js";
import { env } from "../config/env.js";
import { sendMarketingListEmail } from "../services/mailService.js";

const itemSelect = `SELECT m.*, c.name AS category_name, u.name AS unit_name,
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

async function ensureMarketingItemCostSchema() {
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

function normalizeApproximateCost(rawValue) {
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

async function estimateCostFromLastItem({ itemId, itemName, quantity, unitId }) {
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

async function ensureLocationGpsSchema() {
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

export async function listItems(req, res) {
  await ensureMarketingItemCostSchema();
  const result = await q(`${itemSelect} ORDER BY m.purchase_date DESC, m.id DESC`);
  res.json(result.rows);
}

const ONE_WEEK_MARKETING_LOCK_ERROR =
  "Marketing list items that are 1 week old or older cannot be edited.";

export async function createItem(req, res) {
  await ensureMarketingItemCostSchema();
  const b = req.body || {};
  if (!String(b.itemName || "").trim() || !b.purchaseDate) {
    return res.status(400).json({ error: "Item name and purchase date are required" });
  }
  if (!String(b.categoryId || "").trim()) {
    return res.status(400).json({ error: "Category is required" });
  }
  if (isOneWeekOldOrOlder(b.purchaseDate)) {
    return res.status(403).json({ error: ONE_WEEK_MARKETING_LOCK_ERROR });
  }
  let approximateCost = normalizeApproximateCost(b.approximateCost ?? b.approximate_cost);
  if (!approximateCost && b.autoCalculateCost !== false) {
    approximateCost = await estimateCostFromLastItem({
      itemId: b.itemId,
      itemName: b.itemName,
      quantity: b.quantity,
      unitId: b.unitId,
    });
  }
  const result = await q(
    `INSERT INTO public.marketing_list_items(category_id,item_id,item_name,quantity,unit_id,approximate_cost,purchase_date,location_id,created_by,updated_by)
     VALUES(NULLIF($1,'')::bigint,NULLIF($2,'')::bigint,$3,NULLIF($4,'')::numeric,NULLIF($5,'')::bigint,NULLIF($6,'')::numeric,$7,NULLIF($8,'')::bigint,$9,$9) RETURNING *`,
    [
      String(b.categoryId || ""),
      String(b.itemId || ""),
      String(b.itemName).trim(),
      String(b.quantity ?? ""),
      String(b.unitId || ""),
      approximateCost,
      b.purchaseDate,
      String(b.locationId || ""),
      req.user.id,
    ],
  );

  if (b.locationId) {
    void recordLocationGpsSelection({
      locationId: b.locationId,
      userId: req.user?.id,
      latitude: b.latitude ?? b.lat,
      longitude: b.longitude ?? b.lng,
      source: "marketing-item-create",
    }).catch(() => {});
  }

  res.status(201).json(result.rows[0]);
}

export async function updateItem(req, res) {
  try {
    await assertEditorCanModifyRecord(q, {
      table: "public.marketing_list_items",
      id: req.params.id,
      user: req.user,
    });
  } catch (err) {
    return res.status(err.status || 403).json({ error: err.message });
  }
  await ensureMarketingItemCostSchema();
  const b = req.body || {};
  const conflictMeta = extractConflictMeta(b, req);
  const existing = await q(
    `SELECT m.status,
            m.category_id,
            m.item_id,
            m.item_name,
            m.quantity,
            m.unit_id,
            m.approximate_cost,
            m.location_id,
            m.updated_at,
            m.purchase_date::text AS purchase_date,
            (m.updated_at AT TIME ZONE 'Asia/Kolkata')::date::text AS updated_date_ist,
            e.expense_date::text AS expense_date
       FROM (SELECT * FROM public.marketing_list_items WHERE COALESCE(is_deleted, FALSE) = FALSE) m
       LEFT JOIN (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e ON e.id = m.expense_id
      WHERE m.id=$1`,
    [req.params.id],
  );
  if (!existing.rowCount) return res.status(404).json({ error: "Marketing item not found" });
  if (isOneWeekOldOrOlder(existing.rows[0].purchase_date)) {
    return res.status(403).json({ error: ONE_WEEK_MARKETING_LOCK_ERROR });
  }
  if (existing.rows[0].status === "purchased") {
    const today = todayIso();
    const pDate = String(existing.rows[0].purchase_date || "").slice(0, 10);
    const uDate = String(existing.rows[0].updated_date_ist || "").slice(0, 10);
    const eDate = String(existing.rows[0].expense_date || "").slice(0, 10);
    if (pDate !== today && uDate !== today && eDate !== today) {
      return res.status(409).json({ error: "Purchased items can only be edited on the same day" });
    }
    const approximateCost = normalizeApproximateCost(b.approximateCost ?? b.approximate_cost);
    const purchasedMerge = resolveFieldLevelMerge({
      currentRow: existing.rows[0],
      incoming: {
        quantity: b.quantity ?? "",
        unitId: b.unitId || "",
        approximateCost,
      },
      conflictMeta,
      fieldMap: [
        { payloadKey: "quantity", dbKey: "quantity" },
        { payloadKey: "unitId", dbKey: "unit_id" },
        { payloadKey: "approximateCost", dbKey: "approximate_cost", aliases: ["approximate_cost"] },
      ],
    });
    const r = await q(
      `UPDATE public.marketing_list_items
          SET quantity = NULLIF($2,'')::numeric,
              unit_id = NULLIF($3,'')::bigint,
              purchased_quantity = CASE WHEN purchased_quantity IS NOT NULL THEN NULLIF($2,'')::numeric ELSE purchased_quantity END,
              purchased_unit_id = CASE WHEN purchased_unit_id IS NOT NULL THEN NULLIF($3,'')::bigint ELSE purchased_unit_id END,
              approximate_cost = NULLIF($4,'')::numeric,
              updated_by = $5,
              updated_at = now()
        WHERE id = $1
        RETURNING *`,
      [
        req.params.id,
        String(purchasedMerge.values.quantity ?? ""),
        String(purchasedMerge.values.unitId ?? ""),
        normalizeApproximateCost(purchasedMerge.values.approximateCost),
        req.user.id,
      ],
    );
    return res.json({
      ...r.rows[0],
      conflictMerged: purchasedMerge.conflictMerged,
      preservedServerFields: purchasedMerge.preservedServerFields,
      appliedClientFields: purchasedMerge.appliedClientFields,
    });
  }
  if (existing.rows[0].status !== "pending") {
    return res.status(409).json({ error: "Removed items are read-only" });
  }
  if (!String(b.itemName || "").trim() || !b.purchaseDate) {
    return res.status(400).json({ error: "Item name and purchase date are required" });
  }
  if (!String(b.categoryId || "").trim()) {
    return res.status(400).json({ error: "Category is required" });
  }
  if (isOneWeekOldOrOlder(b.purchaseDate)) {
    return res.status(403).json({ error: ONE_WEEK_MARKETING_LOCK_ERROR });
  }
  if (isOneWeekOldOrOlder(b.purchaseDate)) {
    return res.status(403).json({ error: ONE_WEEK_MARKETING_LOCK_ERROR });
  }
  let approximateCost = normalizeApproximateCost(b.approximateCost ?? b.approximate_cost);
  if (!approximateCost && b.autoCalculateCost !== false) {
    approximateCost = await estimateCostFromLastItem({
      itemId: b.itemId,
      itemName: b.itemName,
      quantity: b.quantity,
      unitId: b.unitId,
    });
  }
  const pendingMerge = resolveFieldLevelMerge({
    currentRow: existing.rows[0],
    incoming: {
      categoryId: b.categoryId || "",
      itemId: b.itemId || "",
      itemName: String(b.itemName).trim(),
      quantity: b.quantity ?? "",
      unitId: b.unitId || "",
      approximateCost,
      purchaseDate: b.purchaseDate,
      locationId: b.locationId || "",
    },
    conflictMeta,
    fieldMap: [
      { payloadKey: "categoryId", dbKey: "category_id" },
      { payloadKey: "itemId", dbKey: "item_id" },
      { payloadKey: "itemName", dbKey: "item_name" },
      { payloadKey: "quantity", dbKey: "quantity" },
      { payloadKey: "unitId", dbKey: "unit_id" },
      { payloadKey: "approximateCost", dbKey: "approximate_cost", aliases: ["approximate_cost"] },
      { payloadKey: "purchaseDate", dbKey: "purchase_date" },
      { payloadKey: "locationId", dbKey: "location_id" },
    ],
  });
  const mv = pendingMerge.values;
  const r = await q(
    `UPDATE public.marketing_list_items SET category_id=NULLIF($2,'')::bigint,item_id=NULLIF($3,'')::bigint,item_name=$4,quantity=NULLIF($5,'')::numeric,unit_id=NULLIF($6,'')::bigint,approximate_cost=NULLIF($7,'')::numeric,purchase_date=$8,location_id=NULLIF($9,'')::bigint,updated_by=$10,updated_at=now() WHERE id=$1 RETURNING *`,
    [
      req.params.id,
      String(mv.categoryId ?? ""),
      String(mv.itemId ?? ""),
      String(mv.itemName ?? "").trim(),
      String(mv.quantity ?? ""),
      String(mv.unitId ?? ""),
      normalizeApproximateCost(mv.approximateCost),
      String(mv.purchaseDate || "").slice(0, 10),
      String(mv.locationId ?? ""),
      req.user.id,
    ],
  );

  if (mv.locationId) {
    void recordLocationGpsSelection({
      locationId: mv.locationId,
      userId: req.user?.id,
      latitude: b.latitude ?? b.lat,
      longitude: b.longitude ?? b.lng,
      source: "marketing-item-update",
    }).catch(() => {});
  }

  res.json({
    ...r.rows[0],
    conflictMerged: pendingMerge.conflictMerged,
    preservedServerFields: pendingMerge.preservedServerFields,
    appliedClientFields: pendingMerge.appliedClientFields,
  });
}

export async function removeItem(req, res) {
  try {
    await assertEditorCanModifyRecord(q, {
      table: "public.marketing_list_items",
      id: req.params.id,
      user: req.user,
    });
  } catch (err) {
    return res.status(err.status || 403).json({ error: err.message });
  }
  const existing = await q(
    "SELECT status, purchase_date FROM (SELECT * FROM public.marketing_list_items WHERE COALESCE(is_deleted, FALSE) = FALSE) marketing_list_items WHERE id=$1",
    [req.params.id],
  );
  if (!existing.rowCount) return res.status(404).json({ error: "Marketing item not found" });
  if (isOneWeekOldOrOlder(existing.rows[0].purchase_date)) {
    return res.status(403).json({ error: ONE_WEEK_MARKETING_LOCK_ERROR });
  }
  const result = await q(
    `UPDATE public.marketing_list_items
        SET is_deleted = TRUE,
            deleted_by = $2,
            deleted_at = now(),
            updated_by = $2,
            updated_at = now()
     WHERE id=$1 AND status='pending' AND COALESCE(is_deleted, FALSE) = FALSE RETURNING id`,
    [req.params.id, req.user?.id ?? null],
  );
  if (!result.rowCount) {
    return res.status(409).json({
      error: "Purchased items cannot be deleted. Only pending items can be permanently deleted.",
    });
  }
  res.json({ ok: true, deleted: true, id: result.rows[0].id });
}

export async function restoreItem(req, res) {
  try {
    await assertEditorCanModifyRecord(q, {
      table: "public.marketing_list_items",
      id: req.params.id,
      user: req.user,
    });
  } catch (err) {
    return res.status(err.status || 403).json({ error: err.message });
  }
  const result = await q(
    `UPDATE public.marketing_list_items
        SET is_deleted = FALSE,
            deleted_by = NULL,
            deleted_at = NULL,
            updated_by = $2,
            updated_at = now()
      WHERE id = $1
        AND COALESCE(is_deleted, FALSE) = TRUE
      RETURNING id`,
    [req.params.id, req.user?.id ?? null],
  );
  if (!result.rowCount) {
    return res.status(404).json({ error: "Deleted marketing item not found" });
  }
  res.json({ ok: true, restored: true, id: result.rows[0].id });
}

export async function markPurchased(req, res) {
  try {
    await assertEditorCanModifyRecord(q, {
      table: "public.marketing_list_items",
      id: req.params.id,
      user: req.user,
    });
  } catch (err) {
    return res.status(err.status || 403).json({ error: err.message });
  }
  await ensureMarketingItemCostSchema();
  const b = req.body || {};
  const existing = await q("SELECT purchase_date FROM (SELECT * FROM public.marketing_list_items WHERE COALESCE(is_deleted, FALSE) = FALSE) marketing_list_items WHERE id=$1", [
    req.params.id,
  ]);
  if (!existing.rowCount) {
    return res.status(404).json({ error: "Marketing item not found" });
  }
  if (isOneWeekOldOrOlder(existing.rows[0].purchase_date)) {
    return res.status(403).json({ error: ONE_WEEK_MARKETING_LOCK_ERROR });
  }
  const r = await q(
    `UPDATE public.marketing_list_items
        SET status='purchased',
            expense_id=$2,
            expense_price=$3,
            approximate_cost=COALESCE(approximate_cost, CASE WHEN $3::numeric > 0 THEN $3::numeric ELSE NULL END),
            purchased_quantity=NULLIF($4,'')::numeric,
            purchased_unit_id=NULLIF($5,'')::bigint,
            updated_by=$6,
            updated_at=now()
      WHERE id=$1 AND status='pending'
      RETURNING *`,
    [
      req.params.id,
      b.expenseId,
      b.price,
      String(b.quantity ?? ""),
      String(b.unitId || ""),
      req.user.id,
    ],
  );
  if (!r.rowCount) {
    return res.status(409).json({ error: "Item is no longer pending or does not exist" });
  }
  const purchased = r.rows[0];
  await autoRecordPurchaseStockIn({
    locationId: purchased.location_id,
    itemId: purchased.item_id,
    itemName: purchased.item_name,
    categoryId: purchased.category_id,
    quantity: purchased.purchased_quantity ?? purchased.quantity,
    unitId: purchased.purchased_unit_id ?? purchased.unit_id,
    txnDate: purchased.purchase_date,
    sourceType: "marketing_purchase",
    sourceId: purchased.id,
    notes: "Purchased from Marketing List",
    userId: req.user?.id || null,
  });
  res.json(purchased);
}

export async function markPurchasedBulk(req, res) {
  try {
    const _bulkIds = req.body?.ids || req.body?.itemIds || [];
    await assertEditorCanModifyRecords(q, {
      table: "public.marketing_list_items",
      ids: _bulkIds,
      user: req.user,
    });
  } catch (err) {
    return res.status(err.status || 403).json({ error: err.message });
  }
  await ensureMarketingItemCostSchema();
  const b = req.body || {};
  const ids = [
    ...new Set(
      (Array.isArray(b.itemIds) ? b.itemIds : [])
        .map((id) => String(id))
        .filter((id) => /^\d+$/.test(id)),
    ),
  ];
  if (!ids.length || !b.expenseId) {
    return res.status(400).json({ error: "Item IDs and expense ID are required" });
  }
  const lockCheck = await q(
    "SELECT id, purchase_date FROM (SELECT * FROM public.marketing_list_items WHERE COALESCE(is_deleted, FALSE) = FALSE) marketing_list_items WHERE id = ANY($1::bigint[])",
    [ids],
  );
  if (lockCheck.rows.some((row) => isOneWeekOldOrOlder(row.purchase_date))) {
    return res.status(403).json({ error: ONE_WEEK_MARKETING_LOCK_ERROR });
  }
  const result = await q(
    `UPDATE public.marketing_list_items
     SET status='purchased', expense_id=$2, expense_price=$3,
         approximate_cost = CASE
           WHEN approximate_cost IS NOT NULL AND approximate_cost > 0 THEN approximate_cost
           WHEN cardinality($1::bigint[]) = 1 AND $3::numeric > 0 THEN $3::numeric
           ELSE approximate_cost
         END,
         purchased_quantity=quantity, purchased_unit_id=unit_id,
         updated_by=$4, updated_at=now()
     WHERE id = ANY($1::bigint[]) AND status='pending'
       AND (SELECT COUNT(*) FROM (SELECT * FROM public.marketing_list_items WHERE COALESCE(is_deleted, FALSE) = FALSE) marketing_list_items WHERE id = ANY($1::bigint[]) AND status='pending') = cardinality($1::bigint[])
     RETURNING id, location_id, category_id, item_id, item_name, purchased_quantity, quantity, purchased_unit_id, unit_id, purchase_date`,
    [ids, b.expenseId, Number(b.price || 0), req.user.id],
  );
  if (result.rowCount !== ids.length) {
    return res.status(409).json({
      error:
        "One or more selected items are no longer pending. Refresh the Marketing List and try again.",
    });
  }
  for (const row of result.rows || []) {
    await autoRecordPurchaseStockIn({
      locationId: row.location_id,
      itemId: row.item_id,
      itemName: row.item_name,
      categoryId: row.category_id,
      quantity: row.purchased_quantity ?? row.quantity,
      unitId: row.purchased_unit_id ?? row.unit_id,
      txnDate: row.purchase_date,
      sourceType: "marketing_purchase",
      sourceId: row.id,
      notes: "Bulk purchased from Marketing List",
      userId: req.user?.id || null,
    });
  }
  res.json({
    ok: true,
    purchasedCount: result.rowCount,
    itemIds: result.rows.map((row) => row.id),
  });
}

export async function removeItemsBulk(req, res) {
  try {
    const _bulkIds = req.body?.ids || req.body?.itemIds || [];
    await assertEditorCanModifyRecords(q, {
      table: "public.marketing_list_items",
      ids: _bulkIds,
      user: req.user,
    });
  } catch (err) {
    return res.status(err.status || 403).json({ error: err.message });
  }
  const b = req.body || {};
  const ids = [
    ...new Set(
      (Array.isArray(b.itemIds) ? b.itemIds : [])
        .map((id) => String(id))
        .filter((id) => /^\d+$/.test(id)),
    ),
  ];
  if (!ids.length) {
    return res.status(400).json({ error: "Item IDs are required" });
  }
  const lockCheck = await q(
    "SELECT id, purchase_date FROM (SELECT * FROM public.marketing_list_items WHERE COALESCE(is_deleted, FALSE) = FALSE) marketing_list_items WHERE id = ANY($1::bigint[])",
    [ids],
  );
  if (lockCheck.rows.some((row) => isOneWeekOldOrOlder(row.purchase_date))) {
    return res.status(403).json({ error: ONE_WEEK_MARKETING_LOCK_ERROR });
  }
  const result = await q(
    `UPDATE public.marketing_list_items
        SET is_deleted = TRUE,
            deleted_by = $2,
            deleted_at = now(),
            updated_by = $2,
            updated_at = now()
     WHERE id = ANY($1::bigint[]) AND status='pending' AND COALESCE(is_deleted, FALSE) = FALSE
     RETURNING id`,
    [ids, req.user?.id ?? null],
  );
  res.json({
    ok: true,
    deleted: true,
    deletedCount: result.rowCount,
    itemIds: result.rows.map((row) => row.id),
  });
}

export async function restoreItemsBulk(req, res) {
  const b = req.body || {};
  const ids = [
    ...new Set(
      (Array.isArray(b.itemIds) ? b.itemIds : Array.isArray(b.ids) ? b.ids : [])
        .map((id) => String(id))
        .filter((id) => /^\d+$/.test(id)),
    ),
  ];
  if (!ids.length) {
    return res.status(400).json({ error: "Item IDs are required" });
  }
  try {
    await assertEditorCanModifyRecords(q, {
      table: "public.marketing_list_items",
      ids,
      user: req.user,
    });
  } catch (err) {
    return res.status(err.status || 403).json({ error: err.message });
  }
  const result = await q(
    `UPDATE public.marketing_list_items
        SET is_deleted = FALSE,
            deleted_by = NULL,
            deleted_at = NULL,
            updated_by = $2,
            updated_at = now()
      WHERE id = ANY($1::bigint[])
        AND COALESCE(is_deleted, FALSE) = TRUE
      RETURNING id`,
    [ids, req.user?.id ?? null],
  );
  res.json({
    ok: true,
    restored: true,
    restoredCount: result.rowCount,
    itemIds: result.rows.map((row) => row.id),
  });
}

export async function changeDateBulk(req, res) {
  try {
    const _bulkIds = req.body?.ids || req.body?.itemIds || [];
    await assertEditorCanModifyRecords(q, {
      table: "public.marketing_list_items",
      ids: _bulkIds,
      user: req.user,
    });
  } catch (err) {
    return res.status(err.status || 403).json({ error: err.message });
  }
  const b = req.body || {};
  const ids = [
    ...new Set(
      (Array.isArray(b.itemIds) ? b.itemIds : [])
        .map((id) => String(id))
        .filter((id) => /^\d+$/.test(id)),
    ),
  ];
  const purchaseDate = String(b.purchaseDate || "").slice(0, 10);
  if (!ids.length || !/^\d{4}-\d{2}-\d{2}$/.test(purchaseDate)) {
    return res.status(400).json({ error: "Valid item IDs and purchase date are required" });
  }
  if (isOneWeekOldOrOlder(purchaseDate)) {
    return res.status(403).json({ error: ONE_WEEK_MARKETING_LOCK_ERROR });
  }
  const lockCheck = await q(
    "SELECT id, purchase_date FROM (SELECT * FROM public.marketing_list_items WHERE COALESCE(is_deleted, FALSE) = FALSE) marketing_list_items WHERE id = ANY($1::bigint[])",
    [ids],
  );
  if (lockCheck.rows.some((row) => isOneWeekOldOrOlder(row.purchase_date))) {
    return res.status(403).json({ error: ONE_WEEK_MARKETING_LOCK_ERROR });
  }
  const result = await q(
    `UPDATE public.marketing_list_items
        SET purchase_date = $2,
            updated_by = $3,
            updated_at = now()
      WHERE id = ANY($1::bigint[]) AND status='pending'
      RETURNING id, purchase_date`,
    [ids, purchaseDate, req.user?.id || null],
  );
  res.json({
    ok: true,
    updatedCount: result.rowCount,
    purchaseDate,
    itemIds: result.rows.map((row) => row.id),
  });
}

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

export async function sendMarketingListForDate(purchaseDate = nextDayIST()) {
  await ensureMarketingItemCostSchema();
  const items = (
    await q(
      `${itemSelect} WHERE m.status='pending' AND m.purchase_date=$1::date ORDER BY c.name,m.item_name`,
      [purchaseDate],
    )
  ).rows;

  if (!items.length) {
    return {
      skipped: true,
      reason: "No items scheduled for this date",
      date: purchaseDate,
      rows: 0,
      recipients: 0,
    };
  }

  const recipients = (
    await q(
      `SELECT u.email, u.is_disabled
         FROM public.users u
         JOIN public.roles r ON r.id=u.role_id
        WHERE lower(r.name) IN ('manager','admin')
          AND COALESCE(u.is_disabled, false) = false
          AND NULLIF(TRIM(u.email), '') IS NOT NULL
        ORDER BY CASE WHEN lower(r.name)='manager' THEN 1 ELSE 2 END, u.email`,
    )
  ).rows.filter((recipient) => recipient.email && !recipient.is_disabled);

  if (!recipients.length) {
    return {
      skipped: true,
      reason: "No active (non-disabled) manager or admin recipients found",
      date: purchaseDate,
      rows: items.length,
      recipients: 0,
    };
  }

  for (const recipient of recipients) {
    if (!recipient.email || recipient.is_disabled) continue;
    await sendMarketingListEmail(recipient.email, purchaseDate, items);
  }

  return {
    skipped: false,
    reason: `recipients=${recipients.length}; items=${items.length}; date=${purchaseDate}`,
    date: purchaseDate,
    rows: items.length,
    recipients: recipients.length,
  };
}

export async function sendScheduledEmail(req, res) {
  const expected = String(env.marketingListCronSecret || "");
  const supplied = String(req.headers["x-marketing-cron-secret"] || "");
  if (
    !expected ||
    !supplied ||
    expected.length !== supplied.length ||
    !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(supplied))
  ) {
    return res.status(401).json({ error: "Invalid cron secret" });
  }

  const purchaseDate = String(req.body?.date || nextDayIST());
  const key = `marketing-list-email:${purchaseDate}`;
  const started = Date.now();

  const claim = await q(
    `INSERT INTO public.scheduler_job_executions(job_name,scheduled_key,status,started_at)
     VALUES('marketing-list-email',$1,'running',now())
     ON CONFLICT (job_name,scheduled_key) WHERE scheduled_key IS NOT NULL
     DO UPDATE SET status='running',started_at=now(),completed_at=NULL,duration_ms=NULL,error_message=NULL
     WHERE public.scheduler_job_executions.status='failed'
        OR (public.scheduler_job_executions.status='running' AND public.scheduler_job_executions.started_at < now() - INTERVAL '5 minutes')
     RETURNING id`,
    [key],
  );

  if (!claim.rowCount) return res.json({ ok: true, duplicate: true, date: purchaseDate });

  try {
    const result = await sendMarketingListForDate(purchaseDate);
    if (result.skipped) {
      await q(
        "UPDATE public.scheduler_job_executions SET status='skipped',completed_at=now(),duration_ms=$2,error_message=$3 WHERE id=$1",
        [claim.rows[0].id, Date.now() - started, `Recipients: 0 — ${result.reason}`],
      );
      return res.json({
        ok: true,
        status: "skipped",
        reason: "no-items",
        date: purchaseDate,
        itemCount: 0,
        recipientCount: 0,
      });
    }

    await q(
      "UPDATE public.scheduler_job_executions SET status='completed',completed_at=now(),duration_ms=$2,error_message=$3 WHERE id=$1",
      [claim.rows[0].id, Date.now() - started, `Recipients: ${Number(result.recipients || 0)}`],
    );
    res.json({
      ok: true,
      status: "completed",
      date: purchaseDate,
      itemCount: result.rows,
      recipientCount: result.recipients,
    });
  } catch (error) {
    await q(
      "UPDATE public.scheduler_job_executions SET status='failed',completed_at=now(),duration_ms=$2,error_message=$3 WHERE id=$1",
      [
        claim.rows[0].id,
        Date.now() - started,
        `Recipients: 0 — ${String(error?.message || error).slice(0, 1980)}`,
      ],
    );
    throw error;
  }
}

let weeklyAcceptancesTableReadyPromise = null;

async function ensureWeeklyAcceptancesTable() {
  if (!weeklyAcceptancesTableReadyPromise) {
    weeklyAcceptancesTableReadyPromise = q(
      `CREATE TABLE IF NOT EXISTS public.marketing_weekly_alert_acceptances (
        user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
        week_start DATE NOT NULL,
        location_key VARCHAR(50) NOT NULL DEFAULT '',
        item_key VARCHAR(250) NOT NULL,
        accepted_qty NUMERIC(14,4) NOT NULL DEFAULT 0,
        accepted_count INTEGER NOT NULL DEFAULT 0,
        accepted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (user_id, week_start, location_key, item_key)
      );
      ALTER TABLE public.marketing_weekly_alert_acceptances ADD COLUMN IF NOT EXISTS accepted_qty NUMERIC(14,4) NOT NULL DEFAULT 0;
      ALTER TABLE public.marketing_weekly_alert_acceptances ADD COLUMN IF NOT EXISTS accepted_count INTEGER NOT NULL DEFAULT 0;`,
    ).catch((err) => {
      weeklyAcceptancesTableReadyPromise = null;
      console.error("Failed to ensure marketing_weekly_alert_acceptances", err);
    });
  }
  await weeklyAcceptancesTableReadyPromise;
}

export async function listWeeklyAlertAcceptances(req, res) {
  await ensureWeeklyAcceptancesTable();
  const weekStart = String(req.query.weekStart || "").slice(0, 10);
  const locationKey = /^\d+$/.test(String(req.query.locationId || "").trim())
    ? String(req.query.locationId).trim()
    : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStart)) {
    return res.json({ acceptedKeys: [], acceptances: {} });
  }
  const result = await q(
    `SELECT item_key, accepted_qty, accepted_count
       FROM public.marketing_weekly_alert_acceptances
      WHERE user_id = $1
        AND week_start = $2::date
        AND location_key = $3`,
    [req.user.id, weekStart, locationKey],
  );
  const acceptances = {};
  const acceptedKeys = [];
  for (const row of result.rows || []) {
    const key = String(row.item_key || "");
    if (!key) continue;
    acceptedKeys.push(key);
    acceptances[key] = {
      acceptedQty: Number(row.accepted_qty || 0),
      acceptedCount: Number(row.accepted_count || 0),
    };
  }
  return res.json({ acceptedKeys, acceptances });
}

export async function acceptWeeklyAlert(req, res) {
  await ensureWeeklyAcceptancesTable();
  const weekStart = String(req.body?.weekStart || "").slice(0, 10);
  const locationKey = /^\d+$/.test(String(req.body?.locationId || "").trim())
    ? String(req.body.locationId).trim()
    : "";
  const itemKey = String(req.body?.itemKey || "")
    .trim()
    .slice(0, 250);
  const acceptedQty = Math.max(0, Number(req.body?.acceptedQty || 0));
  const acceptedCount = Math.max(0, Number.parseInt(req.body?.acceptedCount, 10) || 0);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStart) || !itemKey) {
    return res.status(400).json({ error: "weekStart and itemKey are required" });
  }
  await q(
    `INSERT INTO public.marketing_weekly_alert_acceptances (user_id, week_start, location_key, item_key, accepted_qty, accepted_count, accepted_at)
     VALUES ($1, $2::date, $3, $4, $5, $6, now())
     ON CONFLICT (user_id, week_start, location_key, item_key)
     DO UPDATE SET accepted_qty = EXCLUDED.accepted_qty, accepted_count = EXCLUDED.accepted_count, accepted_at = now()`,
    [req.user.id, weekStart, locationKey, itemKey, acceptedQty, acceptedCount],
  );
  return res.json({ ok: true, itemKey, acceptedQty, acceptedCount });
}
