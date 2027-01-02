import { extractConflictMeta } from "../utils/conflictMerge.js";
/**
 * @file backend/src/controllers/inventoryController.js
 * @description Express request controller for Inventory Controller.
 * @exports listBalances, listTransactions, addTransaction, saveReorderLevel, syncPurchases, deductDietChart, +14 more
 */

import { dateMinusDays, todayIso } from "../utils/dates.js";
import {
  deductDietChartDayFromInventory,
  deleteTodayStockOutTransaction,
  restoreStockOutTransaction,
  getInventoryUserPreferences,
  getLastStockOutForRecipe,
  getDietChartStockCoverage,
  getPastSevenDaysMissingStockOutRecipes,
  getPlannedStockOutForRecipe,
  savePlannedStockOutForRecipe,
  getTodayStockOutReminder,
  getWeeklyRecipeStockProjection,
  saveInventoryUserPreferences,
  setCategoryRecipeFlag,
  setInventoryBalancePin,
  listInventoryBalances,
  listDietChartRecipesForDate,
  listDietChartStockOuts,
  listInventoryTransactions,
  listRecipeCategories,
  listStockOutReminderSchedules,
  saveStockOutReminderSchedules,
  deleteStockOutReminderSchedules,
  recordInventoryTransaction,
  listItemsVisibility,
  setCategoryInventoryVisibility,
  setItemInventoryVisibility,
  syncRecentPurchasesToInventory,
  updateReorderLevel,
} from "../services/inventoryService.js";
import { getStockOutVariance } from "../services/stockOutVarianceService.js";

