/**
 * @file frontend/src/pages/MarketingList/MarketModeView.jsx
 * @description Thumb-friendly "Market Mode" shopping checklist with large tap-to-buy checkboxes,
 *              quick inline actual-price entry, category quick-pills, and a sticky live basket total bar.
 */

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useGlobalCollapsibility } from "../../hooks/useCollapsiblePreference";
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  RotateCcw,
  ShoppingBag,
  ShoppingCart,
  Trash2,
  Wallet,
} from "lucide-react";
import { triggerHaptic } from "../../lib/haptics";
import { useMarketBoughtChecklist } from "./useMarketBoughtChecklist";
import "./marketMode.css";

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

  const pendingRows = useMemo(
    () => (rows || []).filter((r) => r.status === "pending"),
    [rows],
  );
  const boughtChecklist = useMarketBoughtChecklist(pendingRows);
  const purchasedRows = useMemo(
    () => (rows || []).filter((r) => r.status !== "pending" && r.status !== "removed"),
    [rows],
  );

  // Sync default drafts for rows that haven't been edited locally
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
        if (next[key] === undefined) {
          const q = row.quantity;
          next[key] = q !== null && q !== undefined && String(q).trim() !== "" ? String(q) : "";
        }
        if (unitRatesRef.current[key] === undefined) {
          const baseQty = parseCostNum(row.quantity);
          const basePrice = parseCostNum(getEffectiveCost(row, allRows, units));
          if (baseQty > 0 && basePrice > 0) {
            unitRatesRef.current[key] = basePrice / baseQty;
          }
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
    if (!boughtChecklist.enabled || boughtChecklist.boughtCount === 0) return base;
    return [...base].sort((a, b) => {
      const aBought = boughtChecklist.boughtSet.has(String(a.id)) ? 1 : 0;
      const bBought = boughtChecklist.boughtSet.has(String(b.id)) ? 1 : 0;
      return aBought - bBought;
    });
  }, [pendingRows, activeCat, boughtChecklist.enabled, boughtChecklist.boughtCount, boughtChecklist.boughtSet]);

  const selectedSet = useMemo(() => new Set((selectedIds || []).map(String)), [selectedIds]);

  const basketStats = useMemo(() => {
    let checkedCount = 0;
    let basketTotal = 0;
    let pricedCount = 0;
    const catSet = new Set();
    const checkedRows = [];

    for (const row of pendingRows) {
      const key = String(row.id);
      if (!selectedSet.has(key)) continue;
      checkedCount += 1;
      checkedRows.push(row);
      if (row.category_id) catSet.add(String(row.category_id));
      const draftVal = priceDrafts[key];
      const price =
        draftVal !== undefined
          ? parseCostNum(draftVal)
          : parseCostNum(getEffectiveCost(row, allRows, units));
      if (price > 0) {
        basketTotal += price;
        pricedCount += 1;
      }
    }

    return {
      checkedCount,
      basketTotal: Math.round(basketTotal * 100) / 100,
      pricedCount,
      multiCategory: catSet.size > 1,
      checkedRows,
    };
  }, [pendingRows, selectedSet, priceDrafts, allRows, units, getEffectiveCost]);

  const commitInlinePrice = async (row) => {
    const key = String(row.id);
    const raw = priceDrafts[key];
    const parsed = parseCostNum(raw);
    const saved = parseCostNum(row.approximate_cost);
    if (parsed <= 0 || Math.abs(parsed - saved) < 0.005) return;

    setSavingId(key);
    try {
      await onSaveInlinePrice(row, parsed);
      setSavedFlashId(key);
      setTimeout(() => {
        setSavedFlashId((cur) => (cur === key ? "" : cur));
      }, 1400);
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
      const scaledPrice = Number((rate * nextQty).toFixed(2));
      setPriceDrafts((prev) => ({ ...prev, [key]: String(scaledPrice) }));
    }
  };

  const handlePriceChange = (row, rawVal) => {
    const key = String(row.id);
    setPriceDrafts((prev) => ({ ...prev, [key]: rawVal }));
    const nextPrice = parseCostNum(rawVal);
    const curQty = parseCostNum(qtyDrafts[key] ?? row.quantity);
    if (nextPrice > 0 && curQty > 0) {
      unitRatesRef.current[key] = nextPrice / curQty;
    }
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
      setTimeout(() => {
        setSavedFlashId((cur) => (cur === key ? "" : cur));
      }, 1400);
    } finally {
      setSavingId("");
    }
  };

  const handleTapToggle = (row, disabled) => {
    if (disabled) return;
    triggerHaptic("light");
    onToggleSelect(row.id);
  };

  const handleCheckoutClick = async () => {
    if (!basketStats.checkedRows.length) return;
    // Persist any unsaved inline actual prices for checked rows before checkout
    const updatedMap = new Map();
    for (const row of basketStats.checkedRows) {
      const key = String(row.id);
      let currentRow = row;
      const parsedQty = parseCostNum(qtyDrafts[key]);
      const savedQty = parseCostNum(currentRow.quantity);
      if (
        typeof onSaveInlineQuantity === "function" &&
        parsedQty > 0 &&
        Math.abs(parsedQty - savedQty) >= 0.0005
      ) {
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
          // Proceed even if inline save fails; buySelected validation handles it
        }
      }
    }
    const finalRows = basketStats.checkedRows.map((r) => updatedMap.get(String(r.id)) || r);
    onCheckout(finalRows, basketStats.multiCategory);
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
        <div className="market-mode-checklist-bar">
          <button
            type="button"
            className={`market-mode-checklist-toggle${boughtChecklist.enabled ? " is-active" : ""}`}
            aria-pressed={boughtChecklist.enabled}
            onClick={() => {
              triggerHaptic("light");
              boughtChecklist.toggleEnabled();
            }}
          >
            <ShoppingBag size={14} />
            <span>Bought Checklist</span>
          </button>
          {boughtChecklist.enabled && (
            <div className="market-mode-checklist-meta">
              <span>
                In bag: <strong>{boughtChecklist.boughtCount}</strong> / {pendingRows.length}
              </span>
              {boughtChecklist.boughtCount > 0 && (
                <button
                  type="button"
                  className="market-mode-checklist-clear"
                  onClick={() => {
                    triggerHaptic("light");
                    boughtChecklist.clearBought();
                  }}
                >
                  <RotateCcw size={12} /> Clear
                </button>
              )}
            </div>
          )}
        </div>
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
          <strong>All pending items in this view are done!</strong>
        </div>
      ) : (
        <div className="market-mode-list">
          {visiblePending.map((row) => {
            const key = String(row.id);
            const checked = selectedSet.has(key);
            const isBoughtLocal = boughtChecklist.enabled && boughtChecklist.boughtSet.has(key);
            const locked = isRowLocked(row) || !canSelect || isProtectedForEditor(row);

            return (
              <div
                key={key}
                className={`market-mode-row${checked ? " is-checked" : ""}${isBoughtLocal ? " is-bought-local" : ""}${locked ? " is-locked" : ""}`}
              >
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={checked}
                  aria-label={`Mark ${row.item_name || "item"} in basket`}
                  disabled={locked}
                  className={`market-mode-check-btn${checked ? " is-checked" : ""}`}
                  onClick={() => handleTapToggle(row, locked)}
                >
                  {checked ? <Check size={24} strokeWidth={3} /> : null}
                </button>

                <div
                  className="market-mode-item-body"
                  onClick={() => handleTapToggle(row, locked)}
                >
                  <div className="market-mode-item-title">
                    {row.item_name || "Unnamed item"}
                  </div>
                  {(row.category_name || boughtChecklist.enabled) ? (
                    <div className="market-mode-item-meta">
                      {row.category_name ? (
                        <span className="market-mode-cat-label">{row.category_name}</span>
                      ) : null}
                      {boughtChecklist.enabled && (
                        <button
                          type="button"
                          className={`market-mode-bought-pill${isBoughtLocal ? " is-bought" : ""}`}
                          aria-pressed={isBoughtLocal}
                          onClick={(e) => {
                            e.stopPropagation();
                            triggerHaptic("light");
                            boughtChecklist.toggleBought(row.id);
                          }}
                        >
                          <ShoppingBag size={12} />
                          <span>{isBoughtLocal ? "In Bag" : "Bought?"}</span>
                        </button>
                      )}
                    </div>
                  ) : null}
                </div>

                <div
                  className="market-mode-controls"
                  onClick={(e) => e.stopPropagation()}
                >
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
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.currentTarget.blur();
                        }
                      }}
                    />
                    {row.unit_name ? (
                      <span className="market-mode-unit" aria-hidden="true">
                        {row.unit_name}
                      </span>
                    ) : null}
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
                          if (e.key === "Enter") {
                            e.currentTarget.blur();
                          }
                        }}
                      />
                      {savedFlashId === key ? (
                        <span className="market-mode-saved-dot" title="Saved">
                          <Check size={12} />
                        </span>
                      ) : null}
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

      <div className="market-mode-basket-bar" role="region" aria-label="Live basket total">
        <div className="market-mode-basket-summary">
          <div className="market-mode-basket-label">
            <Wallet size={15} />
            <span>
              Basket: <strong>{basketStats.checkedCount}</strong> / {pendingRows.length}
            </span>
          </div>
          <div className="market-mode-basket-total">
            ₹{basketStats.basketTotal.toFixed(2)}
          </div>
          {basketStats.multiCategory ? (
            <small className="market-mode-basket-hint">
              Select 1 category at a time to log expense
            </small>
          ) : null}
        </div>
        <button
          type="button"
          className="primary market-mode-checkout-btn"
          disabled={basketStats.checkedCount === 0 || basketStats.multiCategory}
          onClick={() => void handleCheckoutClick()}
        >
          <ShoppingCart size={16} />
          <span>Log Expense ({basketStats.checkedCount})</span>
        </button>
      </div>
    </div>
  );
}
