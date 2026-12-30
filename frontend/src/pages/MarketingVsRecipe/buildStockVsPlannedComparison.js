/**
 * @file frontend/src/pages/MarketingVsRecipe/buildStockVsPlannedComparison.js
 * @description Pure computation comparing live inventory + pending purchases against planned weekly recipes.
 */

import { formatBaseAmount, normalizeUnitInfo } from "./mvrHelpers";

export function buildStockVsPlannedComparison({
  dietEntries,
  stockProjectionByEntryId,
  itemStockLookup,
  globalStockLookup,
  stockByNameLookup,
  marketingItems,
  locationId,
  weekStart,
  weekEnd,
}) {
    const map = new Map();

    const ensureEntry = (itemId, itemName, stockInfo) => {
      const cleanId = itemId ? String(itemId) : "";
      const cleanName = String(itemName || "Item").trim();
      const nameKey = cleanName.toLowerCase();
      const key = cleanId ? `id:${cleanId}` : `name:${nameKey}`;
      if (!map.has(key)) {
        const stock =
          stockInfo ||
          (cleanId && (itemStockLookup[cleanId] || globalStockLookup[cleanId])) ||
          (nameKey && stockByNameLookup[nameKey]) ||
          null;
        const stockRawQty = Number(stock?.qty || 0);
        const stockUnitName = String(stock?.unitName || "").trim();
        const stockNorm = normalizeUnitInfo(stockUnitName);
        map.set(key, {
          key,
          itemId: cleanId,
          itemName: cleanName,
          stockRawQty: Number.isFinite(stockRawQty) ? stockRawQty : 0,
          stockUnitName,
          stockBaseQty: stockRawQty * stockNorm.factor,
          stockFamily: stockNorm.family,
          stockBaseLabel: stockNorm.baseLabel,
          toPurchaseBaseQty: 0,
          toPurchaseRawList: [],
          toPurchaseFamily: "unknown",
          toPurchaseBaseLabel: "",
          plannedBaseQty: 0,
          plannedRawList: [],
          plannedFamily: "unknown",
          plannedBaseLabel: "",
          unitMismatch: false,
        });
      }
      return map.get(key);
    };

    // 1. Sum planned stock-out amounts across all un-deducted diet entries in the selected week
    for (const entry of dietEntries) {
      const proj = stockProjectionByEntryId?.[String(entry?.id)];
      if (!proj || proj.alreadyDeducted) continue;
      const items = Array.isArray(proj.items) ? proj.items : [];
      for (const it of items) {
        const outQty = Number(it?.stockOutAmount || 0);
        if (!Number.isFinite(outQty) || outQty <= 0) continue;
        const row = ensureEntry(it.itemId, it.itemName, null);
        const unitName = String(it.stockOutUnitName || it.stockUnitName || "").trim();
        const norm = normalizeUnitInfo(unitName);
        if (row.plannedFamily === "unknown") {
          row.plannedFamily = norm.family;
          row.plannedBaseLabel = norm.baseLabel;
        } else if (norm.family !== "unknown" && row.plannedFamily !== norm.family) {
          row.unitMismatch = true;
        }
        row.plannedBaseQty += outQty * norm.factor;
        row.plannedRawList.push({ qty: outQty, unit: unitName });
      }
    }

    // 2. Sum pending ("to be purchased") marketing list items for the selected week & location
    for (const m of marketingItems) {
      const status = String(m?.status || "").toLowerCase();
      if (status !== "pending") continue;
      const pDate = String(m?.purchase_date || "").slice(0, 10);
      if (!pDate || pDate < weekStart || pDate > weekEnd) continue;
      if (locationId && String(m?.location_id || "") !== String(locationId)) continue;
      const qty = Number(m?.quantity || 0);
      if (!Number.isFinite(qty) || qty <= 0) continue;
      const row = ensureEntry(m?.item_id, m?.item_name || m?.other_item, null);
      const unitName = String(m?.unit_name || "").trim();
      const norm = normalizeUnitInfo(unitName);
      if (row.toPurchaseFamily === "unknown") {
        row.toPurchaseFamily = norm.family;
        row.toPurchaseBaseLabel = norm.baseLabel;
      } else if (norm.family !== "unknown" && row.toPurchaseFamily !== norm.family) {
        row.unitMismatch = true;
      }
      row.toPurchaseBaseQty += qty * norm.factor;
      row.toPurchaseRawList.push({ qty, unit: unitName });
    }

    const rows = Array.from(map.values()).map((row) => {
      // Determine common unit family for exact comparison when possible
      const families = new Set(
        [
          row.stockRawQty > 0 ? row.stockFamily : "unknown",
          row.toPurchaseBaseQty > 0 ? row.toPurchaseFamily : "unknown",
          row.plannedBaseQty > 0 ? row.plannedFamily : "unknown",
        ].filter((f) => f && f !== "unknown"),
      );
      const hasMismatch = row.unitMismatch || families.size > 1;
      const activeFamily =
        row.plannedBaseLabel || row.toPurchaseBaseLabel || row.stockBaseLabel || "";

      const stockVal = row.stockBaseQty;
      const purchaseVal = row.toPurchaseBaseQty;
      const plannedVal = row.plannedBaseQty;
      const totalAvail = stockVal + purchaseVal;
      const gap = totalAvail - plannedVal;

      let status = "surplus";
      let statusLabel = "Enough in Stock";
      if (hasMismatch) {
        status = "mismatch";
        statusLabel = "Unit Mismatch";
      } else if (plannedVal <= 0) {
        status = "no_plan";
        statusLabel = "No Plan";
      } else if (stockVal + 1e-6 >= plannedVal) {
        status = "in_stock";
        statusLabel = "Enough in Stock";
      } else if (totalAvail + 1e-6 >= plannedVal) {
        status = "covered";
        statusLabel = "Covered w/ Purchase";
      } else {
        status = "shortfall";
        statusLabel = "Shortfall";
      }

      return {
        ...row,
        hasMismatch,
        activeFamily,
        totalAvail,
        gap,
        status,
        statusLabel,
      };
    });

    const rank = { shortfall: 0, mismatch: 1, covered: 2, in_stock: 3, no_plan: 4 };
    rows.sort((a, b) => {
      if ((rank[a.status] ?? 9) !== (rank[b.status] ?? 9)) {
        return (rank[a.status] ?? 9) - (rank[b.status] ?? 9);
      }
      return a.itemName.localeCompare(b.itemName);
    });

    const summary = {
      total: rows.length,
      inStock: rows.filter((r) => r.status === "in_stock").length,
      covered: rows.filter((r) => r.status === "covered").length,
      shortfall: rows.filter((r) => r.status === "shortfall").length,
      mismatch: rows.filter((r) => r.status === "mismatch").length,
    };

    return { rows, summary };
  }, [
    dietEntries,
    stockProjectionByEntryId,
    marketingItems,
    weekStart,
    weekEnd,
    locationId,
    itemStockLookup,
    globalStockLookup,
    stockByNameLookup,
}
