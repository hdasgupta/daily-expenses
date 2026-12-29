/**
 * @file backend/src/services/stockOutVarianceService.js
 * @description Backend business-logic service for Stock Out Variance Service.
 * @exports getStockOutVariance
 */

import { q } from "../db/index.js";
import { dateMinusDays, todayIso } from "../utils/dates.js";

const DEFAULT_THRESHOLD_PCT = 20;

function normalizeUnitFamily(unitName) {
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

function toBaseQuantity(qty, unitName) {
  const num = Number(qty || 0);
  if (!Number.isFinite(num) || num <= 0) return { baseQty: 0, family: "unknown", baseLabel: "" };
  const norm = normalizeUnitFamily(unitName);
  return {
    baseQty: num * norm.factor,
    family: norm.family,
    baseLabel: norm.baseLabel,
  };
}

function formatDisplayQty(baseQty, baseLabel) {
  const num = Number(baseQty || 0);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100) / 100;
}

function pickDisplayUnit(baseQty, baseLabel) {
  const abs = Math.abs(Number(baseQty || 0));
  if (baseLabel === "g" && abs >= 1000) {
    return { value: Math.round((baseQty / 1000) * 1000) / 1000, unit: "kg" };
  }
  if (baseLabel === "ml" && abs >= 1000) {
    return { value: Math.round((baseQty / 1000) * 1000) / 1000, unit: "l" };
  }
  return { value: formatDisplayQty(baseQty, baseLabel), unit: baseLabel || "" };
}

