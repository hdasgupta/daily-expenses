/**
 * @file backend/src/services/inventoryService.js
 * @description Backend business-logic service for Inventory Service.
 * @exports ensureInventorySchema, listInventoryBalances, listInventoryTransactions, recordInventoryTransaction, updateReorderLevel, autoRecordPurchaseStockIn, +23 more
 */

import { pool, q } from "../db/index.js";
import { resolveFieldLevelMerge } from "../utils/conflictMerge.js";
import { dateMinusDays, todayIso } from "../utils/dates.js";
import { getIngredientMappingLookup } from "./ingredientMappingService.js";

const UNIT_FAMILY = {
  kg: { family: "mass", toBase: 1000 },
  kgs: { family: "mass", toBase: 1000 },
  kilogram: { family: "mass", toBase: 1000 },
  kilograms: { family: "mass", toBase: 1000 },
  kilogramkg: { family: "mass", toBase: 1000 },
  kilo: { family: "mass", toBase: 1000 },
  kilos: { family: "mass", toBase: 1000 },
  g: { family: "mass", toBase: 1 },
  gm: { family: "mass", toBase: 1 },
  gms: { family: "mass", toBase: 1 },
  gram: { family: "mass", toBase: 1 },
  grams: { family: "mass", toBase: 1 },
  gramg: { family: "mass", toBase: 1 },
  l: { family: "volume", toBase: 1000 },
  ltr: { family: "volume", toBase: 1000 },
  ltrs: { family: "volume", toBase: 1000 },
  liter: { family: "volume", toBase: 1000 },
  liters: { family: "volume", toBase: 1000 },
  litre: { family: "volume", toBase: 1000 },
  litres: { family: "volume", toBase: 1000 },
  litrel: { family: "volume", toBase: 1000 },
  literl: { family: "volume", toBase: 1000 },
  ml: { family: "volume", toBase: 1 },
  milliliter: { family: "volume", toBase: 1 },
  millilitre: { family: "volume", toBase: 1 },
  milliliters: { family: "volume", toBase: 1 },
  millilitres: { family: "volume", toBase: 1 },
  doz: { family: "count", toBase: 12 },
  dozen: { family: "count", toBase: 12 },
  dozens: { family: "count", toBase: 12 },
  pc: { family: "count", toBase: 1 },
  pcs: { family: "count", toBase: 1 },
  piece: { family: "count", toBase: 1 },
  pieces: { family: "count", toBase: 1 },
  no: { family: "count", toBase: 1 },
  nos: { family: "count", toBase: 1 },
  unit: { family: "count", toBase: 1 },
  units: { family: "count", toBase: 1 },
};

function normalizeUnitName(name) {
  return String(name || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z]/g, "");
}

function formatSmallMovementUnit(quantity, unitName = "") {
  const num = Number(quantity || 0);
  const rawUnit = String(unitName || "").trim();
  const norm = rawUnit.toLowerCase().replace(/[^a-z]/g, "");
  if (num > 0 && num < 1) {
    if (
      ["kg", "kgs", "kilo", "kilos", "kilogram", "kilograms", "kilogramkg"].includes(norm) ||
      /\b(kg|kgs|kilo|kilos|kilo\s*gram|kilo\s*grams|kilogram|kilograms)\b/i.test(rawUnit)
    ) {
      return { quantity: Math.round(num * 1000 * 1000) / 1000, unitName: "g" };
    }
    if (
      ["l", "ltr", "ltrs", "liter", "liters", "litre", "litres", "litrel", "literl"].includes(
        norm,
      ) ||
      (/\b(l|ltr|ltrs|liter|liters|litre|litres)\b/i.test(rawUnit) && !/milli/i.test(rawUnit))
    ) {
      return { quantity: Math.round(num * 1000 * 1000) / 1000, unitName: "ml" };
    }
  }
  return { quantity: num, unitName: rawUnit };
}

function resolveMovementUnitAndQty(quantity, unitId, unitName = "", allUnits = []) {
  const num = Number(quantity || 0);
  const rawUnit = String(unitName || "").trim();
  const fmt = formatSmallMovementUnit(num, rawUnit);
  if (fmt.unitName === rawUnit) {
    return {
      quantity: fmt.quantity,
      unitId: unitId ? Number(unitId) : null,
      unitName: rawUnit,
    };
  }
  const targetNorm =
    fmt.unitName === "g"
      ? new Set(["g", "gm", "gms", "gram", "grams"])
      : new Set(["ml", "milliliter", "millilitre", "milliliters", "millilitres"]);
  const matched = (allUnits || []).find((u) => targetNorm.has(normalizeUnitName(u.name)));
  if (matched) {
    return {
      quantity: fmt.quantity,
      unitId: Number(matched.id),
      unitName: matched.name,
    };
  }
  return {
    quantity: Math.round(num * 1000) / 1000,
    unitId: unitId ? Number(unitId) : null,
    unitName: rawUnit,
  };
}

function resolveUnitMeta(unitName) {
  const norm = normalizeUnitName(unitName);
  if (norm && UNIT_FAMILY[norm]) {
    return UNIT_FAMILY[norm];
  }
  const lower = String(unitName || "")
    .trim()
    .toLowerCase();
  if (!lower) return null;
  if (
    /\b(kg|kgs|kgm|kgms|kilo|kilos|kilo\s*gram|kilo\s*grams|kilo\s*grm|kilo\s*grms|kilogram|kilograms)\b/i.test(
      lower,
    )
  ) {
    return { family: "mass", toBase: 1000 };
  }
  if (/\b(mg|milli\s*gram|milli\s*grams|milligram|milligrams)\b/i.test(lower)) {
    return { family: "mass", toBase: 0.001 };
  }
  if (/\b(g|gm|gms|grm|grms|gram|grams)\b/i.test(lower) && !/kilo|milli/i.test(lower)) {
    return { family: "mass", toBase: 1 };
  }
  if (
    /\b(ml|milli\s*liter|milli\s*litre|milliliter|millilitre|milliliters|millilitres)\b/i.test(
      lower,
    )
  ) {
    return { family: "volume", toBase: 1 };
  }
  if (/\b(l|ltr|ltrs|liter|liters|litre|litres)\b/i.test(lower) && !/milli/i.test(lower)) {
    return { family: "volume", toBase: 1000 };
  }
  if (/\b(tbsp|tablespoon|tablespoons)\b/i.test(lower)) {
    return { family: "volume", toBase: 15 };
  }
  if (/\b(tsp|teaspoon|teaspoons)\b/i.test(lower)) {
    return { family: "volume", toBase: 5 };
  }
  if (/\b(cup|cups)\b/i.test(lower)) {
    return { family: "volume", toBase: 240 };
  }
  if (/\b(doz|dozen|dozens)\b/i.test(lower)) {
    return { family: "count", toBase: 12 };
  }
  if (/\b(pc|pcs|piece|pieces|no|nos|unit|units)\b/i.test(lower)) {
    return { family: "count", toBase: 1 };
  }
  return null;
}

function parseNumericQty(rawQty) {
  if (typeof rawQty === "number") {
    return Number.isFinite(rawQty) ? rawQty : 0;
  }
  const text = String(rawQty || "").trim();
  if (!text) return 0;
  const direct = Number(text);
  if (Number.isFinite(direct)) return direct;
  const mixed = text.match(/^(\d+(?:\.\d+)?)\s+(\d+)\s*\/\s*(\d+)/);
  if (mixed && Number(mixed[3]) > 0) {
    return Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]);
  }
  const frac = text.match(/^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)/);
  if (frac && Number(frac[2]) > 0) {
    return Number(frac[1]) / Number(frac[2]);
  }
  const lead = text.match(/^(\d+(?:\.\d+)?)/);
  return lead ? Number(lead[1]) : 0;
}

function convertQty(quantity, sourceUnitId, sourceUnitName, targetUnitId, targetUnitName) {
  const qty = Number(quantity);
  if (!Number.isFinite(qty) || qty < 0) return null;
  if (sourceUnitId && targetUnitId && String(sourceUnitId) === String(targetUnitId)) {
    return qty;
  }
  const srcNorm = normalizeUnitName(sourceUnitName);
  const tgtNorm = normalizeUnitName(targetUnitName);
  if (srcNorm && tgtNorm && srcNorm === tgtNorm) {
    return qty;
  }
  const srcMeta = resolveUnitMeta(sourceUnitName);
  const tgtMeta = resolveUnitMeta(targetUnitName);
  if (srcMeta && tgtMeta && srcMeta.family === tgtMeta.family) {
    return (qty * srcMeta.toBase) / tgtMeta.toBase;
  }
  return qty;
}

let inventorySchemaPromise = null;

