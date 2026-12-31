/**
 * @file frontend/src/pages/Expense/expenseQuickEditHelpers.js
 * @description Helpers for thumb-friendly Quick Edit Mode on Add Expenses:
 *              draft keys, diff checks, survivor-share reconciliation, and PUT payload builders.
 */

import { isOneWeekOldOrOlder } from "../../utils/dates";

const TOTAL_ITEM = "__total__";
const OTHER_ITEM = "__other__";

export function getQuickEditDraftKey(date, locationId, categoryId) {
  return `expense_quick_edit_draft_v1:${date || "all"}:${locationId || "all"}:${categoryId || "all"}`;
}

export function round2(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

export function round3(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 1000) / 1000;
}

export function formatRupee(val) {
  return `₹${round2(val).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatSignedRupee(diff) {
  const n = round2(diff);
  if (Math.abs(n) < 0.005) return "No change";
  const sign = n > 0 ? "+" : "−";
  return `${sign}₹${Math.abs(n).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function isRowQuickEditable(row) {
  if (!row || row.isOffline) return false;
  if (isOneWeekOldOrOlder(row.expense_date)) return false;
  return true;
}

export function getQtyStep(unitName) {
  const lower = String(unitName || "").trim().toLowerCase();
  if (/\b(kg|kgs|kilo|kilogram|l|ltr|litre|liter)\b/i.test(lower) && !/milli/i.test(lower)) {
    return 0.5;
  }
  return 1;
}

export function getOriginalDraft(row) {
  return {
    totalCost: String(round2(row?.total_cost ?? 0)),
    quantity:
      row?.quantity !== null && row?.quantity !== undefined && row?.quantity !== ""
        ? String(row.quantity)
        : "",
    comment: String(row?.comment || ""),
  };
}

export function hasQuickEditChanges(row, draft) {
  if (!row || !draft) return false;
  const orig = getOriginalDraft(row);
  const origCost = round2(orig.totalCost);
  const nextCost = draft.totalCost === "" ? origCost : round2(draft.totalCost);
  if (Math.abs(nextCost - origCost) >= 0.005) return true;

  const origQty = orig.quantity === "" ? null : round3(orig.quantity);
  const nextQty = draft.quantity === "" ? null : round3(draft.quantity);
  if (origQty !== nextQty) return true;

  if (String(draft.comment ?? "").trim() !== String(orig.comment ?? "").trim()) return true;
  return false;
}

export function reconcileSharesForTotal(rawShares, newTotalCost) {
  const list = Array.isArray(rawShares) ? rawShares : [];
  if (!list.length) return [];

  const mapped = list.map((s) => ({
    survivorId: String(s.survivorId ?? s.survivor_id),
    shareType: String(s.shareType ?? s.share_type ?? "average"),
    amount:
      String(s.shareType ?? s.share_type) === "fixed"
        ? round2(s.amount ?? 0)
        : "",
  }));

  const fixedShares = mapped.filter((s) => s.shareType === "fixed");
  if (!fixedShares.length) return mapped;

  const totalFixed = round2(fixedShares.reduce((sum, s) => sum + Number(s.amount || 0), 0));
  const hasNonFixed = mapped.some((s) => s.shareType !== "fixed");

  if (mapped.length === 1 && fixedShares.length === 1) {
    return [{ ...mapped[0], amount: Math.max(0.01, round2(newTotalCost)) }];
  }

  if (!hasNonFixed || totalFixed > round2(newTotalCost)) {
    if (totalFixed > 0 && round2(newTotalCost) > 0) {
      let running = 0;
      const target = round2(newTotalCost);
      return mapped.map((s, idx) => {
        if (s.shareType !== "fixed") return s;
        const isLastFixed = idx === mapped.map((m) => m.shareType).lastIndexOf("fixed");
        if (isLastFixed && !hasNonFixed) {
          return { ...s, amount: Math.max(0.01, round2(target - running)) };
        }
        const scaled = Math.max(0.01, round2((Number(s.amount || 0) / totalFixed) * target));
        running = round2(running + scaled);
        return { ...s, amount: scaled };
      });
    }
    return mapped.map((s) => ({ ...s, shareType: "average", amount: "" }));
  }

  return mapped;
}

export function buildQuickEditPayload(row, draft) {
  const nextTotalCost = round2(draft?.totalCost ?? row?.total_cost ?? 0);
  const rawQty = draft?.quantity;
  const nextQuantity =
    rawQty === "" || rawQty === null || rawQty === undefined ? "" : round3(rawQty);
  const itemId = row.item_id
    ? String(row.item_id)
    : row.other_item
      ? OTHER_ITEM
      : TOTAL_ITEM;

  return {
    expenseDate: String(row.expense_date || "").slice(0, 10),
    locationId: row.location_id ? String(row.location_id) : "",
    categoryId: String(row.category_id),
    itemId,
    otherItem: itemId === OTHER_ITEM ? String(row.other_item || "") : "",
    quantity: nextQuantity,
    unitId: row.unit_id ? String(row.unit_id) : "",
    totalCost: nextTotalCost,
    expenseType: row.expense_type === "online" ? "online" : "cash",
    comment: String(draft?.comment ?? ""),
    shares: reconcileSharesForTotal(row.shares, nextTotalCost),
  };
}

export function computeQuickEditStats(rows, drafts) {
  let editable = 0;
  let missingProof = 0;
  let noComment = 0;
  let changed = 0;
  let origChangedSum = 0;
  let nextChangedSum = 0;

  for (const row of rows || []) {
    const canEdit = isRowQuickEditable(row);
    if (canEdit) editable += 1;
    if (!row.proof_key && !row.hasOfflineProof) missingProof += 1;
    if (!String(row.comment || "").trim()) noComment += 1;
    const d = drafts[String(row.id)];
    if (canEdit && d && hasQuickEditChanges(row, d)) {
      changed += 1;
      origChangedSum = round2(origChangedSum + round2(row.total_cost || 0));
      nextChangedSum = round2(
        nextChangedSum + round2(d.totalCost === "" ? row.total_cost : d.totalCost),
      );
    }
  }

  return {
    total: (rows || []).length,
    editable,
    missingProof,
    noComment,
    changed,
    origChangedSum,
    nextChangedSum,
    netDelta: round2(nextChangedSum - origChangedSum),
  };
}
