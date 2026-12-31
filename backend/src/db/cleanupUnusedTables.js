/**
 * @file backend/src/db/cleanupUnusedTables.js
 * @description Drops obsolete/unused tables in the public schema during application boot.
 *              Uses an explicit allowlist of all active tables (including lazily created ones)
 *              and avoids CASCADE so active foreign-key dependencies are always protected.
 * @exports ACTIVE_PUBLIC_TABLES, cleanupUnusedTables
 */

import { q } from "./index.js";

export const ACTIVE_PUBLIC_TABLES = new Set([
  "app_settings",
  "categories",
  "dashboard_filter_presets",
  "dashboard_user_filters",
  "expense_anomaly_dismissals",
  "expense_shares",
  "expenses",
  "food_chart_entries",
  "holidays",
  "ingredient_mappings",
  "inventory_balances",
  "inventory_transactions",
  "inventory_user_preferences",
  "item_equivalence_groups",
  "item_equivalence_members",
  "items",
  "marketing_list_items",
  "marketing_location_gps_logs",
  "marketing_locations",
  "marketing_weekly_alert_acceptances",
  "one_time_report_email_jobs",
  "order_frequency_user_preferences",
  "pagination_settings",
  "password_otps",
  "permissions",
  "price_trend_user_preferences",
  "recipe_feedback",
  "recipe_frequency_user_preferences",
  "recipe_ingredient_item_mappings",
  "recipe_master_user_preferences",
  "recipe_planned_stock_outs",
  "recipe_requests",
  "recipe_youtube_exclusions",
  "report_selections",
  "report_selection_shares",
  "report_user_preferences",
  "role_applicable_pages",
  "role_minimal_pages",
  "role_page_access",
  "role_permissions",
  "roles",
  "scheduled_report_jobs",
  "scheduler_job_executions",
  "scheduler_job_runs",
  "scheduler_migrations",
  "stock_out_reminder_schedules",
  "survivors",
  "units",
  "user_minimal_pages",
  "user_page_access",
  "user_ui_preferences",
  "users",
  "weekly_recipe_cost_special_mapping",
]);

function quoteIdent(name) {
  return `"${String(name).replace(/"/g, '""')}"`;
}

export async function cleanupUnusedTables() {
  const dropped = [];
  const skipped = [];

  try {
    const res = await q(
      `SELECT tablename
         FROM pg_tables
        WHERE schemaname = 'public'
        ORDER BY tablename ASC`,
    );

    const existing = (res.rows || []).map((row) => String(row.tablename || "").trim());
    const unused = existing.filter((name) => name && !ACTIVE_PUBLIC_TABLES.has(name.toLowerCase()));

    for (const tableName of unused) {
      try {
        await q(`DROP TABLE IF EXISTS public.${quoteIdent(tableName)}`);
        dropped.push(tableName);
      } catch (error) {
        skipped.push({
          table: tableName,
          reason: error?.message || String(error),
        });
      }
    }

    if (dropped.length > 0 || skipped.length > 0) {
      console.log(
        JSON.stringify({
          event: "unused_tables_cleanup",
          dropped,
          skipped,
        }),
      );
    }
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "unused_tables_cleanup_failed",
        message: error?.message || String(error),
      }),
    );
  }

  return { dropped, skipped };
}
