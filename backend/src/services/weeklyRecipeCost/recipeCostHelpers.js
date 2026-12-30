/**
 * @file backend/src/services/weeklyRecipeCost/recipeCostHelpers.js
 * @description Unit conversion, period-bound calculations, and special meal mapping CRUD.
 */

import { q } from "../../db/index.js";
import { todayIso } from "../../utils/dates.js";

export function normalizeRecipeUnitName(name) {
  return String(name || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z]/g, "");
}

export function getRecipeUnitMeta(name) {
  const n = normalizeRecipeUnitName(name);
  if (["kg", "kgs", "kilo", "kilos", "kilogram", "kilograms"].includes(n)) {
    return { family: "mass", toBase: 1000 };
  }
  if (["g", "gm", "gms", "gram", "grams"].includes(n)) {
    return { family: "mass", toBase: 1 };
  }
  if (["mg", "milligram", "milligrams"].includes(n)) {
    return { family: "mass", toBase: 0.001 };
  }
  if (["l", "ltr", "ltrs", "liter", "liters", "litre", "litres"].includes(n)) {
    return { family: "volume", toBase: 1000 };
  }
  if (["ml", "milliliter", "milliliters", "millilitre", "millilitres"].includes(n)) {
    return { family: "volume", toBase: 1 };
  }
  if (["doz", "dozen", "dozens"].includes(n)) {
    return { family: "count", toBase: 12 };
  }
  if (["pc", "pcs", "piece", "pieces", "no", "nos", "unit", "units"].includes(n)) {
    return { family: "count", toBase: 1 };
  }
  return null;
}

export function convertRecipeUnitQty(qty, fromUnitName, toUnitName) {
  const nQty = Number(qty || 0);
  if (!Number.isFinite(nQty) || nQty <= 0) return null;
  const fNorm = normalizeRecipeUnitName(fromUnitName);
  const tNorm = normalizeRecipeUnitName(toUnitName);
  if (fNorm && tNorm && fNorm === tNorm) return nQty;
  const fMeta = getRecipeUnitMeta(fromUnitName);
  const tMeta = getRecipeUnitMeta(toUnitName);
  if (fMeta && tMeta && fMeta.family === tMeta.family) {
    return (nQty * fMeta.toBase) / tMeta.toBase;
  }
  return null;
}

export function getSundayWeekBounds(isoDate) {
  const [y, m, d] = String(isoDate).split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = dt.getUTCDay(); // 0 = Sunday .. 6 = Saturday
  const start = new Date(dt);
  start.setUTCDate(dt.getUTCDate() - dow);
  const end = new Date(start);
  end.setUTCDate(start.getUTCDate() + 6);
  return {
    weekStart: start.toISOString().slice(0, 10),
    weekEnd: end.toISOString().slice(0, 10),
  };
}

export function getPeriodBounds(isoDate, period = "weekly") {
  const cleanPeriod = ["daily", "weekly", "monthly", "yearly"].includes(period) ? period : "weekly";
  if (cleanPeriod === "daily") {
    return {
      periodKey: isoDate,
      periodStart: isoDate,
      periodEnd: isoDate,
      periodLabel: isoDate,
    };
  }
  if (cleanPeriod === "monthly") {
    const [y, m] = String(isoDate).split("-").map(Number);
    const monthStr = String(m).padStart(2, "0");
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const startIso = `${y}-${monthStr}-01`;
    const endIso = `${y}-${monthStr}-${String(lastDay).padStart(2, "0")}`;
    return {
      periodKey: `${y}-${monthStr}`,
      periodStart: startIso,
      periodEnd: endIso,
      periodLabel: `${y}-${monthStr}`,
    };
  }
  if (cleanPeriod === "yearly") {
    const y = String(isoDate).slice(0, 4);
    return {
      periodKey: y,
      periodStart: `${y}-01-01`,
      periodEnd: `${y}-12-31`,
      periodLabel: y,
    };
  }
  const { weekStart, weekEnd } = getSundayWeekBounds(isoDate);
  return {
    periodKey: weekStart,
    periodStart: weekStart,
    periodEnd: weekEnd,
    periodLabel: `${weekStart} to ${weekEnd}`,
  };
}

