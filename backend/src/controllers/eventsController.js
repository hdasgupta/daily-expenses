/**
 * @file backend/src/controllers/eventsController.js
 * @description Admin-only Events API that scans existing transaction tables
 * (marketing_list_items, expenses, inventory_transactions, food_chart_entries) directly with no extra table.
 * @exports listEvents
 */

import { pool } from "../db/index.js";

export async function listEvents(req, res, next) {
  try {
    const { userId, date, locationId, action } = req.query || {};
    const rawLimit = Number(req.query?.limit || 300);
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 1000) : 300;

    const filterUserId = userId && /^\d+$/.test(String(userId)) ? Number(userId) : null;
    const filterDate = date && /^\d{4}-\d{2}-\d{2}$/.test(String(date)) ? String(date) : null;
    const filterLocationId =
      locationId && /^\d+$/.test(String(locationId)) ? Number(locationId) : null;
    const filterAction =
      action && ["ADD", "MODIFY", "DELETE"].includes(String(action).toUpperCase())
        ? String(action).toUpperCase()
        : null;

    const params = [];
    const bind = (val) => {
      params.push(val);
      return `$${params.length}`;
    };

    const userCond = (col) => (filterUserId ? `AND ${col} = ${bind(filterUserId)}` : "");
    const dateCond = (col) => (filterDate ? `AND ${col} = ${bind(filterDate)}` : "");
    const locCond = (col) => (filterLocationId ? `AND ${col} = ${bind(filterLocationId)}` : "");

    const sql = `
      WITH combined AS (
        -- 1. Marketing List Items
        SELECT
          ('ml-' || m.id || '-' || CASE WHEN m.status = 'removed' THEN 'del' WHEN m.updated_at > m.created_at + interval '1 second' THEN 'mod' ELSE 'add' END) AS id,
          m.purchase_date::text AS event_date,
          COALESCE(m.updated_by, m.created_by) AS user_id,
          u.full_name AS username,
          r.name AS role,
          m.location_id AS location_id,
          loc.name AS location_name,
          CASE
            WHEN m.status = 'removed' THEN 'DELETE'
            WHEN m.updated_at > m.created_at + interval '1 second' THEN 'MODIFY'
            ELSE 'ADD'
          END AS action,
          'marketing_list_items' AS table_name,
          m.id::text AS record_id,
          (m.item_name || COALESCE(' (' || m.quantity || ')', '') || ' — status: ' || m.status) AS summary,
          GREATEST(m.created_at, m.updated_at) AS event_at
        FROM public.marketing_list_items m
        LEFT JOIN public.users u ON u.id = COALESCE(m.updated_by, m.created_by)
        LEFT JOIN public.roles r ON r.id = u.role_id
        LEFT JOIN public.marketing_locations loc ON loc.id = m.location_id
        WHERE 1=1
          ${dateCond("m.purchase_date")}
          ${userCond("COALESCE(m.updated_by, m.created_by)")}
          ${locCond("m.location_id")}

        UNION ALL

        -- 2. Expenses
        SELECT
          ('exp-' || e.id) AS id,
          e.expense_date::text AS event_date,
          e.created_by AS user_id,
          u.full_name AS username,
          r.name AS role,
          NULL::bigint AS location_id,
          NULL::text AS location_name,
          CASE
            WHEN e.updated_at > e.created_at + interval '1 second' THEN 'MODIFY'
            ELSE 'ADD'
          END AS action,
          'expenses' AS table_name,
          e.id::text AS record_id,
          (COALESCE(it.name, e.other_item, 'Expense') || ' — ₹' || e.total_cost || ' (' || e.expense_type || ')') AS summary,
          GREATEST(e.created_at, e.updated_at) AS event_at
        FROM public.expenses e
        LEFT JOIN public.users u ON u.id = e.created_by
        LEFT JOIN public.roles r ON r.id = u.role_id
        LEFT JOIN public.items it ON it.id = e.item_id
        WHERE 1=1
          ${dateCond("e.expense_date")}
          ${userCond("e.created_by")}
          ${filterLocationId ? "AND 1=0" : ""}

        UNION ALL

        -- 3. Inventory Transactions
        SELECT
          ('inv-' || t.id) AS id,
          t.txn_date::text AS event_date,
          t.created_by AS user_id,
          u.full_name AS username,
          r.name AS role,
          t.location_id AS location_id,
          loc.name AS location_name,
          'ADD' AS action,
          'inventory_transactions' AS table_name,
          t.id::text AS record_id,
          (COALESCE(it.name, 'Item #' || t.item_id) || ' — ' || t.txn_type || ' ' || t.quantity || COALESCE(' (' || t.notes || ')', '')) AS summary,
          t.created_at AS event_at
        FROM public.inventory_transactions t
        LEFT JOIN public.users u ON u.id = t.created_by
        LEFT JOIN public.roles r ON r.id = u.role_id
        LEFT JOIN public.items it ON it.id = t.item_id
        LEFT JOIN public.marketing_locations loc ON loc.id = t.location_id
        WHERE 1=1
          ${dateCond("t.txn_date")}
          ${userCond("t.created_by")}
          ${locCond("t.location_id")}

        UNION ALL

        -- 4. Diet Chart Entries (food_chart_entries)
        SELECT
          ('fc-' || f.id) AS id,
          f.chart_date::text AS event_date,
          f.user_id AS user_id,
          u.full_name AS username,
          r.name AS role,
          NULL::bigint AS location_id,
          NULL::text AS location_name,
          'ADD' AS action,
          'food_chart_entries' AS table_name,
          f.id::text AS record_id,
          (f.meal || ': ' || COALESCE(f.recipe_snapshot->>'recipeName', f.recipe_snapshot->>'name', 'Recipe')) AS summary,
          f.created_at AS event_at
        FROM public.food_chart_entries f
        LEFT JOIN public.users u ON u.id = f.user_id
        LEFT JOIN public.roles r ON r.id = u.role_id
        WHERE 1=1
          ${dateCond("f.chart_date")}
          ${userCond("f.user_id")}
          ${filterLocationId ? "AND 1=0" : ""}
      )
      SELECT *
      FROM combined
      WHERE 1=1
        ${filterAction ? `AND action = ${bind(filterAction)}` : ""}
      ORDER BY event_at DESC, id DESC
      LIMIT ${bind(limit)}
    `;

    const [eventsRes, usersRes, locsRes] = await Promise.all([
      pool.query(sql, params),
      pool.query("SELECT id, full_name AS name FROM public.users ORDER BY full_name ASC"),
      pool.query("SELECT id, name FROM public.marketing_locations ORDER BY name ASC"),
    ]);

    res.json({
      events: eventsRes.rows || [],
      users: usersRes.rows || [],
      locations: locsRes.rows || [],
    });
  } catch (err) {
    next(err);
  }
}
