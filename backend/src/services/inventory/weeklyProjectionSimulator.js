/**
 * @file backend/src/services/inventory/weeklyProjectionSimulator.js
 * @description Chronological stock consumption simulator for weekly recipe projections.
 */

import { convertQty, parseNumericQty } from "./inventoryUnitsAndSchema.js";

export function simulateWeeklyStockProjection({
  entries,
  alreadyDeductedKeys,
  actualStockOutByKey,
  initialStock,
  workingStock,
  appliedPendingQtyByItem,
  applyPendingPurchasesUpTo,
  plannedStockOutByRecipe,
  lastStockOutByRecipe,
  mappedByIngKey,
  todayStr,
}) {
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
