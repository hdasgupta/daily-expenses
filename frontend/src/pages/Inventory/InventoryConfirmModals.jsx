/**
 * @file frontend/src/pages/Inventory/InventoryConfirmModals.jsx
 * @description Order-to-marketing modal and delete confirmation dialogs for Inventory.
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
import { api, showToast } from "../../lib/api";
import { triggerHaptic } from "../../lib/haptics";
import { removeOfflineJobWithDependents } from "../../lib/offlineJobQueue";
import { formatLongDateWithWeekday } from "../../utils/dates";
import { formatInventoryAmount } from "./inventoryHelpers";


export function InventoryConfirmModals(props) {
  const {
    categoryId, deleteStockOutTarget, loadInventory, orderDate, orderModal, orderQty,
    recipeCatModalOpen, recipeCategories, refreshOfflineInventoryJobs, savingOrder, savingRecipeCatId, setDeleteStockOutTarget,
    setDeletingStockOutId, setOrderDate, setOrderModal, setOrderQty, setRecipeCatModalOpen, setRecipeCategories,
    setSavingRecipeCatId, submitOrderToMarketingList, transactions,
  } = props;
  return (
    <>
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
          }
        }}
      />
    </>
  );
}
