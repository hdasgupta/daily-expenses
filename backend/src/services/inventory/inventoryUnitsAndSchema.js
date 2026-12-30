/**
 * @file backend/src/services/inventory/inventoryUnitsAndSchema.js
 * @description Unit conversion/formatting helpers and inventory schema bootstrap.
 */

import { q } from "../../db/index.js";

export const UNIT_FAMILY = {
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

export function normalizeUnitName(name) {
  return String(name || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z]/g, "");
}

export function formatSmallMovementUnit(quantity, unitName = "") {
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

export function resolveMovementUnitAndQty(quantity, unitId, unitName = "", allUnits = []) {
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

export function resolveUnitMeta(unitName) {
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

export function parseNumericQty(rawQty) {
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

export function convertQty(quantity, sourceUnitId, sourceUnitName, targetUnitId, targetUnitName) {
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

