/**
 * @file frontend/src/pages/DailyDiet/KitchenAddStockItemSheet.jsx
 * @description Thumb-friendly bottom-sheet picker to add any inventory stock item to a recipe in Kitchen Mode.
 * @exports KitchenAddStockItemSheet
 */

import React, { useEffect, useMemo, useState } from "react";
import { Check, PackagePlus, Search, Sparkles, X } from "lucide-react";
import { formatInventoryAmount } from "../../lib/inventoryFormat";
import "./kitchenAddStockSheet.css";

export default function KitchenAddStockItemSheet({
  block,
  inventoryItems = [],
  onAdd,
  onClose,
}) {
  const [search, setSearch] = useState("");
  const [stockFilter, setStockFilter] = useState("in_stock");

  useEffect(() => {
    setSearch("");
    setStockFilter("in_stock");
  }, [block?.entryId]);

  useEffect(() => {
    if (!block) return;
    const onKey = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [block, onClose]);

  const existingItemIds = useMemo(
    () => new Set((block?.rows || []).map((r) => String(r.itemId))),
    [block],
  );

  // Suggest in-stock items whose names match the recipe's own ingredient list
  const suggestedItems = useMemo(() => {
    if (!block) return [];
    const rawIngs = Array.isArray(block.resolved?.ingredients) ? block.resolved.ingredients : [];
    const ingWords = rawIngs
      .map((i) => String(i?.name || "").trim().toLowerCase())
      .filter((n) => n.length >= 3);
    if (!ingWords.length) return [];
    const out = [];
    for (const item of inventoryItems) {
      if (existingItemIds.has(String(item.itemId))) continue;
      if (item.qty <= 0) continue;
      const nm = item.itemName.toLowerCase();
      if (ingWords.some((w) => w.includes(nm) || nm.includes(w))) {
        out.push(item);
        if (out.length >= 8) break;
      }
    }
    return out;
  }, [block, inventoryItems, existingItemIds]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return inventoryItems.filter((item) => {
      if (stockFilter === "in_stock" && item.qty <= 0) return false;
      if (!q) return true;
      return (
        item.itemName.toLowerCase().includes(q) ||
        String(item.categoryName || "").toLowerCase().includes(q)
      );
    });
  }, [inventoryItems, search, stockFilter]);

  if (!block) return null;

  return (
    <div
      className="kitchen-add-sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Add stock item to ${block.recipeName}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="kitchen-add-sheet">
        <div className="kitchen-add-sheet-head">
          <div className="kitchen-add-sheet-title">
            <PackagePlus size={18} />
            <div>
              <strong>Add Stock Item</strong>
              <small>{block.recipeName}</small>
            </div>
          </div>
          <button
            type="button"
            className="kitchen-add-sheet-close"
            aria-label="Close"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </div>

        <div className="kitchen-add-sheet-controls">
          <label className="kitchen-add-sheet-search">
            <Search size={16} />
            <input
              type="search"
              placeholder="Search stock item or category…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              autoFocus
            />
            {search ? (
              <button
                type="button"
                className="kitchen-add-sheet-clear"
                aria-label="Clear search"
                onClick={() => setSearch("")}
              >
                <X size={14} />
              </button>
            ) : null}
          </label>
          <div className="kitchen-add-sheet-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={stockFilter === "in_stock"}
              className={stockFilter === "in_stock" ? "is-active" : ""}
              onClick={() => setStockFilter("in_stock")}
            >
              In Stock
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={stockFilter === "all"}
              className={stockFilter === "all" ? "is-active" : ""}
              onClick={() => setStockFilter("all")}
            >
              All Items
            </button>
          </div>
        </div>

        {suggestedItems.length > 0 && !search.trim() ? (
          <div className="kitchen-add-sheet-suggested">
            <div className="kitchen-add-sheet-sec-label">
              <Sparkles size={13} /> Suggested for this recipe
            </div>
            <div className="kitchen-add-sheet-chips">
              {suggestedItems.map((item) => (
                <button
                  key={item.itemId}
                  type="button"
                  className="kitchen-add-sheet-chip"
                  onClick={() => onAdd?.(block.entryId, item)}
                >
                  <span>+ {item.itemName}</span>
                  <small>{formatInventoryAmount(item.qty, item.unitName)}</small>
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <div className="kitchen-add-sheet-list">
          {!filteredItems.length ? (
            <div className="kitchen-add-sheet-empty">
              No matching stock items found.
            </div>
          ) : (
            filteredItems.slice(0, 80).map((item) => {
              const alreadyAdded = existingItemIds.has(String(item.itemId));
              return (
                <button
                  key={item.itemId}
                  type="button"
                  disabled={alreadyAdded}
                  className={`kitchen-add-sheet-item${alreadyAdded ? " is-added" : ""}`}
                  onClick={() => onAdd?.(block.entryId, item)}
                >
                  <div className="kitchen-add-sheet-item-info">
                    <strong>{item.itemName}</strong>
                    {item.categoryName ? <small>{item.categoryName}</small> : null}
                  </div>
                  <div className="kitchen-add-sheet-item-right">
                    <span className={`kitchen-mode-stock-pill${item.qty <= 0 ? " is-warn" : ""}`}>
                      {item.qty > 0
                        ? formatInventoryAmount(item.qty, item.unitName)
                        : "Out of stock"}
                    </span>
                    {alreadyAdded ? (
                      <span className="kitchen-add-sheet-added-tag">
                        <Check size={14} /> Added
                      </span>
                    ) : null}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
