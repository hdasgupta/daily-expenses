/**
 * @file backend/src/services/inventory/inventoryTransactionsList.js
 * @description Paginated inventory transaction listing with unit normalization.
 */

import { q } from "../../db/index.js";
import {
  convertQty,
  ensureInventorySchema,
  formatSmallMovementUnit,
} from "./inventoryUnitsAndSchema.js";

export async function listInventoryTransactions({
  locationId = "",
  categoryId = "",
  itemId = "",
  txnType = "",
  txnDate = "",
  limit = 500,
  includeGlobal = true,
  page = null,
  pageSize = null,
  search = "",
  sortCol = "txn_date",
  sortDir = "desc",
}) {
  await ensureInventorySchema();
  const cleanLoc = /^\d+$/.test(String(locationId || "").trim()) ? String(locationId).trim() : "";
  const cleanCat = /^\d+$/.test(String(categoryId || "").trim()) ? String(categoryId).trim() : "";
  const cleanItem = /^\d+$/.test(String(itemId || "").trim()) ? String(itemId).trim() : "";
  const cleanType = ["stock_in", "stock_out", "adjustment"].includes(String(txnType || "").trim())
    ? String(txnType).trim()
    : "";
  const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test(String(txnDate || "").trim())
    ? String(txnDate).trim()
    : "";
  const cleanSearch = String(search || "").trim();
  const dir = String(sortDir || "").toLowerCase() === "asc" ? "ASC" : "DESC";
  const orderMap = {
    txn_date: `t.txn_date ${dir}, t.id ${dir}`,
    item_name: `LOWER(i.name) ${dir}, t.id ${dir}`,
    txn_type: `t.txn_type ${dir}, t.txn_date DESC, t.id DESC`,
    quantity: `t.quantity ${dir}, t.id ${dir}`,
    source_type: `LOWER(t.source_type) ${dir}, t.id ${dir}`,
  };
  const orderSql = orderMap[sortCol] || orderMap.txn_date;
  const searchPattern = cleanSearch ? `%${cleanSearch}%` : "";

  const isPaginated = page !== null && page !== undefined && String(page) !== "";
  if (!isPaginated) {
    const safeLimit = Math.min(500, Math.max(10, Number(limit) || 500));
    const res = await q(
      `SELECT t.id,
              t.location_id,
              ml.name AS location_name,
              t.item_id,
              i.name AS item_name,
              c.name AS category_name,
              t.txn_type,
              t.quantity::float8 AS quantity,
              t.unit_id,
              u.name AS unit_name,
              t.source_type,
              t.source_id,
              t.txn_date::text AS txn_date,
              t.notes,
              t.food_timing,
              t.recipe_name,
              usr.full_name AS created_by_name,
              t.created_at
         FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) t
         JOIN public.items i ON i.id = t.item_id
         JOIN public.categories c ON c.id = i.category_id
         LEFT JOIN public.units u ON u.id = t.unit_id
         LEFT JOIN public.marketing_locations ml ON ml.id = t.location_id
         LEFT JOIN public.users usr ON usr.id = t.created_by
        WHERE COALESCE(c.show_in_inventory, true) = true
          AND COALESCE(i.show_in_inventory, true) = true
          AND ($1 = '' OR t.location_id = NULLIF($1, '')::bigint OR ($5::boolean AND t.location_id IS NULL))
          AND ($2 = '' OR t.item_id = NULLIF($2, '')::bigint)
          AND ($3 = '' OR t.txn_type = $3)
          AND ($6 = '' OR t.txn_date = $6::date)
        ORDER BY ${orderSql}
        LIMIT $4`,
      [cleanLoc, cleanItem, cleanType, safeLimit, Boolean(includeGlobal), cleanDate],
    );
    return (res.rows || []).map((row) => {
      const fmt = formatSmallMovementUnit(row.quantity, row.unit_name);
      return {
        ...row,
        quantity: fmt.quantity,
        unit_name: fmt.unitName,
      };
    });
  }

  const safePageSize = Math.min(100000, Math.max(5, Number(pageSize) || 10));
  const safePage = Math.max(1, Number(page) || 1);
  const offset = (safePage - 1) * safePageSize;
  const baseWhere = `
      WHERE COALESCE(c.show_in_inventory, true) = true
        AND COALESCE(i.show_in_inventory, true) = true
        AND ($1 = '' OR t.location_id = NULLIF($1, '')::bigint OR ($3::boolean AND t.location_id IS NULL))
        AND ($2 = '' OR t.item_id = NULLIF($2, '')::bigint)
        AND (
          $4 = ''
          OR i.name ILIKE $4
          OR c.name ILIKE $4
          OR COALESCE(t.notes, '') ILIKE $4
          OR COALESCE(t.source_type, '') ILIKE $4
          OR COALESCE(t.recipe_name, '') ILIKE $4
        )
        AND ($5 = '' OR i.category_id = NULLIF($5, '')::bigint)
        AND ($6 = '' OR t.txn_date = $6::date)`;

  const [rowsRes, countRes, typeCountsRes, stockOutRowsRes, approxRes, expApproxRes] =
    await Promise.all([
      q(
        `SELECT t.id,
              t.location_id,
              ml.name AS location_name,
              t.item_id,
              i.name AS item_name,
              c.name AS category_name,
              t.txn_type,
              t.quantity::float8 AS quantity,
              t.unit_id,
              u.name AS unit_name,
              t.source_type,
              t.source_id,
              t.txn_date::text AS txn_date,
              t.notes,
              t.food_timing,
              t.recipe_name,
              usr.full_name AS created_by_name,
              t.created_at
         FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) t
         JOIN public.items i ON i.id = t.item_id
         JOIN public.categories c ON c.id = i.category_id
         LEFT JOIN public.units u ON u.id = t.unit_id
         LEFT JOIN public.marketing_locations ml ON ml.id = t.location_id
         LEFT JOIN public.users usr ON usr.id = t.created_by
        ${baseWhere}
          AND ($7 = '' OR t.txn_type = $7)
        ORDER BY ${orderSql}
        LIMIT $8 OFFSET $9`,
        [
          cleanLoc,
          cleanItem,
          Boolean(includeGlobal),
          searchPattern,
          cleanCat,
          cleanDate,
          cleanType,
          safePageSize,
          offset,
        ],
      ),
      q(
        `SELECT COUNT(*)::int AS total
         FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) t
         JOIN public.items i ON i.id = t.item_id
         JOIN public.categories c ON c.id = i.category_id
        ${baseWhere}
          AND ($7 = '' OR t.txn_type = $7)`,
        [
          cleanLoc,
          cleanItem,
          Boolean(includeGlobal),
          searchPattern,
          cleanCat,
          cleanDate,
          cleanType,
        ],
      ),
      q(
        `SELECT t.txn_type, COUNT(*)::int AS cnt
         FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) t
         JOIN public.items i ON i.id = t.item_id
         JOIN public.categories c ON c.id = i.category_id
        ${baseWhere}
        GROUP BY t.txn_type`,
        [cleanLoc, cleanItem, Boolean(includeGlobal), searchPattern, cleanCat, cleanDate],
      ),
      q(
        `SELECT t.item_id,
              t.quantity::float8 AS quantity,
              t.unit_id,
              u.name AS unit_name
         FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) t
         JOIN public.items i ON i.id = t.item_id
         JOIN public.categories c ON c.id = i.category_id
         LEFT JOIN public.units u ON u.id = t.unit_id
        ${baseWhere}
          AND t.txn_type = 'stock_out'`,
        [cleanLoc, cleanItem, Boolean(includeGlobal), searchPattern, cleanCat, cleanDate],
      ),
      q(
        `SELECT DISTINCT ON (m.item_id)
              m.item_id,
              COALESCE(NULLIF(m.approximate_cost, 0), NULLIF(e.total_cost, 0))::float8 AS approx_cost,
              COALESCE(NULLIF(m.quantity, 0), NULLIF(m.purchased_quantity, 0), NULLIF(e.quantity, 0))::float8 AS qty,
              COALESCE(m.unit_id, m.purchased_unit_id, e.unit_id) AS unit_id,
              COALESCE(u.name, pu.name, eu.name) AS unit_name
         FROM (SELECT * FROM public.marketing_list_items WHERE COALESCE(is_deleted, FALSE) = FALSE) m
         LEFT JOIN (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e ON e.id = m.expense_id
         LEFT JOIN public.units u ON u.id = m.unit_id
         LEFT JOIN public.units pu ON pu.id = m.purchased_unit_id
         LEFT JOIN public.units eu ON eu.id = e.unit_id
        WHERE m.status = 'purchased'
          AND m.item_id IS NOT NULL
          AND COALESCE(NULLIF(m.approximate_cost, 0), NULLIF(e.total_cost, 0), 0) > 0
        ORDER BY m.item_id,
                 (COALESCE(NULLIF(m.quantity, 0), NULLIF(m.purchased_quantity, 0), NULLIF(e.quantity, 0), 0) > 0) DESC,
                 m.purchase_date DESC,
                 m.updated_at DESC,
                 m.id DESC`,
      ).catch(() => ({ rows: [] })),
      q(
        `SELECT DISTINCT ON (e.item_id)
              e.item_id,
              e.total_cost::float8 AS approx_cost,
              e.quantity::float8 AS qty,
              e.unit_id,
              u.name AS unit_name
         FROM (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e
         LEFT JOIN public.units u ON u.id = e.unit_id
        WHERE e.item_id IS NOT NULL
          AND COALESCE(e.total_cost, 0) > 0
          AND COALESCE(e.quantity, 0) > 0
        ORDER BY e.item_id, e.expense_date DESC, e.id DESC`,
      ).catch(() => ({ rows: [] })),
    ]);

  const counts = { stock_in: 0, stock_out: 0, adjustment: 0 };
  for (const r of typeCountsRes.rows || []) {
    if (Object.prototype.hasOwnProperty.call(counts, r.txn_type)) {
      counts[r.txn_type] = Number(r.cnt || 0);
    }
  }

  const approxByItemId = new Map();
  for (const row of approxRes?.rows || []) {
    const itemId = String(row.item_id || "");
    const approxCost = Number(row.approx_cost || 0);
    const qty = Number(row.qty || 0);
    if (itemId && approxCost > 0 && qty > 0) {
      approxByItemId.set(itemId, {
        unitPrice: approxCost / qty,
        unitId: row.unit_id || null,
        unitName: row.unit_name || "",
      });
    }
  }
  for (const row of expApproxRes?.rows || []) {
    const itemId = String(row.item_id || "");
    if (!itemId || approxByItemId.has(itemId)) continue;
    const approxCost = Number(row.approx_cost || 0);
    const qty = Number(row.qty || 0);
    if (approxCost > 0 && qty > 0) {
      approxByItemId.set(itemId, {
        unitPrice: approxCost / qty,
        unitId: row.unit_id || null,
        unitName: row.unit_name || "",
      });
    }
  }

  let stockOutTotalCost = 0;
  let stockOutPricedCount = 0;
  const stockOutRows = stockOutRowsRes?.rows || [];
  for (const row of stockOutRows) {
    const pInfo = approxByItemId.get(String(row.item_id || ""));
    if (!pInfo) continue;
    const converted = convertQty(
      row.quantity,
      row.unit_id,
      row.unit_name,
      pInfo.unitId,
      pInfo.unitName,
    );
    if (converted === null) continue;
    stockOutTotalCost += converted * pInfo.unitPrice;
    stockOutPricedCount += 1;
  }

  return {
    rows: (rowsRes.rows || []).map((row) => {
      const fmt = formatSmallMovementUnit(row.quantity, row.unit_name);
      return {
        ...row,
        quantity: fmt.quantity,
        unit_name: fmt.unitName,
      };
    }),
    total: Number(countRes.rows?.[0]?.total || 0),
    counts,
    stockOutSummary: {
      totalCost: Math.round(stockOutTotalCost * 100) / 100,
      pricedCount: stockOutPricedCount,
      totalCount: stockOutRows.length,
    },
  };
}