export async function ensureInventorySchema() {
  if (!inventorySchemaPromise) {
    inventorySchemaPromise = (async () => {
      await q(
        `ALTER TABLE public.categories ADD COLUMN IF NOT EXISTS show_in_inventory BOOLEAN NOT NULL DEFAULT true`,
      );
      await q(
        `ALTER TABLE public.categories ADD COLUMN IF NOT EXISTS is_recipe_category BOOLEAN NOT NULL DEFAULT false`,
      );
      await q(
        `ALTER TABLE public.items ADD COLUMN IF NOT EXISTS show_in_inventory BOOLEAN NOT NULL DEFAULT true`,
      );
      await q(`
        CREATE TABLE IF NOT EXISTS public.stock_out_reminder_schedules (
          id BIGSERIAL PRIMARY KEY,
          location_id BIGINT NULL,
          meal VARCHAR(32) NOT NULL,
          reminder_time VARCHAR(5) NOT NULL,
          enabled BOOLEAN NOT NULL DEFAULT TRUE,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);
      await q(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_stock_out_reminder_loc_meal
          ON public.stock_out_reminder_schedules ((COALESCE(location_id, 0)), meal)
      `);
      await q(`
        CREATE TABLE IF NOT EXISTS public.inventory_user_preferences (
          user_id BIGINT PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
          stock_tab VARCHAR(32) NOT NULL DEFAULT 'low_stock',
          stock_page_size INT NOT NULL DEFAULT 10,
          txn_tab VARCHAR(32) NOT NULL DEFAULT 'stock_in',
          txn_page_size INT NOT NULL DEFAULT 10,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
      `);
      await q(
        `ALTER TABLE public.inventory_user_preferences ADD COLUMN IF NOT EXISTS stock_location_tab VARCHAR(32) NOT NULL DEFAULT ''`,
      );
      await q(
        `ALTER TABLE public.inventory_user_preferences ADD COLUMN IF NOT EXISTS stock_category_id VARCHAR(32) NOT NULL DEFAULT ''`,
      );
      await q(
        `ALTER TABLE public.inventory_user_preferences ADD COLUMN IF NOT EXISTS txn_location_scope VARCHAR(32) NOT NULL DEFAULT 'all'`,
      );
      await q(
        `ALTER TABLE public.inventory_user_preferences ADD COLUMN IF NOT EXISTS stock_sort_col VARCHAR(60) NOT NULL DEFAULT 'item_name'`,
      );
      await q(
        `ALTER TABLE public.inventory_user_preferences ADD COLUMN IF NOT EXISTS stock_sort_dir VARCHAR(10) NOT NULL DEFAULT 'asc'`,
      );
      await q(
        `ALTER TABLE public.inventory_user_preferences ADD COLUMN IF NOT EXISTS txn_sort_col VARCHAR(60) NOT NULL DEFAULT 'txn_date'`,
      );
      await q(
        `ALTER TABLE public.inventory_user_preferences ADD COLUMN IF NOT EXISTS txn_sort_dir VARCHAR(10) NOT NULL DEFAULT 'desc'`,
      );
      await q(`
        CREATE TABLE IF NOT EXISTS public.inventory_balances (
          id BIGSERIAL PRIMARY KEY,
          location_id BIGINT REFERENCES public.marketing_locations(id) ON DELETE CASCADE,
          item_id BIGINT NOT NULL REFERENCES public.items(id) ON DELETE CASCADE,
          unit_id BIGINT REFERENCES public.units(id) ON DELETE SET NULL,
          quantity_on_hand NUMERIC(12,3) NOT NULL DEFAULT 0,
          reorder_level NUMERIC(12,3) NOT NULL DEFAULT 0,
          updated_by BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
      `);
      await q(
        `ALTER TABLE public.inventory_balances ADD COLUMN IF NOT EXISTS is_pinned BOOLEAN NOT NULL DEFAULT false`,
      );
      await q(
        `ALTER TABLE public.inventory_balances ADD COLUMN IF NOT EXISTS pinned_at TIMESTAMPTZ`,
      );
      await q(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_inventory_balances_loc_item
          ON public.inventory_balances(location_id, item_id)
          WHERE location_id IS NOT NULL
      `);
      await q(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_inventory_balances_null_loc_item
          ON public.inventory_balances(item_id)
          WHERE location_id IS NULL
      `);
      await q(`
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
        )
      `);
      await q(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_inventory_txn_source_unique
          ON public.inventory_transactions(source_type, source_id, item_id)
          WHERE source_id IS NOT NULL
      `);
      await q(`
        CREATE INDEX IF NOT EXISTS idx_inventory_txn_date_desc
          ON public.inventory_transactions(txn_date DESC, id DESC)
      `);
      await q(
        `ALTER TABLE public.inventory_transactions ADD COLUMN IF NOT EXISTS food_timing VARCHAR(80)`,
      );
      await q(
        `ALTER TABLE public.inventory_transactions ADD COLUMN IF NOT EXISTS recipe_name VARCHAR(255)`,
      );
      await q(
        `ALTER TABLE public.inventory_transactions ADD COLUMN IF NOT EXISTS deducted_quantity NUMERIC(12,3)`,
      );
      await q(
        `CREATE INDEX IF NOT EXISTS idx_inventory_txn_type_date_desc ON public.inventory_transactions(txn_type, txn_date DESC, id DESC)`,
      );
      await q(
        `CREATE INDEX IF NOT EXISTS idx_inventory_balances_item ON public.inventory_balances(item_id, location_id)`,
      );
    })().catch((err) => {
      inventorySchemaPromise = null;
      console.error("Failed to ensure inventory schema", err);
    });
  }
  await inventorySchemaPromise;
}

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

export async function recordInventoryTransaction({
  locationId = null,
  itemId,
  txnType = "stock_in",
  quantity,
  unitId = null,
  txnDate = null,
  notes = "",
  foodTiming = null,
  recipeName = null,
  sourceType = "manual",
  sourceId = null,
  userId = null,
}) {
  await ensureInventorySchema();
  const cleanLoc = /^\d+$/.test(String(locationId || "").trim()) ? Number(locationId) : null;
  const cleanItem = /^\d+$/.test(String(itemId || "").trim()) ? Number(itemId) : null;
  const cleanUnit = /^\d+$/.test(String(unitId || "").trim()) ? Number(unitId) : null;
  const cleanType = ["stock_in", "stock_out", "adjustment"].includes(txnType)
    ? txnType
    : "stock_in";
  const numQty = Number(quantity);

  if (
    !cleanItem ||
    !Number.isFinite(numQty) ||
    numQty < 0 ||
    (cleanType !== "adjustment" && numQty <= 0)
  ) {
    const err = new Error("Valid item and quantity are required.");
    err.status = 400;
    throw err;
  }
  if (cleanType === "stock_out" && sourceType === "manual" && !String(notes || "").trim()) {
    const err = new Error("Note is required for stock out.");
    err.status = 400;
    throw err;
  }

  const cleanDate =
    txnDate && /^\d{4}-\d{2}-\d{2}$/.test(String(txnDate).slice(0, 10))
      ? String(txnDate).slice(0, 10)
      : todayIso();

  // Check idempotency if sourceId is provided
  if (sourceId != null && sourceType) {
    const dup = await q(
      `SELECT id FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) inventory_transactions
        WHERE source_type = $1 AND source_id = $2::bigint AND item_id = $3::bigint
        LIMIT 1`,
      [sourceType, sourceId, cleanItem],
    );
    if (dup.rowCount > 0) {
      return { skipped: true, reason: "duplicate_source" };
    }
  }

  const existingBalRes = cleanLoc
    ? await q(
        `SELECT b.*, u.name AS unit_name
           FROM public.inventory_balances b
           LEFT JOIN public.units u ON u.id = b.unit_id
          WHERE b.location_id = $1::bigint AND b.item_id = $2::bigint
          LIMIT 1`,
        [cleanLoc, cleanItem],
      )
    : await q(
        `SELECT b.*, u.name AS unit_name
           FROM public.inventory_balances b
           LEFT JOIN public.units u ON u.id = b.unit_id
          WHERE b.location_id IS NULL AND b.item_id = $1::bigint
          LIMIT 1`,
        [cleanItem],
      );

  const srcUnitRes = cleanUnit
    ? await q(`SELECT id, name FROM public.units WHERE id = $1`, [cleanUnit])
    : { rows: [] };
  const srcUnitName = srcUnitRes.rows[0]?.name || "";

  let balanceRow = existingBalRes.rows[0] || null;
  let effectiveLoc = cleanLoc;
  if (!balanceRow && !cleanLoc) {
    const anyBalRes = await q(
      `SELECT b.*, u.name AS unit_name
         FROM public.inventory_balances b
         LEFT JOIN public.units u ON u.id = b.unit_id
        WHERE b.item_id = $1::bigint
        ORDER BY b.updated_at DESC
        LIMIT 2`,
      [cleanItem],
    );
    if (anyBalRes.rowCount === 1) {
      balanceRow = anyBalRes.rows[0];
      effectiveLoc = balanceRow.location_id ?? null;
    }
  }
  let effectiveQty = numQty;
  let effectiveUnitId = cleanUnit;

  let actualDeductedQty = cleanType === "stock_out" ? 0 : null;
  if (balanceRow) {
    if (balanceRow.unit_id && cleanUnit) {
      const converted = convertQty(
        numQty,
        cleanUnit,
        srcUnitName,
        balanceRow.unit_id,
        balanceRow.unit_name,
      );
      if (converted !== null) {
        effectiveQty = converted;
        effectiveUnitId = balanceRow.unit_id;
      }
    } else if (balanceRow.unit_id && !cleanUnit) {
      effectiveUnitId = balanceRow.unit_id;
    }

    const prevQty = Number(balanceRow.quantity_on_hand || 0);
    let nextQty = prevQty;
    if (cleanType === "stock_in") nextQty = prevQty + effectiveQty;
    else if (cleanType === "stock_out") {
      // Allow stock_out to go down to -2% of the most recent stock_in ("last bought") quantity.
      const lastInRes = await q(
        `SELECT t.quantity::float8 AS quantity,
                t.unit_id,
                u.name AS unit_name
           FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) t
           LEFT JOIN public.units u ON u.id = t.unit_id
          WHERE t.item_id = $1
            AND t.txn_type = 'stock_in'
            AND COALESCE(t.quantity, 0) > 0
            AND ($2::bigint IS NULL OR t.location_id = $2::bigint OR t.location_id IS NULL)
          ORDER BY (CASE WHEN $2::bigint IS NOT NULL AND t.location_id = $2::bigint THEN 0 ELSE 1 END) ASC,
                   t.txn_date DESC,
                   t.id DESC
          LIMIT 1`,
        [cleanItem, effectiveLoc],
      );
      let minAllowedQty = 0;
      if (lastInRes.rowCount) {
        const lastRow = lastInRes.rows[0];
        let lastBoughtQty = Number(lastRow.quantity || 0);
        if (balanceRow.unit_id && lastRow.unit_id) {
          const convertedLast = convertQty(
            lastBoughtQty,
            lastRow.unit_id,
            lastRow.unit_name,
            balanceRow.unit_id,
            balanceRow.unit_name,
          );
          if (convertedLast !== null) lastBoughtQty = convertedLast;
        }
        if (Number.isFinite(lastBoughtQty) && lastBoughtQty > 0) {
          minAllowedQty = -Math.round(lastBoughtQty * 0.02 * 1000) / 1000;
        }
      }
      nextQty = Math.max(minAllowedQty, prevQty - effectiveQty);
    } else nextQty = effectiveQty;

    nextQty = Math.round(nextQty * 1000) / 1000;
    actualDeductedQty =
      cleanType === "stock_out" ? Math.round(Math.max(0, prevQty - nextQty) * 1000) / 1000 : null;

    const becameOutOfStock = prevQty > 0 && nextQty <= 0;
    const updated = await q(
      `UPDATE public.inventory_balances
          SET quantity_on_hand = $2,
              unit_id = COALESCE(unit_id, $3),
              pinned_at = CASE
                WHEN $5::boolean AND COALESCE(is_pinned, false) THEN now()
                ELSE pinned_at
              END,
              updated_by = $4,
              updated_at = now()
        WHERE id = $1
        RETURNING *`,
      [balanceRow.id, nextQty, effectiveUnitId, userId, becameOutOfStock],
    );
    balanceRow = updated.rows[0];
  } else {
    const initialQty = cleanType === "stock_out" ? 0 : Math.round(effectiveQty * 1000) / 1000;
    const inserted = await q(
      `INSERT INTO public.inventory_balances (location_id, item_id, unit_id, quantity_on_hand, reorder_level, updated_by)
       VALUES ($1, $2, $3, $4, 0, $5)
       RETURNING *`,
      [effectiveLoc, cleanItem, effectiveUnitId, initialQty, userId],
    );
    balanceRow = inserted.rows[0];
  }

  const cleanRecipeName =
    cleanType === "stock_out" && String(recipeName || "").trim()
      ? String(recipeName).trim().slice(0, 255)
      : null;
  const cleanFoodTiming =
    cleanType === "stock_out" && cleanRecipeName && String(foodTiming || "").trim()
      ? String(foodTiming).trim().slice(0, 80)
      : null;

  const txn = await q(
    `INSERT INTO public.inventory_transactions
      (location_id, item_id, txn_type, quantity, deducted_quantity, unit_id, source_type, source_id, txn_date, notes, food_timing, recipe_name, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::date, $10, $11, $12, $13)
     RETURNING *`,
    [
      effectiveLoc,
      cleanItem,
      cleanType,
      Math.round(effectiveQty * 1000) / 1000,
      actualDeductedQty,
      effectiveUnitId,
      sourceType,
      sourceId ? Number(sourceId) : null,
      cleanDate,
      String(notes || "").trim() || null,
      cleanFoodTiming,
      cleanRecipeName,
      userId,
    ],
  );

  return { balance: balanceRow, transaction: txn.rows[0] };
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

export async function autoRecordPurchaseStockIn({
  locationId = null,
  itemId = null,
  itemName = "",
  categoryId = null,
  quantity = null,
  unitId = null,
  txnDate = null,
  sourceType = "manual",
  sourceId = null,
  notes = "",
  userId = null,
}) {
  try {
    let resolvedItemId = /^\d+$/.test(String(itemId || "").trim()) ? Number(itemId) : null;
    if (!resolvedItemId && String(itemName || "").trim()) {
      const cleanCat = /^\d+$/.test(String(categoryId || "").trim()) ? Number(categoryId) : null;
      const lookup = cleanCat
        ? await q(
            `SELECT id FROM public.items WHERE category_id = $1 AND LOWER(TRIM(name)) = LOWER(TRIM($2)) LIMIT 1`,
            [cleanCat, String(itemName).trim()],
          )
        : await q(`SELECT id FROM public.items WHERE LOWER(TRIM(name)) = LOWER(TRIM($1)) LIMIT 1`, [
            String(itemName).trim(),
          ]);
      resolvedItemId = lookup.rows[0]?.id || null;
    }
    if (!resolvedItemId || !(Number(quantity) > 0)) return null;
    itemId = resolvedItemId;
    const visCheck = await q(
      `SELECT COALESCE(c.show_in_inventory, true) AS cat_vis,
              COALESCE(i.show_in_inventory, true) AS item_vis
         FROM public.items i
         JOIN public.categories c ON c.id = i.category_id
        WHERE i.id = $1::bigint
        LIMIT 1`,
      [itemId],
    );
    if (visCheck.rows[0]?.cat_vis === false || visCheck.rows[0]?.item_vis === false) return null;
    return await recordInventoryTransaction({
      locationId,
      itemId,
      txnType: "stock_in",
      quantity: Number(quantity),
      unitId,
      txnDate,
      notes,
      sourceType,
      sourceId,
      userId,
    });
  } catch (err) {
    console.error("autoRecordPurchaseStockIn skipped:", err?.message || err);
    return null;
  }
}

export async function syncRecentPurchasesToInventory({
  locationId = "",
  userId = null,
  days = 30,
}) {
  await ensureInventorySchema();
  const cleanLoc = /^\d+$/.test(String(locationId || "").trim()) ? String(locationId).trim() : "";
  const safeDays = Math.min(90, Math.max(1, Number(days) || 30));

  const mktRes = await q(
    `SELECT m.id,
            m.location_id,
            m.item_id,
            COALESCE(NULLIF(m.purchased_quantity, 0), m.quantity) AS qty,
            COALESCE(m.purchased_unit_id, m.unit_id) AS unit_id,
            m.purchase_date::text AS txn_date,
            m.item_name
       FROM (SELECT * FROM public.marketing_list_items WHERE COALESCE(is_deleted, FALSE) = FALSE) m
      WHERE m.status = 'purchased'
        AND m.item_id IS NOT NULL
        AND COALESCE(NULLIF(m.purchased_quantity, 0), m.quantity) > 0
        AND m.purchase_date >= ((now() AT TIME ZONE 'Asia/Kolkata')::date - ($2 || ' days')::interval)::date
        AND ($1 = '' OR m.location_id = NULLIF($1, '')::bigint)
      ORDER BY m.purchase_date ASC, m.id ASC`,
    [cleanLoc, safeDays],
  );

  const expRes = await q(
    `SELECT e.id,
            e.location_id,
            e.item_id,
            e.quantity AS qty,
            e.unit_id,
            e.expense_date::text AS txn_date
       FROM (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e
      WHERE e.item_id IS NOT NULL
        AND e.quantity > 0
        AND e.expense_date >= ((now() AT TIME ZONE 'Asia/Kolkata')::date - ($2 || ' days')::interval)::date
        AND ($1 = '' OR e.location_id = NULLIF($1, '')::bigint)
        AND NOT EXISTS (
          SELECT 1
            FROM (SELECT * FROM public.marketing_list_items WHERE COALESCE(is_deleted, FALSE) = FALSE) m
           WHERE m.expense_id = e.id
             AND m.status = 'purchased'
        )
      ORDER BY e.expense_date ASC, e.id ASC`,
    [cleanLoc, safeDays],
  );

  let syncedCount = 0;
  for (const row of mktRes.rows || []) {
    const res = await autoRecordPurchaseStockIn({
      locationId: row.location_id,
      itemId: row.item_id,
      quantity: row.qty,
      unitId: row.unit_id,
      txnDate: row.txn_date,
      sourceType: "marketing_purchase",
      sourceId: row.id,
      notes: "Synced from Marketing List purchase",
      userId,
    });
    if (res && !res.skipped) syncedCount += 1;
  }

  for (const row of expRes.rows || []) {
    const res = await autoRecordPurchaseStockIn({
      locationId: row.location_id,
      itemId: row.item_id,
      quantity: row.qty,
      unitId: row.unit_id,
      txnDate: row.txn_date,
      sourceType: "direct_expense",
      sourceId: row.id,
      notes: "Synced from Direct Expense",
      userId,
    });
    if (res && !res.skipped) syncedCount += 1;
  }

  return { syncedCount };
}

export async function deductDietChartDayFromInventory({ date, locationId = "", userId = null }) {
  await ensureInventorySchema();
  const cleanDate = String(date || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
    const err = new Error("Valid date (YYYY-MM-DD) is required.");
    err.status = 400;
    throw err;
  }
  const cleanLoc = /^\d+$/.test(String(locationId || "").trim()) ? String(locationId).trim() : "";

  const [entriesRes, balancesRes, unitsRes] = await Promise.all([
    cleanLoc
      ? q(
          `SELECT id, location_id, recipe_snapshot AS recipe, servings
             FROM (SELECT * FROM public.food_chart_entries WHERE COALESCE(is_deleted, FALSE) = FALSE) food_chart_entries
            WHERE chart_date = $1::date
              AND (location_id = $2::bigint OR location_id IS NULL)`,
          [cleanDate, cleanLoc],
        )
      : q(
          `SELECT id, location_id, recipe_snapshot AS recipe, servings
             FROM (SELECT * FROM public.food_chart_entries WHERE COALESCE(is_deleted, FALSE) = FALSE) food_chart_entries
            WHERE chart_date = $1::date`,
          [cleanDate],
        ),
    q(
      `SELECT b.item_id, b.location_id, b.unit_id, i.name AS item_name
         FROM public.inventory_balances b
         JOIN public.items i ON i.id = b.item_id
        WHERE ($1 = '' OR b.location_id = NULLIF($1, '')::bigint OR b.location_id IS NULL)
          AND b.quantity_on_hand > 0`,
      [cleanLoc],
    ),
    q(`SELECT id, name FROM public.units`),
  ]);

  const [mappingLookup] = await Promise.all([getIngredientMappingLookup()]);
  const balanceByItemId = new Map();
  for (const b of balancesRes.rows || []) {
    if (!balanceByItemId.has(Number(b.item_id))) {
      balanceByItemId.set(Number(b.item_id), b);
    }
  }

  const unitByName = new Map();
  for (const u of unitsRes.rows || []) {
    unitByName.set(normalizeUnitName(u.name), u.id);
  }

  const balanceByItemName = new Map();
  for (const b of balancesRes.rows || []) {
    const norm = String(b.item_name || "")
      .trim()
      .toLowerCase();
    if (norm && !balanceByItemName.has(norm)) {
      balanceByItemName.set(norm, b);
    }
  }

  let deductedCount = 0;
  let skippedAlreadyDeducted = 0;
  const unmatchedIngredients = new Set();

  for (const entry of entriesRes.rows || []) {
    const recipe = entry.recipe || {};
    const baseServings = Math.max(1, Number(recipe.servings) || 2);
    const ratio = Math.max(0.25, Number(entry.servings) || baseServings) / baseServings;
    const ingredients = Array.isArray(recipe.ingredients) ? recipe.ingredients : [];

    for (const ing of ingredients) {
      const ingName = String(ing?.name || "")
        .trim()
        .toLowerCase();
      const rawQty = Number(ing?.quantity);
      if (!ingName || !Number.isFinite(rawQty) || rawQty <= 0) continue;

      const mappedEntry = mappingLookup.get(ingName);
      if (mappedEntry?.mappingStatus === "skipped") {
        continue;
      }
      let matched = mappedEntry?.itemId ? balanceByItemId.get(mappedEntry.itemId) : null;
      if (!matched) {
        matched = balanceByItemName.get(ingName);
      }
      if (!matched) {
        for (const [bName, bRow] of balanceByItemName.entries()) {
          if (ingName.includes(bName) || bName.includes(ingName)) {
            matched = bRow;
            break;
          }
        }
      }
      if (!matched) {
        unmatchedIngredients.add(ing.name);
        continue;
      }

      const scaledQty = Math.round(rawQty * ratio * 1000) / 1000;
      const ingUnitId = unitByName.get(normalizeUnitName(ing?.unit)) || matched.unit_id;
      const res = await recordInventoryTransaction({
        locationId: entry.location_id || (cleanLoc ? Number(cleanLoc) : matched.location_id),
        itemId: matched.item_id,
        txnType: "stock_out",
        quantity: scaledQty,
        unitId: ingUnitId,
        txnDate: cleanDate,
        notes: `Diet Chart: ${recipe.name || "Recipe"}`,
        sourceType: "food_chart",
        sourceId: entry.id,
        userId,
      });
      if (res?.skipped) {
        skippedAlreadyDeducted += 1;
      } else {
        deductedCount += 1;
      }
    }
  }

  return {
    deductedCount,
    skippedAlreadyDeducted,
    unmatchedCount: unmatchedIngredients.size,
  };
}

export async function setCategoryInventoryVisibility({ categoryId, showInInventory }) {
  await ensureInventorySchema();
  const cleanCat = /^\d+$/.test(String(categoryId || "").trim()) ? Number(categoryId) : null;
  if (!cleanCat) {
    const err = new Error("Valid category is required.");
    err.status = 400;
    throw err;
  }
  const res = await q(
    `UPDATE public.categories
        SET show_in_inventory = $2,
            updated_at = now()
      WHERE id = $1
      RETURNING id, name, COALESCE(show_in_inventory, true) AS show_in_inventory`,
    [cleanCat, showInInventory !== false],
  );
  return res.rows[0] || null;
}

export async function listItemsVisibility({ categoryId }) {
  await ensureInventorySchema();
  const cleanCat = /^\d+$/.test(String(categoryId || "").trim()) ? Number(categoryId) : null;
  if (!cleanCat) return [];
  const res = await q(
    `SELECT id, name, category_id, COALESCE(show_in_inventory, true) AS show_in_inventory
       FROM public.items
      WHERE category_id = $1
      ORDER BY LOWER(name) ASC, id ASC`,
    [cleanCat],
  );
  return res.rows || [];
}

export async function setItemInventoryVisibility({ itemId, showInInventory }) {
  await ensureInventorySchema();
  const cleanItem = /^\d+$/.test(String(itemId || "").trim()) ? Number(itemId) : null;
  if (!cleanItem) {
    const err = new Error("Valid item is required.");
    err.status = 400;
    throw err;
  }
  const res = await q(
    `UPDATE public.items
        SET show_in_inventory = $2,
            updated_at = now()
      WHERE id = $1
      RETURNING id, name, category_id, COALESCE(show_in_inventory, true) AS show_in_inventory`,
    [cleanItem, showInInventory !== false],
  );
  return res.rows[0] || null;
}

export async function deleteTodayStockOutTransaction({ transactionId, userId = null }) {
  await ensureInventorySchema();
  const cleanId = /^\d+$/.test(String(transactionId || "").trim()) ? Number(transactionId) : null;
  if (!cleanId) {
    const err = new Error("Valid stock movement ID is required.");
    err.status = 400;
    throw err;
  }

  const txnRes = await q(
    `SELECT t.id,
            t.location_id,
            t.item_id,
            t.txn_type,
            t.quantity,
            t.deducted_quantity,
            t.unit_id,
            TO_CHAR(t.txn_date, 'YYYY-MM-DD') AS txn_date_iso,
            u.name AS unit_name
       FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) t
       LEFT JOIN public.units u ON u.id = t.unit_id
      WHERE t.id = $1
      LIMIT 1`,
    [cleanId],
  );
  const txn = txnRes.rows?.[0];
  if (!txn) {
    const err = new Error("Stock movement not found.");
    err.status = 404;
    throw err;
  }
  if (txn.txn_type !== "stock_out") {
    const err = new Error("Only Stock Out movements can be deleted.");
    err.status = 400;
    throw err;
  }
  const minAllowedDate = dateMinusDays(6);
  const maxAllowedDate = todayIso();
  if (!txn.txn_date_iso || txn.txn_date_iso < minAllowedDate || txn.txn_date_iso > maxAllowedDate) {
    const err = new Error("Only Stock Out movements from the last 7 days can be deleted.");
    err.status = 400;
    throw err;
  }

  const cleanLoc = txn.location_id ? Number(txn.location_id) : null;
  const cleanItem = Number(txn.item_id);
  const txnQty = Number(txn.quantity || 0);

  const existingBalRes = cleanLoc
    ? await q(
        `SELECT b.*, u.name AS unit_name
           FROM public.inventory_balances b
           LEFT JOIN public.units u ON u.id = b.unit_id
          WHERE b.location_id = $1::bigint AND b.item_id = $2::bigint
          LIMIT 1`,
        [cleanLoc, cleanItem],
      )
    : await q(
        `SELECT b.*, u.name AS unit_name
           FROM public.inventory_balances b
           LEFT JOIN public.units u ON u.id = b.unit_id
          WHERE b.location_id IS NULL AND b.item_id = $1::bigint
          LIMIT 1`,
        [cleanItem],
      );

  let balanceRow = existingBalRes.rows?.[0] || null;
  const hasRecordedDeducted =
    txn.deducted_quantity !== null &&
    txn.deducted_quantity !== undefined &&
    Number.isFinite(Number(txn.deducted_quantity));
  let restoreQty = hasRecordedDeducted ? Math.max(0, Number(txn.deducted_quantity)) : txnQty;

  if (balanceRow) {
    if (!hasRecordedDeducted && balanceRow.unit_id && txn.unit_id) {
      const converted = convertQty(
        txnQty,
        txn.unit_id,
        txn.unit_name,
        balanceRow.unit_id,
        balanceRow.unit_name,
      );
      if (converted !== null) {
        restoreQty = converted;
      }
    }
    const nextQty =
      Math.round((Number(balanceRow.quantity_on_hand || 0) + restoreQty) * 1000) / 1000;
    const updated = await q(
      `UPDATE public.inventory_balances
          SET quantity_on_hand = $2,
              updated_by = $3,
              updated_at = now()
        WHERE id = $1
        RETURNING *`,
      [balanceRow.id, nextQty, userId],
    );
    balanceRow = updated.rows[0];
  } else {
    const initialQty = Math.round(restoreQty * 1000) / 1000;
    const inserted = await q(
      `INSERT INTO public.inventory_balances (location_id, item_id, unit_id, quantity_on_hand, reorder_level, updated_by)
       VALUES ($1, $2, $3, $4, 0, $5)
       RETURNING *`,
      [cleanLoc, cleanItem, txn.unit_id || null, initialQty, userId],
    );
    balanceRow = inserted.rows[0];
  }

  await q(
    `UPDATE public.inventory_transactions
        SET is_deleted = TRUE,
            deleted_by = $2,
            deleted_at = now(),
            updated_by = $2,
            updated_at = now()
      WHERE id = $1
        AND COALESCE(is_deleted, FALSE) = FALSE`,
    [cleanId, userId ?? null],
  );

  return {
    deletedId: cleanId,
    restoredQuantity: Math.round(restoreQty * 1000) / 1000,
    balance: balanceRow,
  };
}

export async function restoreStockOutTransaction({ transactionId, userId = null }) {
  await ensureInventorySchema();
  const cleanId = /^\d+$/.test(String(transactionId || "").trim()) ? Number(transactionId) : null;
  if (!cleanId) {
    const err = new Error("Valid stock movement ID is required.");
    err.status = 400;
    throw err;
  }

  const txnRes = await q(
    `SELECT t.id,
            t.location_id,
            t.item_id,
            t.txn_type,
            t.quantity,
            t.deducted_quantity,
            t.unit_id,
            u.name AS unit_name
       FROM public.inventory_transactions t
       LEFT JOIN public.units u ON u.id = t.unit_id
      WHERE t.id = $1
        AND COALESCE(t.is_deleted, FALSE) = TRUE
      LIMIT 1`,
    [cleanId],
  );
  const txn = txnRes.rows?.[0];
  if (!txn) {
    const err = new Error("Deleted stock movement not found.");
    err.status = 404;
    throw err;
  }

  const cleanLoc = txn.location_id ? Number(txn.location_id) : null;
  const cleanItem = Number(txn.item_id);
  const txnQty = Number(txn.quantity || 0);

  let balanceRow = null;
  let deductQty = 0;

  if (txn.txn_type === "stock_out") {
    const existingBalRes = cleanLoc
      ? await q(
          `SELECT b.*, u.name AS unit_name
             FROM public.inventory_balances b
             LEFT JOIN public.units u ON u.id = b.unit_id
            WHERE b.location_id = $1::bigint AND b.item_id = $2::bigint
            LIMIT 1`,
          [cleanLoc, cleanItem],
        )
      : await q(
          `SELECT b.*, u.name AS unit_name
             FROM public.inventory_balances b
             LEFT JOIN public.units u ON u.id = b.unit_id
            WHERE b.location_id IS NULL AND b.item_id = $1::bigint
            LIMIT 1`,
          [cleanItem],
        );

    balanceRow = existingBalRes.rows?.[0] || null;
    const hasRecordedDeducted =
      txn.deducted_quantity !== null &&
      txn.deducted_quantity !== undefined &&
      Number.isFinite(Number(txn.deducted_quantity));
    deductQty = hasRecordedDeducted ? Math.max(0, Number(txn.deducted_quantity)) : txnQty;

    if (balanceRow) {
      if (!hasRecordedDeducted && balanceRow.unit_id && txn.unit_id) {
        const converted = convertQty(
          txnQty,
          txn.unit_id,
          txn.unit_name,
          balanceRow.unit_id,
          balanceRow.unit_name,
        );
        if (converted !== null) {
          deductQty = converted;
        }
      }
      const nextQty = Math.max(
        0,
        Math.round((Number(balanceRow.quantity_on_hand || 0) - deductQty) * 1000) / 1000,
      );
      const updated = await q(
        `UPDATE public.inventory_balances
            SET quantity_on_hand = $2,
                updated_by = $3,
                updated_at = now()
          WHERE id = $1
          RETURNING *`,
        [balanceRow.id, nextQty, userId],
      );
      balanceRow = updated.rows[0];
    }
  }

  await q(
    `UPDATE public.inventory_transactions
        SET is_deleted = FALSE,
            deleted_by = NULL,
            deleted_at = NULL,
            updated_by = $2,
            updated_at = now()
      WHERE id = $1
        AND COALESCE(is_deleted, FALSE) = TRUE`,
    [cleanId, userId ?? null],
  );

  return {
    ok: true,
    restoredId: cleanId,
    deductedQuantity: Math.round(deductQty * 1000) / 1000,
    balance: balanceRow,
  };
}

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

let recipePlannedStockOutTableReady = false;
async function ensureRecipePlannedStockOutTable() {
  if (recipePlannedStockOutTableReady) return;
  await q(`
    CREATE TABLE IF NOT EXISTS public.recipe_planned_stock_outs (
      id BIGSERIAL PRIMARY KEY,
      recipe_key TEXT NOT NULL,
      recipe_name TEXT NOT NULL,
      item_id BIGINT NOT NULL REFERENCES public.items(id) ON DELETE CASCADE,
      category_id BIGINT REFERENCES public.categories(id) ON DELETE SET NULL,
      quantity NUMERIC(14,4) NOT NULL CHECK (quantity > 0),
      unit_id BIGINT REFERENCES public.units(id) ON DELETE SET NULL,
      updated_by BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (recipe_key, item_id)
    )
  `);
  await q(
    `CREATE INDEX IF NOT EXISTS idx_recipe_planned_stock_outs_key ON public.recipe_planned_stock_outs(recipe_key)`,
  );
  recipePlannedStockOutTableReady = true;
}

export async function getPlannedStockOutForRecipe({ recipeName } = {}) {
  await ensureInventorySchema();
  await ensureRecipePlannedStockOutTable();
  const cleanName = String(recipeName || "").trim();
  if (!cleanName) {
    const err = new Error("Recipe name is required.");
    err.status = 400;
    throw err;
  }
  const recipeKey = cleanName.toLowerCase();
  const res = await q(
    `SELECT p.item_id,
            i.name AS item_name,
            COALESCE(p.category_id, i.category_id) AS category_id,
            c.name AS category_name,
            p.quantity::float8 AS quantity,
            p.unit_id,
            u.name AS unit_name
       FROM public.recipe_planned_stock_outs p
       JOIN public.items i ON i.id = p.item_id
       LEFT JOIN public.categories c ON c.id = COALESCE(p.category_id, i.category_id)
       LEFT JOIN public.units u ON u.id = p.unit_id
      WHERE p.recipe_key = $1
      ORDER BY p.id ASC`,
    [recipeKey],
  );
  return {
    recipeName: cleanName,
    items: (res.rows || []).map((r) => ({
      itemId: Number(r.item_id),
      itemName: r.item_name,
      categoryId: r.category_id ? Number(r.category_id) : null,
      categoryName: r.category_name || "",
      quantity: Number(r.quantity || 0),
      unitId: r.unit_id ? Number(r.unit_id) : null,
      unitName: r.unit_name || "",
    })),
  };
}

export async function savePlannedStockOutForRecipe({
  recipeName,
  items = [],
  userId = null,
  confirmThresholdWarning = false,
} = {}) {
  await ensureInventorySchema();
  await ensureRecipePlannedStockOutTable();
  const cleanName = String(recipeName || "").trim();
  if (!cleanName) {
    const err = new Error("Recipe name is required.");
    err.status = 400;
    throw err;
  }
  const recipeKey = cleanName.toLowerCase();
  const cleanRows = [];
  const seenItemIds = new Set();
  for (const raw of Array.isArray(items) ? items : []) {
    const itemId = Number(raw?.itemId);
    const qty = Number(raw?.quantity);
    if (!Number.isFinite(itemId) || itemId <= 0 || !Number.isFinite(qty) || qty <= 0) continue;
    if (seenItemIds.has(itemId)) continue;
    seenItemIds.add(itemId);
    const categoryId = Number(raw?.categoryId);
    const unitId = Number(raw?.unitId);
    cleanRows.push({
      itemId,
      categoryId: Number.isFinite(categoryId) && categoryId > 0 ? categoryId : null,
      quantity: qty,
      unitId: Number.isFinite(unitId) && unitId > 0 ? unitId : null,
    });
  }

  if (cleanRows.length > 0 && !confirmThresholdWarning) {
    const itemIds = cleanRows.map((r) => r.itemId);
    const [actualRes, unitRes, itemRes] = await Promise.all([
      q(
        `SELECT t.txn_date::text AS txn_date,
                COALESCE(t.food_timing, '') AS food_timing,
                COALESCE(t.location_id, 0) AS location_id,
                LOWER(TRIM(COALESCE(t.recipe_name, ''))) AS recipe_key,
                t.item_id,
                t.quantity::float8 AS quantity,
                t.unit_id,
                u.name AS unit_name
           FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) t
           LEFT JOIN public.units u ON u.id = t.unit_id
          WHERE t.txn_type = 'stock_out'
            AND COALESCE(t.quantity, 0) > 0
            AND TRIM(COALESCE(t.recipe_name, '')) <> ''
            AND t.item_id = ANY($1::bigint[])`,
        [itemIds],
      ),
      q(`SELECT id, name FROM public.units`),
      q(`SELECT id, name FROM public.items WHERE id = ANY($1::bigint[])`, [itemIds]),
    ]);

    const unitNameById = new Map((unitRes?.rows || []).map((u) => [String(u.id), u.name || ""]));
    const itemNameById = new Map((itemRes?.rows || []).map((it) => [String(it.id), it.name || ""]));

    // Group actual transactions per (item_id, batch)
    const rowsByItem = new Map();
    for (const r of actualRes?.rows || []) {
      const iKey = String(r.item_id || "");
      if (!rowsByItem.has(iKey)) rowsByItem.set(iKey, []);
      rowsByItem.get(iKey).push(r);
    }

    const toComparisonBase = (quantity, unitId, unitName) => {
      const qty = Number(quantity);
      if (!Number.isFinite(qty) || qty <= 0) return null;
      const meta = resolveUnitMeta(unitName);
      if (meta) {
        const baseLabel = meta.family === "mass" ? "g" : meta.family === "volume" ? "ml" : "pcs";
        return {
          qty: qty * meta.toBase,
          family: meta.family,
          unitLabel: baseLabel,
        };
      }
      const norm = normalizeUnitName(unitName);
      return {
        qty,
        family: unitId ? `id:${unitId}` : norm ? `name:${norm}` : "raw",
        unitLabel: unitName || "",
      };
    };

    const report = [];
    for (const planned of cleanRows) {
      const iKey = String(planned.itemId);
      const actualRows = rowsByItem.get(iKey) || [];
      const itemName = itemNameById.get(iKey) || `Item #${planned.itemId}`;
      const plannedUnitName = planned.unitId ? unitNameById.get(String(planned.unitId)) || "" : "";
      const fallbackActualUnitId = actualRows[0]?.unit_id || null;
      const fallbackActualUnitName =
        actualRows[0]?.unit_name ||
        (fallbackActualUnitId ? unitNameById.get(String(fallbackActualUnitId)) || "" : "");

      const plannedBase = planned.unitId
        ? toComparisonBase(planned.quantity, planned.unitId, plannedUnitName)
        : toComparisonBase(planned.quantity, fallbackActualUnitId, fallbackActualUnitName);

      let hasHistory = false;
      let minActual = null;
      let maxActual = null;
      let minThreshold = null;
      let maxThreshold = null;
      let batchCount = 0;
      let isOutside = false;

      if (actualRows.length > 0 && plannedBase) {
        const batchSums = new Map();
        for (const ar of actualRows) {
          const arUnitName =
            ar.unit_name || (ar.unit_id ? unitNameById.get(String(ar.unit_id)) || "" : "");
          const arBase = toComparisonBase(ar.quantity, ar.unit_id, arUnitName);
          if (!arBase) continue;
          if (
            arBase.family !== plannedBase.family &&
            plannedBase.family !== "raw" &&
            arBase.family !== "raw"
          ) {
            continue;
          }
          const batchKey = `${ar.txn_date}|${ar.food_timing}|${ar.location_id}|${ar.recipe_key}`;
          batchSums.set(batchKey, (batchSums.get(batchKey) || 0) + arBase.qty);
        }
        const batchVals = Array.from(batchSums.values()).filter((v) => v > 0);
        if (batchVals.length > 0) {
          hasHistory = true;
          batchCount = batchVals.length;
          minActual = Math.min(...batchVals);
          maxActual = Math.max(...batchVals);
          minThreshold = minActual * 0.8;
          maxThreshold = maxActual * 1.2;
          if (plannedBase.qty < minThreshold - 1e-9 || plannedBase.qty > maxThreshold + 1e-9) {
            isOutside = true;
          }
        }
      }

      report.push({
        itemId: planned.itemId,
        itemName,
        plannedQty: Math.round(planned.quantity * 1000) / 1000,
        plannedUnit: plannedUnitName || fallbackActualUnitName || "",
        plannedBaseQty: plannedBase ? Math.round(plannedBase.qty * 1000) / 1000 : null,
        baseUnit: plannedBase?.unitLabel || "",
        minQty: hasHistory ? Math.round(minActual * 1000) / 1000 : null,
        maxQty: hasHistory ? Math.round(maxActual * 1000) / 1000 : null,
        minThresholdQty: hasHistory ? Math.round(minThreshold * 1000) / 1000 : null,
        maxThresholdQty: hasHistory ? Math.round(maxThreshold * 1000) / 1000 : null,
        unit: plannedBase?.unitLabel || plannedUnitName || "",
        batchCount,
        hasHistory,
        inRange: !hasHistory || !isOutside,
      });
    }

    const warnings = report.filter((r) => !r.inRange);
    if (warnings.length > 0) {
      return {
        requiresConfirmation: true,
        recipeName: cleanName,
        hasOutOfRange: true,
        report,
        warnings,
      };
    }
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(`DELETE FROM public.recipe_planned_stock_outs WHERE recipe_key = $1`, [
      recipeKey,
    ]);
    for (const row of cleanRows) {
      await client.query(
        `INSERT INTO public.recipe_planned_stock_outs
           (recipe_key, recipe_name, item_id, category_id, quantity, unit_id, updated_by, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, now())`,
        [
          recipeKey,
          cleanName,
          row.itemId,
          row.categoryId,
          row.quantity,
          row.unitId,
          userId || null,
        ],
      );
    }
    await client.query("COMMIT");
  } catch (txErr) {
    await client.query("ROLLBACK").catch(() => {});
    throw txErr;
  } finally {
    client.release();
  }

  const saved = await getPlannedStockOutForRecipe({ recipeName: cleanName });
  let approxRecipePrice = null;
  if (saved.items.length > 0) {
    const itemIds = [...new Set(saved.items.map((it) => Number(it.itemId)).filter((id) => id > 0))];
    if (itemIds.length > 0) {
      const [purchasedApproxRes, expenseApproxRes] = await Promise.all([
        q(
          `SELECT DISTINCT ON (m.item_id)
                  m.item_id,
                  COALESCE(NULLIF(m.approximate_cost, 0), NULLIF(e.total_cost, 0))::float8 AS approx_cost,
                  COALESCE(NULLIF(m.quantity, 0), NULLIF(m.purchased_quantity, 0), NULLIF(e.quantity, 0))::float8 AS qty,
                  COALESCE(u.name, pu.name, eu.name) AS unit_name
             FROM (SELECT * FROM public.marketing_list_items WHERE COALESCE(is_deleted, FALSE) = FALSE) m
             LEFT JOIN (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e ON e.id = m.expense_id
             LEFT JOIN public.units pu ON pu.id = m.purchased_unit_id
             LEFT JOIN public.units u ON u.id = m.unit_id
             LEFT JOIN public.units eu ON eu.id = e.unit_id
            WHERE m.status = 'purchased'
              AND m.item_id = ANY($1::bigint[])
              AND COALESCE(NULLIF(m.approximate_cost, 0), NULLIF(e.total_cost, 0), 0) > 0
            ORDER BY m.item_id,
                     (COALESCE(NULLIF(m.quantity, 0), NULLIF(m.purchased_quantity, 0), NULLIF(e.quantity, 0), 0) > 0) DESC,
                     m.purchase_date DESC,
                     m.updated_at DESC,
                     m.id DESC`,
          [itemIds],
        ).catch(() => ({ rows: [] })),
        q(
          `SELECT DISTINCT ON (e.item_id)
                  e.item_id,
                  e.total_cost::float8 AS approx_cost,
                  e.quantity::float8 AS qty,
                  u.name AS unit_name
             FROM (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e
             LEFT JOIN public.units u ON u.id = e.unit_id
            WHERE e.item_id = ANY($1::bigint[])
              AND COALESCE(e.total_cost, 0) > 0
              AND COALESCE(e.quantity, 0) > 0
            ORDER BY e.item_id, e.expense_date DESC, e.id DESC`,
          [itemIds],
        ).catch(() => ({ rows: [] })),
      ]);

      const priceMap = new Map();
      for (const row of purchasedApproxRes?.rows || []) {
        const id = String(row.item_id || "");
        const c = Number(row.approx_cost || 0);
        const qVal = Number(row.qty || 0);
        if (id && c > 0 && qVal > 0)
          priceMap.set(id, { unitPrice: c / qVal, unitName: row.unit_name || "" });
      }
      for (const row of expenseApproxRes?.rows || []) {
        const id = String(row.item_id || "");
        if (!id || priceMap.has(id)) continue;
        const c = Number(row.approx_cost || 0);
        const qVal = Number(row.qty || 0);
        if (c > 0 && qVal > 0)
          priceMap.set(id, { unitPrice: c / qVal, unitName: row.unit_name || "" });
      }

      let total = 0;
      let matchedCount = 0;
      for (const it of saved.items) {
        const pInfo = priceMap.get(String(it.itemId || ""));
        if (!pInfo) continue;
        const converted = convertQty(it.quantity, it.unitId, it.unitName, null, pInfo.unitName);
        if (converted === null) continue;
        total += converted * pInfo.unitPrice;
        matchedCount += 1;
      }
      if (matchedCount > 0) {
        approxRecipePrice = Math.round(total * 100) / 100;
      }
    }
  }
  return {
    recipeName: cleanName,
    count: saved.items.length,
    approxRecipePrice,
    items: saved.items,
  };
}

