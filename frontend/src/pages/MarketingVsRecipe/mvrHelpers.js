/**
 * @file frontend/src/pages/MarketingVsRecipe/mvrHelpers.js
 * @description Meal constants, week bounds, day header formatting, unit normalization, and marketing list aggregation.
 */

export const MEALS = ["Breakfast", "Lunch", "Evening Snacks", "Dinner"];

export function getSundayToSaturdayBounds(isoDate) {
  const clean = String(isoDate || "").slice(0, 10);
  const match = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const weekStartDate = match
    ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
    : new Date();
  const weekEndDate = new Date(weekStartDate.getTime() + 6 * 86400000);
  const weekStart = weekStartDate.toISOString().slice(0, 10);
  const weekEnd = weekEndDate.toISOString().slice(0, 10);
  const days = [];
  for (let i = 0; i < 7; i += 1) {
    days.push(new Date(weekStartDate.getTime() + i * 86400000).toISOString().slice(0, 10));
  }
  return { weekStart, weekEnd, days };
}

export function formatDayHeader(isoDate) {
  const match = String(isoDate || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return isoDate;
  const [, y, m, d] = match;
  return new Intl.DateTimeFormat("en-IN", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    timeZone: "Asia/Kolkata",
  }).format(new Date(Date.UTC(Number(y), Number(m) - 1, Number(d), 12)));
}

export function normalizeUnitInfo(unitName) {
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

export function formatBaseAmount(baseQty, baseLabel) {
  const val = Number(baseQty || 0);
  if (!Number.isFinite(val)) return "—";
  if (baseLabel === "g" && Math.abs(val) >= 1000) {
    return `${Math.round((val / 1000) * 1000) / 1000} kg`;
  }
  if (baseLabel === "ml" && Math.abs(val) >= 1000) {
    return `${Math.round((val / 1000) * 1000) / 1000} l`;
  }
  const rounded = Math.round(val * 100) / 100;
  return baseLabel ? `${rounded} ${baseLabel}` : String(rounded);
}


export function buildPurchasedMarketingItems({
  marketingItems,
  recipeCategoryIds,
  itemStockLookup,
  globalStockLookup,
  stockByNameLookup,
  locationId,
}) {
    const byKey = new Map();
    const todayStr = todayKolkata();
    for (const item of marketingItems) {
      const itemStatus = String(item?.status || "").toLowerCase();
      const pDate = String(item?.purchase_date || "").slice(0, 10);
      if (!pDate || pDate < weekStart || pDate > weekEnd) continue;
      const isPurchased = itemStatus === "purchased";
      const isFuturePlanned = pDate > todayStr && itemStatus === "pending";
      if (!isPurchased && !isFuturePlanned) continue;
      if (locationId && String(item?.location_id || "") !== String(locationId)) {
        continue;
      }
      if (!recipeCategoryIds.has(String(item?.category_id || ""))) {
        continue;
      }
      const itemName = String(item?.item_name || item?.other_item || "Item").trim();
      const itemId = item?.item_id ? String(item.item_id) : "";
      const nameKey = itemName.toLowerCase();
      const key = itemId ? `id:${itemId}` : `name:${nameKey}`;
      if (!byKey.has(key)) {
        const stock =
          (itemId && (itemStockLookup[itemId] || globalStockLookup[itemId])) ||
          (nameKey && stockByNameLookup[nameKey]) ||
          null;
        byKey.set(key, {
          key,
          itemId,
          itemName,
          stock,
          stockQty: stock ? Number(stock.qty || 0) : -1,
          hasPurchased: isPurchased,
          hasPlanned: isFuturePlanned,
        });
      } else {
        const existing = byKey.get(key);
        if (isPurchased) existing.hasPurchased = true;
        if (isFuturePlanned) existing.hasPlanned = true;
      }
    }
    return Array.from(byKey.values());
  }, [
    marketingItems,
    weekStart,
    weekEnd,
    locationId,
    recipeCategoryIds,
    itemStockLookup,
    globalStockLookup,
    stockByNameLookup,
}

export function filterAndSortMarketingItems(purchasedMarketingItems, mktPagination) {
    const term = String(mktPagination.search || "")
      .trim()
      .toLowerCase();
    const filtered = term
      ? purchasedMarketingItems.filter((row) => row.itemName.toLowerCase().includes(term))
      : purchasedMarketingItems;

    const dir = mktPagination.sortDirection === "desc" ? -1 : 1;
    const col = mktPagination.sortColumn || "itemName";
    return [...filtered].sort((a, b) => {
      if (col === "stockQty") {
        if (a.stockQty !== b.stockQty) return (a.stockQty - b.stockQty) * dir;
      }
      return a.itemName.localeCompare(b.itemName) * dir;
    });
  }, [
    purchasedMarketingItems,
    mktPagination.search,
    mktPagination.sortColumn,
    mktPagination.sortDirection,
}
