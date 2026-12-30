/**
 * @file backend/src/services/deltaSyncService.js
 * @description Monotonic cursor-based delta sync service returning only rows inserted, updated,
 * or soft-deleted (is_deleted = TRUE tombstones) since the client's last cursor timestamp.
 * @exports getSyncDelta
 */

import { q } from "../db/index.js";

function parseSinceTimestamp(raw) {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;
  const dt = new Date(trimmed);
  if (Number.isNaN(dt.getTime())) return null;
  return dt.toISOString();
}

function splitUpsertsAndTombstones(rows = []) {
  const upserts = [];
  const tombstones = [];
  for (const row of rows) {
    if (row?.is_deleted) {
      tombstones.push(Number(row.id));
    } else {
      upserts.push(row);
    }
  }
  return { upserts, tombstones };
}

export async function getSyncDelta({ since = null, limit = 500 } = {}) {
  const parsedSince = parseSinceTimestamp(since);
  const safeLimit = Math.min(Math.max(Number(limit) || 500, 1), 2000);

  // Capture monotonic server timestamp BEFORE querying so no concurrent write is missed
  const cursorRes = await q(`SELECT now()::timestamptz AS server_time`);
  const cursor = new Date(cursorRes.rows[0].server_time).toISOString();

  if (!parsedSince) {
    return {
      mode: "cursor_init",
      cursor,
      since: null,
      hasChanges: false,
      totalChanges: 0,
      tables: {
        expenses: { upserts: [], tombstones: [] },
        marketing_list_items: { upserts: [], tombstones: [] },
        inventory_balances: { upserts: [], tombstones: [] },
        inventory_transactions: { upserts: [], tombstones: [] },
        food_chart_entries: { upserts: [], tombstones: [] },
      },
    };
  }

  const [expRes, mktRes, balRes, txnRes, dietRes] = await Promise.all([
    q(
      `SELECT e.id,
              e.expense_date::text AS expense_date,
              e.category_id,
              c.name AS category_name,
              e.item_id,
              i.name AS item_name,
              e.other_item,
              e.quantity::float8 AS quantity,
              e.unit_id,
              u.name AS unit_name,
              e.total_cost::float8 AS total_cost,
              e.expense_type,
              e.comment,
              e.proof_key,
              e.location_id,
              ml.name AS location_name,
              e.created_by,
              e.updated_by,
              e.created_at,
              e.updated_at,
              COALESCE(e.is_deleted, FALSE) AS is_deleted,
              e.deleted_at
         FROM public.expenses e
         LEFT JOIN public.categories c ON c.id = e.category_id
         LEFT JOIN public.items i ON i.id = e.item_id
         LEFT JOIN public.units u ON u.id = e.unit_id
         LEFT JOIN public.marketing_locations ml ON ml.id = e.location_id
        WHERE GREATEST(
                COALESCE(e.updated_at, e.created_at),
                COALESCE(e.deleted_at, '-infinity'::timestamptz)
              ) > $1::timestamptz
        ORDER BY GREATEST(
                COALESCE(e.updated_at, e.created_at),
                COALESCE(e.deleted_at, '-infinity'::timestamptz)
              ) ASC, e.id ASC
        LIMIT $2`,
      [parsedSince, safeLimit],
    ),
    q(
      `SELECT m.id,
              m.category_id,
              c.name AS category_name,
              m.item_id,
              m.item_name,
              m.quantity::float8 AS quantity,
              m.unit_id,
              u.name AS unit_name,
              m.approximate_cost::float8 AS approximate_cost,
              m.purchase_date::text AS purchase_date,
              m.location_id,
              ml.name AS location_name,
              m.status,
              m.expense_id,
              m.expense_price::float8 AS expense_price,
              m.purchased_quantity::float8 AS purchased_quantity,
              m.purchased_unit_id,
              m.created_by,
              m.updated_by,
              m.created_at,
              m.updated_at,
              COALESCE(m.is_deleted, FALSE) AS is_deleted,
              m.deleted_at
         FROM public.marketing_list_items m
         LEFT JOIN public.categories c ON c.id = m.category_id
         LEFT JOIN public.units u ON u.id = m.unit_id
         LEFT JOIN public.marketing_locations ml ON ml.id = m.location_id
        WHERE GREATEST(
                COALESCE(m.updated_at, m.created_at),
                COALESCE(m.deleted_at, '-infinity'::timestamptz)
              ) > $1::timestamptz
        ORDER BY GREATEST(
                COALESCE(m.updated_at, m.created_at),
                COALESCE(m.deleted_at, '-infinity'::timestamptz)
              ) ASC, m.id ASC
        LIMIT $2`,
      [parsedSince, safeLimit],
    ),
    q(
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
              b.updated_by,
              b.updated_at,
              FALSE AS is_deleted
         FROM public.inventory_balances b
         LEFT JOIN public.items i ON i.id = b.item_id
         LEFT JOIN public.categories c ON c.id = i.category_id
         LEFT JOIN public.units u ON u.id = b.unit_id
         LEFT JOIN public.marketing_locations ml ON ml.id = b.location_id
        WHERE b.updated_at > $1::timestamptz
        ORDER BY b.updated_at ASC, b.id ASC
        LIMIT $2`,
      [parsedSince, safeLimit],
    ),
    q(
      `SELECT t.id,
              t.location_id,
              ml.name AS location_name,
              t.item_id,
              i.name AS item_name,
              t.txn_type,
              t.quantity::float8 AS quantity,
              t.unit_id,
              u.name AS unit_name,
              t.source_type,
              t.source_id,
              t.txn_date::text AS txn_date,
              t.notes,
              t.created_by,
              t.updated_by,
              t.created_at,
              t.updated_at,
              COALESCE(t.is_deleted, FALSE) AS is_deleted,
              t.deleted_at
         FROM public.inventory_transactions t
         LEFT JOIN public.items i ON i.id = t.item_id
         LEFT JOIN public.units u ON u.id = t.unit_id
         LEFT JOIN public.marketing_locations ml ON ml.id = t.location_id
        WHERE GREATEST(
                COALESCE(t.updated_at, t.created_at),
                COALESCE(t.deleted_at, '-infinity'::timestamptz)
              ) > $1::timestamptz
        ORDER BY GREATEST(
                COALESCE(t.updated_at, t.created_at),
                COALESCE(t.deleted_at, '-infinity'::timestamptz)
              ) ASC, t.id ASC
        LIMIT $2`,
      [parsedSince, safeLimit],
    ),
    q(
      `SELECT f.id,
              f.user_id,
              f.chart_date::text AS chart_date,
              f.meal,
              f.recipe_id,
              f.recipe_name,
              f.recipe_snapshot,
              f.sort_order,
              f.location_id,
              ml.name AS location_name,
              f.created_at,
              f.updated_at,
              COALESCE(f.is_deleted, FALSE) AS is_deleted,
              f.deleted_at
         FROM public.food_chart_entries f
         LEFT JOIN public.marketing_locations ml ON ml.id = f.location_id
        WHERE GREATEST(
                COALESCE(f.updated_at, f.created_at),
                COALESCE(f.deleted_at, '-infinity'::timestamptz)
              ) > $1::timestamptz
        ORDER BY GREATEST(
                COALESCE(f.updated_at, f.created_at),
                COALESCE(f.deleted_at, '-infinity'::timestamptz)
              ) ASC, f.id ASC
        LIMIT $2`,
      [parsedSince, safeLimit],
    ),
  ]);

  const tables = {
    expenses: splitUpsertsAndTombstones(expRes.rows),
    marketing_list_items: splitUpsertsAndTombstones(mktRes.rows),
    inventory_balances: splitUpsertsAndTombstones(balRes.rows),
    inventory_transactions: splitUpsertsAndTombstones(txnRes.rows),
    food_chart_entries: splitUpsertsAndTombstones(dietRes.rows),
  };

  const totalChanges = Object.values(tables).reduce(
    (acc, t) => acc + t.upserts.length + t.tombstones.length,
    0,
  );

  return {
    mode: "delta",
    cursor,
    since: parsedSince,
    hasChanges: totalChanges > 0,
    totalChanges,
    tables,
  };
}
