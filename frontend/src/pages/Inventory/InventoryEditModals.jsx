/**
 * @file frontend/src/pages/Inventory/InventoryEditModals.jsx
 * @description Reorder-level and visibility modals for Inventory.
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
import { api, showToast } from "../../lib/api";
import { formatInventoryAmount } from "./inventoryHelpers";



export function InventoryEditModals(props) {
  const {
    catVisModalOpen, categories, categoryId, loadInventory, reorderInput, reorderModal,
    saveReorder, savingCatId, savingReorder, savingVisItemId, setCatVisModalOpen, setCategories,
    setCategoryId, setReorderInput, setReorderModal, setSavingCatId, setSavingVisItemId, setVisCat,
    setVisItems, setVisItemsLoading, visCat, visItems, visItemsLoading,
  } = props;

  return (
    <>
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
    </>
  );
}
