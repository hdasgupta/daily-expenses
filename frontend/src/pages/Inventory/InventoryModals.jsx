/**
 * @file frontend/src/pages/Inventory/InventoryModals.jsx
 * @description Transaction, reorder, visibility, planned stock-out, and delete modals for Inventory.
 */

import React from "react";
import { Plus, RotateCcw, Trash2, X } from "lucide-react";
import Modal from "../../components/Modal/Modal";
import ConfirmDialog from "../../components/ConfirmDialog/ConfirmDialog";
import RequiredStar from "../../components/RequiredStar/RequiredStar";
import { formatInventoryAmount } from "./inventoryHelpers";

export function InventoryModals(props) {
  return (
    <>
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

      <Modal
        open={Boolean(reorderModal)}
        title={`Reorder Level — ${reorderModal?.item_name || ""}`}
        onClose={() => setReorderModal(null)}
        footer={
          <>
            <button type="button" className="secondary" onClick={() => setReorderModal(null)}>
              Cancel
            </button>
            <button
              type="submit"
              form="inventory-reorder-form"
              className="primary"
              disabled={savingReorder}
            >
              {savingReorder ? "Saving…" : "Save"}
            </button>
          </>
        }
      >
        <form id="inventory-reorder-form" onSubmit={saveReorder}>
          <label>
            <span>
              Minimum quantity before Low Stock alert ({reorderModal?.unit_name || "units"})
              <RequiredStar />
            </span>
            <input
              type="number"
              step="0.001"
              min="0"
              required
              value={reorderInput}
              onChange={(e) => setReorderInput(e.target.value)}
            />
          </label>
        </form>
      </Modal>

      <Modal
        open={catVisModalOpen}
        title={
          visCat ? `Item Visibility — ${visCat.name}` : "Inventory Visibility (Categories & Items)"
        }
        onClose={() => {
          setVisCat(null);
          setCatVisModalOpen(false);
        }}
        footer={
          <div
            style={{ display: "flex", gap: "8px", width: "100%", justifyContent: "space-between" }}
          >
            {visCat ? (
              <button type="button" className="secondary" onClick={() => setVisCat(null)}>
                ← All Categories
              </button>
            ) : (
              <span />
            )}
            <button
              type="button"
              className="primary"
              onClick={() => {
                setVisCat(null);
                setCatVisModalOpen(false);
              }}
            >
              Done
            </button>
          </div>
        }
      >
        {!visCat ? (
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "10px",
              maxHeight: "55vh",
              overflowY: "auto",
            }}
          >
            <p style={{ margin: 0, fontSize: "0.85rem", color: "var(--muted)" }}>
              Toggle an entire category, or click <strong>Items</strong> to hide specific items
              inside a category.
            </p>
            {categories.map((cat) => {
              const visible = cat.show_in_inventory !== false;
              const totalCount = Number(cat.total_item_count || 0);
              const visibleCount = Number(cat.visible_item_count ?? totalCount);
              const isPartial = visible && totalCount > 0 && visibleCount < totalCount;
              const busy = savingCatId === String(cat.id);
              return (
                <div
                  key={cat.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "10px",
                    padding: "8px 10px",
                    border: "1px solid var(--line)",
                    borderRadius: "8px",
                  }}
                >
                  <span style={{ flex: 1, fontWeight: 600 }}>{cat.name}</span>
                  <button
                    type="button"
                    className="secondary inventory-mini-btn"
                    onClick={async () => {
                      setVisCat(cat);
                      setVisItemsLoading(true);
                      try {
                        const list = await api(`/inventory/item-visibility?categoryId=${cat.id}`, {
                          silent: true,
                        });
                        const arr = Array.isArray(list) ? list : [];
                        setVisItems(arr);
                        setCategories((prev) =>
                          prev.map((c) =>
                            String(c.id) === String(cat.id)
                              ? {
                                  ...c,
                                  total_item_count: arr.length,
                                  visible_item_count: arr.filter(
                                    (x) => x.show_in_inventory !== false,
                                  ).length,
                                }
                              : c,
                          ),
                        );
                      } finally {
                        setVisItemsLoading(false);
                      }
                    }}
                  >
                    Items
                  </button>
                  <label
                    className={`sliding-toggle${isPartial ? " is-partial" : ""}`}
                    title={
                      isPartial
                        ? `Partially visible (${visibleCount}/${totalCount} items shown)`
                        : "Show/hide whole category in Inventory"
                    }
                  >
                    <input
                      type="checkbox"
                      checked={visible}
                      disabled={busy}
                      onChange={async (e) => {
                        const nextVal = e.target.checked;
                        setSavingCatId(String(cat.id));
                        try {
                          await api("/inventory/category-visibility", {
                            method: "PUT",
                            body: JSON.stringify({ categoryId: cat.id, showInInventory: nextVal }),
                            silent: true,
                          });
                          setCategories((prev) =>
                            prev.map((c) =>
                              String(c.id) === String(cat.id)
                                ? { ...c, show_in_inventory: nextVal }
                                : c,
                            ),
                          );
                          if (!nextVal && String(categoryId) === String(cat.id)) {
                            setCategoryId("");
                          }
                          await loadInventory();
                        } catch (err) {
                          showToast(
                            err.message || "Failed to update category visibility.",
                            "error",
                          );
                        } finally {
                          setSavingCatId("");
                        }
                      }}
                    />
                    <span className="sliding-toggle-track" aria-hidden="true" />
                  </label>
                </div>
              );
            })}
          </div>
        ) : (
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "10px",
              maxHeight: "55vh",
              overflowY: "auto",
            }}
          >
            <p style={{ margin: 0, fontSize: "0.85rem", color: "var(--muted)" }}>
              Toggle individual items in <strong>{visCat.name}</strong> to show or hide them in
              Inventory.
            </p>
            {visItemsLoading ? (
              <p style={{ color: "var(--muted)", margin: 0 }}>Loading items…</p>
            ) : visItems.length ? (
              visItems.map((it) => {
                const visible = it.show_in_inventory !== false;
                const busy = savingVisItemId === String(it.id);
                return (
                  <label
                    key={it.id}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      padding: "8px 10px",
                      border: "1px solid var(--line)",
                      borderRadius: "8px",
                      cursor: "pointer",
                    }}
                  >
                    <span>{it.name}</span>
                    <span className="sliding-toggle">
                      <input
                        type="checkbox"
                        checked={visible}
                        disabled={busy}
                        onChange={async (e) => {
                          const nextVal = e.target.checked;
                          setSavingVisItemId(String(it.id));
                          try {
                            await api("/inventory/item-visibility", {
                              method: "PUT",
                              body: JSON.stringify({ itemId: it.id, showInInventory: nextVal }),
                              silent: true,
                            });
                            setVisItems((prev) => {
                              const nextList = prev.map((x) =>
                                String(x.id) === String(it.id)
                                  ? { ...x, show_in_inventory: nextVal }
                                  : x,
                              );
                              setCategories((catsPrev) =>
                                catsPrev.map((c) =>
                                  String(c.id) === String(visCat.id)
                                    ? {
                                        ...c,
                                        total_item_count: nextList.length,
                                        visible_item_count: nextList.filter(
                                          (x) => x.show_in_inventory !== false,
                                        ).length,
                                      }
                                    : c,
                                ),
                              );
                              return nextList;
                            });
                            await loadInventory();
                          } catch (err) {
                            showToast(err.message || "Failed to update item visibility.", "error");
                          } finally {
                            setSavingVisItemId("");
                          }
                        }}
                      />
                      <span className="sliding-toggle-track" aria-hidden="true" />
                    </span>
                  </label>
                );
              })
            ) : (
              <p style={{ color: "var(--muted)", margin: 0 }}>No items in this category.</p>
            )}
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(orderModal)}
        title={`Order Item — ${orderModal?.item_name || ""}`}
        onClose={() => setOrderModal(null)}
        footer={
          <>
            <button type="button" className="secondary" onClick={() => setOrderModal(null)}>
              Cancel
            </button>
            <button
              type="submit"
              form="inventory-order-form"
              className="primary"
              disabled={savingOrder}
            >
              {savingOrder ? "Adding…" : "Add to Marketing List"}
            </button>
          </>
        }
      >
        <form id="inventory-order-form" className="form-grid" onSubmit={submitOrderToMarketingList}>
          <label>
            <span>
              Purchase Date <RequiredStar />
            </span>
            <input
              type="date"
              required
              value={orderDate}
              onChange={(e) => setOrderDate(e.target.value)}
            />
            {orderDate ? (
              <span className="date-long-preview">{formatLongDateWithWeekday(orderDate)}</span>
            ) : null}
          </label>
          <label>
            <span>
              Quantity ({orderModal?.unit_name || "units"}) <RequiredStar />
            </span>
            <input
              type="number"
              step="0.001"
              min="0.001"
              required
              value={orderQty}
              onChange={(e) => setOrderQty(e.target.value)}
            />
          </label>
        </form>
      </Modal>
      <Modal
        open={recipeCatModalOpen}
        title="Categories for Recipes"
        onClose={() => setRecipeCatModalOpen(false)}
        footer={
          <button type="button" className="primary" onClick={() => setRecipeCatModalOpen(false)}>
            Done
          </button>
        }
      >
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "10px",
            maxHeight: "58vh",
            overflowY: "auto",
          }}
        >
          <p style={{ margin: 0, fontSize: "0.85rem", color: "var(--muted)" }}>
            Mark categories required to cook food. Registering a Stock Out for these categories
            shows Food Timing and Today&apos;s Recipe to auto-fill the note.
          </p>
          {recipeCategories.map((cat) => {
            const checked = Boolean(cat.is_recipe_category);
            const busy = savingRecipeCatId === String(cat.id);
            return (
              <div
                key={cat.id}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "10px",
                  padding: "8px 10px",
                  border: "1px solid var(--line)",
                  borderRadius: "8px",
                }}
              >
                <span style={{ fontWeight: 600 }}>{cat.name}</span>
                <label
                  className="sliding-toggle"
                  title="Mark category as required for cooking recipes"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={busy}
                    onChange={async (e) => {
                      const nextVal = e.target.checked;
                      setSavingRecipeCatId(String(cat.id));
                      try {
                        await api("/inventory/recipe-categories", {
                          method: "PUT",
                          body: JSON.stringify({
                            categoryId: cat.id,
                            isRecipeCategory: nextVal,
                          }),
                          loadingMessage: "Updating recipe category…",
                        });
                        setRecipeCategories((prev) =>
                          prev.map((c) =>
                            String(c.id) === String(cat.id)
                              ? { ...c, is_recipe_category: nextVal }
                              : c,
                          ),
                        );
                      } catch (err) {
                        showToast(err.message || "Failed to update recipe category.", "error");
                      } finally {
                        setSavingRecipeCatId("");
                      }
                    }}
                  />
                  <span className="sliding-toggle-track" aria-hidden="true" />
                </label>
              </div>
            );
          })}
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteStockOutTarget)}
        title="Delete Today's Stock Out"
        message={
          deleteStockOutTarget
            ? `Delete Stock Out of ${formatInventoryAmount(deleteStockOutTarget.quantity, deleteStockOutTarget.unit_name)} for ${deleteStockOutTarget.item_name}? Inventory stock will automatically be restored.`
            : ""
        }
        confirmText="Delete & Restore"
        onCancel={() => setDeleteStockOutTarget(null)}
        onConfirm={async () => {
          const target = deleteStockOutTarget;
          if (!target) return;
          setDeleteStockOutTarget(null);
          setDeletingStockOutId(String(target.id));
          try {
            if (target.isOffline && target.offlineJobId) {
              await removeOfflineJobWithDependents(target.offlineJobId);
              await refreshOfflineInventoryJobs();
              showToast("success", "Offline stock out removed from queue.");
            } else {
              const deletedTxnId = target.id;
              const res = await api(`/inventory/transactions/${deletedTxnId}`, {
                method: "DELETE",
                loadingMessage: "Deleting stock out & restoring inventory…",
                silentToast: true,
              });
              triggerHaptic("warning");
              await refreshOfflineInventoryJobs();
              if (!res?.offlineQueued) {
                await loadInventory();
                showToast("success", "Stock Out deleted and inventory restored.", {
                  durationMs: 5000,
                  action: {
                    label: "Undo",
                    onClick: async () => {
                      await api(`/inventory/transactions/${deletedTxnId}/restore`, {
                        method: "POST",
                        silentToast: true,
                      });
                      await loadInventory();
                      showToast("success", "Stock Out restored.");
                    },
                  },
                });
              }
            }
          } catch (err) {
            showToast("error", err.message || "Failed to delete stock out.");
          } finally {
            setDeletingStockOutId("");
    </>
  );
}