export async function getLastStockOutForRecipe({
  recipeName,
  locationId = "",
  includePlanned = true,
  date = "",
  foodTiming = "",
} = {}) {
  await ensureInventorySchema();
  const cleanName = String(recipeName || "").trim();
  if (!cleanName) {
    const err = new Error("Recipe name is required.");
    err.status = 400;
    throw err;
  }
  const loadApproxUnitPrices = async () => {
    const [approxRes, expApproxRes] = await Promise.all([
      q(
        `SELECT DISTINCT ON (m.item_id)
                m.item_id,
                COALESCE(NULLIF(m.approximate_cost, 0), NULLIF(e.total_cost, 0))::float8 AS approx_cost,
                COALESCE(NULLIF(m.quantity, 0), NULLIF(m.purchased_quantity, 0), NULLIF(e.quantity, 0))::float8 AS qty,
                COALESCE(m.unit_id, m.purchased_unit_id, e.unit_id) AS unit_id,
                COALESCE(u.name, pu.name, eu.name) AS unit_name
           FROM (SELECT * FROM public.marketing_list_items WHERE COALESCE(is_deleted, FALSE) = FALSE) m
           LEFT JOIN (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e ON e.id = m.expense_id AND COALESCE(e.is_deleted, FALSE) = FALSE
           LEFT JOIN public.units u ON u.id = m.unit_id
           LEFT JOIN public.units pu ON pu.id = m.purchased_unit_id
           LEFT JOIN public.units eu ON eu.id = e.unit_id
          WHERE COALESCE(m.is_deleted, FALSE) = FALSE
            AND m.status = 'purchased'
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
          WHERE COALESCE(e.is_deleted, FALSE) = FALSE
            AND e.item_id IS NOT NULL
            AND COALESCE(e.total_cost, 0) > 0
            AND COALESCE(e.quantity, 0) > 0
          ORDER BY e.item_id, e.expense_date DESC, e.id DESC`,
      ).catch(() => ({ rows: [] })),
    ]);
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
    return approxByItemId;
  };

  if (includePlanned) {
    const planned = await getPlannedStockOutForRecipe({ recipeName: cleanName }).catch(() => ({
      items: [],
    }));
    if (Array.isArray(planned?.items) && planned.items.length > 0) {
      const approxByItemId = await loadApproxUnitPrices();
      let totalApproxPrice = 0;
      let hasAnyPrice = false;
      const pricedItems = planned.items.map((it, idx) => {
        const pInfo = approxByItemId.get(String(it.itemId || ""));
        let approxPrice = null;
        if (pInfo) {
          const converted = convertQty(
            Number(it.quantity || 0),
            it.unitId || null,
            it.unitName || "",
            pInfo.unitId,
            pInfo.unitName,
          );
          if (converted !== null) {
            approxPrice = Math.round(converted * pInfo.unitPrice * 100) / 100;
            totalApproxPrice += approxPrice;
            hasAnyPrice = true;
          }
        }
        return {
          ...it,
          id: it.id ?? `planned-${it.itemId}-${idx}`,
          approxPrice,
        };
      });
      return {
        recipeName: cleanName,
        source: "planned",
        date: null,
        foodTiming: null,
        totalApproxPrice: hasAnyPrice ? Math.round(totalApproxPrice * 100) / 100 : null,
        items: pricedItems,
      };
    }
  }
  const cleanLoc = /^\d+$/.test(String(locationId || "").trim()) ? String(locationId).trim() : "";
  const cleanDate =
    date && /^\d{4}-\d{2}-\d{2}$/.test(String(date).slice(0, 10)) ? String(date).slice(0, 10) : "";
  const cleanTiming = String(foodTiming || "").trim();

  let latest = null;
  if (cleanDate) {
    const exactRes = await q(
      `SELECT t.txn_date::text AS txn_date,
              t.food_timing,
              t.recipe_name,
              t.location_id
         FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) t
        WHERE COALESCE(t.is_deleted, FALSE) = FALSE
          AND t.txn_type = 'stock_out'
          AND COALESCE(t.quantity, 0) > 0
          AND LOWER(TRIM(COALESCE(t.recipe_name, ''))) = LOWER(TRIM($1))
          AND t.txn_date = $2::date
          AND ($3 = '' OR t.location_id = NULLIF($3, '')::bigint OR t.location_id IS NULL)
          AND ($4 = '' OR LOWER(TRIM(COALESCE(t.food_timing, ''))) = LOWER(TRIM($4)))
        ORDER BY t.id DESC
        LIMIT 1`,
      [cleanName, cleanDate, cleanLoc, cleanTiming],
    );
    latest = exactRes.rows?.[0] || null;
    if (!latest && cleanTiming) {
      const sameDateAnyTiming = await q(
        `SELECT t.txn_date::text AS txn_date,
                t.food_timing,
                t.recipe_name,
                t.location_id
           FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) t
          WHERE COALESCE(t.is_deleted, FALSE) = FALSE
            AND t.txn_type = 'stock_out'
            AND COALESCE(t.quantity, 0) > 0
            AND LOWER(TRIM(COALESCE(t.recipe_name, ''))) = LOWER(TRIM($1))
            AND t.txn_date = $2::date
            AND ($3 = '' OR t.location_id = NULLIF($3, '')::bigint OR t.location_id IS NULL)
          ORDER BY t.id DESC
          LIMIT 1`,
        [cleanName, cleanDate, cleanLoc],
      );
      latest = sameDateAnyTiming.rows?.[0] || null;
    }
    if (!latest && cleanLoc) {
      const sameDateAnyLoc = await q(
        `SELECT t.txn_date::text AS txn_date,
                t.food_timing,
                t.recipe_name,
                t.location_id
           FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) t
          WHERE COALESCE(t.is_deleted, FALSE) = FALSE
            AND t.txn_type = 'stock_out'
            AND COALESCE(t.quantity, 0) > 0
            AND LOWER(TRIM(COALESCE(t.recipe_name, ''))) = LOWER(TRIM($1))
            AND t.txn_date = $2::date
          ORDER BY t.id DESC
          LIMIT 1`,
        [cleanName, cleanDate],
      );
      latest = sameDateAnyLoc.rows?.[0] || null;
    }
  } else {
    const latestRes = await q(
      `SELECT t.txn_date::text AS txn_date,
              t.food_timing,
              t.recipe_name,
              t.location_id
         FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) t
        WHERE COALESCE(t.is_deleted, FALSE) = FALSE
          AND t.txn_type = 'stock_out'
          AND COALESCE(t.quantity, 0) > 0
          AND LOWER(TRIM(COALESCE(t.recipe_name, ''))) = LOWER(TRIM($1))
          AND ($2 = '' OR t.location_id = NULLIF($2, '')::bigint OR t.location_id IS NULL)
        ORDER BY t.txn_date DESC, t.id DESC
        LIMIT 1`,
      [cleanName, cleanLoc],
    );
    latest = latestRes.rows?.[0] || null;
    if (!latest && cleanLoc) {
      const fallbackRes = await q(
        `SELECT t.txn_date::text AS txn_date,
                t.food_timing,
                t.recipe_name,
                t.location_id
           FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) t
          WHERE COALESCE(t.is_deleted, FALSE) = FALSE
            AND t.txn_type = 'stock_out'
            AND COALESCE(t.quantity, 0) > 0
            AND LOWER(TRIM(COALESCE(t.recipe_name, ''))) = LOWER(TRIM($1))
          ORDER BY t.txn_date DESC, t.id DESC
          LIMIT 1`,
        [cleanName],
      );
      latest = fallbackRes.rows?.[0] || null;
    }
  }

  if (!latest) {
    return {
      recipeName: cleanName,
      date: null,
      foodTiming: null,
      items: [],
    };
  }

  const [itemsRes, unitsRes, approxRes, expApproxRes] = await Promise.all([
    q(
      `SELECT t.id,
            t.item_id,
            i.name AS item_name,
            i.category_id,
            c.name AS category_name,
            t.quantity::float8 AS quantity,
            t.unit_id,
            u.name AS unit_name,
            ml.name AS location_name,
            t.food_timing,
            t.notes
       FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) t
       JOIN public.items i ON i.id = t.item_id
       JOIN public.categories c ON c.id = i.category_id
       LEFT JOIN public.units u ON u.id = t.unit_id
       LEFT JOIN public.marketing_locations ml ON ml.id = t.location_id
      WHERE COALESCE(t.is_deleted, FALSE) = FALSE
        AND t.txn_type = 'stock_out'
        AND COALESCE(t.quantity, 0) > 0
        AND LOWER(TRIM(COALESCE(t.recipe_name, ''))) = LOWER(TRIM($1))
        AND t.txn_date = $2::date
        AND COALESCE(t.food_timing, '') = COALESCE($3, '')
      ORDER BY t.id DESC`,
      [cleanName, latest.txn_date, latest.food_timing || ""],
    ),
    q(`SELECT id, name FROM public.units ORDER BY id ASC`),
    q(
      `SELECT DISTINCT ON (m.item_id)
              m.item_id,
              m.purchase_date::text AS price_date,
              COALESCE(NULLIF(m.approximate_cost, 0), NULLIF(e.total_cost, 0))::float8 AS approx_cost,
              COALESCE(NULLIF(m.quantity, 0), NULLIF(m.purchased_quantity, 0), NULLIF(e.quantity, 0))::float8 AS qty,
              COALESCE(m.unit_id, m.purchased_unit_id, e.unit_id) AS unit_id,
              COALESCE(u.name, pu.name, eu.name) AS unit_name
         FROM (SELECT * FROM public.marketing_list_items WHERE COALESCE(is_deleted, FALSE) = FALSE) m
         LEFT JOIN (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e ON e.id = m.expense_id AND COALESCE(e.is_deleted, FALSE) = FALSE
         LEFT JOIN public.units u ON u.id = m.unit_id
         LEFT JOIN public.units pu ON pu.id = m.purchased_unit_id
         LEFT JOIN public.units eu ON eu.id = e.unit_id
        WHERE COALESCE(m.is_deleted, FALSE) = FALSE
          AND m.status = 'purchased'
          AND m.item_id IS NOT NULL
          AND m.purchase_date <= $1::date
          AND COALESCE(NULLIF(m.approximate_cost, 0), NULLIF(e.total_cost, 0), 0) > 0
        ORDER BY m.item_id,
                 m.purchase_date DESC,
                 (COALESCE(NULLIF(m.quantity, 0), NULLIF(m.purchased_quantity, 0), NULLIF(e.quantity, 0), 0) > 0) DESC,
                 m.updated_at DESC,
                 m.id DESC`,
      [latest.txn_date],
    ).catch(() => ({ rows: [] })),
    q(
      `SELECT DISTINCT ON (e.item_id)
              e.item_id,
              e.expense_date::text AS price_date,
              e.total_cost::float8 AS approx_cost,
              e.quantity::float8 AS qty,
              e.unit_id,
              u.name AS unit_name
         FROM (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e
         LEFT JOIN public.units u ON u.id = e.unit_id
        WHERE COALESCE(e.is_deleted, FALSE) = FALSE
          AND e.item_id IS NOT NULL
          AND e.expense_date <= $1::date
          AND COALESCE(e.total_cost, 0) > 0
          AND COALESCE(e.quantity, 0) > 0
        ORDER BY e.item_id, e.expense_date DESC, e.id DESC`,
      [latest.txn_date],
    ).catch(() => ({ rows: [] })),
  ]);
  const allUnits = unitsRes.rows || [];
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
        priceDate: String(row.price_date || ""),
      });
    }
  }
  for (const row of expApproxRes?.rows || []) {
    const itemId = String(row.item_id || "");
    if (!itemId) continue;
    const approxCost = Number(row.approx_cost || 0);
    const qty = Number(row.qty || 0);
    const expDate = String(row.price_date || "");
    const existing = approxByItemId.get(itemId);
    if (approxCost > 0 && qty > 0 && (!existing || (expDate && expDate > existing.priceDate))) {
      approxByItemId.set(itemId, {
        unitPrice: approxCost / qty,
        unitId: row.unit_id || null,
        unitName: row.unit_name || "",
        priceDate: expDate,
      });
    }
  }

  const mappedItems = (itemsRes.rows || []).map((row) => {
      const resolved = resolveMovementUnitAndQty(
        row.quantity,
        row.unit_id,
        row.unit_name,
        allUnits,
      );
      const pInfo = approxByItemId.get(String(row.item_id || ""));
      let approxPrice = null;
      if (pInfo) {
        const converted = convertQty(
          resolved.quantity,
          resolved.unitId,
          resolved.unitName,
          pInfo.unitId,
          pInfo.unitName,
        );
        if (converted !== null) {
          approxPrice = Math.round(converted * pInfo.unitPrice * 100) / 100;
        }
      }
      return {
        id: Number(row.id),
        itemId: Number(row.item_id),
        itemName: row.item_name,
        categoryId: row.category_id ? Number(row.category_id) : null,
        categoryName: row.category_name,
        quantity: resolved.quantity,
        unitId: resolved.unitId,
        unitName: resolved.unitName,
        approxPrice,
        locationName: row.location_name || "",
        notes: row.notes || "",
      };
    });
  const pricedMapped = mappedItems.filter((it) => it.approxPrice != null);
  const totalApproxPrice =
    pricedMapped.length > 0
      ? Math.round(pricedMapped.reduce((sum, it) => sum + Number(it.approxPrice || 0), 0) * 100) / 100
      : null;

  return {
    recipeName: latest.recipe_name || cleanName,
    source: "actual",
    date: latest.txn_date,
    foodTiming: latest.food_timing || null,
    totalApproxPrice,
    items: mappedItems,
  };
}

