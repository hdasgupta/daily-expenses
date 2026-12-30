/**
 * @file backend/src/services/inventory/inventoryBalances.js
 * @description Inventory balance listing and reorder-level updates with field-level conflict merge.
 */

import { q } from "../../db/index.js";
import { resolveFieldLevelMerge } from "../../utils/conflictMerge.js";
import { ensureInventorySchema } from "./inventoryUnitsAndSchema.js";

export async function listInventoryBalances({
  locationId = "",
  categoryId = "",
  search = "",
  lowStockOnly = false,
  statusTab = "",
  stockLocationTab = "",
  page = null,
  pageSize = null,
  sortCol = "item_name",
  sortDir = "asc",
}) {
  await ensureInventorySchema();
  const cleanLoc = /^\d+$/.test(String(locationId || "").trim()) ? String(locationId).trim() : "";
  const cleanCat = /^\d+$/.test(String(categoryId || "").trim()) ? String(categoryId).trim() : "";
  const cleanSearch = String(search || "")
    .trim()
    .toLowerCase();

  const res = await q(
    `SELECT b.id,
            b.location_id,
            ml.name AS location_name,
            b.item_id,
            i.name AS item_name,
            i.category_id,
            c.name AS category_name,
            b.unit_id,
            u.name AS unit_name,
            b.quantity_on_hand::float8 AS quantity_on_hand,
            b.reorder_level::float8 AS reorder_level,
            COALESCE(b.is_pinned, false) AS is_pinned,
            b.pinned_at,
            b.updated_at,
            (
              SELECT MAX(t.txn_date)
                FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) t
               WHERE t.item_id = b.item_id
                 AND (b.location_id IS NULL OR t.location_id = b.location_id)
                 AND t.txn_type = 'stock_out'
            ) AS last_stock_out_date,
            (
              SELECT MAX(t.txn_date)
                FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) t
               WHERE t.item_id = b.item_id
                 AND (b.location_id IS NULL OR t.location_id = b.location_id)
                 AND t.txn_type = 'stock_in'
            ) AS last_stock_in_date,
            CURRENT_DATE AS today_date
       FROM public.inventory_balances b
       JOIN public.items i ON i.id = b.item_id
       JOIN public.categories c ON c.id = i.category_id
       LEFT JOIN public.units u ON u.id = b.unit_id
       LEFT JOIN public.marketing_locations ml ON ml.id = b.location_id
      WHERE COALESCE(c.show_in_inventory, true) = true
        AND COALESCE(i.show_in_inventory, true) = true
        AND ($1 = '' OR b.location_id = NULLIF($1, '')::bigint)
        AND ($2 = '' OR i.category_id = NULLIF($2, '')::bigint)
        AND (
          $3 = ''
          OR LOWER(i.name) LIKE ('%' || $3 || '%')
          OR LOWER(c.name) LIKE ('%' || $3 || '%')
        )
      ORDER BY
        COALESCE(b.is_pinned, false) DESC,
        CASE
          WHEN b.quantity_on_hand <= 0 THEN 0
          WHEN b.reorder_level > 0 AND b.quantity_on_hand <= b.reorder_level THEN 1
          ELSE 2
        END ASC,
        LOWER(i.name) ASC,
        b.id ASC`,
    [cleanLoc, cleanCat, cleanSearch],
  );

  const EXPIRY_WARN_DAYS = 7;
  const EXPIRY_CRITICAL_DAYS = 21;
  const parseYmdUtc = (val) => {
    if (!val) return null;
    const str = val instanceof Date ? val.toISOString().slice(0, 10) : String(val).slice(0, 10);
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str);
    if (!m) return null;
    return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  };

  const allRows = (res.rows || []).map((row) => {
    const qty = Number(row.quantity_on_hand || 0);
    const reorder = Number(row.reorder_level || 0);
    const status =
      qty <= 0 ? "out_of_stock" : reorder > 0 && qty <= reorder ? "low_stock" : "in_stock";
    const lastOutStr = row.last_stock_out_date ? String(row.last_stock_out_date).slice(0, 10) : null;
    const lastInStr = row.last_stock_in_date ? String(row.last_stock_in_date).slice(0, 10) : null;
    const todayMs = parseYmdUtc(row.today_date) ?? Date.now();
    const refMs =
      parseYmdUtc(lastOutStr) ??
      parseYmdUtc(lastInStr) ??
      (row.updated_at ? parseYmdUtc(new Date(row.updated_at)) : null);
    const daysWithoutStockOut =
      qty > 0 && refMs !== null ? Math.max(0, Math.floor((todayMs - refMs) / 86400000)) : 0;
    const isStaleExpiryAlert = qty > 0 && daysWithoutStockOut >= EXPIRY_WARN_DAYS;
    const expiryAlertLevel = !isStaleExpiryAlert
      ? null
      : daysWithoutStockOut >= EXPIRY_CRITICAL_DAYS
        ? "critical"
        : "warning";

    return {
      ...row,
      quantity_on_hand: Math.round(qty * 1000) / 1000,
      reorder_level: Math.round(reorder * 1000) / 1000,
      status,
      last_stock_out_date: lastOutStr,
      last_stock_in_date: lastInStr,
      days_without_stock_out: daysWithoutStockOut,
      is_stale_expiry_alert: isStaleExpiryAlert,
      expiry_alert_level: expiryAlertLevel,
    };
  });

  const inStockList = allRows.filter((r) => r.status === "in_stock");
  const lowStockList = allRows.filter((r) => r.status === "low_stock");
  const outOfStockList = allRows.filter((r) => r.status === "out_of_stock");
  const staleExpiryList = allRows
    .filter((r) => r.is_stale_expiry_alert)
    .sort((a, b) => b.days_without_stock_out - a.days_without_stock_out);

  const summary = {
    totalTracked: allRows.length,
    inStockCount: inStockList.length,
    lowStockCount: lowStockList.length,
    outOfStockCount: outOfStockList.length,
    staleExpiryCount: staleExpiryList.length,
    staleExpiryItems: staleExpiryList.slice(0, 12).map((r) => ({
      id: r.id,
      item_id: r.item_id,
      item_name: r.item_name,
      location_name: r.location_name || "All",
      days_without_stock_out: r.days_without_stock_out,
      last_stock_out_date: r.last_stock_out_date,
      expiry_alert_level: r.expiry_alert_level,
      quantity_on_hand: r.quantity_on_hand,
      unit_name: r.unit_name,
    })),
  };

  const isPaginated = page !== null && page !== undefined && String(page) !== "";
  if (!isPaginated) {
    const filteredRows = lowStockOnly
      ? allRows.filter((r) => r.status === "low_stock" || r.status === "out_of_stock")
      : statusTab === "in_stock"
        ? inStockList
        : statusTab === "out_of_stock"
          ? outOfStockList
          : statusTab === "low_stock"
            ? lowStockList
            : allRows;
    return { rows: filteredRows, summary };
  }

  const statusBase =
    statusTab === "all"
      ? allRows
      : statusTab === "in_stock"
        ? inStockList
        : statusTab === "out_of_stock"
          ? outOfStockList
          : lowStockList;

  const locationCounts = {};
  for (const r of statusBase) {
    const key = String(r.location_id || "");
    locationCounts[key] = (locationCounts[key] || 0) + 1;
  }

  const cleanStockLoc = /^\d+$/.test(String(stockLocationTab || "").trim())
    ? String(stockLocationTab).trim()
    : "";
  const locFiltered = cleanStockLoc
    ? statusBase.filter((r) => String(r.location_id || "") === cleanStockLoc)
    : statusBase;

  const dir = String(sortDir || "").toLowerCase() === "desc" ? -1 : 1;
  const sorted = [...locFiltered].sort((a, b) => {
    const pinDiff = (b.is_pinned ? 1 : 0) - (a.is_pinned ? 1 : 0);
    if (pinDiff !== 0) return pinDiff;
    if (sortCol === "status") {
      const statusRank = { in_stock: 0, low_stock: 1, out_of_stock: 2 };
      const ra = statusRank[a.status] ?? 99;
      const rb = statusRank[b.status] ?? 99;
      if (ra !== rb) return (ra - rb) * dir;
      return String(a.item_name || "").localeCompare(String(b.item_name || ""));
    }
    if (sortCol === "quantity_on_hand" || sortCol === "reorder_level") {
      return (Number(a[sortCol] || 0) - Number(b[sortCol] || 0)) * dir;
    }
    const va = String(a[sortCol] || "").toLowerCase();
    const vb = String(b[sortCol] || "").toLowerCase();
    return va.localeCompare(vb) * dir;
  });

  const safePageSize = Math.min(100000, Math.max(5, Number(pageSize) || 10));
  const safePage = Math.max(1, Number(page) || 1);
  const startIdx = (safePage - 1) * safePageSize;
  const pagedRows = sorted.slice(startIdx, startIdx + safePageSize);

  const itemStockLookup = {};
  for (const r of allRows) {
    const idKey = String(r.item_id || "");
    if (!idKey) continue;
    const qty = Number(r.quantity_on_hand || 0);
    const reorder = Number(r.reorder_level || 0);
    if (!itemStockLookup[idKey]) {
      itemStockLookup[idKey] = {
        qty,
        reorderLevel: reorder,
        unitName: r.unit_name || "",
        status: r.status || "in_stock",
      };
    } else {
      itemStockLookup[idKey].qty += qty;
      if (reorder > itemStockLookup[idKey].reorderLevel) {
        itemStockLookup[idKey].reorderLevel = reorder;
      }
      const totalQty = itemStockLookup[idKey].qty;
      const maxReorder = itemStockLookup[idKey].reorderLevel;
      itemStockLookup[idKey].status =
        totalQty <= 0
          ? "out_of_stock"
          : maxReorder > 0 && totalQty <= maxReorder
            ? "low_stock"
            : "in_stock";
    }
  }

  return {
    rows: pagedRows,
    total: sorted.length,
    statusBaseCount: statusBase.length,
    summary,
    locationCounts,
    itemStockLookup,
  };
}


