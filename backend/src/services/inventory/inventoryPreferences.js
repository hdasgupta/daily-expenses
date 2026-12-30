/**
 * @file backend/src/services/inventory/inventoryPreferences.js
 * @description Inventory user preferences, balance pinning, recipe categories, and daily diet chart recipe list.
 */

import { q } from "../../db/index.js";
import { todayIso } from "../../utils/dates.js";
import { ensureInventorySchema } from "./inventoryUnitsAndSchema.js";

const VALID_STOCK_TABS = new Set(["all", "in_stock", "low_stock", "out_of_stock"]);
const VALID_TXN_TABS = new Set(["stock_in", "stock_out", "adjustment"]);
const VALID_PAGE_SIZES = new Set([5, 10, 20, 50, 100]);

export async function getInventoryUserPreferences(userId) {
  await ensureInventorySchema();
  if (!userId) {
    return {
      stockTab: "low_stock",
      stockPageSize: 10,
      stockSortCol: "item_name",
      stockSortDir: "asc",
      txnTab: "stock_in",
      txnPageSize: 10,
      txnSortCol: "txn_date",
      txnSortDir: "desc",
      stockLocationTab: "",
      stockCategoryId: "",
      txnLocationScope: "all",
    };
  }
  const res = await q(
    `SELECT stock_tab, stock_page_size, stock_sort_col, stock_sort_dir, txn_tab, txn_page_size, txn_sort_col, txn_sort_dir, stock_location_tab, stock_category_id, txn_location_scope
       FROM public.inventory_user_preferences
      WHERE user_id = $1`,
    [userId],
  );
  const row = res.rows?.[0];
  if (!row) {
    return {
      stockTab: "low_stock",
      stockPageSize: 10,
      stockSortCol: "item_name",
      stockSortDir: "asc",
      txnTab: "stock_in",
      txnPageSize: 10,
      txnSortCol: "txn_date",
      txnSortDir: "desc",
      stockLocationTab: "",
      stockCategoryId: "",
      txnLocationScope: "all",
    };
  }
  return {
    stockTab: VALID_STOCK_TABS.has(row.stock_tab) ? row.stock_tab : "low_stock",
    stockPageSize: VALID_PAGE_SIZES.has(Number(row.stock_page_size))
      ? Number(row.stock_page_size)
      : 10,
    stockSortCol: String(row.stock_sort_col || "").trim() || "item_name",
    stockSortDir: row.stock_sort_dir === "desc" ? "desc" : "asc",
    txnTab: VALID_TXN_TABS.has(row.txn_tab) ? row.txn_tab : "stock_in",
    txnPageSize: VALID_PAGE_SIZES.has(Number(row.txn_page_size)) ? Number(row.txn_page_size) : 10,
    txnSortCol: String(row.txn_sort_col || "").trim() || "txn_date",
    txnSortDir: row.txn_sort_dir === "asc" ? "asc" : "desc",
    stockLocationTab: /^\d+$/.test(String(row.stock_location_tab || "").trim())
      ? String(row.stock_location_tab).trim()
      : "",
    stockCategoryId: /^\d+$/.test(String(row.stock_category_id || "").trim())
      ? String(row.stock_category_id).trim()
      : "",
    txnLocationScope:
      row.txn_location_scope === "selected" || /^\d+$/.test(String(row.txn_location_scope || ""))
        ? String(row.txn_location_scope)
        : "all",
  };
}

export async function saveInventoryUserPreferences(
  userId,
  {
    stockTab = "low_stock",
    stockPageSize = 10,
    stockSortCol = "item_name",
    stockSortDir = "asc",
    txnTab = "stock_in",
    txnPageSize = 10,
    txnSortCol = "txn_date",
    txnSortDir = "desc",
    stockLocationTab = "",
    stockCategoryId = "",
    txnLocationScope = "all",
  } = {},
) {
  await ensureInventorySchema();
  if (!userId) return null;
  const cleanStockTab = VALID_STOCK_TABS.has(stockTab) ? stockTab : "low_stock";
  const cleanStockSize = VALID_PAGE_SIZES.has(Number(stockPageSize)) ? Number(stockPageSize) : 10;
  const cleanStockSortCol = String(stockSortCol || "").trim() || "item_name";
  const cleanStockSortDir = stockSortDir === "desc" ? "desc" : "asc";
  const cleanTxnTab = VALID_TXN_TABS.has(txnTab) ? txnTab : "stock_in";
  const cleanTxnSize = VALID_PAGE_SIZES.has(Number(txnPageSize)) ? Number(txnPageSize) : 10;
  const cleanTxnSortCol = String(txnSortCol || "").trim() || "txn_date";
  const cleanTxnSortDir = txnSortDir === "asc" ? "asc" : "desc";
  const cleanStockLoc = /^\d+$/.test(String(stockLocationTab || "").trim())
    ? String(stockLocationTab).trim()
    : "";
  const cleanStockCat = /^\d+$/.test(String(stockCategoryId || "").trim())
    ? String(stockCategoryId).trim()
    : "";
  const cleanTxnScope =
    txnLocationScope === "selected" || /^\d+$/.test(String(txnLocationScope || ""))
      ? String(txnLocationScope)
      : "all";

  await q(
    `INSERT INTO public.inventory_user_preferences
       (user_id, stock_tab, stock_page_size, stock_sort_col, stock_sort_dir, txn_tab, txn_page_size, txn_sort_col, txn_sort_dir, stock_location_tab, stock_category_id, txn_location_scope, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, now())
     ON CONFLICT (user_id) DO UPDATE SET
       stock_tab = EXCLUDED.stock_tab,
       stock_page_size = EXCLUDED.stock_page_size,
       stock_sort_col = EXCLUDED.stock_sort_col,
       stock_sort_dir = EXCLUDED.stock_sort_dir,
       txn_tab = EXCLUDED.txn_tab,
       txn_page_size = EXCLUDED.txn_page_size,
       txn_sort_col = EXCLUDED.txn_sort_col,
       txn_sort_dir = EXCLUDED.txn_sort_dir,
       stock_location_tab = EXCLUDED.stock_location_tab,
       stock_category_id = EXCLUDED.stock_category_id,
       txn_location_scope = EXCLUDED.txn_location_scope,
       updated_at = now()`,
    [
      userId,
      cleanStockTab,
      cleanStockSize,
      cleanStockSortCol,
      cleanStockSortDir,
      cleanTxnTab,
      cleanTxnSize,
      cleanTxnSortCol,
      cleanTxnSortDir,
      cleanStockLoc,
      cleanStockCat,
      cleanTxnScope,
    ],
  );
  return {
    stockTab: cleanStockTab,
    stockPageSize: cleanStockSize,
    stockSortCol: cleanStockSortCol,
    stockSortDir: cleanStockSortDir,
    txnTab: cleanTxnTab,
    txnPageSize: cleanTxnSize,
    txnSortCol: cleanTxnSortCol,
    txnSortDir: cleanTxnSortDir,
    stockLocationTab: cleanStockLoc,
    stockCategoryId: cleanStockCat,
    txnLocationScope: cleanTxnScope,
  };
}

