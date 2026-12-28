/**
 * @file backend/src/controllers/eventsController.js
 * @description Admin-only Activities API that scans existing transaction tables
 * (marketing_list_items, expenses, inventory_transactions, food_chart_entries) using
 * created_by/created_at, updated_by/updated_at, and is_deleted/deleted_by/deleted_at
 * columns to emit ADD / MODIFY / DELETE events.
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
    const dateCond = (tsCol) =>
      filterDate
        ? `AND (${tsCol} AT TIME ZONE 'Asia/Kolkata')::date = ${bind(filterDate)}::date`
        : "";
    const locCond = (col) => (filterLocationId ? `AND ${col} = ${bind(filterLocationId)}` : "");

    const sql = `
      WITH combined AS (
        -- 1a. Marketing List Items (ADD)
        SELECT
          ('ml-add-' || m.id) AS id,
          m.purchase_date::text AS event_date,
          m.created_by AS user_id,
          u.full_name AS username,
          r.name AS role,
          m.location_id AS location_id,
          loc.name AS location_name,
          'ADD' AS action,
          'marketing_list_items' AS table_name,
          m.id::text AS record_id,
          (m.item_name || COALESCE(' (' || m.quantity || ')', '') || ' — added (status: ' || m.status || ')') AS summary,
          m.created_at AS event_at
        FROM public.marketing_list_items m
        LEFT JOIN public.users u ON u.id = m.created_by
        LEFT JOIN public.roles r ON r.id = u.role_id
        LEFT JOIN public.marketing_locations loc ON loc.id = m.location_id
        WHERE 1=1
          ${dateCond("m.created_at")}
          ${userCond("m.created_by")}
          ${locCond("m.location_id")}

        UNION ALL

        -- 1b. Marketing List Items (MODIFY)
        SELECT
          ('ml-upd-' || m.id) AS id,
          m.purchase_date::text AS event_date,
          COALESCE(m.updated_by, m.created_by) AS user_id,
          u.full_name AS username,
          r.name AS role,
          m.location_id AS location_id,
          loc.name AS location_name,
          'MODIFY' AS action,
          'marketing_list_items' AS table_name,
          m.id::text AS record_id,
          (m.item_name || COALESCE(' (' || m.quantity || ')', '') || ' — updated (status: ' || m.status || ')') AS summary,
          m.updated_at AS event_at
        FROM public.marketing_list_items m
        LEFT JOIN public.users u ON u.id = COALESCE(m.updated_by, m.created_by)
        LEFT JOIN public.roles r ON r.id = u.role_id
        LEFT JOIN public.marketing_locations loc ON loc.id = m.location_id
        WHERE m.updated_at > m.created_at + interval '1 second'
          AND COALESCE(m.is_deleted, FALSE) = FALSE
          AND m.status <> 'removed'
          ${dateCond("m.updated_at")}
          ${userCond("COALESCE(m.updated_by, m.created_by)")}
          ${locCond("m.location_id")}

        UNION ALL

        -- 1c. Marketing List Items (DELETE)
        SELECT
          ('ml-del-' || m.id) AS id,
          m.purchase_date::text AS event_date,
          COALESCE(m.deleted_by, m.updated_by, m.created_by) AS user_id,
          u.full_name AS username,
          r.name AS role,
          m.location_id AS location_id,
          loc.name AS location_name,
          'DELETE' AS action,
          'marketing_list_items' AS table_name,
          m.id::text AS record_id,
          (m.item_name || COALESCE(' (' || m.quantity || ')', '') || ' — deleted') AS summary,
          COALESCE(m.deleted_at, m.updated_at) AS event_at
        FROM public.marketing_list_items m
        LEFT JOIN public.users u ON u.id = COALESCE(m.deleted_by, m.updated_by, m.created_by)
        LEFT JOIN public.roles r ON r.id = u.role_id
        LEFT JOIN public.marketing_locations loc ON loc.id = m.location_id
        WHERE (COALESCE(m.is_deleted, FALSE) = TRUE OR m.status = 'removed')
          ${dateCond("COALESCE(m.deleted_at, m.updated_at)")}
          ${userCond("COALESCE(m.deleted_by, m.updated_by, m.created_by)")}
          ${locCond("m.location_id")}

        UNION ALL

        -- 2a. Expenses (ADD)
        SELECT
          ('exp-add-' || e.id) AS id,
          e.expense_date::text AS event_date,
          e.created_by AS user_id,
          u.full_name AS username,
          r.name AS role,
          e.location_id AS location_id,
          loc.name AS location_name,
          'ADD' AS action,
          'expenses' AS table_name,
          e.id::text AS record_id,
          (COALESCE(it.name, e.other_item, 'Expense') || ' — ₹' || e.total_cost || ' (' || e.expense_type || ')') AS summary,
          e.created_at AS event_at
        FROM public.expenses e
        LEFT JOIN public.users u ON u.id = e.created_by
        LEFT JOIN public.roles r ON r.id = u.role_id
        LEFT JOIN public.items it ON it.id = e.item_id
        LEFT JOIN public.marketing_locations loc ON loc.id = e.location_id
        WHERE 1=1
          ${dateCond("e.created_at")}
          ${userCond("e.created_by")}

        UNION ALL

        -- 2b. Expenses (MODIFY)
        SELECT
          ('exp-upd-' || e.id) AS id,
          e.expense_date::text AS event_date,
          COALESCE(e.updated_by, e.created_by) AS user_id,
          u.full_name AS username,
          r.name AS role,
          e.location_id AS location_id,
          loc.name AS location_name,
          'MODIFY' AS action,
          'expenses' AS table_name,
          e.id::text AS record_id,
          (COALESCE(it.name, e.other_item, 'Expense') || ' — updated ₹' || e.total_cost || ' (' || e.expense_type || ')') AS summary,
          e.updated_at AS event_at
        FROM public.expenses e
        LEFT JOIN public.users u ON u.id = COALESCE(e.updated_by, e.created_by)
        LEFT JOIN public.roles r ON r.id = u.role_id
        LEFT JOIN public.items it ON it.id = e.item_id
        LEFT JOIN public.marketing_locations loc ON loc.id = e.location_id
        WHERE e.updated_at > e.created_at + interval '1 second'
          AND COALESCE(e.is_deleted, FALSE) = FALSE
          ${dateCond("e.updated_at")}
          ${userCond("COALESCE(e.updated_by, e.created_by)")}

        UNION ALL

        -- 2c. Expenses (DELETE)
        SELECT
          ('exp-del-' || e.id) AS id,
          e.expense_date::text AS event_date,
          COALESCE(e.deleted_by, e.updated_by, e.created_by) AS user_id,
          u.full_name AS username,
          r.name AS role,
          e.location_id AS location_id,
          loc.name AS location_name,
          'DELETE' AS action,
          'expenses' AS table_name,
          e.id::text AS record_id,
          (COALESCE(it.name, e.other_item, 'Expense') || ' — deleted ₹' || e.total_cost || ' (' || e.expense_type || ')') AS summary,
          COALESCE(e.deleted_at, e.updated_at) AS event_at
        FROM public.expenses e
        LEFT JOIN public.users u ON u.id = COALESCE(e.deleted_by, e.updated_by, e.created_by)
        LEFT JOIN public.roles r ON r.id = u.role_id
        LEFT JOIN public.items it ON it.id = e.item_id
        LEFT JOIN public.marketing_locations loc ON loc.id = e.location_id
        WHERE COALESCE(e.is_deleted, FALSE) = TRUE
          ${dateCond("COALESCE(e.deleted_at, e.updated_at)")}
          ${userCond("COALESCE(e.deleted_by, e.updated_by, e.created_by)")}

        UNION ALL

        -- 3a. Inventory Transactions (ADD)
        SELECT
          ('inv-add-' || t.id) AS id,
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
          ${dateCond("t.created_at")}
          ${userCond("t.created_by")}
          ${locCond("t.location_id")}

        UNION ALL

        -- 3b. Inventory Transactions (DELETE)
        SELECT
          ('inv-del-' || t.id) AS id,
          t.txn_date::text AS event_date,
          COALESCE(t.deleted_by, t.updated_by, t.created_by) AS user_id,
          u.full_name AS username,
          r.name AS role,
          t.location_id AS location_id,
          loc.name AS location_name,
          'DELETE' AS action,
          'inventory_transactions' AS table_name,
          t.id::text AS record_id,
          (COALESCE(it.name, 'Item #' || t.item_id) || ' — deleted ' || t.txn_type || ' ' || t.quantity) AS summary,
          COALESCE(t.deleted_at, t.updated_at) AS event_at
        FROM public.inventory_transactions t
        LEFT JOIN public.users u ON u.id = COALESCE(t.deleted_by, t.updated_by, t.created_by)
        LEFT JOIN public.roles r ON r.id = u.role_id
        LEFT JOIN public.items it ON it.id = t.item_id
        LEFT JOIN public.marketing_locations loc ON loc.id = t.location_id
        WHERE COALESCE(t.is_deleted, FALSE) = TRUE
          ${dateCond("COALESCE(t.deleted_at, t.updated_at)")}
          ${userCond("COALESCE(t.deleted_by, t.updated_by, t.created_by)")}
          ${locCond("t.location_id")}

        UNION ALL

        -- 4a. Diet Chart Entries (ADD)
        SELECT
          ('fc-add-' || f.id) AS id,
          f.chart_date::text AS event_date,
          f.user_id AS user_id,
          u.full_name AS username,
          r.name AS role,
          f.location_id AS location_id,
          loc.name AS location_name,
          'ADD' AS action,
          'food_chart_entries' AS table_name,
          f.id::text AS record_id,
          (f.meal || ': ' || COALESCE(f.recipe_snapshot->>'recipeName', f.recipe_snapshot->>'name', 'Recipe') || ' [for ' || f.chart_date::text || ']') AS summary,
          f.created_at AS event_at
        FROM public.food_chart_entries f
        LEFT JOIN public.users u ON u.id = f.user_id
        LEFT JOIN public.roles r ON r.id = u.role_id
        LEFT JOIN public.marketing_locations loc ON loc.id = f.location_id
        WHERE 1=1
          ${dateCond("f.created_at")}
          ${userCond("f.user_id")}
          ${filterLocationId ? `AND (f.location_id = ${bind(filterLocationId)} OR f.location_id IS NULL)` : ""}

        UNION ALL

        -- 4b. Diet Chart Entries (MODIFY)
        SELECT
          ('fc-upd-' || f.id) AS id,
          f.chart_date::text AS event_date,
          COALESCE(f.updated_by, f.user_id) AS user_id,
          u.full_name AS username,
          r.name AS role,
          f.location_id AS location_id,
          loc.name AS location_name,
          'MODIFY' AS action,
          'food_chart_entries' AS table_name,
          f.id::text AS record_id,
          (f.meal || ': ' || COALESCE(f.recipe_snapshot->>'recipeName', f.recipe_snapshot->>'name', 'Recipe') || ' — updated servings to ' || f.servings) AS summary,
          f.updated_at AS event_at
        FROM public.food_chart_entries f
        LEFT JOIN public.users u ON u.id = COALESCE(f.updated_by, f.user_id)
        LEFT JOIN public.roles r ON r.id = u.role_id
        LEFT JOIN public.marketing_locations loc ON loc.id = f.location_id
        WHERE f.updated_at IS NOT NULL
          AND f.updated_at > f.created_at + interval '1 second'
          AND COALESCE(f.is_deleted, FALSE) = FALSE
          ${dateCond("f.updated_at")}
          ${userCond("COALESCE(f.updated_by, f.user_id)")}
          ${filterLocationId ? `AND (f.location_id = ${bind(filterLocationId)} OR f.location_id IS NULL)` : ""}

        UNION ALL

        -- 4c. Diet Chart Entries (DELETE)
        SELECT
          ('fc-del-' || f.id) AS id,
          f.chart_date::text AS event_date,
          COALESCE(f.deleted_by, f.updated_by, f.user_id) AS user_id,
          u.full_name AS username,
          r.name AS role,
          f.location_id AS location_id,
          loc.name AS location_name,
          'DELETE' AS action,
          'food_chart_entries' AS table_name,
          f.id::text AS record_id,
          (f.meal || ': ' || COALESCE(f.recipe_snapshot->>'recipeName', f.recipe_snapshot->>'name', 'Recipe') || ' — deleted') AS summary,
          COALESCE(f.deleted_at, f.updated_at) AS event_at
        FROM public.food_chart_entries f
        LEFT JOIN public.users u ON u.id = COALESCE(f.deleted_by, f.updated_by, f.user_id)
        LEFT JOIN public.roles r ON r.id = u.role_id
        LEFT JOIN public.marketing_locations loc ON loc.id = f.location_id
        WHERE COALESCE(f.is_deleted, FALSE) = TRUE
          ${dateCond("COALESCE(f.deleted_at, f.updated_at)")}
          ${userCond("COALESCE(f.deleted_by, f.updated_by, f.user_id)")}
          ${filterLocationId ? `AND (f.location_id = ${bind(filterLocationId)} OR f.location_id IS NULL)` : ""}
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
      pool.query(
        `SELECT u.id, u.full_name AS name, r.name AS role
         FROM public.users u
         LEFT JOIN public.roles r ON r.id = u.role_id
         ORDER BY u.full_name ASC`,
      ),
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
