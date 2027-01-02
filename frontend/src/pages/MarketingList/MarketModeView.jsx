/**
 * @file frontend/src/pages/MarketingList/MarketModeView.jsx
 * @description Thumb-friendly "Market Mode" shopping checklist with two modes:
 *              (1) Log Expense — tap items to build a single-category checkout basket, and
 *              (2) Bought Checklist — tap whole rows to mark items "In Bag" while shopping,
 *              with live progress, To Buy/In Bag filters, and one-tap per-category checkout.
 */

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useGlobalCollapsibility } from "../../hooks/useCollapsiblePreference";
import { Check, CheckCircle2, ChevronDown, ChevronRight, ShoppingBag, Trash2 } from "lucide-react";
import { triggerHaptic } from "../../lib/haptics";
import { useMarketBoughtChecklist } from "./useMarketBoughtChecklist";
import MarketBoughtChecklistBar from "./MarketBoughtChecklistBar";
import MarketModeBottomBar from "./MarketModeBottomBar";
import "./marketMode.css";
import "./marketBoughtChecklist.css";

function parseCostNum(val) {
  if (val === null || val === undefined || String(val).trim() === "") return 0;
  const n = Number(String(val).replace(/[^0-9.-]/g, ""));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export default function MarketModeView({
  rows,
  allRows,
  units,
  selectedIds,
  canSelect,
  isRowLocked,
  isProtectedForEditor,
  getEffectiveCost,
  onToggleSelect,
  onSaveInlinePrice,
  onSaveInlineQuantity,
  onRemoveItem,
  onCheckout,
}) {
  const [priceDrafts, setPriceDrafts] = useState({});
  const [qtyDrafts, setQtyDrafts] = useState({});
  const unitRatesRef = useRef({});
  const [savingId, setSavingId] = useState("");
  const [savedFlashId, setSavedFlashId] = useState("");
  const [activeCat, setActiveCat] = useState("all");
  const collapsibleEnabled = useGlobalCollapsibility();
  const [showPurchased, setShowPurchased] = useState(false);
  const effectiveShowPurchased = !collapsibleEnabled || showPurchased;

  const pendingRows = useMemo(() => (rows || []).filter((r) => r.status === "pending"), [rows]);
  const purchasedRows = useMemo(
    () => (rows || []).filter((r) => r.status !== "pending" && r.status !== "removed"),
    [rows],
  );
  const boughtChecklist = useMarketBoughtChecklist(pendingRows);

  useEffect(() => {
    setPriceDrafts((prev) => {
      const next = { ...prev };
      for (const row of pendingRows) {
        const key = String(row.id);
        if (next[key] === undefined) {
          const eff = getEffectiveCost(row, allRows, units);
          next[key] = eff !== null && eff > 0 ? String(Number(eff.toFixed(2))) : "";
        }
      }
      return next;
    });
    setQtyDrafts((prev) => {
      const next = { ...prev };
      for (const row of pendingRows) {
        const key = String(row.id);
        if (next[key] === undefined) next[key] = row.quantity != null && String(row.quantity).trim() !== "" ? String(row.quantity) : "";
        if (unitRatesRef.current[key] === undefined) {
          const baseQty = parseCostNum(row.quantity);
          const basePrice = parseCostNum(getEffectiveCost(row, allRows, units));
          if (baseQty > 0 && basePrice > 0) unitRatesRef.current[key] = basePrice / baseQty;
        }
      }
      return next;
    });
  }, [pendingRows, allRows, units, getEffectiveCost]);

  const categoryPills = useMemo(() => {
    const map = new Map();
    for (const r of pendingRows) {
      const name = String(r.category_name || "Uncategorized").trim() || "Uncategorized";
      map.set(name, (map.get(name) || 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [pendingRows]);

  useEffect(() => {
    if (activeCat !== "all" && !categoryPills.some(([name]) => name === activeCat)) {
      setActiveCat("all");
    }
  }, [activeCat, categoryPills]);

  const visiblePending = useMemo(() => {
    const base =
      activeCat === "all"
        ? pendingRows
        : pendingRows.filter(
            (r) => (String(r.category_name || "Uncategorized").trim() || "Uncategorized") === activeCat,
          );
    if (!boughtChecklist.enabled) return base;
    if (boughtChecklist.filter === "to-buy") {
      return base.filter((r) => !boughtChecklist.boughtSet.has(String(r.id)));
    }
    if (boughtChecklist.filter === "in-bag") {
      return base.filter((r) => boughtChecklist.boughtSet.has(String(r.id)));
    }
    if (boughtChecklist.boughtCount === 0) return base;
    return [...base].sort((a, b) => {
      const aBought = boughtChecklist.boughtSet.has(String(a.id)) ? 1 : 0;
      const bBought = boughtChecklist.boughtSet.has(String(b.id)) ? 1 : 0;
      return aBought - bBought;
    });
  }, [
    pendingRows,
    activeCat,
    boughtChecklist.enabled,
    boughtChecklist.filter,
    boughtChecklist.boughtCount,
    boughtChecklist.boughtSet,
  ]);

  const selectedSet = useMemo(() => new Set((selectedIds || []).map(String)), [selectedIds]);

  const getRowLivePrice = (row) => {
    const key = String(row.id);
    const draftVal = priceDrafts[key];
    return draftVal !== undefined
      ? parseCostNum(draftVal)
      : parseCostNum(getEffectiveCost(row, allRows, units));
  };

  const basketStats = useMemo(() => {
    let checkedCount = 0;
    let basketTotal = 0;
    const catSet = new Set();
    const checkedRows = [];
    for (const row of pendingRows) {
      const key = String(row.id);
      if (!selectedSet.has(key)) continue;
      checkedCount += 1;
      checkedRows.push(row);
      if (row.category_id) catSet.add(String(row.category_id));
      const price = getRowLivePrice(row);
      if (price > 0) basketTotal += price;
    }
    return { checkedCount, basketTotal: Math.round(basketTotal * 100) / 100, multiCategory: catSet.size > 1, checkedRows };
  }, [pendingRows, selectedSet, priceDrafts, allRows, units, getEffectiveCost]);

  const bagStats = useMemo(() => {
    let total = 0;
    const byCat = new Map();
    for (const row of pendingRows) {
      if (!boughtChecklist.boughtSet.has(String(row.id))) continue;
      const price = getRowLivePrice(row);
      if (price > 0) total += price;
      const catKey = String(row.category_id || row.category_name || "uncategorized");
      const catName = String(row.category_name || "Items").trim() || "Items";
      if (!byCat.has(catKey)) byCat.set(catKey, { catKey, catName, rows: [], total: 0 });
      const group = byCat.get(catKey);
      group.rows.push(row);
      if (price > 0) group.total += price;
    }
    const groups = Array.from(byCat.values()).map((g) => ({ ...g, total: Math.round(g.total * 100) / 100 }));
    return { total: Math.round(total * 100) / 100, groups };
  }, [pendingRows, boughtChecklist.boughtSet, priceDrafts, allRows, units, getEffectiveCost]);

  const commitInlinePrice = async (row) => {
    const key = String(row.id);
    const parsed = parseCostNum(priceDrafts[key]);
    const saved = parseCostNum(row.approximate_cost);
    if (parsed <= 0 || Math.abs(parsed - saved) < 0.005) return;
    setSavingId(key);
    try {
      await onSaveInlinePrice(row, parsed);
      setSavedFlashId(key);
      setTimeout(() => setSavedFlashId((cur) => (cur === key ? "" : cur)), 1400);
    } finally {
      setSavingId("");
    }
  };

  const handleQuantityChange = (row, rawVal) => {
    const key = String(row.id);
    setQtyDrafts((prev) => ({ ...prev, [key]: rawVal }));
    const nextQty = parseCostNum(rawVal);
    if (nextQty <= 0) return;
    let rate = unitRatesRef.current[key];
    if (!(rate > 0)) {
      const baseQty = parseCostNum(row.quantity);
      const basePrice = parseCostNum(getEffectiveCost(row, allRows, units));
      if (baseQty > 0 && basePrice > 0) {
        rate = basePrice / baseQty;
        unitRatesRef.current[key] = rate;
      }
    }
    if (rate > 0) {
      setPriceDrafts((prev) => ({ ...prev, [key]: String(Number((rate * nextQty).toFixed(2))) }));
    }
  };

  const handlePriceChange = (row, rawVal) => {
    const key = String(row.id);
    setPriceDrafts((prev) => ({ ...prev, [key]: rawVal }));
    const nextPrice = parseCostNum(rawVal);
    const curQty = parseCostNum(qtyDrafts[key] ?? row.quantity);
    if (nextPrice > 0 && curQty > 0) unitRatesRef.current[key] = nextPrice / curQty;
  };

  const commitInlineQuantity = async (row) => {
    if (typeof onSaveInlineQuantity !== "function") return;
    const key = String(row.id);
    const parsed = parseCostNum(qtyDrafts[key]);
    const saved = parseCostNum(row.quantity);
    if (parsed <= 0 || Math.abs(parsed - saved) < 0.0005) return;
    const nextPrice = parseCostNum(priceDrafts[key]);
    setSavingId(key);
    try {
      await onSaveInlineQuantity(row, parsed, nextPrice > 0 ? nextPrice : null);
      setSavedFlashId(key);
      setTimeout(() => setSavedFlashId((cur) => (cur === key ? "" : cur)), 1400);
    } finally {
      setSavingId("");
    }
  };

  const handleRowTap = (row, disabled) => {
    if (boughtChecklist.enabled) {
      triggerHaptic("light");
      boughtChecklist.toggleBought(row.id);
      return;
    }
    if (disabled) return;
    triggerHaptic("light");
    onToggleSelect(row.id);
  };

  const runCheckoutForRows = async (targetRows, isMultiCategory = false) => {
    if (!targetRows.length) return;
    const updatedMap = new Map();
    for (const row of targetRows) {
      const key = String(row.id);
      let currentRow = row;
      const parsedQty = parseCostNum(qtyDrafts[key]);
      const savedQty = parseCostNum(currentRow.quantity);
      if (typeof onSaveInlineQuantity === "function" && parsedQty > 0 && Math.abs(parsedQty - savedQty) >= 0.0005) {
        try {
          await onSaveInlineQuantity(currentRow, parsedQty);
          currentRow = { ...currentRow, quantity: parsedQty };
          updatedMap.set(key, currentRow);
        } catch {
          // Proceed even if inline qty save fails
        }
      }
      const parsed = parseCostNum(priceDrafts[key]);
      const saved = parseCostNum(currentRow.approximate_cost);
      if (parsed > 0 && Math.abs(parsed - saved) >= 0.005) {
        try {
          await onSaveInlinePrice(currentRow, parsed);
          currentRow = { ...currentRow, approximate_cost: parsed };
          updatedMap.set(key, currentRow);
        } catch {
          // Proceed even if inline save fails
        }
      }
    }
    onCheckout(targetRows.map((r) => updatedMap.get(String(r.id)) || r), isMultiCategory);
  };

  const purchasedTotal = useMemo(
    () =>
      purchasedRows.reduce(
        (sum, r) => sum + parseCostNum(r.expense_total_cost ?? r.expense_price ?? r.approximate_cost),
        0,
      ),
    [purchasedRows],
  );

  return (
    <div className="market-mode-shell">
      {pendingRows.length > 0 && (
        <MarketBoughtChecklistBar
          enabled={boughtChecklist.enabled}
          onSelectMode={boughtChecklist.setModeEnabled}
          filter={boughtChecklist.filter}
          onChangeFilter={boughtChecklist.setFilter}
          totalPending={pendingRows.length}
          boughtCount={boughtChecklist.boughtCount}
          boughtTotal={bagStats.total}
          onClearBought={boughtChecklist.clearBought}
        />
      )}

      {categoryPills.length > 1 && (
        <div className="market-mode-cat-bar" role="tablist" aria-label="Filter by category">
          <button
            type="button"
            className={`market-mode-cat-pill${activeCat === "all" ? " is-active" : ""}`}
            onClick={() => setActiveCat("all")}
          >
            All ({pendingRows.length})
          </button>
          {categoryPills.map(([name, count]) => (
            <button
              key={name}
              type="button"
              className={`market-mode-cat-pill${activeCat === name ? " is-active" : ""}`}
              onClick={() => setActiveCat(name)}
            >
              {name} ({count})
            </button>
          ))}
        </div>
      )}

      {visiblePending.length === 0 ? (
        <div className="market-mode-empty">
          <CheckCircle2 size={26} />
          <strong>
            {boughtChecklist.enabled && boughtChecklist.filter === "to-buy"
              ? "Everything in this view is in your bag!"
              : boughtChecklist.enabled && boughtChecklist.filter === "in-bag"
                ? "No items marked in bag yet."
                : "All pending items in this view are done!"}
          </strong>
        </div>
      ) : (
        <div className="market-mode-list">
          {visiblePending.map((row) => {
            const key = String(row.id);
            const checked = selectedSet.has(key);
            const isBoughtLocal = boughtChecklist.boughtSet.has(key);
            const locked = isRowLocked(row) || !canSelect || isProtectedForEditor(row);
            const inBagMode = boughtChecklist.enabled;
            const rowActive = inBagMode ? isBoughtLocal : checked;

            return (
              <div
                key={key}
                className={`market-mode-row${!inBagMode && checked ? " is-checked" : ""}${isBoughtLocal ? " is-bought-local" : ""}${!inBagMode && locked ? " is-locked" : ""}`}
              >
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={rowActive}
                  aria-label={
                    inBagMode
                      ? `Mark ${row.item_name || "item"} as in bag`
                      : `Select ${row.item_name || "item"} for expense`
                  }
                  disabled={!inBagMode && locked}
                  className={`market-mode-check-btn${inBagMode ? ` is-bag-mode${isBoughtLocal ? " is-bought" : ""}` : checked ? " is-checked" : ""}`}
                  onClick={() => handleRowTap(row, locked)}
                >
                  {inBagMode ? (
                    isBoughtLocal ? <Check size={24} strokeWidth={3} /> : <ShoppingBag size={20} />
                  ) : checked ? (
                    <Check size={24} strokeWidth={3} />
                  ) : null}
                </button>

                <div className="market-mode-item-body" onClick={() => handleRowTap(row, locked)}>
                  <div className="market-mode-item-title">{row.item_name || "Unnamed item"}</div>
                  {(row.category_name || isBoughtLocal) ? (
                    <div className="market-mode-item-meta">
                      {row.category_name ? <span className="market-mode-cat-label">{row.category_name}</span> : null}
                      {isBoughtLocal ? <span className="market-mode-inbag-tag"><ShoppingBag size={11} /> In Bag</span> : null}
                    </div>
                  ) : null}
                </div>

                <div className="market-mode-controls" onClick={(e) => e.stopPropagation()}>
                  <div className="market-mode-qty-wrap">
                    <input
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="any"
                      placeholder="Qty"
                      aria-label={`Quantity for ${row.item_name || "item"}`}
                      disabled={locked || savingId === key}
                      value={qtyDrafts[key] ?? ""}
                      onChange={(e) => handleQuantityChange(row, e.target.value)}
                      onBlur={() => void commitInlineQuantity(row)}
                      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                    />
                    {row.unit_name ? <span className="market-mode-unit" aria-hidden="true">{row.unit_name}</span> : null}
                  </div>

                  <div className="market-mode-price-row">
                    <div className="market-mode-price-wrap">
                      <span className="market-mode-rupee" aria-hidden="true">₹</span>
                      <input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="0.01"
                        placeholder="Price"
                        aria-label={`Actual price for ${row.item_name || "item"}`}
                        disabled={locked || savingId === key}
                        value={priceDrafts[key] ?? ""}
                        onChange={(e) => handlePriceChange(row, e.target.value)}
                        onBlur={() => void commitInlinePrice(row)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") e.currentTarget.blur();
                        }}
                      />
                      {savedFlashId === key ? <span className="market-mode-saved-dot" title="Saved"><Check size={12} /></span> : null}
                    </div>

                    {typeof onRemoveItem === "function" && (
                      <button
                        type="button"
                        className="market-mode-remove-btn"
                        aria-label={`Remove ${row.item_name || "item"}`}
                        title={locked ? "Locked" : "Remove item"}
                        disabled={locked}
                        onClick={() => {
                          triggerHaptic("light");
                          onRemoveItem(row);
                        }}
                      >
                        <Trash2 size={17} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {purchasedRows.length > 0 && (
        <div className="market-mode-purchased-block">
          <button
            type="button"
            className="market-mode-purchased-toggle"
            aria-expanded={effectiveShowPurchased}
            onClick={() => { if (!collapsibleEnabled) return; setShowPurchased((v) => !v); }}
          >
            <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
              {collapsibleEnabled ? (effectiveShowPurchased ? <ChevronDown size={16} /> : <ChevronRight size={16} />) : null}
              <CheckCircle2 size={15} />
              <span>Already Purchased ({purchasedRows.length})</span>
            </span>
            <strong>₹{purchasedTotal.toFixed(2)}</strong>
          </button>
          {effectiveShowPurchased && (
            <div className="market-mode-purchased-list">
              {purchasedRows.map((row) => {
                const paid = parseCostNum(
                  row.expense_total_cost ?? row.expense_price ?? row.approximate_cost,
                );
                const qty = row.purchased_quantity ?? row.quantity ?? "";
                const unit = row.purchased_unit_name || row.unit_name || "";
                return (
                  <div key={row.id} className="market-mode-purchased-row">
                    <span>
                      <strong>{row.item_name}</strong>
                      {qty ? ` · ${qty}${unit ? ` ${unit}` : ""}` : ""}
                    </span>
                    <span>{paid > 0 ? `₹${paid.toFixed(2)}` : "Done"}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      <MarketModeBottomBar
        bagMode={boughtChecklist.enabled}
        pendingCount={pendingRows.length}
        boughtCount={boughtChecklist.boughtCount}
        bagStats={bagStats}
        basketStats={basketStats}
        onCheckoutRows={runCheckoutForRows}
      />
    </div>
  );
}
