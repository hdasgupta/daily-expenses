/**
 * @file frontend/src/pages/Inventory/InventoryMovementModal.jsx
 * @description Record stock movement modal for Inventory.
 */

/**
 * @file frontend/src/pages/Inventory/InventoryTxnModals.jsx
 * @description Stock movement, reorder-level, visibility, and planned stock-out modals.
 */

/**
 * @file frontend/src/pages/Inventory/InventoryModals.jsx
 * @description Transaction, reorder, visibility, planned stock-out, and delete modals for Inventory.
 */

import React from "react";
import { Plus, RotateCcw, Trash2, X } from "lucide-react";
import Modal from "../../components/Modal/Modal";
import ConfirmDialog from "../../components/ConfirmDialog/ConfirmDialog";
import RequiredStar from "../../components/RequiredStar/RequiredStar";
import { todayKolkata } from "../../utils/dates";
import { formatInventoryAmount } from "./inventoryHelpers";



export function InventoryMovementModal(props) {
  const {
    activeTxnType, categoryId, globalLocation, inventoryCategories, isOffline, isSelectedStockOutRecipeCategory,
    locationId, locations, modalItems, recipesForSelectedMeal, resolveUnitIdForItem, savingTxn,
    setStockOutMeal, setStockOutRecipe, setTxnForm, setTxnModalOpen, stockByItemId, stockOutMeal,
    stockOutMealOptions, stockOutRecipe, submitTransaction, txnForm, txnModalOpen, units,
  } = props;

  return (
      <Modal
        open={txnModalOpen}
        title="Record Stock Movement"
        onClose={() => setTxnModalOpen(false)}
        footer={
          <>
            <button type="button" className="secondary" onClick={() => setTxnModalOpen(false)}>
              Cancel
            </button>
            {(() => {
              const missing = [];
              if (!String(txnForm.categoryId || "").trim()) missing.push("Category");
              if (!String(txnForm.itemId || "").trim()) missing.push("Item");
              const rawQty = String(txnForm.quantity ?? "").trim();
              const numQty = Number(rawQty);
              const qtyOk =
                rawQty !== "" &&
                Number.isFinite(numQty) &&
                (activeTxnType === "adjustment" ? numQty >= 0 : numQty > 0);
              if (!qtyOk) missing.push("Quantity");
              if (!String(txnForm.unitId || "").trim()) missing.push("Unit");
              const canSubmit = missing.length === 0;
              return (
                <button
                  type="submit"
                  form="inventory-txn-form"
                  className="primary"
                  disabled={savingTxn || !canSubmit}
                  title={!canSubmit ? `Required: ${missing.join(", ")}` : undefined}
                >
                  {savingTxn ? "Saving…" : "Save"}
                </button>
              );
            })()}
          </>
        }
      >
        <form id="inventory-txn-form" className="form-grid" onSubmit={submitTransaction}>
          <label>
            Date
            <input
              type="date"
              max={todayKolkata()}
              value={txnForm.txnDate}
              disabled={isOffline}
              onChange={(e) => {
                if (isOffline) return;
                const val = e.target.value;
                const maxDate = todayKolkata();
                setTxnForm((c) => ({ ...c, txnDate: val && val > maxDate ? maxDate : val }));
              }}
            />
          </label>
          <label>
            Location
            <select
              value={globalLocation.isLocked ? globalLocation.id : txnForm.locationId}
              disabled={globalLocation.isLocked}
              onChange={(e) => {
                if (globalLocation.isLocked) return;
                setTxnForm((c) => ({ ...c, locationId: e.target.value }));
              }}
            >
              {locations.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Movement Type
            <select
              value={activeTxnType}
              onChange={(e) => setTxnForm((c) => ({ ...c, txnType: e.target.value }))}
            >
              <option value="stock_out">Stock Out (- Use)</option>
              <option value="adjustment">Adjustment (Set Exact Stock)</option>
            </select>
          </label>
          <label>
            <span>
              Category <RequiredStar />
            </span>
            <select
              required
              value={txnForm.categoryId}
              onChange={(e) =>
                setTxnForm((c) => ({ ...c, categoryId: e.target.value, itemId: "" }))
              }
            >
              <option value="">Select category</option>
              {inventoryCategories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>
              Item <RequiredStar />
            </span>
            <select
              required
              value={txnForm.itemId}
              onChange={(e) => {
                const nextItemId = e.target.value;
                const autoUnitId = nextItemId ? resolveUnitIdForItem(nextItemId) : "";
                setTxnForm((c) => ({
                  ...c,
                  itemId: nextItemId,
                  unitId: nextItemId ? autoUnitId || c.unitId : "",
                }));
              }}
            >
              <option value="">Select item</option>
              {modalItems.map((it) => {
                const stock = stockByItemId.get(String(it.id));
                const hasStock = stock && Number(stock.qty) > 0;
                return (
                  <option key={it.id} value={it.id}>
                    {hasStock
                      ? `${it.name} (${formatInventoryAmount(stock.qty, stock.unitName)})`
                      : it.name}
                  </option>
                );
              })}
            </select>
          </label>
          <label>
            <span>
              Quantity <RequiredStar />
            </span>
            <input
              type="number"
              step="0.001"
              min={activeTxnType === "adjustment" ? "0" : "0.001"}
              required
              value={txnForm.quantity}
              onChange={(e) => setTxnForm((c) => ({ ...c, quantity: e.target.value }))}
            />
          </label>
          <label>
            <span>
              Unit <RequiredStar />
            </span>
            <select
              required
              value={txnForm.unitId}
              onChange={(e) => setTxnForm((c) => ({ ...c, unitId: e.target.value }))}
            >
              <option value="">Select unit</option>
              {units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
          </label>
          {isSelectedStockOutRecipeCategory ? (
            <>
              <label>
                Food Timing (Optional)
                <select
                  value={stockOutMeal}
                  onChange={(e) => {
                    const nextMeal = e.target.value;
                    setStockOutMeal(nextMeal);
                    setStockOutRecipe("");
                  }}
                >
                  <option value="">Select food timing</option>
                  {stockOutMealOptions.map((mealOpt) => (
                    <option key={mealOpt} value={mealOpt}>
                      {mealOpt}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Today&apos;s Recipe (Optional)
                <select
                  value={stockOutRecipe}
                  disabled={!stockOutMeal}
                  onChange={(e) => {
                    const nextRecipe = e.target.value;
                    setStockOutRecipe(nextRecipe);
                    if (stockOutMeal && nextRecipe) {
                      setTxnForm((c) => ({
                        ...c,
                        notes: `to prepare ${nextRecipe.toLowerCase()} for ${stockOutMeal.toLowerCase()}`,
                      }));
                    }
                  }}
                >
                  <option value="">
                    {!stockOutMeal
                      ? "Select food timing first"
                      : recipesForSelectedMeal.length
                        ? "Select recipe"
                        : "No recipe planned for this timing"}
                  </option>
                  {recipesForSelectedMeal.map((rName) => (
                    <option key={rName} value={rName}>
                      {rName}
                    </option>
                  ))}
                </select>
              </label>
            </>
          ) : null}
          <label style={{ gridColumn: "1 / -1" }}>
            <span>
              Notes
              <RequiredStar show={activeTxnType === "stock_out"} />
            </span>
            <input
              type="text"
              required={activeTxnType === "stock_out"}
              value={txnForm.notes}
              onChange={(e) => setTxnForm((c) => ({ ...c, notes: e.target.value }))}
              placeholder={
                activeTxnType === "stock_out"
                  ? "Enter reason or kitchen note (required)"
                  : "Optional reason or kitchen note"
              }
            />
          </label>
        </form>
      </Modal>
  );
}