export async function setInventoryBalancePin({ balanceId, pinned, userId = null }) {
  await ensureInventorySchema();
  const cleanId = /^\d+$/.test(String(balanceId || "").trim()) ? Number(balanceId) : null;
  if (!cleanId) {
    const err = new Error("Valid inventory balance ID is required.");
    err.status = 400;
    throw err;
  }
  const nextPinned = Boolean(pinned);
  const res = await q(
    `UPDATE public.inventory_balances
        SET is_pinned = $2,
            pinned_at = CASE WHEN $2 THEN now() ELSE NULL END,
            updated_by = $3,
            updated_at = now()
      WHERE id = $1
      RETURNING id, COALESCE(is_pinned, false) AS is_pinned, pinned_at`,
    [cleanId, nextPinned, userId],
  );
  if (!res.rows?.length) {
    const err = new Error("Inventory record not found.");
    err.status = 404;
    throw err;
  }
  return res.rows[0];
}

export async function listRecipeCategories() {
  await ensureInventorySchema();
  const res = await q(
    `SELECT id,
            name,
            CASE
              WHEN EXISTS (SELECT 1 FROM public.categories WHERE COALESCE(is_recipe_category, false) = true)
                THEN COALESCE(is_recipe_category, false)
              ELSE COALESCE(show_in_ingredient_mapping, true)
            END AS is_recipe_category
       FROM public.categories
      ORDER BY LOWER(name) ASC, id ASC`,
  );
  return res.rows || [];
}

export async function setCategoryRecipeFlag({ categoryId, isRecipeCategory }) {
  await ensureInventorySchema();
  const cleanCat = /^\d+$/.test(String(categoryId || "").trim()) ? Number(categoryId) : null;
  if (!cleanCat) {
    const err = new Error("Valid category is required.");
    err.status = 400;
    throw err;
  }
  const nextVal = Boolean(isRecipeCategory);
  const res = await q(
    `UPDATE public.categories
        SET is_recipe_category = $2,
            show_in_ingredient_mapping = $2
      WHERE id = $1
      RETURNING id, name, COALESCE(is_recipe_category, false) AS is_recipe_category`,
    [cleanCat, nextVal],
  );
  return res.rows?.[0] || null;
}

export async function listDietChartRecipesForDate({ date, locationId = "" } = {}) {
  const cleanDate =
    date && /^\d{4}-\d{2}-\d{2}$/.test(String(date).slice(0, 10))
      ? String(date).slice(0, 10)
      : todayIso();
  const cleanLoc = /^\d+$/.test(String(locationId || "").trim()) ? String(locationId).trim() : "";

  try {
    const res = await q(
      `SELECT id,
              meal,
              location_id,
              COALESCE(NULLIF(TRIM(recipe_snapshot->>'name'), ''), 'Recipe') AS recipe_name
         FROM (SELECT * FROM public.food_chart_entries WHERE COALESCE(is_deleted, FALSE) = FALSE) food_chart_entries
        WHERE chart_date = $1::date
          AND ($2 = '' OR location_id = NULLIF($2, '')::bigint OR location_id IS NULL)
        ORDER BY sort_order ASC, id ASC`,
      [cleanDate, cleanLoc],
    );
    return (res.rows || []).map((row) => ({
      id: Number(row.id),
      meal: String(row.meal || "").trim() || "Lunch",
      locationId: row.location_id ? Number(row.location_id) : null,
      recipeName: String(row.recipe_name || "Recipe").trim(),
    }));
  } catch {
    return [];
  }
}