export async function listDietChartStockOuts({ date, locationId = "" } = {}) {
  await ensureInventorySchema();
  const cleanDate =
    date && /^\d{4}-\d{2}-\d{2}$/.test(String(date).slice(0, 10))
      ? String(date).slice(0, 10)
      : todayIso();
  const cleanLoc = /^\d+$/.test(String(locationId || "").trim()) ? String(locationId).trim() : "";

  const [res, unitsRes, approxRes, expApproxRes] = await Promise.all([
    q(
      `SELECT t.id,
            t.item_id,
            i.name AS item_name,
            i.category_id,
            c.name AS category_name,
            t.quantity::float8 AS quantity,
            t.unit_id,
            u.name AS unit_name,
            t.food_timing,
            t.recipe_name,
            t.notes
       FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) t
       JOIN public.items i ON i.id = t.item_id
       JOIN public.categories c ON c.id = i.category_id
       LEFT JOIN public.units u ON u.id = t.unit_id
      WHERE COALESCE(t.is_deleted, FALSE) = FALSE
        AND t.txn_type = 'stock_out'
        AND t.txn_date = $1::date
        AND NULLIF(TRIM(COALESCE(t.recipe_name, '')), '') IS NOT NULL
        AND ($2 = '' OR t.location_id = NULLIF($2, '')::bigint OR t.location_id IS NULL)
      ORDER BY t.id DESC`,
      [cleanDate, cleanLoc],
    ),
    q(`SELECT id, name FROM public.units ORDER BY id ASC`),
    q(
      `SELECT DISTINCT ON (m.item_id)
              m.item_id,
              m.purchase_date::text AS price_date,
              COALESCE(NULLIF(m.approximate_cost, 0), NULLIF(e.total_cost, 0))::float8 AS approx_cost,
              COALESCE(NULLIF(m.quantity, 0), NULLIF(m.purchased_quantity, 0), NULLIF(e.quantity, 0))::float8 AS qty,
              COALESCE(m.unit_id, m.purchased_unit_id, e.unit_id) AS unit_id,
              COALESCE(u.name, pu.name, eu.name) AS unit_name
         FROM (SELECT * FROM public.marketing_list_items WHERE COALESCE(is_deleted, FALSE) = FALSE) m
         LEFT JOIN (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e ON e.id = m.expense_id AND COALESCE(e.is_deleted, FALSE) = FALSE
         LEFT JOIN public.units u ON u.id = m.unit_id
         LEFT JOIN public.units pu ON pu.id = m.purchased_unit_id
         LEFT JOIN public.units eu ON eu.id = e.unit_id
        WHERE COALESCE(m.is_deleted, FALSE) = FALSE
          AND m.status = 'purchased'
          AND m.item_id IS NOT NULL
          AND m.purchase_date <= $1::date
          AND COALESCE(NULLIF(m.approximate_cost, 0), NULLIF(e.total_cost, 0), 0) > 0
        ORDER BY m.item_id,
                 m.purchase_date DESC,
                 (COALESCE(NULLIF(m.quantity, 0), NULLIF(m.purchased_quantity, 0), NULLIF(e.quantity, 0), 0) > 0) DESC,
                 m.updated_at DESC,
                 m.id DESC`,
      [cleanDate],
    ).catch(() => ({ rows: [] })),
    q(
      `SELECT DISTINCT ON (e.item_id)
              e.item_id,
              e.expense_date::text AS price_date,
              e.total_cost::float8 AS approx_cost,
              e.quantity::float8 AS qty,
              e.unit_id,
              u.name AS unit_name
         FROM (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e
         LEFT JOIN public.units u ON u.id = e.unit_id
        WHERE COALESCE(e.is_deleted, FALSE) = FALSE
          AND e.item_id IS NOT NULL
          AND e.expense_date <= $1::date
          AND COALESCE(e.total_cost, 0) > 0
          AND COALESCE(e.quantity, 0) > 0
        ORDER BY e.item_id, e.expense_date DESC, e.id DESC`,
      [cleanDate],
    ).catch(() => ({ rows: [] })),
  ]);
  const allUnits = unitsRes.rows || [];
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
        priceDate: String(row.price_date || ""),
      });
    }
  }
  for (const row of expApproxRes?.rows || []) {
    const itemId = String(row.item_id || "");
    if (!itemId) continue;
    const approxCost = Number(row.approx_cost || 0);
    const qty = Number(row.qty || 0);
    const expDate = String(row.price_date || "");
    const existing = approxByItemId.get(itemId);
    if (approxCost > 0 && qty > 0 && (!existing || (expDate && expDate > existing.priceDate))) {
      approxByItemId.set(itemId, {
        unitPrice: approxCost / qty,
        unitId: row.unit_id || null,
        unitName: row.unit_name || "",
        priceDate: expDate,
      });
    }
  }

  return (res.rows || []).map((row) => {
    const resolved = resolveMovementUnitAndQty(row.quantity, row.unit_id, row.unit_name, allUnits);
    const pInfo = approxByItemId.get(String(row.item_id || ""));
    let approxPrice = null;
    if (pInfo) {
      const converted = convertQty(
        resolved.quantity,
        resolved.unitId,
        resolved.unitName,
        pInfo.unitId,
        pInfo.unitName,
      );
      if (converted !== null) {
        approxPrice = Math.round(converted * pInfo.unitPrice * 100) / 100;
      }
    }
    return {
      id: Number(row.id),
      itemId: Number(row.item_id),
      itemName: row.item_name,
      categoryId: Number(row.category_id),
      categoryName: row.category_name,
      quantity: resolved.quantity,
      unitId: resolved.unitId,
      unitName: resolved.unitName,
      approxPrice,
      foodTiming: row.food_timing || "",
      recipeName: row.recipe_name || "",
      notes: row.notes || "",
    };
  });
}