export async function updateReorderLevel({
  locationId = null,
  itemId,
  unitId = null,
  reorderLevel,
  userId = null,
  conflictMeta = null,
}) {
  await ensureInventorySchema();
  const cleanLoc = /^\d+$/.test(String(locationId || "").trim()) ? Number(locationId) : null;
  const cleanItem = /^\d+$/.test(String(itemId || "").trim()) ? Number(itemId) : null;
  const cleanUnit = /^\d+$/.test(String(unitId || "").trim()) ? Number(unitId) : null;
  const numReorder = Math.max(0, Number(reorderLevel) || 0);
  if (!cleanItem) {
    const err = new Error("Valid item is required.");
    err.status = 400;
    throw err;
  }

  const existing = cleanLoc
    ? await q(
        `SELECT id, reorder_level, unit_id, updated_at FROM public.inventory_balances WHERE location_id = $1::bigint AND item_id = $2::bigint LIMIT 1`,
        [cleanLoc, cleanItem],
      )
    : await q(
        `SELECT id, reorder_level, unit_id, updated_at FROM public.inventory_balances WHERE location_id IS NULL AND item_id = $1::bigint LIMIT 1`,
        [cleanItem],
      );

  if (existing.rowCount > 0) {
    const merge = resolveFieldLevelMerge({
      currentRow: existing.rows[0],
      incoming: {
        reorderLevel: numReorder,
        unitId: cleanUnit,
      },
      conflictMeta,
      fieldMap: [
        { payloadKey: "reorderLevel", dbKey: "reorder_level" },
        { payloadKey: "unitId", dbKey: "unit_id" },
      ],
    });
    const mergedReorder = Math.max(0, Number(merge.values.reorderLevel) || 0);
    const mergedUnit = /^\d+$/.test(String(merge.values.unitId || "").trim())
      ? Number(merge.values.unitId)
      : null;
    const res = await q(
      `UPDATE public.inventory_balances
          SET reorder_level = $2,
              unit_id = COALESCE(unit_id, $3),
              updated_by = $4,
              updated_at = now()
        WHERE id = $1
        RETURNING *`,
      [existing.rows[0].id, mergedReorder, mergedUnit, userId],
    );
    return {
      ...res.rows[0],
      conflictMerged: merge.conflictMerged,
      preservedServerFields: merge.preservedServerFields,
      appliedClientFields: merge.appliedClientFields,
    };
  }

  const res = await q(
    `INSERT INTO public.inventory_balances (location_id, item_id, unit_id, quantity_on_hand, reorder_level, updated_by)
     VALUES ($1, $2, $3, 0, $4, $5)
     RETURNING *`,
    [cleanLoc, cleanItem, cleanUnit, numReorder, userId],
  );
  return res.rows[0];
}