export function countDaysInclusive(startIso, endIso) {
  const [sy, sm, sd] = String(startIso).split("-").map(Number);
  const [ey, em, ed] = String(endIso).split("-").map(Number);
  const startMs = Date.UTC(sy, sm - 1, sd);
  const endMs = Date.UTC(ey, em - 1, ed);
  return Math.max(1, Math.floor((endMs - startMs) / 86400000) + 1);
}

let specialMappingSchemaPromise = null;

export async function ensureSpecialMappingSchema() {
  if (!specialMappingSchemaPromise) {
    specialMappingSchemaPromise = q(
      `CREATE TABLE IF NOT EXISTS public.weekly_recipe_cost_special_mapping (
         id INTEGER PRIMARY KEY DEFAULT 1,
         category_id BIGINT REFERENCES public.categories(id) ON DELETE SET NULL,
         breakfast_item_id BIGINT REFERENCES public.items(id) ON DELETE SET NULL,
         lunch_item_id BIGINT REFERENCES public.items(id) ON DELETE SET NULL,
         evening_snacks_item_id BIGINT REFERENCES public.items(id) ON DELETE SET NULL,
         dinner_item_id BIGINT REFERENCES public.items(id) ON DELETE SET NULL,
         updated_by BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
         updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
       )`,
    ).catch((err) => {
      specialMappingSchemaPromise = null;
      throw err;
    });
  }
  await specialMappingSchemaPromise;
}

export function cleanPositiveId(val) {
  const s = String(val ?? "").trim();
  return /^\d+$/.test(s) && Number(s) > 0 ? Number(s) : null;
}

export async function getSpecialMealMapping() {
  await ensureSpecialMappingSchema();
  const res = await q(
    `SELECT category_id,
            breakfast_item_id,
            lunch_item_id,
            evening_snacks_item_id,
            dinner_item_id
       FROM public.weekly_recipe_cost_special_mapping
      WHERE id = 1`,
  ).catch(() => ({ rows: [] }));
  const row = res?.rows?.[0] || {};
  return {
    categoryId: row.category_id ? String(row.category_id) : "",
    breakfastItemId: row.breakfast_item_id ? String(row.breakfast_item_id) : "",
    lunchItemId: row.lunch_item_id ? String(row.lunch_item_id) : "",
    eveningSnacksItemId: row.evening_snacks_item_id ? String(row.evening_snacks_item_id) : "",
    dinnerItemId: row.dinner_item_id ? String(row.dinner_item_id) : "",
  };
}

export async function saveSpecialMealMapping({
  categoryId = "",
  breakfastItemId = "",
  lunchItemId = "",
  eveningSnacksItemId = "",
  dinnerItemId = "",
  userId = null,
} = {}) {
  await ensureSpecialMappingSchema();
  const catId = cleanPositiveId(categoryId);
  const bId = cleanPositiveId(breakfastItemId);
  const lId = cleanPositiveId(lunchItemId);
  const eId = cleanPositiveId(eveningSnacksItemId);
  const dId = cleanPositiveId(dinnerItemId);
  const uId = cleanPositiveId(userId);
  await q(
    `INSERT INTO public.weekly_recipe_cost_special_mapping
       (id, category_id, breakfast_item_id, lunch_item_id, evening_snacks_item_id, dinner_item_id, updated_by, updated_at)
     VALUES (1, $1, $2, $3, $4, $5, $6, now())
     ON CONFLICT (id) DO UPDATE SET
       category_id = EXCLUDED.category_id,
       breakfast_item_id = EXCLUDED.breakfast_item_id,
       lunch_item_id = EXCLUDED.lunch_item_id,
       evening_snacks_item_id = EXCLUDED.evening_snacks_item_id,
       dinner_item_id = EXCLUDED.dinner_item_id,
       updated_by = EXCLUDED.updated_by,
       updated_at = now()`,
    [catId, bId, lId, eId, dId, uId],
  );
  return getSpecialMealMapping();
}