export async function getWeeklyRecipeStockProjection({ startDate, endDate, locationId = "" } = {}) {
  await ensureInventorySchema();
  const cleanStart = String(startDate || "").slice(0, 10);
  const cleanEnd = String(endDate || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanStart) || !/^\d{4}-\d{2}-\d{2}$/.test(cleanEnd)) {
    const err = new Error("Valid startDate and endDate are required.");
    err.status = 400;
    throw err;
  }
  const cleanLoc = /^\d+$/.test(String(locationId || "").trim()) ? String(locationId).trim() : "";

  // 1. Load planned diet chart entries in chronological order (date -> meal -> sort_order)
  let chartRes = await q(
    `SELECT id,
            chart_date::text AS date,
            meal,
            location_id AS "locationId",
            recipe_id AS "recipeId",
            recipe_snapshot AS recipe,
            servings,
            sort_order AS "sortOrder"
       FROM (SELECT * FROM public.food_chart_entries WHERE COALESCE(is_deleted, FALSE) = FALSE) food_chart_entries
      WHERE chart_date BETWEEN $1::date AND $2::date
        AND ($3 = '' OR location_id = NULLIF($3, '')::bigint OR location_id IS NULL)
      ORDER BY chart_date ASC,
               CASE meal
                 WHEN 'Breakfast' THEN 1
                 WHEN 'Lunch' THEN 2
                 WHEN 'Evening Snacks' THEN 3
                 ELSE 4
               END,
               sort_order ASC,
               id ASC`,
    [cleanStart, cleanEnd, cleanLoc],
  );
  if (!chartRes.rows.length && cleanLoc) {
    chartRes = await q(
      `SELECT id,
              chart_date::text AS date,
              meal,
              location_id AS "locationId",
              recipe_id AS "recipeId",
              recipe_snapshot AS recipe,
              servings,
              sort_order AS "sortOrder"
         FROM (SELECT * FROM public.food_chart_entries WHERE COALESCE(is_deleted, FALSE) = FALSE) food_chart_entries
        WHERE chart_date BETWEEN $1::date AND $2::date
        ORDER BY chart_date ASC,
                 CASE meal
                   WHEN 'Breakfast' THEN 1
                   WHEN 'Lunch' THEN 2
                   WHEN 'Evening Snacks' THEN 3
                   ELSE 4
                 END,
                 sort_order ASC,
                 id ASC`,
      [cleanStart, cleanEnd],
    );
  }
  const entries = chartRes.rows || [];
  if (!entries.length) {
    return { byEntryId: {} };
  }

  // 2. Load live inventory balances (prefer locationId if present, else global sum per item_id)
  const balRes = await q(
    `SELECT b.location_id,
            b.item_id,
            i.name AS item_name,
            b.unit_id,
            u.name AS unit_name,
            b.quantity_on_hand::float8 AS quantity_on_hand
       FROM public.inventory_balances b
       JOIN public.items i ON i.id = b.item_id
       LEFT JOIN public.units u ON u.id = b.unit_id
      WHERE COALESCE(i.show_in_inventory, true) = true`,
  );

  const locStock = {};
  const globalStock = {};
  for (const r of balRes.rows || []) {
    const idKey = String(r.item_id || "");
    if (!idKey) continue;
    const qty = Number(r.quantity_on_hand || 0);
    if (cleanLoc && String(r.location_id || "") === cleanLoc) {
      if (!locStock[idKey]) {
        locStock[idKey] = {
          qty,
          unitId: r.unit_id ? String(r.unit_id) : "",
          unitName: r.unit_name || "",
          itemName: r.item_name || "",
        };
      } else {
        locStock[idKey].qty += qty;
      }
    }
    if (!globalStock[idKey]) {
      globalStock[idKey] = {
        qty,
        unitId: r.unit_id ? String(r.unit_id) : "",
        unitName: r.unit_name || "",
        itemName: r.item_name || "",
      };
    } else {
      const converted = convertQty(
        qty,
        r.unit_id ? String(r.unit_id) : "",
        r.unit_name || "",
        globalStock[idKey].unitId,
        globalStock[idKey].unitName,
      );
      globalStock[idKey].qty += converted !== null ? converted : qty;
    }
  }

  const initialStock = {};
  const workingStock = {};
  for (const idKey of new Set([...Object.keys(globalStock), ...Object.keys(locStock)])) {
    const src = (cleanLoc && locStock[idKey]) || globalStock[idKey];
    if (src) {
      initialStock[idKey] = { ...src };
      workingStock[idKey] = { ...src };
    }
  }

  // 3. Load already-registered stock-outs in this week (with actual items) so we don't double-deduct them
  const regRes = await q(
    `SELECT t.txn_date::text AS txn_date,
            LOWER(TRIM(COALESCE(t.food_timing, ''))) AS food_timing,
            LOWER(TRIM(COALESCE(t.recipe_name, ''))) AS recipe_name,
            t.item_id,
            i.name AS item_name,
            t.quantity::float8 AS quantity,
            u.name AS unit_name
       FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) t
       LEFT JOIN public.items i ON i.id = t.item_id
       LEFT JOIN public.units u ON u.id = t.unit_id
      WHERE t.txn_type = 'stock_out'
        AND COALESCE(t.quantity, 0) > 0
        AND t.txn_date BETWEEN $1::date AND $2::date
        AND TRIM(COALESCE(t.recipe_name, '')) <> ''
        AND ($3 = '' OR t.location_id = NULLIF($3, '')::bigint OR t.location_id IS NULL)
      ORDER BY t.id ASC`,
    [cleanStart, cleanEnd, cleanLoc],
  );
  const alreadyDeductedKeys = new Set();
  const actualStockOutByKey = new Map();
  for (const r of regRes.rows || []) {
    const exactKey = `${r.txn_date}|${r.food_timing}|${r.recipe_name}`;
    const fallbackKey = `${r.txn_date}||${r.recipe_name}`;
    alreadyDeductedKeys.add(exactKey);
    for (const k of [exactKey, fallbackKey]) {
      if (!actualStockOutByKey.has(k)) actualStockOutByKey.set(k, []);
      const list = actualStockOutByKey.get(k);
      const itemIdStr = r.item_id != null ? String(r.item_id) : "";
      const itemNameStr = r.item_name || "Item";
      const unitNameStr = r.unit_name || "";
      const existing = list.find(
        (x) =>
          (itemIdStr && x.itemId === itemIdStr && x.unitName === unitNameStr) ||
          (!itemIdStr && x.itemName === itemNameStr && x.unitName === unitNameStr),
      );
      if (existing) {
        existing.quantity += Number(r.quantity || 0);
      } else {
        list.push({
          itemId: itemIdStr,
          itemName: itemNameStr,
          quantity: Number(r.quantity || 0),
          unitName: unitNameStr,
        });
      }
    }
  }

  // 4. Load planned stock-out items + historical last stock-out items per recipe name
  const recipeNames = [
    ...new Set(
      entries
        .map((e) => String(e?.recipe?.name || e?.recipe?.recipeName || "").trim())
        .filter(Boolean),
    ),
  ];

  const plannedStockOutByRecipe = {};
  const lastStockOutByRecipe = {};
  if (recipeNames.length) {
    const lowerNames = recipeNames.map((n) => n.toLowerCase());
    await ensureRecipePlannedStockOutTable();
    const plannedRes = await q(
      `SELECT p.recipe_key,
              p.item_id,
              i.name AS item_name,
              p.quantity::float8 AS quantity,
              p.unit_id,
              u.name AS unit_name
         FROM public.recipe_planned_stock_outs p
         JOIN public.items i ON i.id = p.item_id
         LEFT JOIN public.units u ON u.id = p.unit_id
        WHERE p.recipe_key = ANY($1::text[])
        ORDER BY p.id ASC`,
      [lowerNames],
    ).catch(() => ({ rows: [] }));
    for (const r of plannedRes.rows || []) {
      const k = String(r.recipe_key || "")
        .trim()
        .toLowerCase();
      if (!k) continue;
      if (!plannedStockOutByRecipe[k]) plannedStockOutByRecipe[k] = [];
      plannedStockOutByRecipe[k].push({
        itemId: String(r.item_id || ""),
        itemName: r.item_name || "Item",
        quantity: Number(r.quantity || 0),
        unitId: r.unit_id ? String(r.unit_id) : "",
        unitName: r.unit_name || "",
      });
    }
    const histRes = await q(
      `WITH ranked AS (
         SELECT t.id,
                t.item_id,
                i.name AS item_name,
                t.quantity::float8 AS quantity,
                t.unit_id,
                u.name AS unit_name,
                t.txn_date::text AS txn_date,
                LOWER(TRIM(COALESCE(t.food_timing, ''))) AS timing_key,
                LOWER(TRIM(t.recipe_name)) AS rec_key,
                t.location_id,
                CASE WHEN $2 <> '' AND t.location_id = NULLIF($2, '')::bigint THEN 0 ELSE 1 END AS loc_rank
           FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) t
           JOIN public.items i ON i.id = t.item_id
           LEFT JOIN public.units u ON u.id = t.unit_id
          WHERE t.txn_type = 'stock_out'
            AND COALESCE(t.quantity, 0) > 0
            AND LOWER(TRIM(COALESCE(t.recipe_name, ''))) = ANY($1::text[])
       ),
       best_exec AS (
         SELECT DISTINCT ON (rec_key)
                rec_key,
                txn_date,
                timing_key,
                loc_rank
           FROM ranked
          ORDER BY rec_key, loc_rank ASC, txn_date DESC, id DESC
       )
       SELECT r.rec_key,
              r.item_id,
              r.item_name,
              SUM(r.quantity)::float8 AS quantity,
              r.unit_id,
              r.unit_name
         FROM ranked r
         JOIN best_exec b
           ON b.rec_key = r.rec_key
          AND b.txn_date = r.txn_date
          AND b.timing_key = r.timing_key
          AND b.loc_rank = r.loc_rank
        GROUP BY r.rec_key, r.item_id, r.item_name, r.unit_id, r.unit_name`,
      [lowerNames, cleanLoc],
    );
    for (const r of histRes.rows || []) {
      const k = r.rec_key;
      if (!lastStockOutByRecipe[k]) lastStockOutByRecipe[k] = [];
      const existingItem = lastStockOutByRecipe[k].find((x) => x.itemId === String(r.item_id));
      if (!existingItem) {
        lastStockOutByRecipe[k].push({
          itemId: String(r.item_id),
          itemName: r.item_name || "Item",
          quantity: Number(r.quantity || 0),
          unitId: r.unit_id ? String(r.unit_id) : "",
          unitName: r.unit_name || "",
        });
      } else {
        const converted = convertQty(
          Number(r.quantity || 0),
          r.unit_id ? String(r.unit_id) : "",
          r.unit_name || "",
          existingItem.unitId,
          existingItem.unitName,
        );
        existingItem.quantity += converted !== null ? converted : Number(r.quantity || 0);
      }
    }
  }

  // 5. Load ingredient mappings as fallback for recipes without prior stock-out history
  const mappedByIngKey = {};
  try {
    const mapRes = await q(
      `SELECT m.ingredient_key,
              m.item_id,
              i.name AS item_name
         FROM public.ingredient_mappings m
         JOIN public.items i ON i.id = m.item_id
        WHERE m.mapping_status = 'mapped'`,
    );
    for (const r of mapRes.rows || []) {
      const k = String(r.ingredient_key || "")
        .trim()
        .toLowerCase()
        .replace(/\s+/g, " ");
      if (k && r.item_id) {
        mappedByIngKey[k] = {
          itemId: String(r.item_id),
          itemName: r.item_name || "Item",
        };
      }
    }
  } catch {
    // ignore if ingredient_mappings does not exist
  }

  // 5b. Load pending ("to be purchased") marketing list items up through cleanEnd so future
  // inventory projections account for scheduled purchases on or before each meal date.
  const todayStr = todayIso();
  let pendingPurchases = [];
  try {
    const pendRes = await q(
      `SELECT m.id,
              m.purchase_date::text AS purchase_date,
              m.item_id,
              COALESCE(i.name, m.item_name, 'Item') AS item_name,
              m.quantity::float8 AS quantity,
              m.unit_id,
              u.name AS unit_name
         FROM (SELECT * FROM public.marketing_list_items WHERE COALESCE(is_deleted, FALSE) = FALSE) m
         LEFT JOIN public.items i ON i.id = m.item_id
         LEFT JOIN public.units u ON u.id = m.unit_id
        WHERE LOWER(TRIM(COALESCE(m.status, ''))) = 'pending'
          AND m.item_id IS NOT NULL
          AND COALESCE(m.quantity, 0) > 0
          AND m.purchase_date IS NOT NULL
          AND m.purchase_date <= $1::date
          AND m.purchase_date >= $2::date
          AND ($3 = '' OR m.location_id = NULLIF($3, '')::bigint)
        ORDER BY m.purchase_date ASC, m.id ASC`,
      [cleanEnd, todayStr, cleanLoc],
    );
    pendingPurchases = pendRes.rows || [];
  } catch {
    pendingPurchases = [];
  }
  let nextPurchaseIdx = 0;
  const appliedPendingQtyByItem = {};

  const applyPendingPurchasesUpTo = (targetDate) => {
    while (nextPurchaseIdx < pendingPurchases.length) {
      const pRow = pendingPurchases[nextPurchaseIdx];
      const pDate = String(pRow?.purchase_date || "").slice(0, 10);
      if (!pDate || pDate > targetDate) break;
      nextPurchaseIdx += 1;

      const idKey = String(pRow.item_id || "");
      const qty = Number(pRow.quantity || 0);
      if (!idKey || !Number.isFinite(qty) || qty <= 0) continue;

      const unitId = pRow.unit_id ? String(pRow.unit_id) : "";
      const unitName = pRow.unit_name || "";

      if (!workingStock[idKey]) {
        workingStock[idKey] = {
          qty,
          unitId,
          unitName,
          itemName: pRow.item_name || "Item",
        };
        appliedPendingQtyByItem[idKey] = (appliedPendingQtyByItem[idKey] || 0) + qty;
      } else {
        const converted = convertQty(
          qty,
          unitId,
          unitName,
          workingStock[idKey].unitId,
          workingStock[idKey].unitName,
        );
        const addAmt = converted !== null ? converted : qty;
        workingStock[idKey].qty += addAmt;
        appliedPendingQtyByItem[idKey] = (appliedPendingQtyByItem[idKey] || 0) + addAmt;
      }
    }
  };

  // 6. Chronologically simulate stock consumption across Date -> Meal -> Recipe
  const byEntryId = {};
  for (const entry of entries) {
    const recipe = entry?.recipe && typeof entry.recipe === "object" ? entry.recipe : {};
    const recName = String(recipe?.name || "").trim();
    const recKey = recName.toLowerCase();
    const mealLower = String(entry?.meal || "")
      .trim()
      .toLowerCase();
    const dateStr = String(entry?.date || "").slice(0, 10);

    const isAlreadyDeducted =
      alreadyDeductedKeys.has(`${dateStr}|${mealLower}|${recKey}`) ||
      alreadyDeductedKeys.has(`${dateStr}||${recKey}`);

    if (isAlreadyDeducted) {
      const recordedItems =
        actualStockOutByKey.get(`${dateStr}|${mealLower}|${recKey}`) ||
        actualStockOutByKey.get(`${dateStr}||${recKey}`) ||
        [];
      const deductedItems = recordedItems.map((sItem) => {
        const initial = initialStock[sItem.itemId];
        return {
          itemId: sItem.itemId,
          itemName: sItem.itemName,
          stockOutAmount: Number(sItem.quantity || 0),
          stockOutUnitName: sItem.unitName || "",
          totalInStock: initial ? Number(initial.qty || 0) : 0,
          projectedInStock: initial ? Number(initial.qty || 0) : 0,
          stockUnitName: initial?.unitName || sItem.unitName || "",
          isEnough: true,
        };
      });
      byEntryId[String(entry.id)] = {
        status: "stock_out",
        enoughCount: deductedItems.length,
        totalCount: deductedItems.length,
        alreadyDeducted: true,
        insufficientItems: [],
        items: deductedItems,
      };
      continue;
    }

    if (dateStr && dateStr < todayStr) {
      byEntryId[String(entry.id)] = {
        status: "past",
        enoughCount: 0,
        totalCount: 0,
        alreadyDeducted: false,
        insufficientItems: [],
        items: [],
      };
      continue;
    }

    // Include any pending ("to be purchased") marketing items scheduled on or before this meal date
    if (dateStr) {
      applyPendingPurchasesUpTo(dateStr);
    }

    let probableItems = plannedStockOutByRecipe[recKey]?.length
      ? [...plannedStockOutByRecipe[recKey]]
      : lastStockOutByRecipe[recKey]
        ? [...lastStockOutByRecipe[recKey]]
        : [];

    if (!probableItems.length && Array.isArray(recipe?.ingredients)) {
      const baseServings = Number(recipe?.servings || 2) || 2;
      const entryServings = Number(entry?.servings || baseServings) || baseServings;
      const ratio = entryServings / baseServings;
      const seenFallback = new Set();

      for (const ing of recipe.ingredients) {
        const rawIngName = String(typeof ing === "string" ? ing : ing?.name || "")
          .trim()
          .toLowerCase()
          .replace(/\s+/g, " ");
        if (!rawIngName) continue;
        const mapped = mappedByIngKey[rawIngName];
        if (!mapped || seenFallback.has(mapped.itemId)) continue;
        seenFallback.add(mapped.itemId);

        const rawQty = typeof ing === "object" ? (ing?.quantity ?? ing?.qty) : null;
        const numQty = parseNumericQty(rawQty);
        const scaledQty = Number.isFinite(numQty) && numQty > 0 ? numQty * ratio : 0;
        const rawUnit = typeof ing === "object" ? String(ing?.unit || "").trim() : "";

        probableItems.push({
          itemId: mapped.itemId,
          itemName: mapped.itemName,
          quantity: scaledQty,
          unitId: "",
          unitName: rawUnit,
        });
      }
    }

    if (!probableItems.length) {
      byEntryId[String(entry.id)] = {
        status: "unknown",
        enoughCount: 0,
        totalCount: 0,
        alreadyDeducted: false,
        insufficientItems: [],
        items: [],
      };
      continue;
    }

    let enoughCount = 0;
    const insufficientItems = [];
    const pendingDeductions = [];
    const itemDetails = [];

    for (const pItem of probableItems) {
      const stock = workingStock[pItem.itemId];
      const initial = initialStock[pItem.itemId];
      const availableQty = stock ? Number(stock.qty || 0) : 0;
      let neededQty = Number(pItem.quantity || 0);

      if (stock && neededQty > 0) {
        const converted = convertQty(
          neededQty,
          pItem.unitId,
          pItem.unitName,
          stock.unitId,
          stock.unitName,
        );
        if (converted !== null) {
          neededQty = converted;
        }
      }

      const isEnough = neededQty > 0 ? availableQty + 1e-6 >= neededQty : availableQty > 0;

      if (isEnough) {
        enoughCount += 1;
      } else {
        insufficientItems.push(pItem.itemName);
      }

      itemDetails.push({
        itemId: pItem.itemId,
        itemName: pItem.itemName,
        stockOutAmount: Number(pItem.quantity || 0),
        stockOutUnitName: pItem.unitName || "",
        totalInStock: initial ? Number(initial.qty || 0) : 0,
        projectedInStock: availableQty,
        plannedPurchaseAdded: Number(appliedPendingQtyByItem[pItem.itemId] || 0),
        stockUnitName: stock?.unitName || initial?.unitName || pItem.unitName || "",
        isEnough,
      });

      if (stock && availableQty > 0) {
        const deductAmt = neededQty > 0 ? Math.min(availableQty, neededQty) : 0;
        if (deductAmt > 0) {
          pendingDeductions.push({ itemId: pItem.itemId, deductAmt });
        }
      }
    }

    // Apply sequential deduction so subsequent meals (e.g. Breakfast -> Evening Snacks)
    // and subsequent dates reflect reduced stock
    for (const d of pendingDeductions) {
      if (workingStock[d.itemId]) {
        workingStock[d.itemId].qty = Math.max(0, workingStock[d.itemId].qty - d.deductAmt);
      }
    }

    const totalCount = probableItems.length;
    const status = enoughCount === totalCount ? "green" : enoughCount === 0 ? "red" : "amber";

    byEntryId[String(entry.id)] = {
      status,
      enoughCount,
      totalCount,
      alreadyDeducted: false,
      insufficientItems,
      items: itemDetails,
    };
  }

  return { byEntryId };
}

