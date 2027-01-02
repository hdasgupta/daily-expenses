/**
 * @file frontend/src/pages/DailyDiet/KitchenModeView.jsx
 * @description Thumb-friendly "Kitchen Mode" checklist for Daily Diet actual stock-out updates.
 */

import React, { useState } from "react";
import {
  AlertTriangle,
  ArrowLeftRight,
  Check,
  CheckCircle2,
  ChefHat,
  Minus,
  PackageMinus,
  PackagePlus,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import { formatInventoryAmount } from "../../lib/inventoryFormat";
import { KITCHEN_MEALS, cleanNum, useKitchenModeData } from "./useKitchenModeData";
import KitchenAddStockItemSheet from "./KitchenAddStockItemSheet";
import "./kitchenMode.css";

export default function KitchenModeView(props) {
  const { isSelectedDateLocked, isOffline, isProtectedForEditor, onReplaceRecipe, onRemoveRecipe, onAddRecipe } = props;
  const {
    prefillMode,
    setPrefillMode,
    activeMealFilter,
    setActiveMealFilter,
    loading,
    submitting,
    stockByItemId,
    inventoryItems,
    addStockItemToRecipe,
    removeCustomStockItem,
    recipeIngredientsMap,
    plannedEntries,
    checklistByEntry,
    mealProgress,
    allPendingRows,
    checkedKeys,
    checkedStats,
    qtyDrafts,
    setQtyDrafts,
    loadKitchenData,
    toggleCheck,
    toggleAllForRecipe,
    stepQty,
    handlePostStockOut,
  } = useKitchenModeData(props);

  const [addItemEntryId, setAddItemEntryId] = useState(null);
  const addItemBlock = addItemEntryId ? checklistByEntry.get(addItemEntryId) || null : null;
  const visibleMeals = activeMealFilter === "all" ? KITCHEN_MEALS : [activeMealFilter];

  return (
    <div className="kitchen-mode-shell">
      <div className="kitchen-mode-top-bar">
        <div className="kitchen-mode-progress-strip" role="tablist" aria-label="Meal stock-out progress">
          <button
            type="button"
            className={`kitchen-mode-meal-pill${activeMealFilter === "all" ? " is-active" : ""}`}
            onClick={() => setActiveMealFilter("all")}
          >
            All ({allPendingRows.length} left)
          </button>
          {mealProgress.map((mp) => (
            <button
              key={mp.meal}
              type="button"
              className={`kitchen-mode-meal-pill${activeMealFilter === mp.meal ? " is-active" : ""}${mp.isDone ? " is-done" : ""}`}
              onClick={() => setActiveMealFilter(mp.meal)}
            >
              <span>{mp.meal === "Evening Snacks" ? "Snacks" : mp.meal}</span>
              {mp.isDone ? (
                <CheckCircle2 size={13} />
              ) : mp.pendingItems > 0 ? (
                <span className="kitchen-mode-pill-count">{mp.pendingItems}</span>
              ) : null}
            </button>
          ))}
        </div>

        <div className="kitchen-mode-source-bar">
          <span className="kitchen-mode-source-label">Pre-fill:</span>
          <button
            type="button"
            className={`kitchen-mode-source-btn${prefillMode === "last" ? " is-active" : ""}`}
            onClick={() => setPrefillMode("last")}
          >
            Last Used
          </button>
          <button
            type="button"
            className={`kitchen-mode-source-btn${prefillMode === "planned" ? " is-active" : ""}`}
            onClick={() => setPrefillMode("planned")}
          >
            Planned
          </button>
          <button
            type="button"
            className="kitchen-mode-refresh-btn"
            disabled={loading}
            onClick={() => void loadKitchenData()}
            title="Refresh stock balances and mapped ingredients"
          >
            <RefreshCw size={14} className={loading ? "spin" : ""} />
          </button>
        </div>
      </div>

      {loading && !Object.keys(recipeIngredientsMap).length ? (
        <div className="kitchen-mode-empty">Loading mapped ingredients and stock balances…</div>
      ) : (
        <div className="kitchen-mode-meals-list">
          {visibleMeals.map((m) => {
            const blocks = Array.from(checklistByEntry.values()).filter((b) => b.meal === m);
            return (
              <section key={m} className="kitchen-mode-meal-section">
                <header className="kitchen-mode-meal-header">
                  <h2>{m}</h2>
                  <div className="kitchen-mode-meal-header-right">
                    <span>
                      {blocks.length} {blocks.length === 1 ? "dish" : "dishes"}
                    </span>
                    {!isSelectedDateLocked && typeof onAddRecipe === "function" ? (
                      <button
                        type="button"
                        className="kitchen-mode-add-btn"
                        title={`Add recipe to ${m}`}
                        aria-label={`Add recipe to ${m}`}
                        onClick={() => onAddRecipe(m)}
                      >
                        <Plus size={16} />
                      </button>
                    ) : null}
                  </div>
                </header>

                {!blocks.length ? (
                  <div className="kitchen-mode-meal-empty">No recipe planned for {m}.</div>
                ) : null}

                {blocks.map((block) => {
                  if (block.entry?.isOutsideFood || block.entry?.recipe?.isOutsideFood) {
                    return (
                      <article key={block.entryId} className="kitchen-mode-recipe-card">
                        <div className="kitchen-mode-recipe-head">
                          <div className="kitchen-mode-recipe-title-wrap">
                            <strong>{block.recipeName}</strong>
                            <span className="outside-food-badge">Outside Food</span>
                          </div>
                        </div>
                      </article>
                    );
                  }
                  const pendingInBlock = block.rows.filter((r) => !r.isRegistered);
                  const allBlockChecked =
                    pendingInBlock.length > 0 &&
                    pendingInBlock.every((r) => checkedKeys.has(r.rowKey));
                  return (
                    <article key={block.entryId} className="kitchen-mode-recipe-card">
                      <div className="kitchen-mode-recipe-head">
                        <div className="kitchen-mode-recipe-title-wrap">
                          <strong>{block.recipeName}</strong>
                          {block.allLogged ? (
                            <span className="kitchen-mode-done-badge">
                              <CheckCircle2 size={13} /> Stock-Out Logged
                            </span>
                          ) : (
                            <span className="kitchen-mode-pending-badge">
                              {block.loggedCount}/{block.rows.length} logged
                            </span>
                          )}
                        </div>
                        <div className="kitchen-mode-recipe-actions">
                          {!isSelectedDateLocked &&
                          !block.hasAnyStockOut &&
                          block.loggedCount === 0 ? (
                            <>
                              {typeof onReplaceRecipe === "function" ? (
                                <button
                                  type="button"
                                  className="kitchen-mode-replace-btn"
                                  title={`Replace ${block.recipeName}`}
                                  aria-label={`Replace ${block.recipeName}`}
                                  onClick={() => onReplaceRecipe(block.entry, block.resolved)}
                                >
                                  <ArrowLeftRight size={15} />
                                </button>
                              ) : null}
                              {typeof onRemoveRecipe === "function" &&
                              !(typeof isProtectedForEditor === "function" && isProtectedForEditor(block.entry)) ? (
                                <button
                                  type="button"
                                  className="kitchen-mode-remove-btn"
                                  title={`Remove ${block.recipeName}`}
                                  aria-label={`Remove ${block.recipeName}`}
                                  onClick={() => onRemoveRecipe(block.entry)}
                                >
                                  <Trash2 size={15} />
                                </button>
                              ) : null}
                            </>
                          ) : null}
                          {!isSelectedDateLocked && pendingInBlock.length > 0 ? (
                            <button
                              type="button"
                              className="kitchen-mode-select-all-btn"
                              onClick={() => toggleAllForRecipe(block)}
                            >
                              {allBlockChecked ? "Uncheck All" : "Check All"}
                            </button>
                          ) : null}
                        </div>
                      </div>

                      {!block.rows.length ? (
                        <div className="kitchen-mode-no-ing">
                          No mapped inventory ingredients found for this recipe.
                        </div>
                      ) : (
                        <div className="kitchen-mode-ing-list">
                          {block.rows.map((r) => {
                            if (r.isRegistered) {
                              return (
                                <div key={r.rowKey} className="kitchen-mode-ing-row is-logged">
                                  <span className="kitchen-mode-logged-icon" aria-hidden="true">
                                    <CheckCircle2 size={20} />
                                  </span>
                                  <div className="kitchen-mode-ing-body">
                                    <div className="kitchen-mode-ing-name">{r.itemName}</div>
                                    <div className="kitchen-mode-ing-meta">
                                      Logged:{" "}
                                      <strong>
                                        {formatInventoryAmount(r.registeredQty, r.registeredUnit)}
                                      </strong>
                                    </div>
                                  </div>
                                </div>
                              );
                            }

                            const checked = checkedKeys.has(r.rowKey);
                            const qtyVal = cleanNum(qtyDrafts[r.rowKey]);
                            const avail = stockByItemId[r.itemId];
                            const sameUnit =
                              !avail?.unitName ||
                              !r.unitName ||
                              avail.unitName.trim().toLowerCase() === r.unitName.trim().toLowerCase();
                            const isOverStock = Boolean(avail && sameUnit && qtyVal > avail.qty + 1e-6);

                            return (
                              <div
                                key={r.rowKey}
                                className={`kitchen-mode-ing-row${checked ? " is-checked" : ""}${isOverStock ? " is-overstock" : ""}`}
                              >
                                <button
                                  type="button"
                                  role="checkbox"
                                  aria-checked={checked}
                                  aria-label={`Confirm ${r.itemName} stock-out`}
                                  disabled={isSelectedDateLocked}
                                  className={`kitchen-mode-check-btn${checked ? " is-checked" : ""}`}
                                  onClick={() => toggleCheck(r.rowKey)}
                                >
                                  {checked ? <Check size={24} strokeWidth={3} /> : null}
                                </button>

                                <div className="kitchen-mode-ing-body" onClick={() => toggleCheck(r.rowKey)}>
                                  <div className="kitchen-mode-ing-name">
                                    <span>{r.itemName}</span>
                                    {r.isCustomAdded ? (
                                      <button
                                        type="button"
                                        className="kitchen-mode-custom-remove-btn"
                                        aria-label={`Remove ${r.itemName}`}
                                        title={`Remove ${r.itemName}`}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          removeCustomStockItem(block.entryId, r.itemId);
                                        }}
                                      >
                                        <X size={13} />
                                      </button>
                                    ) : null}
                                  </div>
                                  <div className="kitchen-mode-ing-meta">
                                    {avail ? (
                                      <span className={`kitchen-mode-stock-pill${isOverStock ? " is-warn" : ""}`}>
                                        {isOverStock ? <AlertTriangle size={11} /> : null}
                                        In stock: {formatInventoryAmount(avail.qty, avail.unitName)}
                                      </span>
                                    ) : (
                                      <span className="kitchen-mode-stock-pill">No balance</span>
                                    )}
                                  </div>
                                </div>

                                <div className="kitchen-mode-qty-control" onClick={(e) => e.stopPropagation()}>
                                  <button
                                    type="button"
                                    className="kitchen-mode-step-btn"
                                    disabled={isSelectedDateLocked}
                                    aria-label={`Decrease ${r.itemName} quantity`}
                                    onClick={() => stepQty(r, -1)}
                                  >
                                    <Minus size={14} />
                                  </button>
                                  <input
                                    type="number"
                                    inputMode="decimal"
                                    min="0"
                                    step="any"
                                    disabled={isSelectedDateLocked}
                                    aria-label={`Quantity for ${r.itemName}`}
                                    value={qtyDrafts[r.rowKey] ?? ""}
                                    onChange={(e) =>
                                      setQtyDrafts((prev) => ({ ...prev, [r.rowKey]: e.target.value }))
                                    }
                                  />
                                  <span className="kitchen-mode-unit-tag">{r.unitName || ""}</span>
                                  <button
                                    type="button"
                                    className="kitchen-mode-step-btn"
                                    disabled={isSelectedDateLocked}
                                    aria-label={`Increase ${r.itemName} quantity`}
                                    onClick={() => stepQty(r, 1)}
                                  >
                                    <Plus size={14} />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                      {!isSelectedDateLocked ? (
                        <button
                          type="button"
                          className="kitchen-mode-add-item-btn"
                          onClick={() => setAddItemEntryId(block.entryId)}
                        >
                          <PackagePlus size={15} />
                          <span>Add Stock Item</span>
                        </button>
                      ) : null}
                    </article>
                  );
                })}
              </section>
            );
          })}
        </div>
      )}

      <div className="kitchen-mode-action-bar" role="region" aria-label="Kitchen Mode stock-out bar">
        <div className="kitchen-mode-action-summary">
          <div>
            Checked: <strong>{checkedStats.selected.length}</strong> / {allPendingRows.length} pending
          </div>
          {checkedStats.overStockCount > 0 ? (
            <small className="kitchen-mode-over-hint">
              <AlertTriangle size={12} /> {checkedStats.overStockCount} item
              {checkedStats.overStockCount === 1 ? "" : "s"} exceed in-stock balance
            </small>
          ) : isOffline ? (
            <small className="kitchen-mode-offline-hint">Offline: will queue for sync</small>
          ) : null}
        </div>
        <button
          type="button"
          className="primary kitchen-mode-submit-btn"
          disabled={
            isSelectedDateLocked ||
            submitting ||
            checkedStats.selected.length === 0 ||
            checkedStats.overStockCount > 0
          }
          onClick={() => void handlePostStockOut()}
        >
          <PackageMinus size={16} />
          <span>{submitting ? "Posting…" : `Post Stock-Out (${checkedStats.selected.length})`}</span>
        </button>
      </div>

      <KitchenAddStockItemSheet
        block={addItemBlock}
        inventoryItems={inventoryItems}
        onAdd={addStockItemToRecipe}
        onClose={() => setAddItemEntryId(null)}
      />
    </div>
  );
}