function round2(val) {
  const n = Number(val || 0);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

export async function getStockOutVariance({
  startDate = "",
  endDate = "",
  locationId = "",
  recipeName = "",
  thresholdPct = DEFAULT_THRESHOLD_PCT,
} = {}) {
  const end = /^\d{4}-\d{2}-\d{2}$/.test(String(endDate || "").trim())
    ? String(endDate).trim()
    : todayIso();
  const start = /^\d{4}-\d{2}-\d{2}$/.test(String(startDate || "").trim())
    ? String(startDate).trim()
    : dateMinusDays(end, 29);
  const cleanLoc = /^\d+$/.test(String(locationId || "").trim()) ? String(locationId).trim() : "";
  const cleanRecipe = String(recipeName || "")
    .trim()
    .toLowerCase();
  const thresh =
    Number.isFinite(Number(thresholdPct)) && Number(thresholdPct) > 0
      ? Number(thresholdPct)
      : DEFAULT_THRESHOLD_PCT;

  const [plannedRes, actualRes, priceRes, locRes] = await Promise.all([
    q(
      `SELECT p.recipe_key,
              p.recipe_name,
              p.item_id,
              i.name AS item_name,
              COALESCE(p.category_id, i.category_id) AS category_id,
              c.name AS category_name,
              p.quantity::float8 AS quantity,
              p.unit_id,
              u.name AS unit_name,
              p.updated_at AS updated_at
         FROM public.recipe_planned_stock_outs p
         JOIN public.items i ON i.id = p.item_id
         LEFT JOIN public.categories c ON c.id = COALESCE(p.category_id, i.category_id)
         LEFT JOIN public.units u ON u.id = p.unit_id
        WHERE ($1 = '' OR p.recipe_key LIKE '%' || $1 || '%')
        ORDER BY p.recipe_name ASC, i.name ASC`,
      [cleanRecipe],
    ).catch(() => ({ rows: [] })),
    q(
      `SELECT LOWER(TRIM(t.recipe_name)) AS recipe_key,
              TRIM(t.recipe_name) AS recipe_name,
              t.txn_date::text AS txn_date,
              COALESCE(TRIM(t.food_timing), '') AS food_timing,
              t.item_id,
              i.name AS item_name,
              i.category_id,
              c.name AS category_name,
              t.quantity::float8 AS quantity,
              t.unit_id,
              u.name AS unit_name
         FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) t
         JOIN public.items i ON i.id = t.item_id
         LEFT JOIN public.categories c ON c.id = i.category_id
         LEFT JOIN public.units u ON u.id = t.unit_id
        WHERE t.txn_type = 'stock_out'
          AND COALESCE(t.quantity, 0) > 0
          AND t.recipe_name IS NOT NULL
          AND TRIM(t.recipe_name) <> ''
          AND t.txn_date BETWEEN $1::date AND $2::date
          AND ($3 = '' OR t.location_id = NULLIF($3, '')::bigint OR t.location_id IS NULL)
          AND ($4 = '' OR LOWER(TRIM(t.recipe_name)) LIKE '%' || $4 || '%')
        ORDER BY t.txn_date DESC, t.id DESC`,
      [start, end, cleanLoc, cleanRecipe],
    ).catch(() => ({ rows: [] })),
    q(
      `SELECT DISTINCT ON (m.item_id)
              m.item_id,
              COALESCE(NULLIF(m.approximate_cost, 0), NULLIF(e.total_cost, 0))::float8 AS approx_cost,
              COALESCE(NULLIF(m.quantity, 0), NULLIF(m.purchased_quantity, 0), NULLIF(e.quantity, 0))::float8 AS qty,
              COALESCE(u.name, pu.name, eu.name) AS unit_name
         FROM (SELECT * FROM public.marketing_list_items WHERE COALESCE(is_deleted, FALSE) = FALSE) m
         LEFT JOIN (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e ON e.id = m.expense_id
         LEFT JOIN public.units u ON u.id = m.unit_id
         LEFT JOIN public.units pu ON pu.id = m.purchased_unit_id
         LEFT JOIN public.units eu ON eu.id = e.unit_id
        WHERE m.item_id IS NOT NULL
          AND COALESCE(NULLIF(m.approximate_cost, 0), NULLIF(e.total_cost, 0)) > 0
          AND COALESCE(NULLIF(m.quantity, 0), NULLIF(m.purchased_quantity, 0), NULLIF(e.quantity, 0)) > 0
        ORDER BY m.item_id, m.purchase_date DESC NULLS LAST, m.id DESC`,
    ).catch(() => ({ rows: [] })),
    q(`SELECT id, name FROM public.marketing_locations ORDER BY name ASC`).catch(() => ({
      rows: [],
    })),
  ]);

  // Map item_id -> unit price per normalized base unit
  const pricePerBaseUnit = new Map();
  for (const row of priceRes.rows || []) {
    const base = toBaseQuantity(row.qty, row.unit_name);
    const cost = Number(row.approx_cost || 0);
    if (base.baseQty > 0 && cost > 0) {
      pricePerBaseUnit.set(String(row.item_id), {
        unitPrice: cost / base.baseQty,
        family: base.family,
        baseLabel: base.baseLabel,
      });
    }
  }

  // Group planned rows by recipe_key
  const recipeMap = new Map();
  const ensureRecipe = (key, name) => {
    if (!recipeMap.has(key)) {
      recipeMap.set(key, {
        recipeKey: key,
        recipeName: name || key,
        plannedUpdatedAt: null,
        plannedByItem: new Map(),
        batchKeys: new Set(),
        actualByItem: new Map(),
        lastActualDate: null,
      });
    }
    const entry = recipeMap.get(key);
    if (name && (!entry.recipeName || entry.recipeName === key)) {
      entry.recipeName = name;
    }
    return entry;
  };

  for (const row of plannedRes.rows || []) {
    const key = String(row.recipe_key || "")
      .trim()
      .toLowerCase();
    if (!key) continue;
    const rec = ensureRecipe(key, row.recipe_name);
    if (row.updated_at) {
      if (!rec.plannedUpdatedAt || new Date(row.updated_at) > new Date(rec.plannedUpdatedAt)) {
        rec.plannedUpdatedAt = row.updated_at;
      }
    }
    const base = toBaseQuantity(row.quantity, row.unit_name);
    rec.plannedByItem.set(String(row.item_id), {
      itemId: String(row.item_id),
      itemName: row.item_name || `Item #${row.item_id}`,
      categoryName: row.category_name || "",
      rawQty: Number(row.quantity || 0),
      unitName: row.unit_name || "",
      baseQty: base.baseQty,
      family: base.family,
      baseLabel: base.baseLabel,
    });
  }

  for (const row of actualRes.rows || []) {
    const key = String(row.recipe_key || "")
      .trim()
      .toLowerCase();
    if (!key) continue;
    const rec = ensureRecipe(key, row.recipe_name);
    const batchKey = `${row.txn_date}|${row.food_timing}`;
    rec.batchKeys.add(batchKey);
    if (!rec.lastActualDate || row.txn_date > rec.lastActualDate) {
      rec.lastActualDate = row.txn_date;
    }
    const itemId = String(row.item_id);
    const base = toBaseQuantity(row.quantity, row.unit_name);
    if (!rec.actualByItem.has(itemId)) {
      rec.actualByItem.set(itemId, {
        itemId,
        itemName: row.item_name || `Item #${itemId}`,
        categoryName: row.category_name || "",
        totalBaseQty: 0,
        family: base.family,
        baseLabel: base.baseLabel,
        batchCountSet: new Set(),
        unitName: row.unit_name || "",
      });
    }
    const itemAgg = rec.actualByItem.get(itemId);
    itemAgg.totalBaseQty += base.baseQty;
    itemAgg.batchCountSet.add(batchKey);
    if (!itemAgg.baseLabel && base.baseLabel) {
      itemAgg.baseLabel = base.baseLabel;
      itemAgg.family = base.family;
    }
  }

  const recipes = [];
  let totalFlaggedRecipes = 0;
  let totalOverCost = 0;
  let totalUnderCost = 0;
  let totalPlannedCostAll = 0;
  let totalActualCostAll = 0;
  let comparedWithBothCount = 0;
  let totalOverItems = 0;
  let totalUnderItems = 0;
  let totalUnplannedItems = 0;
  let totalUnusedItems = 0;

  for (const rec of recipeMap.values()) {
    const hasPlanned = rec.plannedByItem.size > 0;
    const batchCount = rec.batchKeys.size;
    // Focus variance view on recipes that have a planned list OR actual cooks in range
    if (!hasPlanned && batchCount === 0) continue;
    // Skip recipes with only a planned list and zero actual cooks only? No—keep them as "not_cooked" so users can see planned items too,
    // while accurately distinguishing them in KPI counts.

    const allItemIds = new Set([...rec.plannedByItem.keys(), ...rec.actualByItem.keys()]);
    const items = [];
    let recipePlannedCost = 0;
    let recipeAvgActualCost = 0;
    let overCount = 0;
    let underCount = 0;
    let unplannedCount = 0;
    let unusedCount = 0;
    let okCount = 0;
    let comparableItemCount = 0;

    for (const itemId of allItemIds) {
      const p = rec.plannedByItem.get(itemId) || null;
      const a = rec.actualByItem.get(itemId) || null;
      const itemName = p?.itemName || a?.itemName || `Item #${itemId}`;
      const categoryName = p?.categoryName || a?.categoryName || "";

      const priceInfo = pricePerBaseUnit.get(itemId) || null;
      const canPriceBase = (family) => Boolean(priceInfo && family && priceInfo.family === family);

      const plannedBaseQty = p ? p.baseQty : 0;
      const avgActualBaseQty = a && batchCount > 0 ? a.totalBaseQty / batchCount : 0;
      const baseLabel = p?.baseLabel || a?.baseLabel || "";
      const family = p?.family || a?.family || "";
      const compatibleUnits = !p || !a || !p.family || !a.family || p.family === a.family;

      let plannedCost = null;
      let actualCost = null;
      let costDelta = null;

      if (p && canPriceBase(p.family)) {
        plannedCost = round2(plannedBaseQty * priceInfo.unitPrice);
        recipePlannedCost += plannedCost;
      }
      if (a && batchCount > 0 && canPriceBase(a.family)) {
        actualCost = round2(avgActualBaseQty * priceInfo.unitPrice);
        recipeAvgActualCost += actualCost;
      }
      if (plannedCost != null && actualCost != null) {
        costDelta = round2(actualCost - plannedCost);
      } else if (actualCost != null && !p) {
        costDelta = round2(actualCost);
      } else if (plannedCost != null && !a && batchCount > 0) {
        costDelta = round2(-plannedCost);
      }

      let status = "ok";
      let varianceBaseQty = null;
      let variancePct = null;

      if (batchCount === 0) {
        status = "not_cooked";
      } else if (!p && a) {
        status = hasPlanned ? "unplanned" : "no_plan";
        if (hasPlanned) {
          unplannedCount += 1;
          totalUnplannedItems += 1;
        }
      } else if (p && !a) {
        status = "unused";
        unusedCount += 1;
        totalUnusedItems += 1;
        varianceBaseQty = -plannedBaseQty;
        variancePct = -100;
      } else if (p && a && compatibleUnits && plannedBaseQty > 0) {
        comparableItemCount += 1;
        varianceBaseQty = avgActualBaseQty - plannedBaseQty;
        variancePct = round2((varianceBaseQty / plannedBaseQty) * 100);
        if (variancePct > thresh) {
          status = "over";
          overCount += 1;
          totalOverItems += 1;
        } else if (variancePct < -thresh) {
          status = "under";
          underCount += 1;
          totalUnderItems += 1;
        } else {
          status = "ok";
          okCount += 1;
        }
      } else if (p && a && !compatibleUnits) {
        status = "unit_mismatch";
      }

      const plannedDisp = p ? pickDisplayUnit(plannedBaseQty, p.baseLabel) : null;
      const actualDisp =
        a && batchCount > 0 ? pickDisplayUnit(avgActualBaseQty, a.baseLabel) : null;
      const varDisp = varianceBaseQty != null ? pickDisplayUnit(varianceBaseQty, baseLabel) : null;

      items.push({
        itemId,
        itemName,
        categoryName,
        status,
        plannedQty: plannedDisp?.value ?? null,
        plannedUnit: plannedDisp?.unit || p?.unitName || "",
        avgActualQty: actualDisp?.value ?? null,
        avgActualUnit: actualDisp?.unit || a?.unitName || "",
        totalActualQty: a ? pickDisplayUnit(a.totalBaseQty, a.baseLabel).value : null,
        totalActualUnit: a
          ? pickDisplayUnit(a.totalBaseQty, a.baseLabel).unit || a.unitName || ""
          : "",
        varianceQty: varDisp?.value ?? null,
        varianceUnit: varDisp?.unit || baseLabel || "",
        variancePct,
        plannedCost,
        actualCost,
        costDelta,
        batchesWithItem: a ? a.batchCountSet.size : 0,
      });
    }

    const statusOrder = {
      over: 0,
      unplanned: 1,
      under: 2,
      unused: 3,
      unit_mismatch: 4,
      no_plan: 5,
      not_cooked: 6,
      ok: 7,
    };
    items.sort((x, y) => {
      const sd = (statusOrder[x.status] ?? 9) - (statusOrder[y.status] ?? 9);
      if (sd !== 0) return sd;
      const cd = Math.abs(Number(y.costDelta || 0)) - Math.abs(Number(x.costDelta || 0));
      if (cd !== 0) return cd;
      return x.itemName.localeCompare(y.itemName);
    });

    recipePlannedCost = round2(recipePlannedCost);
    recipeAvgActualCost = round2(recipeAvgActualCost);
    const recipeCostDelta =
      hasPlanned && batchCount > 0 ? round2(recipeAvgActualCost - recipePlannedCost) : null;
    const recipeCostVariancePct =
      hasPlanned && batchCount > 0 && recipePlannedCost > 0
        ? round2(((recipeAvgActualCost - recipePlannedCost) / recipePlannedCost) * 100)
        : null;

    const needsAttention =
      hasPlanned &&
      batchCount > 0 &&
      (overCount > 0 || underCount > 0 || unplannedCount > 0 || unusedCount > 0);

    let overallStatus = "ok";
    if (!hasPlanned) {
      overallStatus = "no_plan";
    } else if (batchCount === 0) {
      overallStatus = "not_cooked";
    } else if (overCount > 0 || (recipeCostVariancePct != null && recipeCostVariancePct > thresh)) {
      overallStatus = "over";
    } else if (unplannedCount > 0) {
      overallStatus = "unplanned";
    } else if (
      underCount > 0 ||
      (recipeCostVariancePct != null && recipeCostVariancePct < -thresh)
    ) {
      overallStatus = "under";
    } else if (unusedCount > 0) {
      overallStatus = "unused";
    }

    if (hasPlanned && batchCount > 0) {
      comparedWithBothCount += 1;
      totalPlannedCostAll += recipePlannedCost;
      totalActualCostAll += recipeAvgActualCost;
      if (recipeCostDelta != null) {
        if (recipeCostDelta > 0) totalOverCost += recipeCostDelta * batchCount;
        else if (recipeCostDelta < 0) totalUnderCost += Math.abs(recipeCostDelta) * batchCount;
      }
      if (needsAttention) totalFlaggedRecipes += 1;
    }

    recipes.push({
      recipeKey: rec.recipeKey,
      recipeName: rec.recipeName,
      hasPlanned,
      batchCount,
      lastActualDate: rec.lastActualDate,
      plannedUpdatedAt: rec.plannedUpdatedAt,
      plannedCost: hasPlanned ? recipePlannedCost : null,
      avgActualCost: batchCount > 0 ? recipeAvgActualCost : null,
      costDelta: recipeCostDelta,
      costVariancePct: recipeCostVariancePct,
      overallStatus,
      needsAttention,
      counts: {
        totalItems: items.length,
        comparable: comparableItemCount,
        over: overCount,
        under: underCount,
        unplanned: unplannedCount,
        unused: unusedCount,
        ok: okCount,
      },
      items,
    });
  }

  const recipeOrder = {
    over: 0,
    unplanned: 1,
    under: 2,
    unused: 3,
    ok: 4,
    not_cooked: 5,
    no_plan: 6,
  };
  recipes.sort((a, b) => {
    const sd = (recipeOrder[a.overallStatus] ?? 9) - (recipeOrder[b.overallStatus] ?? 9);
    if (sd !== 0) return sd;
    const cd = Math.abs(Number(b.costDelta || 0)) - Math.abs(Number(a.costDelta || 0));
    if (cd !== 0) return cd;
    if (b.batchCount !== a.batchCount) return b.batchCount - a.batchCount;
    return a.recipeName.localeCompare(b.recipeName);
  });

  const avgCostVariancePct =
    totalPlannedCostAll > 0
      ? round2(((totalActualCostAll - totalPlannedCostAll) / totalPlannedCostAll) * 100)
      : 0;

  return {
    range: { startDate: start, endDate: end, locationId: cleanLoc || null, thresholdPct: thresh },
    locations: locRes.rows || [],
    summary: {
      totalRecipes: recipes.length,
      comparedRecipes: comparedWithBothCount,
      flaggedRecipes: totalFlaggedRecipes,
      avgCostVariancePct,
      totalOverCost: round2(totalOverCost),
      totalUnderCost: round2(totalUnderCost),
      overItems: totalOverItems,
      underItems: totalUnderItems,
      unplannedItems: totalUnplannedItems,
      unusedItems: totalUnusedItems,
    },
    recipes,
  };
}
