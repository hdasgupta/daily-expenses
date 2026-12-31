/**
 * @file backend/scripts/sql/schemaSql.js
 * @description Parameterized SQL query definitions for Schema Sql.
 * @exports transactionSql, schemaSql
 */

export const transactionSql = {
  begin: "BEGIN",
  commit: "COMMIT",
  rollback: "ROLLBACK",
  savepoint: "SAVEPOINT csv_row",
  rollbackSavepoint: "ROLLBACK TO SAVEPOINT csv_row",
  releaseSavepoint: "RELEASE SAVEPOINT csv_row",
};

export const schemaSql = `
CREATE TABLE IF NOT EXISTS public.roles (
  id SERIAL PRIMARY KEY,
  name VARCHAR(50) UNIQUE NOT NULL
);
CREATE TABLE IF NOT EXISTS public.permissions (
  id SERIAL PRIMARY KEY,
  code VARCHAR(100) UNIQUE NOT NULL
);
CREATE TABLE IF NOT EXISTS public.role_permissions (
  role_id INT NOT NULL REFERENCES public.roles(id) ON DELETE CASCADE,
  permission_id INT NOT NULL REFERENCES public.permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);
CREATE TABLE IF NOT EXISTS public.users (
  id BIGSERIAL PRIMARY KEY,
  full_name VARCHAR(150) NOT NULL,
  email VARCHAR(255) UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role_id INT NOT NULL REFERENCES public.roles(id),
  is_disabled BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.survivors (
  id BIGSERIAL PRIMARY KEY,
  full_name VARCHAR(200) NOT NULL,
  father_name VARCHAR(200),
  mother_name VARCHAR(200),
  nickname VARCHAR(100),
  house_no VARCHAR(100),
  street VARCHAR(200),
  area VARCHAR(200),
  village_city VARCHAR(150),
  pincode VARCHAR(10),
  district VARCHAR(100),
  state VARCHAR(100),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.categories (
  id BIGSERIAL PRIMARY KEY,
  name VARCHAR(150) UNIQUE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.categories ADD COLUMN IF NOT EXISTS show_in_inventory BOOLEAN NOT NULL DEFAULT true;
CREATE TABLE IF NOT EXISTS public.items (
  id BIGSERIAL PRIMARY KEY,
  category_id BIGINT NOT NULL REFERENCES public.categories(id) ON DELETE CASCADE,
  name VARCHAR(150) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(category_id, name)
);
ALTER TABLE public.items ADD COLUMN IF NOT EXISTS show_in_inventory BOOLEAN NOT NULL DEFAULT true;
CREATE TABLE IF NOT EXISTS public.units (
  id BIGSERIAL PRIMARY KEY,
  name VARCHAR(100) UNIQUE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.expenses (
  id BIGSERIAL PRIMARY KEY,
  expense_date DATE NOT NULL,
  category_id BIGINT NOT NULL REFERENCES public.categories(id),
  item_id BIGINT REFERENCES public.items(id),
  other_item TEXT,
  quantity NUMERIC(14, 4),
  unit_id BIGINT REFERENCES public.units(id),
  total_cost NUMERIC(14, 2) NOT NULL CHECK(total_cost >= 0),
  expense_type VARCHAR(20) NOT NULL DEFAULT 'cash' CHECK(expense_type IN ('cash', 'online')),
  comment TEXT,
  proof_key TEXT,
  proof_google_docs_id TEXT,
  contract_download_url TEXT,
  source_added_by TEXT,
  source_added_on TIMESTAMPTZ,
  created_by BIGINT REFERENCES public.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS last_opened_path TEXT;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS allowed_location_ids BIGINT[] DEFAULT ARRAY[]::BIGINT[];
ALTER TABLE public.expenses ADD COLUMN IF NOT EXISTS location_id BIGINT;
CREATE TABLE IF NOT EXISTS public.expense_shares (
  id BIGSERIAL PRIMARY KEY,
  expense_id BIGINT NOT NULL REFERENCES public.expenses(id) ON DELETE CASCADE,
  survivor_id BIGINT NOT NULL REFERENCES public.survivors(id),
  share_type VARCHAR(20) NOT NULL CHECK(share_type IN ('fixed', 'average', 'remaining')),
  amount NUMERIC(14, 2) NOT NULL CHECK(amount >= 0),
  UNIQUE(expense_id, survivor_id)
);
CREATE TABLE IF NOT EXISTS public.report_selections (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  name VARCHAR(150) NOT NULL,
  config JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(user_id, name)
);
CREATE TABLE IF NOT EXISTS public.report_selection_shares (
  selection_id BIGINT NOT NULL REFERENCES public.report_selections(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  shared_by_user_id BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (selection_id, user_id)
);
CREATE TABLE IF NOT EXISTS public.pagination_settings (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  module VARCHAR(100) NOT NULL,
  page_size INT NOT NULL DEFAULT 10 CHECK(page_size IN (5,10,20,50)),
  search_text TEXT NOT NULL DEFAULT '',
  sort_column TEXT,
  sort_direction VARCHAR(4) NOT NULL DEFAULT 'asc' CHECK(sort_direction IN ('asc','desc')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(user_id, module)
);
CREATE TABLE IF NOT EXISTS public.scheduler_job_runs (
  job_name VARCHAR(100) NOT NULL,
  scheduled_key VARCHAR(100) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'completed'
    CHECK(status IN ('running','completed','failed')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  duration_ms INTEGER,
  error_message TEXT,
  PRIMARY KEY (job_name, scheduled_key)
);
ALTER TABLE public.scheduler_job_runs ADD COLUMN IF NOT EXISTS status VARCHAR(20);
ALTER TABLE public.scheduler_job_runs ADD COLUMN IF NOT EXISTS started_at TIMESTAMPTZ;
ALTER TABLE public.scheduler_job_runs ADD COLUMN IF NOT EXISTS duration_ms INTEGER;
ALTER TABLE public.scheduler_job_runs ADD COLUMN IF NOT EXISTS error_message TEXT;
ALTER TABLE public.scheduler_job_runs ALTER COLUMN completed_at DROP NOT NULL;
UPDATE public.scheduler_job_runs
SET status = COALESCE(status, 'completed'),
    started_at = COALESCE(started_at, completed_at, now())
WHERE status IS NULL OR started_at IS NULL;
CREATE TABLE IF NOT EXISTS public.scheduler_job_executions (
  id BIGSERIAL PRIMARY KEY,
  job_name VARCHAR(100) NOT NULL,
  scheduled_key VARCHAR(100),
  status VARCHAR(20) NOT NULL DEFAULT 'running'
    CHECK(status IN ('running','completed','failed','skipped')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  duration_ms INTEGER,
  error_message TEXT
);
CREATE INDEX IF NOT EXISTS idx_scheduler_job_executions_started_at
  ON public.scheduler_job_executions(started_at DESC);
CREATE INDEX IF NOT EXISTS idx_scheduler_job_executions_job_name
  ON public.scheduler_job_executions(job_name, started_at DESC);
DELETE FROM public.scheduler_job_executions e
WHERE e.scheduled_key IS NOT NULL
  AND e.id IN (
    SELECT id
    FROM (
      SELECT id,
             ROW_NUMBER() OVER (
               PARTITION BY job_name, scheduled_key
               ORDER BY CASE WHEN status = 'completed' THEN 0 ELSE 1 END, id DESC
             ) AS row_number
      FROM public.scheduler_job_executions
      WHERE scheduled_key IS NOT NULL
    ) ranked
    WHERE row_number > 1
  );
CREATE UNIQUE INDEX IF NOT EXISTS uq_scheduler_job_executions_period
  ON public.scheduler_job_executions(job_name, scheduled_key)
  WHERE scheduled_key IS NOT NULL;
CREATE TABLE IF NOT EXISTS public.scheduled_report_jobs (
  id BIGSERIAL PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  owner_user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  report_key VARCHAR(100) NOT NULL,
  frequency VARCHAR(10) NOT NULL CHECK(frequency IN ('daily','weekly','monthly','yearly')),
  time_of_day TIME NOT NULL,
  day_of_week SMALLINT CHECK(day_of_week IS NULL OR (day_of_week >= 0 AND day_of_week <= 6)),
  day_of_month SMALLINT CHECK(day_of_month IS NULL OR (day_of_month >= 1 AND day_of_month <= 28)),
  month_of_year SMALLINT CHECK(month_of_year IS NULL OR (month_of_year >= 1 AND month_of_year <= 12)),
  cron_expression VARCHAR(100) NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_scheduled_report_jobs_owner
  ON public.scheduled_report_jobs(owner_user_id, active);
ALTER TABLE public.scheduled_report_jobs
  ADD COLUMN IF NOT EXISTS created_by_user_id BIGINT REFERENCES public.users(id) ON DELETE SET NULL;
ALTER TABLE public.scheduled_report_jobs
  ADD COLUMN IF NOT EXISTS filters JSONB NOT NULL DEFAULT '{}'::jsonb;
CREATE TABLE IF NOT EXISTS public.dashboard_filter_presets (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  name VARCHAR(150) NOT NULL,
  categories JSONB NOT NULL DEFAULT '[]'::jsonb,
  survivors JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(user_id, name)
);
CREATE TABLE IF NOT EXISTS public.dashboard_user_filters (
  user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  report_key VARCHAR(100) NOT NULL,
  categories JSONB NOT NULL DEFAULT '[]'::jsonb,
  survivors JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, report_key)
);
CREATE TABLE IF NOT EXISTS public.report_user_preferences (
  user_id BIGINT PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.recipe_master_user_preferences (
  user_id BIGINT PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  search_text TEXT NOT NULL DEFAULT '',
  selected_ingredients JSONB NOT NULL DEFAULT '[]'::jsonb,
  category VARCHAR(100) NOT NULL DEFAULT 'All',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.order_frequency_user_preferences (
  user_id BIGINT PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  location_id VARCHAR(50) NOT NULL DEFAULT '',
  category_id VARCHAR(50) NOT NULL DEFAULT '',
  item_id VARCHAR(50) NOT NULL DEFAULT '',
  unit_id VARCHAR(50) NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.price_trend_user_preferences (
  user_id BIGINT PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  location_id VARCHAR(50) NOT NULL DEFAULT '',
  category_id VARCHAR(50) NOT NULL DEFAULT '',
  item_id VARCHAR(50) NOT NULL DEFAULT '',
  unit_id VARCHAR(50) NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_scheduled_report_jobs_creator
  ON public.scheduled_report_jobs(created_by_user_id);
CREATE INDEX IF NOT EXISTS idx_scheduled_report_jobs_active
  ON public.scheduled_report_jobs(active, frequency, time_of_day);
CREATE TABLE IF NOT EXISTS public.marketing_locations (
  id BIGSERIAL PRIMARY KEY,
  name VARCHAR(150) NOT NULL UNIQUE,
  address TEXT,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  created_by BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.marketing_locations
  ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION;
CREATE TABLE IF NOT EXISTS public.marketing_location_gps_logs (
  id BIGSERIAL PRIMARY KEY,
  location_id BIGINT NOT NULL REFERENCES public.marketing_locations(id) ON DELETE CASCADE,
  user_id BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  source VARCHAR(50) NOT NULL DEFAULT 'selection',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_marketing_location_gps_logs_loc
  ON public.marketing_location_gps_logs(location_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_marketing_location_gps_logs_user
  ON public.marketing_location_gps_logs(user_id, created_at DESC);
CREATE TABLE IF NOT EXISTS public.marketing_weekly_alert_acceptances (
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
ALTER TABLE public.marketing_weekly_alert_acceptances ADD COLUMN IF NOT EXISTS accepted_count INTEGER NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS public.marketing_list_items (
  id BIGSERIAL PRIMARY KEY,
  category_id BIGINT REFERENCES public.categories(id) ON DELETE SET NULL,
  item_id BIGINT REFERENCES public.items(id) ON DELETE SET NULL,
  item_name VARCHAR(200) NOT NULL,
  quantity NUMERIC(14,4),
  unit_id BIGINT REFERENCES public.units(id) ON DELETE SET NULL,
  approximate_cost NUMERIC(14,2),
  purchase_date DATE NOT NULL,
  location_id BIGINT REFERENCES public.marketing_locations(id) ON DELETE SET NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','purchased','removed')),
  expense_id BIGINT,
  expense_price NUMERIC(14,2),
  purchased_quantity NUMERIC(14,4),
  purchased_unit_id BIGINT REFERENCES public.units(id) ON DELETE SET NULL,
  created_by BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
  updated_by BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.marketing_list_items ADD COLUMN IF NOT EXISTS approximate_cost NUMERIC(14,2);
CREATE INDEX IF NOT EXISTS idx_marketing_list_date_status ON public.marketing_list_items(purchase_date,status);

ALTER TABLE public.expenses ADD COLUMN IF NOT EXISTS updated_by BIGINT REFERENCES public.users(id) ON DELETE SET NULL;
ALTER TABLE public.expenses ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.expenses ADD COLUMN IF NOT EXISTS deleted_by BIGINT REFERENCES public.users(id) ON DELETE SET NULL;
ALTER TABLE public.expenses ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

ALTER TABLE public.marketing_list_items ADD COLUMN IF NOT EXISTS updated_by BIGINT REFERENCES public.users(id) ON DELETE SET NULL;
ALTER TABLE public.marketing_list_items ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.marketing_list_items ADD COLUMN IF NOT EXISTS deleted_by BIGINT REFERENCES public.users(id) ON DELETE SET NULL;
ALTER TABLE public.marketing_list_items ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
CREATE OR REPLACE FUNCTION public.marketing_mark_expense_removed() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' OR (TG_OP = 'UPDATE' AND NEW.is_deleted = TRUE AND COALESCE(OLD.is_deleted, FALSE) = FALSE) THEN
    UPDATE public.marketing_list_items
       SET status = 'pending',
           expense_id = NULL,
           expense_price = NULL,
           purchased_quantity = NULL,
           purchased_unit_id = NULL,
           updated_at = now()
     WHERE expense_id = OLD.id
       AND status IN ('purchased', 'removed');
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_marketing_expense_removed ON public.expenses;
CREATE TRIGGER trg_marketing_expense_removed AFTER DELETE OR UPDATE OF is_deleted ON public.expenses
FOR EACH ROW EXECUTE FUNCTION public.marketing_mark_expense_removed();
UPDATE public.marketing_list_items m
   SET status = 'pending',
       expense_id = NULL,
       expense_price = NULL,
       purchased_quantity = NULL,
       purchased_unit_id = NULL,
       updated_at = now()
 WHERE m.status = 'removed'
    OR (
      m.status = 'purchased'
      AND m.expense_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.expenses e WHERE e.id = m.expense_id)
    );
CREATE TABLE IF NOT EXISTS public.password_otps (
  id BIGSERIAL PRIMARY KEY,
  email VARCHAR(255) NOT NULL,
  otp_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.expenses ADD COLUMN IF NOT EXISTS proof_google_docs_id TEXT;
ALTER TABLE public.expenses ADD COLUMN IF NOT EXISTS contract_download_url TEXT;
ALTER TABLE public.expenses ADD COLUMN IF NOT EXISTS source_added_by TEXT;
ALTER TABLE public.expenses ADD COLUMN IF NOT EXISTS source_added_on TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_expenses_date ON public.expenses(expense_date);
CREATE INDEX IF NOT EXISTS idx_expense_shares_expense ON public.expense_shares(expense_id);
CREATE INDEX IF NOT EXISTS idx_expense_shares_survivor ON public.expense_shares(survivor_id);
CREATE INDEX IF NOT EXISTS idx_scheduler_job_runs_started_at
  ON public.scheduler_job_runs(started_at DESC);
CREATE INDEX IF NOT EXISTS idx_scheduler_job_runs_job_name
  ON public.scheduler_job_runs(job_name, started_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS one_remaining_share_per_expense ON public.expense_shares(expense_id) WHERE share_type = 'remaining';
CREATE TABLE IF NOT EXISTS public.food_chart_entries (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  chart_date DATE NOT NULL,
  meal VARCHAR(30) NOT NULL CHECK (meal IN ('Breakfast','Lunch','Evening Snacks','Dinner')),
  recipe_id BIGINT,
  recipe_snapshot JSONB NOT NULL,
  servings NUMERIC(8,2) NOT NULL DEFAULT 2 CHECK (servings > 0),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.food_chart_entries ADD COLUMN IF NOT EXISTS location_id BIGINT REFERENCES public.marketing_locations(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_food_chart_user_date_location ON public.food_chart_entries(user_id, chart_date, location_id, meal, sort_order, id);
CREATE INDEX IF NOT EXISTS idx_food_chart_date_location ON public.food_chart_entries(chart_date, location_id);
CREATE INDEX IF NOT EXISTS idx_expenses_location_id ON public.expenses(location_id);
CREATE INDEX IF NOT EXISTS idx_expenses_category_id ON public.expenses(category_id);
CREATE INDEX IF NOT EXISTS idx_expenses_item_id ON public.expenses(item_id);
CREATE INDEX IF NOT EXISTS idx_expenses_date_id_desc ON public.expenses(expense_date DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_marketing_list_item_status ON public.marketing_list_items(item_id, status);
CREATE INDEX IF NOT EXISTS idx_marketing_list_location_date ON public.marketing_list_items(location_id, purchase_date DESC);
CREATE INDEX IF NOT EXISTS idx_marketing_list_expense_id ON public.marketing_list_items(expense_id) WHERE expense_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.inventory_balances (
  id BIGSERIAL PRIMARY KEY,
  location_id BIGINT REFERENCES public.marketing_locations(id) ON DELETE CASCADE,
  item_id BIGINT NOT NULL REFERENCES public.items(id) ON DELETE CASCADE,
  unit_id BIGINT REFERENCES public.units(id) ON DELETE SET NULL,
  quantity_on_hand NUMERIC(12,3) NOT NULL DEFAULT 0,
  reorder_level NUMERIC(12,3) NOT NULL DEFAULT 0,
  updated_by BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_inventory_balances_loc_item
  ON public.inventory_balances(location_id, item_id)
  WHERE location_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_inventory_balances_null_loc_item
  ON public.inventory_balances(item_id)
  WHERE location_id IS NULL;
CREATE TABLE IF NOT EXISTS public.inventory_transactions (
  id BIGSERIAL PRIMARY KEY,
  location_id BIGINT REFERENCES public.marketing_locations(id) ON DELETE CASCADE,
  item_id BIGINT NOT NULL REFERENCES public.items(id) ON DELETE CASCADE,
  txn_type VARCHAR(20) NOT NULL CHECK (txn_type IN ('stock_in','stock_out','adjustment')),
  quantity NUMERIC(12,3) NOT NULL,
  unit_id BIGINT REFERENCES public.units(id) ON DELETE SET NULL,
  source_type VARCHAR(40) NOT NULL DEFAULT 'manual',
  source_id BIGINT,
  txn_date DATE NOT NULL DEFAULT CURRENT_DATE,
  notes TEXT,
  created_by BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_inventory_txn_source_unique
  ON public.inventory_transactions(source_type, source_id, item_id)
  WHERE source_id IS NOT NULL;

ALTER TABLE public.food_chart_entries ADD COLUMN IF NOT EXISTS updated_by BIGINT REFERENCES public.users(id) ON DELETE SET NULL;
ALTER TABLE public.food_chart_entries ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ;
ALTER TABLE public.food_chart_entries ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.food_chart_entries ADD COLUMN IF NOT EXISTS deleted_by BIGINT REFERENCES public.users(id) ON DELETE SET NULL;
ALTER TABLE public.food_chart_entries ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

ALTER TABLE public.inventory_transactions ADD COLUMN IF NOT EXISTS updated_by BIGINT REFERENCES public.users(id) ON DELETE SET NULL;
ALTER TABLE public.inventory_transactions ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ;
ALTER TABLE public.inventory_transactions ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.inventory_transactions ADD COLUMN IF NOT EXISTS deleted_by BIGINT REFERENCES public.users(id) ON DELETE SET NULL;
ALTER TABLE public.inventory_transactions ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_inventory_txn_date_desc
  ON public.inventory_transactions(txn_date DESC, id DESC);

CREATE TABLE IF NOT EXISTS public.weekly_recipe_cost_special_mapping (
  id INTEGER PRIMARY KEY DEFAULT 1,
  category_id BIGINT REFERENCES public.categories(id) ON DELETE SET NULL,
  breakfast_item_id BIGINT REFERENCES public.items(id) ON DELETE SET NULL,
  lunch_item_id BIGINT REFERENCES public.items(id) ON DELETE SET NULL,
  evening_snacks_item_id BIGINT REFERENCES public.items(id) ON DELETE SET NULL,
  dinner_item_id BIGINT REFERENCES public.items(id) ON DELETE SET NULL,
  updated_by BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE IF EXISTS public.food_chart_entries DROP CONSTRAINT IF EXISTS food_chart_entries_recipe_id_fkey;
DROP TABLE IF EXISTS public.recipe_master;
`;