const MARKETING_REMINDER_KEY = "Marketing List";
const PINNED_LOW_STOCK_REMINDER_KEY = "Pinned Low Stock";
const NO_RECIPE_REMINDER_KEY = "No Recipes";
const DEFAULT_REMINDER_MEAL_TIMES = {
  Breakfast: "11:00",
  Lunch: "11:00",
  "Evening Snacks": "21:00",
  Dinner: "21:00",
  [MARKETING_REMINDER_KEY]: "21:00",
  [PINNED_LOW_STOCK_REMINDER_KEY]: "21:00",
  [NO_RECIPE_REMINDER_KEY]: "21:00",
};
const REMINDER_MEAL_ORDER = ["Breakfast", "Lunch", "Evening Snacks", "Dinner"];
const REMINDER_SCHEDULE_KEYS = [
  ...REMINDER_MEAL_ORDER,
  MARKETING_REMINDER_KEY,
  PINNED_LOW_STOCK_REMINDER_KEY,
  NO_RECIPE_REMINDER_KEY,
];

function formatHm12h(hm) {
  const m = /^(\d{2}):(\d{2})$/.exec(String(hm || ""));
  if (!m) return hm || "";
  const h = Number(m[1]);
  const min = m[2];
  const suffix = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${min} ${suffix}`;
}

export async function listStockOutReminderSchedules() {
  await ensureInventorySchema();
  const [locRes, schedRes] = await Promise.all([
    q(`SELECT id, name FROM public.marketing_locations ORDER BY name ASC`),
    q(
      `SELECT id,
              location_id AS "locationId",
              meal,
              reminder_time AS "reminderTime",
              enabled,
              updated_at AS "updatedAt"
         FROM public.stock_out_reminder_schedules
        ORDER BY COALESCE(location_id, 0) ASC, id ASC`,
    ),
  ]);
  return {
    locations: locRes.rows || [],
    schedules: schedRes.rows || [],
    defaults: DEFAULT_REMINDER_MEAL_TIMES,
    meals: REMINDER_SCHEDULE_KEYS,
  };
}

export async function saveStockOutReminderSchedules({ locationId = "", schedules = [] } = {}) {
  await ensureInventorySchema();
  const cleanLoc = /^\d+$/.test(String(locationId || "").trim())
    ? Number(String(locationId).trim())
    : null;
  const list = Array.isArray(schedules) ? schedules : [];

  for (const item of list) {
    const meal = String(item?.meal || "").trim();
    if (!REMINDER_SCHEDULE_KEYS.includes(meal)) {
      const err = new Error(`Invalid meal timing: ${meal}`);
      err.status = 400;
      throw err;
    }
    const reminderTime = String(item?.reminderTime || DEFAULT_REMINDER_MEAL_TIMES[meal]).trim();
    if (!/^([01]\d|2[0-3]):([0-5]\d)$/.test(reminderTime)) {
      const err = new Error(`Invalid time format for ${meal}. Use HH:MM (24-hour).`);
      err.status = 400;
      throw err;
    }
    const enabled = item?.enabled !== false;

    const existing = await q(
      `SELECT id
         FROM public.stock_out_reminder_schedules
        WHERE COALESCE(location_id, 0) = COALESCE($1::bigint, 0)
          AND meal = $2`,
      [cleanLoc, meal],
    );
    if (existing.rows.length > 0) {
      await q(
        `UPDATE public.stock_out_reminder_schedules
            SET reminder_time = $2,
                enabled = $3,
                updated_at = NOW()
          WHERE id = $1`,
        [existing.rows[0].id, reminderTime, enabled],
      );
    } else {
      await q(
        `INSERT INTO public.stock_out_reminder_schedules (location_id, meal, reminder_time, enabled)
         VALUES ($1, $2, $3, $4)`,
        [cleanLoc, meal, reminderTime, enabled],
      );
    }
  }

  return listStockOutReminderSchedules();
}

export async function deleteStockOutReminderSchedules({ locationId = "" } = {}) {
  await ensureInventorySchema();
  const cleanLoc = /^\d+$/.test(String(locationId || "").trim())
    ? Number(String(locationId).trim())
    : null;
  if (cleanLoc == null) {
    const err = new Error("Valid locationId is required.");
    err.status = 400;
    throw err;
  }
  await q(`DELETE FROM public.stock_out_reminder_schedules WHERE location_id = $1::bigint`, [
    cleanLoc,
  ]);
  return listStockOutReminderSchedules();
}

export async function getTodayStockOutReminder({ locationId = "" } = {}) {
  await ensureInventorySchema();
  const cleanLoc = /^\d+$/.test(String(locationId || "").trim()) ? String(locationId).trim() : "";

  const now = new Date();
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);

  const partMap = {};
  for (const p of parts) {
    partMap[p.type] = p.value;
  }
  const todayStr = `${partMap.year}-${partMap.month}-${partMap.day}`;
  const rawHour = Number(partMap.hour);
  const hour = Number.isFinite(rawHour) ? (rawHour === 24 ? 0 : rawHour) : 0;
  const minute = String(partMap.minute || "00").padStart(2, "0");
  const currentHm = `${String(hour).padStart(2, "0")}:${minute}`;

  const schedRes = await q(
    `SELECT location_id AS "locationId",
            meal,
            reminder_time AS "reminderTime",
            enabled
       FROM public.stock_out_reminder_schedules
      WHERE location_id IS NULL
         OR ($1 <> '' AND location_id = NULLIF($1, '')::bigint)`,
    [cleanLoc],
  );

  const globalByMeal = {};
  const locByMeal = {};
  for (const row of schedRes.rows || []) {
    if (row.locationId == null) {
      globalByMeal[row.meal] = row;
    } else {
      locByMeal[row.meal] = row;
    }
  }

  const effectiveByMeal = {};
  const dueMeals = [];
  for (const meal of REMINDER_MEAL_ORDER) {
    const cfg = locByMeal[meal] || globalByMeal[meal] || null;
    const reminderTime = cfg?.reminderTime || DEFAULT_REMINDER_MEAL_TIMES[meal];
    const enabled = cfg ? cfg.enabled !== false : true;
    effectiveByMeal[meal] = {
      meal,
      reminderTime,
      reminderTimeLabel: formatHm12h(reminderTime),
      enabled,
    };
    if (enabled && currentHm >= reminderTime) {
      dueMeals.push(meal);
    }
  }

  const marketingCfg =
    locByMeal[MARKETING_REMINDER_KEY] || globalByMeal[MARKETING_REMINDER_KEY] || null;
  const marketingReminderTime =
    marketingCfg?.reminderTime || DEFAULT_REMINDER_MEAL_TIMES[MARKETING_REMINDER_KEY];
  const marketingEnabled = marketingCfg ? marketingCfg.enabled !== false : true;
  const marketingDue = marketingEnabled && currentHm >= marketingReminderTime;
  effectiveByMeal[MARKETING_REMINDER_KEY] = {
    meal: MARKETING_REMINDER_KEY,
    reminderTime: marketingReminderTime,
    reminderTimeLabel: formatHm12h(marketingReminderTime),
    enabled: marketingEnabled,
  };

  const pinnedCfg =
    locByMeal[PINNED_LOW_STOCK_REMINDER_KEY] || globalByMeal[PINNED_LOW_STOCK_REMINDER_KEY] || null;
  const pinnedReminderTime =
    pinnedCfg?.reminderTime || DEFAULT_REMINDER_MEAL_TIMES[PINNED_LOW_STOCK_REMINDER_KEY];
  const pinnedEnabled = pinnedCfg ? pinnedCfg.enabled !== false : true;
  const pinnedDue = pinnedEnabled && currentHm >= pinnedReminderTime;
  effectiveByMeal[PINNED_LOW_STOCK_REMINDER_KEY] = {
    meal: PINNED_LOW_STOCK_REMINDER_KEY,
    reminderTime: pinnedReminderTime,
    reminderTimeLabel: formatHm12h(pinnedReminderTime),
    enabled: pinnedEnabled,
  };

  const noRecipeCfg =
    locByMeal[NO_RECIPE_REMINDER_KEY] || globalByMeal[NO_RECIPE_REMINDER_KEY] || null;
  const noRecipeReminderTime =
    noRecipeCfg?.reminderTime || DEFAULT_REMINDER_MEAL_TIMES[NO_RECIPE_REMINDER_KEY];
  const noRecipeEnabled = noRecipeCfg ? noRecipeCfg.enabled !== false : true;
  const noRecipeDue = noRecipeEnabled && currentHm >= noRecipeReminderTime;
  effectiveByMeal[NO_RECIPE_REMINDER_KEY] = {
    meal: NO_RECIPE_REMINDER_KEY,
    reminderTime: noRecipeReminderTime,
    reminderTimeLabel: formatHm12h(noRecipeReminderTime),
    enabled: noRecipeEnabled,
  };

  let locationName = "";
  if (cleanLoc) {
    const locNameRes = await q(
      `SELECT name FROM public.marketing_locations WHERE id = $1::bigint LIMIT 1`,
      [cleanLoc],
    );
    locationName = String(locNameRes.rows?.[0]?.name || "").trim();
  }

  if (!dueMeals.length && !marketingDue && !pinnedDue && !noRecipeDue) {
    return {
      due: false,
      today: todayStr,
      hour,
      currentTime: currentHm,
      locationId: cleanLoc || null,
      locationName,
      dueMeals: [],
      missingMeals: [],
      marketingReminder: null,
      pinnedLowStockReminder: null,
      noRecipeReminder: null,
      mealSchedules: effectiveByMeal,
    };
  }

  const [todayYear, todayMonth, todayDay] = todayStr.split("-").map(Number);
  const weekDates = [];
  for (let offset = 0; offset < 7; offset += 1) {
    const dt = new Date(Date.UTC(todayYear, todayMonth - 1, todayDay + offset));
    weekDates.push(dt.toISOString().slice(0, 10));
  }
  const weekEndStr = weekDates[weekDates.length - 1];

  const [chartRes, regRes, mktRes, pinnedRes, weekChartRes] = await Promise.all([
    dueMeals.length
      ? q(
          `SELECT id,
                  meal,
                  recipe_snapshot AS recipe
             FROM (SELECT * FROM public.food_chart_entries WHERE COALESCE(is_deleted, FALSE) = FALSE) food_chart_entries
            WHERE chart_date = $1::date
              AND ($2 = '' OR location_id = NULLIF($2, '')::bigint OR location_id IS NULL)
            ORDER BY id ASC`,
          [todayStr, cleanLoc],
        )
      : Promise.resolve({ rows: [] }),
    dueMeals.length
      ? q(
          `SELECT LOWER(TRIM(COALESCE(t.food_timing, ''))) AS food_timing,
                  LOWER(TRIM(COALESCE(t.recipe_name, ''))) AS recipe_name
             FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) t
            WHERE t.txn_type = 'stock_out'
              AND t.txn_date = $1::date
              AND ($2 = '' OR t.location_id = NULLIF($2, '')::bigint OR t.location_id IS NULL)`,
          [todayStr, cleanLoc],
        )
      : Promise.resolve({ rows: [] }),
    marketingDue
      ? q(
          `SELECT m.id,
                  m.item_name AS "itemName",
                  m.quantity,
                  u.name AS "unitName"
             FROM (SELECT * FROM public.marketing_list_items WHERE COALESCE(is_deleted, FALSE) = FALSE) m
             LEFT JOIN public.units u ON u.id = m.unit_id
            WHERE m.status = 'pending'
              AND m.purchase_date = $1::date
              AND ($2 = '' OR m.location_id = NULLIF($2, '')::bigint OR m.location_id IS NULL)
            ORDER BY m.id ASC`,
          [todayStr, cleanLoc],
        )
      : Promise.resolve({ rows: [] }),
    pinnedDue
      ? q(
          `SELECT b.id,
                  b.item_id AS "itemId",
                  i.name AS "itemName",
                  c.name AS "categoryName",
                  b.quantity_on_hand::float8 AS "quantityOnHand",
                  b.reorder_level::float8 AS "reorderLevel",
                  u.name AS "unitName"
             FROM public.inventory_balances b
             JOIN public.items i ON i.id = b.item_id
             JOIN public.categories c ON c.id = i.category_id
             LEFT JOIN public.units u ON u.id = b.unit_id
            WHERE COALESCE(b.is_pinned, false) = true
              AND COALESCE(c.show_in_inventory, true) = true
              AND COALESCE(i.show_in_inventory, true) = true
              AND ($1 = '' OR b.location_id = NULLIF($1, '')::bigint OR b.location_id IS NULL)
              AND (
                b.quantity_on_hand <= 0
                OR (b.reorder_level > 0 AND b.quantity_on_hand <= b.reorder_level)
              )
            ORDER BY
              CASE WHEN b.quantity_on_hand <= 0 THEN 0 ELSE 1 END ASC,
              LOWER(i.name) ASC,
              b.id ASC`,
          [cleanLoc],
        )
      : Promise.resolve({ rows: [] }),
    noRecipeDue
      ? q(
          `SELECT DISTINCT chart_date::text AS date
             FROM (SELECT * FROM public.food_chart_entries WHERE COALESCE(is_deleted, FALSE) = FALSE) food_chart_entries
            WHERE chart_date BETWEEN $1::date AND $2::date
              AND ($3 = '' OR location_id = NULLIF($3, '')::bigint OR location_id IS NULL)`,
          [todayStr, weekEndStr, cleanLoc],
        )
      : Promise.resolve({ rows: [] }),
  ]);

  const deductedKeys = new Set();
  for (const r of regRes.rows || []) {
    const timing = String(r.food_timing || "")
      .trim()
      .toLowerCase();
    const rec = String(r.recipe_name || "")
      .trim()
      .toLowerCase();
    if (rec) {
      if (timing) {
        deductedKeys.add(`${timing}|${rec}`);
      } else {
        deductedKeys.add(`|${rec}`);
      }
    }
  }

  const entriesByMeal = {};
  for (const meal of dueMeals) {
    entriesByMeal[meal] = [];
  }
  for (const entry of chartRes.rows || []) {
    const m = String(entry.meal || "").trim();
    if (entriesByMeal[m]) {
      entriesByMeal[m].push(entry);
    }
  }

  const missingMeals = [];
  for (const meal of dueMeals) {
    const mealLower = meal.toLowerCase();
    const entries = entriesByMeal[meal] || [];
    const sched = effectiveByMeal[meal];
    if (entries.length > 0) {
      const missingRecipes = [];
      for (const entry of entries) {
        const recName = String(
          entry?.recipe?.name || entry?.recipe?.recipeName || "Untitled Recipe",
        ).trim();
        const recKey = recName.toLowerCase();
        const hasStockOut =
          deductedKeys.has(`${mealLower}|${recKey}`) || deductedKeys.has(`|${recKey}`);
        if (!hasStockOut) {
          missingRecipes.push(recName);
        }
      }
      if (missingRecipes.length > 0) {
        missingMeals.push({
          meal,
          reminderTime: sched.reminderTime,
          reminderTimeLabel: sched.reminderTimeLabel,
          missingRecipes,
          plannedCount: entries.length,
          reason: "missing_stock_out",
        });
      }
    }
  }

  const pendingMarketingItems = (mktRes.rows || [])
    .map((r) => ({
      id: r.id,
      itemName: String(r.itemName || "").trim(),
      quantity: r.quantity != null && r.quantity !== "" ? Number(r.quantity) : null,
      unitName: String(r.unitName || "").trim(),
    }))
    .filter((r) => r.itemName);

  const marketingReminder =
    pendingMarketingItems.length > 0
      ? {
          reminderTime: marketingReminderTime,
          reminderTimeLabel: formatHm12h(marketingReminderTime),
          items: pendingMarketingItems,
        }
      : null;

  const pinnedLowStockItems = (pinnedRes.rows || [])
    .map((r) => {
      const qty = Number(r.quantityOnHand || 0);
      const reorder = Number(r.reorderLevel || 0);
      const status = qty <= 0 ? "out_of_stock" : "low_stock";
      return {
        id: r.id,
        itemId: r.itemId,
        itemName: String(r.itemName || "").trim(),
        categoryName: String(r.categoryName || "").trim(),
        quantityOnHand: Math.round(qty * 1000) / 1000,
        reorderLevel: Math.round(reorder * 1000) / 1000,
        unitName: String(r.unitName || "").trim(),
        status,
      };
    })
    .filter((r) => r.itemName);

  const pinnedLowStockReminder =
    pinnedLowStockItems.length > 0
      ? {
          reminderTime: pinnedReminderTime,
          reminderTimeLabel: formatHm12h(pinnedReminderTime),
          items: pinnedLowStockItems,
        }
      : null;

  const plannedWeekDates = new Set(
    (weekChartRes.rows || [])
      .map((r) => String(r.date || "").slice(0, 10))
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)),
  );
  const missingRecipeDates = noRecipeDue ? weekDates.filter((d) => !plannedWeekDates.has(d)) : [];
  const noRecipeReminder =
    missingRecipeDates.length > 0
      ? {
          reminderTime: noRecipeReminderTime,
          reminderTimeLabel: formatHm12h(noRecipeReminderTime),
          startDate: todayStr,
          endDate: weekEndStr,
          missingDates: missingRecipeDates,
        }
      : null;

  return {
    due:
      missingMeals.length > 0 ||
      Boolean(marketingReminder) ||
      Boolean(pinnedLowStockReminder) ||
      Boolean(noRecipeReminder),
    today: todayStr,
    hour,
    currentTime: currentHm,
    locationId: cleanLoc || null,
    locationName,
    dueMeals,
    missingMeals,
    marketingReminder,
    pinnedLowStockReminder,
    noRecipeReminder,
    mealSchedules: effectiveByMeal,
  };
}

function covNormalizeUnit(unitName) {
  const raw = String(unitName || "")
    .trim()
    .toLowerCase();
  const compact = raw.replace(/[^a-z0-9]/g, "");
  if (!compact) return { family: "unknown", factor: 1, baseLabel: "" };
  if (
    ["kg", "kgs", "kilogram", "kilograms", "kilo", "kilos", "kilogramkg", "kgkilogram"].includes(
      compact,
    )
  ) {
    return { family: "mass", factor: 1000, baseLabel: "g" };
  }
  if (
    ["g", "gm", "gms", "gram", "grams", "gramg", "ggram", "gramme", "grammes"].includes(compact)
  ) {
    return { family: "mass", factor: 1, baseLabel: "g" };
  }
  if (["mg", "milligram", "milligrams", "milligramme", "milligrammes"].includes(compact)) {
    return { family: "mass", factor: 0.001, baseLabel: "g" };
  }
  if (
    [
      "l",
      "lt",
      "ltr",
      "ltrs",
      "liter",
      "liters",
      "litre",
      "litres",
      "litrel",
      "llitre",
      "literl",
      "lliter",
    ].includes(compact)
  ) {
    return { family: "volume", factor: 1000, baseLabel: "ml" };
  }
  if (
    [
      "ml",
      "milliliter",
      "milliliters",
      "millilitre",
      "millilitres",
      "millilitreml",
      "mlmillilitre",
    ].includes(compact)
  ) {
    return { family: "volume", factor: 1, baseLabel: "ml" };
  }
  if (["pc", "pcs", "piece", "pieces", "nos", "no", "unit", "units"].includes(compact)) {
    return { family: "count", factor: 1, baseLabel: "pcs" };
  }
  return { family: compact, factor: 1, baseLabel: raw };
}

function covAddDays(isoDate, offset) {
  const [y, m, d] = String(isoDate).slice(0, 10).split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + offset));
  return dt.toISOString().slice(0, 10);
}

function covFormatQty(baseQty, baseLabel) {
  const val = Number(baseQty || 0);
  if (!Number.isFinite(val)) return { value: 0, unit: baseLabel || "" };
  if (baseLabel === "g" && Math.abs(val) >= 1000) {
    return { value: Math.round((val / 1000) * 1000) / 1000, unit: "kg" };
  }
  if (baseLabel === "ml" && Math.abs(val) >= 1000) {
    return { value: Math.round((val / 1000) * 1000) / 1000, unit: "l" };
  }
  return { value: Math.round(val * 100) / 100, unit: baseLabel || "" };
}

export async function getDietChartStockCoverage({
  startDate = "",
  days = 7,
  locationId = "",
} = {}) {
  await ensureInventorySchema();
  await ensureRecipePlannedStockOutTable();

  const start = /^\d{4}-\d{2}-\d{2}$/.test(String(startDate || "").trim())
    ? String(startDate).trim()
    : todayIso();
  const numDays = Math.min(Math.max(Number(days) || 7, 1), 14);
  const dayList = [];
  for (let i = 0; i < numDays; i += 1) {
    dayList.push(covAddDays(start, i));
  }
  const end = dayList[dayList.length - 1];
  const cleanLoc = /^\d+$/.test(String(locationId || "").trim()) ? String(locationId).trim() : "";

  const [balRes, mktRes, dietRes, plannedRes, actualOutRes, lastInRes] = await Promise.all([
    q(
      `SELECT b.item_id,
              i.name AS item_name,
              COALESCE(u.name, '') AS unit_name,
              COALESCE(SUM(b.quantity_on_hand), 0)::float8 AS quantity_on_hand
         FROM public.inventory_balances b
         JOIN public.items i ON i.id = b.item_id
         LEFT JOIN public.units u ON u.id = b.unit_id
        WHERE ($1 = '' OR b.location_id = NULLIF($1, '')::bigint OR b.location_id IS NULL)
        GROUP BY b.item_id, i.name, COALESCE(u.name, '')`,
      [cleanLoc],
    ),
    q(
      `SELECT m.item_id,
              COALESCE(NULLIF(TRIM(i.name), ''), NULLIF(TRIM(m.item_name), ''), 'Item') AS item_name,
              to_char(m.purchase_date::date, 'YYYY-MM-DD') AS purchase_date,
              COALESCE(m.quantity, 0)::float8 AS quantity,
              COALESCE(u.name, '') AS unit_name
         FROM (SELECT * FROM public.marketing_list_items WHERE COALESCE(is_deleted, FALSE) = FALSE) m
         LEFT JOIN public.items i ON i.id = m.item_id
         LEFT JOIN public.units u ON u.id = m.unit_id
        WHERE LOWER(TRIM(COALESCE(m.status, ''))) = 'pending'
          AND m.purchase_date::date BETWEEN ($1::date - INTERVAL '7 days')::date AND $2::date
          AND ($3 = '' OR m.location_id = NULLIF($3, '')::bigint OR m.location_id IS NULL)
          AND COALESCE(m.quantity, 0) > 0
        ORDER BY m.purchase_date::date ASC, m.id ASC`,
      [start, end, cleanLoc],
    ),
    q(
      `SELECT to_char(chart_date::date, 'YYYY-MM-DD') AS chart_date,
              meal,
              LOWER(TRIM(COALESCE(recipe_snapshot->>'name', ''))) AS recipe_key,
              COALESCE(recipe_snapshot->>'name', 'Recipe') AS recipe_name
         FROM (SELECT * FROM public.food_chart_entries WHERE COALESCE(is_deleted, FALSE) = FALSE) food_chart_entries
        WHERE chart_date BETWEEN $1::date AND $2::date
          AND ($3 = '' OR location_id = NULLIF($3, '')::bigint OR location_id IS NULL)
          AND NULLIF(TRIM(COALESCE(recipe_snapshot->>'name', '')), '') IS NOT NULL
        ORDER BY chart_date ASC, meal ASC, sort_order ASC, id ASC`,
      [start, end, cleanLoc],
    ),
    q(
      `SELECT p.recipe_key,
              p.recipe_name,
              p.item_id,
              i.name AS item_name,
              COALESCE(p.quantity, 0)::float8 AS quantity,
              COALESCE(u.name, '') AS unit_name
         FROM public.recipe_planned_stock_outs p
         JOIN public.items i ON i.id = p.item_id
         LEFT JOIN public.units u ON u.id = p.unit_id
        WHERE COALESCE(p.quantity, 0) > 0`,
    ),
    q(
      `SELECT DISTINCT
              to_char(t.txn_date::date, 'YYYY-MM-DD') AS txn_date,
              LOWER(TRIM(COALESCE(t.food_timing, ''))) AS timing_key,
              LOWER(TRIM(COALESCE(t.recipe_name, ''))) AS recipe_key
         FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) t
        WHERE t.txn_type = 'stock_out'
          AND t.txn_date::date BETWEEN $1::date AND $2::date
          AND ($3 = '' OR t.location_id = NULLIF($3, '')::bigint OR t.location_id IS NULL)
          AND COALESCE(t.quantity, 0) > 0
          AND NULLIF(TRIM(COALESCE(t.recipe_name, '')), '') IS NOT NULL`,
      [start, end, cleanLoc],
    ),
    q(
      `SELECT DISTINCT ON (t.item_id)
              t.item_id,
              i.name AS item_name,
              COALESCE(t.quantity, 0)::float8 AS quantity,
              COALESCE(u.name, '') AS unit_name
         FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) t
         JOIN public.items i ON i.id = t.item_id
         LEFT JOIN public.units u ON u.id = t.unit_id
        WHERE t.txn_type = 'stock_in'
          AND COALESCE(t.quantity, 0) > 0
          AND ($1 = '' OR t.location_id = NULLIF($1, '')::bigint OR t.location_id IS NULL)
        ORDER BY t.item_id,
                 (CASE WHEN $1 <> '' AND t.location_id = NULLIF($1, '')::bigint THEN 0 ELSE 1 END) ASC,
                 t.txn_date DESC,
                 t.id DESC`,
      [cleanLoc],
    ),
  ]);

  // Build lookup of recipes that already have an actual stock-out recorded in this window
  const actualOutExact = new Set();
  const actualOutAnyTiming = new Set();
  for (const row of actualOutRes.rows || []) {
    const td = String(row.txn_date || "").slice(0, 10);
    const tk = String(row.timing_key || "")
      .trim()
      .toLowerCase();
    const rk = String(row.recipe_key || "")
      .trim()
      .toLowerCase();
    if (!td || !rk) continue;
    actualOutExact.add(`${td}|${tk}|${rk}`);
    if (!tk) actualOutAnyTiming.add(`${td}|${rk}`);
  }

  // Index planned stock-out rows by recipe_key
  const plannedByRecipeKey = new Map();
  for (const row of plannedRes.rows || []) {
    const rk = String(row.recipe_key || "")
      .trim()
      .toLowerCase();
    if (!rk) continue;
    if (!plannedByRecipeKey.has(rk)) plannedByRecipeKey.set(rk, []);
    plannedByRecipeKey.get(rk).push(row);
  }

  const normalizeItemName = (name) =>
    String(name || "Item")
      .trim()
      .replace(/\s+/g, " ")
      .toLowerCase();

  // Index current stock by both item_id and normalized item_name so marketing list items
  // entered without item_id (or with duplicate name entries) still merge into the same row.
  const stockByKey = new Map();
  const stockIdToKey = new Map();
  for (const row of balRes.rows || []) {
    const cleanId = row.item_id ? String(row.item_id) : "";
    const cleanName = String(row.item_name || "Item")
      .trim()
      .replace(/\s+/g, " ");
    const key = normalizeItemName(cleanName);
    const norm = covNormalizeUnit(row.unit_name);
    const baseQty = Number(row.quantity_on_hand || 0) * norm.factor;
    if (cleanId) stockIdToKey.set(cleanId, key);
    if (!stockByKey.has(key)) {
      stockByKey.set(key, {
        itemId: cleanId || null,
        itemName: cleanName,
        baseQty,
        family: norm.family,
        baseLabel: norm.baseLabel,
        mismatch: false,
      });
    } else {
      const ex = stockByKey.get(key);
      if (!ex.itemId && cleanId) ex.itemId = cleanId;
      if (ex.family !== "unknown" && norm.family !== "unknown" && ex.family !== norm.family) {
        ex.mismatch = true;
      }
      ex.baseQty += baseQty;
    }
  }

  // Build item buckets only for items referenced by planned recipes or pending purchases in the window
  const buckets = new Map();
  const bucketIdToKey = new Map();
  const ensureBucket = (itemId, itemName) => {
    const cleanId = itemId ? String(itemId) : "";
    const cleanName = String(itemName || "Item")
      .trim()
      .replace(/\s+/g, " ");
    const nameKey = normalizeItemName(cleanName);
    const key =
      (cleanId && bucketIdToKey.get(cleanId)) || (cleanId && stockIdToKey.get(cleanId)) || nameKey;
    if (cleanId && !bucketIdToKey.has(cleanId)) {
      bucketIdToKey.set(cleanId, key);
    }
    if (!buckets.has(key)) {
      const st = stockByKey.get(key) || stockByKey.get(nameKey) || null;
      const byDay = {};
      for (const d of dayList) {
        byDay[d] = { toPurchase: 0, planned: 0, recipes: [], recipeDetails: [] };
      }
      buckets.set(key, {
        key,
        itemId: st?.itemId || cleanId || null,
        itemName: st?.itemName || cleanName,
        initialStockBase: st ? st.baseQty : 0,
        priorPendingBase: 0,
        stockFamily: st ? st.family : "unknown",
        baseLabel: st?.baseLabel || "",
        families: new Set(st && st.baseQty > 0 && st.family !== "unknown" ? [st.family] : []),
        mismatch: Boolean(st?.mismatch),
        byDay,
      });
    } else {
      const existing = buckets.get(key);
      if (!existing.itemId && cleanId) existing.itemId = cleanId;
    }
    return buckets.get(key);
  };

  // Accumulate planned stock-out per day from the diet chart entries,
  // skipping any recipe that already has an actual stock-out recorded for that date/meal.
  for (const entry of dietRes.rows || []) {
    const d = String(entry.chart_date || "").slice(0, 10);
    const rk = String(entry.recipe_key || "")
      .trim()
      .toLowerCase();
    const rName = String(entry.recipe_name || "Recipe").trim();
    const mealName = String(entry.meal || "").trim();
    const mealKey = mealName.toLowerCase();
    if (actualOutExact.has(`${d}|${mealKey}|${rk}`) || actualOutAnyTiming.has(`${d}|${rk}`)) {
      continue;
    }
    const pRows = plannedByRecipeKey.get(rk);
    if (!pRows || !pRows.length) continue;
    for (const pr of pRows) {
      const b = ensureBucket(pr.item_id, pr.item_name);
      if (!b.byDay[d]) continue;
      const norm = covNormalizeUnit(pr.unit_name);
      if (norm.family !== "unknown") b.families.add(norm.family);
      if (!b.baseLabel && norm.baseLabel) b.baseLabel = norm.baseLabel;
      const addBase = Number(pr.quantity || 0) * norm.factor;
      b.byDay[d].planned += addBase;
      if (!b.byDay[d].recipes.includes(rName)) {
        b.byDay[d].recipes.push(rName);
      }
      b.byDay[d].recipeDetails.push({
        meal: mealName || "—",
        recipeName: rName,
        planned: covFormatQty(addBase, norm.baseLabel || b.baseLabel),
      });
    }
  }

  // Accumulate pending ("to be purchased") marketing list items per day,
  // carrying forward still-pending items from the prior 7 days into Day 1 opening.
  for (const m of mktRes.rows || []) {
    const d = String(m.purchase_date || "").slice(0, 10);
    const b = ensureBucket(m.item_id, m.item_name);
    const norm = covNormalizeUnit(m.unit_name);
    if (norm.family !== "unknown") b.families.add(norm.family);
    if (!b.baseLabel && norm.baseLabel) b.baseLabel = norm.baseLabel;
    const qtyBase = Number(m.quantity || 0) * norm.factor;
    if (b.byDay[d]) {
      b.byDay[d].toPurchase += qtyBase;
    } else if (d && d < start) {
      b.priorPendingBase += qtyBase;
    }
  }

  // Index last bought ("stock_in") quantity per item for the -2% negative stock tolerance.
  const lastBoughtById = new Map();
  const lastBoughtByName = new Map();
  for (const row of lastInRes.rows || []) {
    const cleanId = row.item_id ? String(row.item_id) : "";
    const nameKey = normalizeItemName(row.item_name);
    const norm = covNormalizeUnit(row.unit_name);
    const baseQty = Number(row.quantity || 0) * norm.factor;
    if (!(baseQty > 0)) continue;
    const rec = { baseQty, family: norm.family };
    if (cleanId) lastBoughtById.set(cleanId, rec);
    if (nameKey && !lastBoughtByName.has(nameKey)) lastBoughtByName.set(nameKey, rec);
  }

  // Compute cumulative day-by-day balances
  const items = [];
  for (const b of buckets.values()) {
    const hasMismatch = b.mismatch || b.families.size > 1;
    const lastRec =
      (b.itemId && lastBoughtById.get(String(b.itemId))) || lastBoughtByName.get(b.key) || null;
    const lastCompatible =
      lastRec &&
      (b.families.size === 0 || lastRec.family === "unknown" || b.families.has(lastRec.family));
    const minAllowedBase =
      !hasMismatch && lastCompatible && lastRec.baseQty > 0
        ? -Math.round(lastRec.baseQty * 0.02 * 1000) / 1000
        : 0;
    let running = b.initialStockBase + b.priorPendingBase;
    let totalPurchaseBase = b.priorPendingBase;
    let totalPlannedBase = 0;
    let hasShortfall = false;
    let usedPurchase = false;
    let firstShortfallDate = null;

    const daily = dayList.map((d) => {
      const cell = b.byDay[d];
      const opening = running;
      const toPurchase = cell.toPurchase;
      const planned = cell.planned;
      const closing = opening + toPurchase - planned;
      running = closing;
      totalPurchaseBase += toPurchase;
      totalPlannedBase += planned;

      const withinTolerance = !hasMismatch && closing < -1e-6 && closing >= minAllowedBase - 1e-6;
      let status = "idle";
      if (hasMismatch) {
        status = "mismatch";
      } else if (closing < minAllowedBase - 1e-6) {
        status = "shortfall";
        hasShortfall = true;
        if (!firstShortfallDate) firstShortfallDate = d;
      } else if (
        planned > 0 &&
        totalPlannedBase > b.initialStockBase + 1e-6 &&
        closing >= minAllowedBase - 1e-6
      ) {
        status = "covered";
        usedPurchase = true;
      } else if (planned > 0) {
        status = "in_stock";
      } else if (toPurchase > 0) {
        status = "restock";
      }

      const openFmt = covFormatQty(opening, b.baseLabel);
      const purchFmt = covFormatQty(toPurchase, b.baseLabel);
      const planFmt = covFormatQty(planned, b.baseLabel);
      const closeFmt = covFormatQty(closing, b.baseLabel);

      return {
        date: d,
        opening: openFmt,
        toPurchase: purchFmt,
        planned: planFmt,
        closing: closeFmt,
        withinTolerance,
        hasActivity: toPurchase > 0 || planned > 0,
        recipes: cell.recipes,
        recipeDetails: cell.recipeDetails,
        status,
      };
    });

    let overallStatus = "in_stock";
    if (hasMismatch) overallStatus = "mismatch";
    else if (hasShortfall) overallStatus = "shortfall";
    else if (usedPurchase) overallStatus = "covered";
    else if (totalPlannedBase <= 0) overallStatus = "no_plan";

    items.push({
      key: b.key,
      itemId: b.itemId,
      itemName: b.itemName,
      baseLabel: b.baseLabel,
      initialStock: covFormatQty(b.initialStockBase, b.baseLabel),
      priorPending: covFormatQty(b.priorPendingBase, b.baseLabel),
      totalToPurchase: covFormatQty(totalPurchaseBase, b.baseLabel),
      totalPlanned: covFormatQty(totalPlannedBase, b.baseLabel),
      finalBalance: covFormatQty(running, b.baseLabel),
      minAllowedBalance: covFormatQty(minAllowedBase, b.baseLabel),
      hasMismatch,
      overallStatus,
      firstShortfallDate,
      daily,
    });
  }

  const rank = { shortfall: 0, mismatch: 1, covered: 2, in_stock: 3, no_plan: 4 };
  items.sort((a, b) => {
    if ((rank[a.overallStatus] ?? 9) !== (rank[b.overallStatus] ?? 9)) {
      return (rank[a.overallStatus] ?? 9) - (rank[b.overallStatus] ?? 9);
    }
    return a.itemName.localeCompare(b.itemName);
  });

  const summary = {
    totalItems: items.length,
    shortfallItems: items.filter((i) => i.overallStatus === "shortfall").length,
    coveredItems: items.filter((i) => i.overallStatus === "covered").length,
    inStockItems: items.filter((i) => i.overallStatus === "in_stock").length,
    mismatchItems: items.filter((i) => i.overallStatus === "mismatch").length,
  };

  return {
    startDate: start,
    endDate: end,
    days: dayList,
    locationId: cleanLoc || null,
    summary,
    items,
  };
}

export async function getPastSevenDaysMissingStockOutRecipes({ locationId = "" } = {}) {
  await ensureInventorySchema();
  const end = covAddDays(todayIso(), -1);
  const start = covAddDays(end, -6);
  const cleanLoc = /^\d+$/.test(String(locationId || "").trim()) ? String(locationId).trim() : "";

  const [dietRes, actualOutRes] = await Promise.all([
    q(
      `SELECT f.id,
              to_char(f.chart_date::date, 'YYYY-MM-DD') AS chart_date,
              f.meal,
              f.location_id,
              ml.name AS location_name,
              LOWER(TRIM(COALESCE(f.recipe_snapshot->>'name', ''))) AS recipe_key,
              COALESCE(f.recipe_snapshot->>'name', 'Recipe') AS recipe_name,
              f.servings
         FROM (SELECT * FROM public.food_chart_entries WHERE COALESCE(is_deleted, FALSE) = FALSE) f
         LEFT JOIN public.marketing_locations ml ON ml.id = f.location_id
        WHERE f.chart_date::date BETWEEN $1::date AND $2::date
          AND ($3 = '' OR f.location_id = NULLIF($3, '')::bigint OR f.location_id IS NULL)
          AND NULLIF(TRIM(COALESCE(f.recipe_snapshot->>'name', '')), '') IS NOT NULL
        ORDER BY f.chart_date::date DESC, f.meal ASC, f.sort_order ASC, f.id ASC`,
      [start, end, cleanLoc],
    ),
    q(
      `SELECT DISTINCT
              to_char(t.txn_date::date, 'YYYY-MM-DD') AS txn_date,
              COALESCE(t.location_id, 0)::text AS loc_key,
              LOWER(TRIM(COALESCE(t.food_timing, ''))) AS timing_key,
              LOWER(TRIM(COALESCE(t.recipe_name, ''))) AS recipe_key
         FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) t
        WHERE t.txn_type = 'stock_out'
          AND t.txn_date::date BETWEEN $1::date AND $2::date
          AND ($3 = '' OR t.location_id = NULLIF($3, '')::bigint OR t.location_id IS NULL)
          AND COALESCE(t.quantity, 0) > 0
          AND NULLIF(TRIM(COALESCE(t.recipe_name, '')), '') IS NOT NULL`,
      [start, end, cleanLoc],
    ),
  ]);

  const exactSet = new Set();
  const anyTimingSet = new Set();
  const anyLocExactSet = new Set();
  const anyLocAnyTimingSet = new Set();
  for (const row of actualOutRes.rows || []) {
    const td = String(row.txn_date || "").slice(0, 10);
    const lk = String(row.loc_key || "0");
    const tk = String(row.timing_key || "")
      .trim()
      .toLowerCase();
    const rk = String(row.recipe_key || "")
      .trim()
      .toLowerCase();
    if (!td || !rk) continue;
    exactSet.add(`${td}|${lk}|${tk}|${rk}`);
    if (!tk) anyTimingSet.add(`${td}|${lk}|${rk}`);
    if (lk === "0") {
      anyLocExactSet.add(`${td}|${tk}|${rk}`);
      if (!tk) anyLocAnyTimingSet.add(`${td}|${rk}`);
    }
  }

  const missingRecipes = [];
  for (const entry of dietRes.rows || []) {
    const d = String(entry.chart_date || "").slice(0, 10);
    const lk = entry.location_id ? String(entry.location_id) : "0";
    const mealName = String(entry.meal || "").trim();
    const tk = mealName.toLowerCase();
    const rk = String(entry.recipe_key || "")
      .trim()
      .toLowerCase();
    if (!d || !rk) continue;
    const matched =
      exactSet.has(`${d}|${lk}|${tk}|${rk}`) ||
      anyTimingSet.has(`${d}|${lk}|${rk}`) ||
      anyLocExactSet.has(`${d}|${tk}|${rk}`) ||
      anyLocAnyTimingSet.has(`${d}|${rk}`);
    if (matched) continue;
    missingRecipes.push({
      entryId: String(entry.id),
      chartDate: d,
      meal: mealName || "—",
      locationId: entry.location_id ? String(entry.location_id) : "",
      locationName: entry.location_name || "No Location",
      recipeName: String(entry.recipe_name || "Recipe").trim(),
      servings: entry.servings ?? null,
    });
  }

  return {
    startDate: start,
    endDate: end,
    missingRecipes,
  };
}
