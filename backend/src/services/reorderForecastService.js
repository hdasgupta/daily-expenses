import { q } from "../db/index.js";
import { todayIso } from "../utils/dates.js";
import { ensureInventorySchema } from "./inventoryService.js";

function normalizeUnitKey(unitName) {
  const k = String(unitName || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
  if (["g", "gm", "gms", "gram", "grams"].includes(k)) return "g";
  if (["kg", "kgs", "kilogram", "kilograms"].includes(k)) return "kg";
  if (["ml", "millilitre", "milliliter", "millilitres", "milliliters"].includes(k)) return "ml";
  if (["l", "lt", "ltr", "litre", "liter", "litres", "liters"].includes(k)) return "l";
  return k;
}

function convertQuantity(qty, fromUnit, toUnit) {
  const n = Number(qty || 0);
  if (!Number.isFinite(n) || n === 0) return 0;
  const f = normalizeUnitKey(fromUnit);
  const t = normalizeUnitKey(toUnit);
  if (!f || !t || f === t) return n;
  if (f === "g" && t === "kg") return n / 1000;
  if (f === "kg" && t === "g") return n * 1000;
  if (f === "ml" && t === "l") return n / 1000;
  if (f === "l" && t === "ml") return n * 1000;
  return n;
}

function round(val, digits = 2) {
  const n = Number(val || 0);
  if (!Number.isFinite(n)) return 0;
  const p = 10 ** digits;
  return Math.round(n * p) / p;
}

function addDaysIso(isoDate, days) {
  const [y, m, d] = String(isoDate).split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days, 12));
  return dt.toISOString().slice(0, 10);
}

const URGENCY_RANK = {
  out: 0,
  critical: 1,
  soon: 2,
  watch: 3,
  healthy: 4,
  no_usage: 5,
};

export async function getReorderForecast({ locationId = "", lookbackDays = 30 } = {}) {
  const days = [14, 30, 60, 90].includes(Number(lookbackDays)) ? Number(lookbackDays) : 30;
  const cleanLoc = /^\d+$/.test(String(locationId || "").trim())
    ? String(locationId).trim()
    : "";
  await ensureInventorySchema();
  const today = todayIso();

  const [balRes, usageRes] = await Promise.all([
    q(
      `SELECT b.id,
              b.location_id::text AS "locationId",
              COALESCE(ml.name, 'No Location') AS "locationName",
              b.item_id::text AS "itemId",
              i.name AS "itemName",
              COALESCE(c.name, 'Uncategorized') AS "categoryName",
              COALESCE(u.name, '') AS "unitName",
              b.quantity_on_hand::float8 AS "onHand",
              b.reorder_level::float8 AS "staticReorderLevel"
         FROM public.inventory_balances b
         JOIN public.items i ON i.id = b.item_id
         LEFT JOIN public.categories c ON c.id = i.category_id
         LEFT JOIN public.units u ON u.id = b.unit_id
         LEFT JOIN public.marketing_locations ml ON ml.id = b.location_id
        WHERE ($1 = '' OR b.location_id = NULLIF($1, '')::bigint)
        ORDER BY i.name ASC`,
      [cleanLoc],
    ),
    q(
      `SELECT COALESCE(t.location_id, 0)::text AS "locKey",
              t.item_id::text AS "itemId",
              COALESCE(u.name, '') AS "unitName",
              t.txn_date::text AS "txnDate",
              t.quantity::float8 AS quantity
         FROM public.inventory_transactions t
         LEFT JOIN public.units u ON u.id = t.unit_id
        WHERE t.txn_type = 'stock_out'
          AND t.txn_date >= ($1::date - $2::int)
          AND ($3 = '' OR t.location_id = NULLIF($3, '')::bigint)`,
      [today, days, cleanLoc],
    ),
  ]);

  // Group stock-out transactions by (locKey, itemId)
  const usageMap = new Map();
  for (const row of usageRes.rows || []) {
    const key = `${row.locKey}|${row.itemId}`;
    if (!usageMap.has(key)) usageMap.set(key, []);
    usageMap.get(key).push(row);
  }

  const items = (balRes.rows || []).map((b) => {
    const locKey = b.locationId || "0";
    const txns = usageMap.get(`${locKey}|${b.itemId}`) || [];
    let totalConsumed = 0;
    const activeDaySet = new Set();

    for (const txn of txns) {
      totalConsumed += convertQuantity(txn.quantity, txn.unitName, b.unitName);
      activeDaySet.add(txn.txnDate);
    }

    const onHand = round(b.onHand, 3);
    const staticReorderLevel = round(b.staticReorderLevel, 3);
    const avgDailyBurn = days > 0 ? totalConsumed / days : 0;
    const daysRemaining = avgDailyBurn > 0 ? Math.max(0, onHand / avgDailyBurn) : null;
    const estimatedRunoutDate =
      daysRemaining !== null ? addDaysIso(today, Math.floor(daysRemaining)) : null;

    // Suggest reorder quantity for 14 days of safety cover
    const safetyCoverDays = 14;
    const targetStock = avgDailyBurn * safetyCoverDays;
    const suggestedReorderQty =
      avgDailyBurn > 0 ? round(Math.max(0, targetStock - onHand), 2) : 0;

    let urgency = "no_usage";
    if (avgDailyBurn > 0) {
      if (onHand <= 0) urgency = "out";
      else if (daysRemaining <= 3) urgency = "critical";
      else if (daysRemaining <= 7) urgency = "soon";
      else if (daysRemaining <= 14) urgency = "watch";
      else urgency = "healthy";
    } else if (staticReorderLevel > 0 && onHand <= staticReorderLevel) {
      urgency = "watch";
    }

    return {
      id: b.id,
      locationId: b.locationId,
      locationName: b.locationName,
      itemId: b.itemId,
      itemName: b.itemName,
      categoryName: b.categoryName,
      unitName: b.unitName,
      onHand,
      staticReorderLevel,
      totalConsumed: round(totalConsumed, 3),
      activeDays: activeDaySet.size,
      avgDailyBurn: round(avgDailyBurn, 3),
      daysRemaining: daysRemaining !== null ? round(daysRemaining, 1) : null,
      estimatedRunoutDate,
      suggestedReorderQty,
      belowStaticReorder: staticReorderLevel > 0 && onHand <= staticReorderLevel,
      urgency,
    };
  });

  items.sort((a, b) => {
    const rDiff = (URGENCY_RANK[a.urgency] ?? 9) - (URGENCY_RANK[b.urgency] ?? 9);
    if (rDiff !== 0) return rDiff;
    const aDays = a.daysRemaining ?? Number.POSITIVE_INFINITY;
    const bDays = b.daysRemaining ?? Number.POSITIVE_INFINITY;
    if (aDays !== bDays) return aDays - bDays;
    return a.itemName.localeCompare(b.itemName);
  });

  const summary = {
    totalItems: items.length,
    outOfStock: items.filter((i) => i.urgency === "out").length,
    critical: items.filter((i) => i.urgency === "critical").length,
    reorderSoon: items.filter((i) => i.urgency === "soon").length,
    watch: items.filter((i) => i.urgency === "watch").length,
    healthy: items.filter((i) => i.urgency === "healthy").length,
    noUsage: items.filter((i) => i.urgency === "no_usage").length,
  };

  return {
    lookbackDays: days,
    locationId: cleanLoc,
    asOfDate: today,
    summary,
    items,
  };
}