export async function listBalances(req, res) {
  res.set("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  res.set("Pragma", "no-cache");
  if (req.query.mode === "diet-chart-stock-outs" || req.query.mode === "food-chart-stock-outs") {
    return getDietChartStockOuts(req, res);
  }
  if (req.query.mode === "recipe-last-stock-out") {
    return getRecipeLastStockOut(req, res);
  }
  if (req.query.mode === "diet-chart-stock-coverage") {
    return res.json(
      await getDietChartStockCoverage({
        startDate: req.query.startDate,
        days: req.query.days,
        locationId: req.query.locationId,
      }),
    );
  }
  if (req.query.mode === "past-7-days-missing-stock-out") {
    return res.json(
      await getPastSevenDaysMissingStockOutRecipes({
        locationId: req.query.locationId,
      }),
    );
  }
  if (req.query.mode === "recipe-planned-stock-out") {
    return res.json(
      await getPlannedStockOutForRecipe({
        recipeName: req.query.recipeName,
      }),
    );
  }
  if (req.query.mode === "stock-out-variance") {
    return res.json(
      await getStockOutVariance({
        startDate: req.query.startDate,
        endDate: req.query.endDate,
        locationId: req.query.locationId,
        recipeName: req.query.recipeName,
        thresholdPct: req.query.thresholdPct,
      }),
    );
  }
  if (req.query.mode === "stock-out-reminder-schedules") {
    return res.json(await listStockOutReminderSchedules());
  }
  if (req.query.mode === "today-stock-out-reminder") {
    return res.json(
      await getTodayStockOutReminder({
        locationId: req.query.locationId,
      }),
    );
  }
  if (req.query.mode === "weekly-recipe-stock-projection") {
    return res.json(
      await getWeeklyRecipeStockProjection({
        startDate: req.query.startDate,
        endDate: req.query.endDate,
        locationId: req.query.locationId,
      }),
    );
  }
  if (req.query.mode === "transactions") {
    return listTransactions(req, res);
  }
  const includeTransactions = req.query.includeTransactions === "true";
  const [balances, transactions] = await Promise.all([
    listInventoryBalances({
      locationId: req.query.locationId,
      categoryId: req.query.categoryId,
      search: req.query.search,
      lowStockOnly: req.query.lowStockOnly === "true",
      statusTab: req.query.statusTab,
      stockLocationTab: req.query.stockLocationTab,
      page: req.query.page,
      pageSize: req.query.pageSize,
      sortCol: req.query.sortCol,
      sortDir: req.query.sortDir,
    }),
    includeTransactions
      ? listInventoryTransactions({
          locationId: req.query.txnLocationId || "",
          limit: req.query.txnLimit || 100,
          includeGlobal: req.query.includeGlobal !== "false",
        })
      : Promise.resolve(null),
  ]);
  res.json(includeTransactions ? { ...balances, transactions } : balances);
}

export async function listTransactions(req, res) {
  res.set("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  res.set("Pragma", "no-cache");
  res.json(
    await listInventoryTransactions({
      locationId: req.query.locationId,
      categoryId: req.query.categoryId,
      itemId: req.query.itemId,
      txnType: req.query.txnType,
      txnDate: req.query.txnDate,
      limit: req.query.limit,
      includeGlobal: req.query.includeGlobal !== "false",
      page: req.query.page,
      pageSize: req.query.pageSize,
      search: req.query.search,
      sortCol: req.query.sortCol,
      sortDir: req.query.sortDir,
    }),
  );
}

export async function addTransaction(req, res) {
  const b = req.body || {};
  if (b.txnType === "stock_out" && String(b.recipeName || "").trim()) {
    const cleanDate = String(b.txnDate || todayIso()).slice(0, 10);
    const today = todayIso();
    const minDate = dateMinusDays(6);
    if (cleanDate < minDate || cleanDate > today) {
      return res
        .status(400)
        .json({ error: "Recipe ingredient stock out can only be registered for the last 7 days." });
    }
  }
  const result = await recordInventoryTransaction({
    locationId: b.locationId,
    itemId: b.itemId,
    txnType: b.txnType,
    quantity: b.quantity,
    unitId: b.unitId,
    txnDate: b.txnDate,
    notes: b.notes,
    foodTiming: b.foodTiming || null,
    recipeName: b.recipeName || null,
    sourceType: "manual",
    userId: req.user?.id || null,
  });
  res.status(201).json(result);
}

export async function saveReorderLevel(req, res) {
  const b = req.body || {};
  const conflictMeta = extractConflictMeta(b, req);
  const row = await updateReorderLevel({
    locationId: b.locationId,
    itemId: b.itemId,
    unitId: b.unitId,
    reorderLevel: b.reorderLevel,
    userId: req.user?.id || null,
    conflictMeta,
  });
  res.json(row);
}

export async function syncPurchases(req, res) {
  const b = req.body || {};
  const result = await syncRecentPurchasesToInventory({
    locationId: b.locationId,
    userId: req.user?.id || null,
    days: b.days || 30,
  });
  res.json(result);
}

export async function deductDietChart(req, res) {
  const b = req.body || {};
  const result = await deductDietChartDayFromInventory({
    date: b.date,
    locationId: b.locationId,
    userId: req.user?.id || null,
  });
  res.json(result);
}

export async function updateCategoryVisibility(req, res) {
  const b = req.body || {};
  const row = await setCategoryInventoryVisibility({
    categoryId: b.categoryId,
    showInInventory: b.showInInventory !== false,
  });
  if (!row) return res.status(404).json({ error: "Category not found" });
  res.json(row);
}

export async function getItemVisibilityList(req, res) {
  res.set("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  res.set("Pragma", "no-cache");
  res.json(await listItemsVisibility({ categoryId: req.query.categoryId }));
}

export async function updateItemVisibility(req, res) {
  const b = req.body || {};
  const row = await setItemInventoryVisibility({
    itemId: b.itemId,
    showInInventory: b.showInInventory !== false,
  });
  if (!row) return res.status(404).json({ error: "Item not found" });
  res.json(row);
}

export async function deleteStockOut(req, res) {
  const result = await deleteTodayStockOutTransaction({
    transactionId: req.params.id,
    userId: req.user?.id || null,
  });
  res.json(result);
}

export async function restoreStockOut(req, res) {
  const result = await restoreStockOutTransaction({
    transactionId: req.params.id,
    userId: req.user?.id || null,
  });
  res.json(result);
}

export async function getPreferences(req, res) {
  res.set("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  res.set("Pragma", "no-cache");
  res.json(await getInventoryUserPreferences(req.user?.id || null));
}

export async function updatePreferences(req, res) {
  const saved = await saveInventoryUserPreferences(req.user?.id || null, req.body || {});
  res.json(saved || {});
}

export async function togglePin(req, res) {
  const b = req.body || {};
  const row = await setInventoryBalancePin({
    balanceId: b.balanceId,
    pinned: Boolean(b.pinned),
    userId: req.user?.id || null,
  });
  res.json(row);
}

export async function getRecipeCategories(req, res) {
  res.set("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  res.set("Pragma", "no-cache");
  res.json(await listRecipeCategories());
}

export async function updateRecipeCategoryFlag(req, res) {
  const b = req.body || {};
  const row = await setCategoryRecipeFlag({
    categoryId: b.categoryId,
    isRecipeCategory: Boolean(b.isRecipeCategory),
  });
  if (!row) return res.status(404).json({ error: "Category not found" });
  res.json(row);
}

export async function getTodayDietChartRecipes(req, res) {
  res.set("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  res.set("Pragma", "no-cache");
  res.json(
    await listDietChartRecipesForDate({
      date: req.query.date,
      locationId: req.query.locationId,
    }),
  );
}

export async function getRecipeLastStockOut(req, res) {
  res.set("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  res.set("Pragma", "no-cache");
  res.json(
    await getLastStockOutForRecipe({
      recipeName: req.query.recipeName,
      locationId: req.query.locationId,
      includePlanned: req.query.includePlanned !== "false",
      date: req.query.date || "",
      foodTiming: req.query.foodTiming || "",
    }),
  );
}

export async function getDietChartStockOuts(req, res) {
  res.set("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  res.set("Pragma", "no-cache");
  res.json(
    await listDietChartStockOuts({
      date: req.query.date,
      locationId: req.query.locationId,
    }),
  );
}

export async function batchRecipeStockOut(req, res) {
  const b = req.body || {};
  const cleanDate = String(b.txnDate || todayIso()).slice(0, 10);
  const today = todayIso();
  const minDate = dateMinusDays(6);
  if (cleanDate < minDate || cleanDate > today) {
    return res
      .status(400)
      .json({ error: "Recipe stock out can only be registered for the last 7 days." });
  }
  const items = Array.isArray(b.items) ? b.items : [];
  const validItems = items.filter(
    (it) => it && it.itemId && Number.isFinite(Number(it.quantity)) && Number(it.quantity) > 0,
  );
  if (!validItems.length) {
    return res.status(400).json({ error: "Add at least one item with a valid quantity." });
  }

  let submittedCount = 0;
  for (const it of validItems) {
    await recordInventoryTransaction({
      locationId: b.locationId || null,
      itemId: it.itemId,
      txnType: "stock_out",
      quantity: Number(it.quantity),
      unitId: it.unitId || null,
      txnDate: cleanDate,
      notes: b.notes || "",
      foodTiming: b.foodTiming || null,
      recipeName: b.recipeName || null,
      sourceType: "manual",
      userId: req.user?.id || null,
    });
    submittedCount += 1;
  }

  res.status(201).json({ submittedCount });
}

export async function handleInventoryAction(req, res) {
  const action = String(req.body?.action || "").trim();
  const role = String(req.user?.role || req.user?.role_name || "")
    .trim()
    .toLowerCase();
  const isManagerOrAdmin = role === "admin" || role === "manager";

  if (action === "recipe-stock-out-batch") {
    return batchRecipeStockOut(req, res);
  }
  if (action === "transaction") {
    const txnType = String(req.body?.txnType || "").trim().toLowerCase();
    if (!isManagerOrAdmin && txnType !== "stock_out" && txnType !== "adjustment") {
      return res.status(403).json({ error: "Manager or Admin access required" });
    }
    return addTransaction(req, res);
  }
  if (!isManagerOrAdmin) {
    return res.status(403).json({ error: "Manager or Admin access required" });
  }
  if (action === "save-recipe-planned-stock-out") {
    return res.json(
      await savePlannedStockOutForRecipe({
        recipeName: req.body?.recipeName,
        items: req.body?.items,
        userId: req.user?.id || null,
        confirmThresholdWarning: Boolean(req.body?.confirmThresholdWarning),
      }),
    );
  }
  if (action === "save-stock-out-reminder-schedules") {
    return res.json(
      await saveStockOutReminderSchedules({
        locationId: req.body?.locationId,
        schedules: req.body?.schedules,
      }),
    );
  }
  if (action === "delete-stock-out-reminder-schedules") {
    return res.json(
      await deleteStockOutReminderSchedules({
        locationId: req.body?.locationId,
      }),
    );
  }
  return res.status(400).json({ error: "Unsupported inventory action." });
}
