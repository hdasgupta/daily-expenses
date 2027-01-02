/**
 * @file backend/src/services/expenseService.js
 * @description Backend business-logic service for Expense Service.
 * @exports saveExpense
 */

import { q, withTransaction } from "../db/index.js";
import {
  createExpense,
  deleteExpense,
  restoreExpense,
  findExpense,
  listExpenses,
  replaceExpenseShares,
  updateExpense,
} from "../models/expenseModel.js";
import { optionalText, positiveOrZero, requiredText } from "../utils/validation.js";
import { isOneWeekOldOrOlder, todayIso } from "../utils/dates.js";
import { autoRecordPurchaseStockIn } from "./inventoryService.js";

function normalizeShares(totalCost, inputShares) {
  if (!Array.isArray(inputShares) || inputShares.length === 0) {
    throw new Error("At least one survivor share is required");
  }

  const shares = inputShares.map((share) => {
    const shareType = ["fixed", "average", "remaining"].includes(share.shareType)
      ? share.shareType
      : null;
    let amount = null;
    if (shareType === "fixed") {
      const raw = String(share.amount ?? "").trim();
      if (!raw) throw new Error("Fixed amount of a survivor cannot be blank");
      const num = Number(raw);
      if (!Number.isFinite(num) || num <= 0) {
        throw new Error("Fixed amount of a survivor must be greater than zero");
      }
      amount = num;
    }
    return {
      survivorId: requiredText(share.survivorId, "Survivor"),
      shareType,
      amount,
    };
  });

  if (shares.some((share) => !share.shareType)) throw new Error("Invalid survivor share type");
  if (new Set(shares.map((share) => String(share.survivorId))).size !== shares.length) {
    throw new Error("Each survivor can be selected only once for an expense");
  }
  if (shares.filter((share) => share.shareType === "remaining").length > 1) {
    throw new Error("Only one remaining share is allowed");
  }

  const fixed = shares
    .filter((share) => share.shareType === "fixed")
    .reduce((sum, share) => sum + Number(share.amount || 0), 0);
  const averageShares = shares.filter((share) => share.shareType === "average");
  const remainingShares = shares.filter((share) => share.shareType === "remaining");
  if (averageShares.length === 1) {
    throw new Error("Average amount requires at least 2 survivors");
  }
  if (averageShares.length && remainingShares.length)
    throw new Error("Use average shares or one remaining share, not both");
  let remaining = Math.round((Number(totalCost) - fixed) * 100) / 100;

  if (remaining < 0) throw new Error("Fixed survivor shares exceed total cost");
  if (!averageShares.length && !remainingShares.length && Math.abs(remaining) > 0.009) {
    throw new Error("Survivor shares must equal total cost");
  }

  const resolved = shares.map((share) => ({ ...share }));
  if (averageShares.length) {
    const cents = Math.round(remaining * 100);
    const baseCents = Math.floor(cents / averageShares.length);
    const extraCents = cents % averageShares.length;
    resolved
      .filter((item) => item.shareType === "average")
      .forEach((share, index) => {
        share.amount = (baseCents + (index < extraCents ? 1 : 0)) / 100;
      });
    remaining = 0;
  }
  if (remainingShares.length) {
    remainingShares.forEach((share) => {
      const target = resolved.find((item) => String(item.survivorId) === String(share.survivorId));
      target.amount = Math.max(0, Math.round(remaining * 100) / 100);
    });
    remaining = 0;
  }
  if (Math.abs(remaining) > 0.009) throw new Error("Survivor shares must equal total cost");

  return resolved;
}

function normalizeExpense(input, userId) {
  if (input.totalCost === "" || input.totalCost === null || input.totalCost === undefined)
    throw new Error("Total cost is required");
  const totalCost = positiveOrZero(input.totalCost, "Total cost");
  if (!input.expenseDate) throw new Error("Expense date is required");
  if (String(input.expenseDate) > todayIso())
    throw new Error("Expense date cannot be in the future");
  if (isOneWeekOldOrOlder(input.expenseDate)) {
    const err = new Error("Expenses that are 1 week old or older cannot be edited.");
    err.status = 403;
    throw err;
  }
  if (!input.categoryId) throw new Error("Category is required");
  const rawItemId = String(input.itemId ?? "").trim();
  const isOtherItem = rawItemId.toLowerCase() === "__other__";
  if (isOtherItem) {
    if (!String(input.otherItem || "").trim()) throw new Error("Other item is required");
  }
  return {
    expenseDate: input.expenseDate,
    categoryId: input.categoryId,
    itemId: /^\d+$/.test(rawItemId) ? rawItemId : null,
    otherItem: isOtherItem ? requiredText(input.otherItem, "Other item") : null,
    quantity:
      input.quantity === "" || input.quantity === null || input.quantity === undefined
        ? null
        : positiveOrZero(input.quantity, "Quantity"),
    unitId: input.unitId || null,
    totalCost,
    expenseType: input.expenseType === "online" ? "online" : "cash",
    comment: optionalText(input.comment),
    locationId: /^\d+$/.test(String(input.locationId || "").trim())
      ? String(input.locationId).trim()
      : null,
    userId,
  };
}

export async function saveExpense(input, userId, id = null) {
  const data = normalizeExpense(input, userId);
  const shares = normalizeShares(data.totalCost, input.shares);
  if (!id) {
    const rawIds = Array.isArray(input.marketingItemIds)
      ? input.marketingItemIds
      : input.marketingItemId
        ? [input.marketingItemId]
        : [];
    const marketingItemIds = [
      ...new Set(rawIds.map((v) => String(v ?? "").trim()).filter((v) => /^\d+$/.test(v))),
    ];
    if (!input.fromMarketingList || marketingItemIds.length === 0) {
      const err = new Error(
        "New expenses must be linked to a Marketing List item. Please purchase items from the Marketing List page.",
      );
      err.status = 400;
      throw err;
    }
    const pendingRes = await q(
      `SELECT COUNT(*)::int AS cnt
         FROM (SELECT * FROM public.marketing_list_items WHERE COALESCE(is_deleted, FALSE) = FALSE) marketing_list_items
        WHERE id = ANY($1::bigint[])
          AND status = 'pending'`,
      [marketingItemIds],
    );
    if (Number(pendingRes.rows?.[0]?.cnt || 0) !== marketingItemIds.length) {
      const err = new Error("Linked Marketing List item was not found or is already purchased.");
      err.status = 400;
      throw err;
    }
  }
  const expenseId = await withTransaction(async (client) => {
    const currentId = id
      ? await updateExpense(client, id, data)
      : await createExpense(client, data);
    if (!currentId) throw new Error("Expense not found");
    await replaceExpenseShares(client, currentId, shares);
    return currentId;
  });
  if (!id && !input.fromMarketingList && data.itemId && Number(data.quantity) > 0 && data.unitId) {
    await autoRecordPurchaseStockIn({
      locationId: data.locationId,
      itemId: data.itemId,
      quantity: data.quantity,
      unitId: data.unitId,
      txnDate: data.expenseDate,
      sourceType: "direct_expense",
      sourceId: expenseId,
      notes: "Recorded from Add Expense",
      userId,
    });
  }
  return findExpense(expenseId);
}

export { deleteExpense, restoreExpense, findExpense, listExpenses };
