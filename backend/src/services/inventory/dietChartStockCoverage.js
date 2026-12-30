/**
 * @file backend/src/services/inventory/dietChartStockCoverage.js
 * @description Diet chart stock coverage analysis and unit formatting helpers.
 */

import { q } from "../../db/index.js";
import { todayIso } from "../../utils/dates.js";
import { ensureInventorySchema } from "./inventoryUnitsAndSchema.js";
import { ensureRecipePlannedStockOutTable } from "./recipePlannedStockOut.js";

export function covNormalizeUnit(unitName) {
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

export function covAddDays(isoDate, offset) {
  const [y, m, d] = String(isoDate).slice(0, 10).split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + offset));
  return dt.toISOString().slice(0, 10);
}

export function covFormatQty(baseQty, baseLabel) {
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

