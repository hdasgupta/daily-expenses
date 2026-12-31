/**
 * @file frontend/src/pages/CategoriesItems/CategoriesItemsModals.jsx
 * @description Add/edit modals and delete confirmation dialogs for Categories & Items.
 */

import React from "react";
import { RotateCcw } from "lucide-react";
import RequiredStar from "../../components/RequiredStar/RequiredStar";
import Modal from "../../components/Modal/Modal";
import ConfirmDialog from "../../components/ConfirmDialog/ConfirmDialog";

export default function CategoriesItemsModals({
  categories,
  categoryId,
  categoryModal,
  categoryName,
  categoryShowInInventory,
  deleteCategoryId,
  deleteItemId,
  itemCategoryId,
  itemModal,
  itemName,
  itemShowInInventory,
  removeCategory,
  removeItem,
  setCategoryModal,
  setCategoryName,
  setCategoryShowInInventory,
  setDeleteCategoryId,
  setDeleteItemId,
  setItemCategoryId,
  setItemModal,
  setItemName,
  setItemShowInInventory,
  submitCategory,
  submitItem,
}) {
  return (
    <>
      <Modal
        open={Boolean(categoryModal)}
        title={categoryModal?.mode === "edit" ? "Update category" : "Add category"}
        onClose={() => setCategoryModal(null)}
        footer={
          <>
            <button className="secondary" onClick={() => setCategoryModal(null)}>
              Cancel
            </button>
            <button
              className="secondary"
              type="reset"
              form="category-form"
              onClick={() => setCategoryName("")}
            >
              <RotateCcw size={15} /> Reset
            </button>
            <button className="primary" form="category-form">
              {categoryModal?.mode === "edit" ? "Update" : "Add"}
            </button>
          </>
        }
      >
        <form id="category-form" className="form-stack" onSubmit={submitCategory}>
          <label>
            <span>
              Category name <RequiredStar />
            </span>
            <input
              required
              autoFocus
              value={categoryName}
              onChange={(e) => setCategoryName(e.target.value)}
            />
          </label>
          <label
            style={{
              display: "flex",
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "12px",
              cursor: "pointer",
            }}
          >
            <span>Show this category in Inventory</span>
            <span className="sliding-toggle">
              <input
                type="checkbox"
                checked={categoryShowInInventory}
                onChange={(e) => setCategoryShowInInventory(e.target.checked)}
              />
              <span className="sliding-toggle-track" aria-hidden="true" />
            </span>
          </label>
        </form>
      </Modal>
      <Modal
        open={Boolean(itemModal)}
        title={itemModal?.mode === "edit" ? "Update item" : "Add item"}
        onClose={() => setItemModal(null)}
        footer={
          <>
            <button className="secondary" onClick={() => setItemModal(null)}>
              Cancel
            </button>
            <button
              className="secondary"
              type="reset"
              form="item-form"
              onClick={() => {
                setItemName("");
                setItemCategoryId(categoryId);
              }}
            >
              <RotateCcw size={15} /> Reset
            </button>
            <button className="primary" form="item-form">
              {itemModal?.mode === "edit" ? "Update" : "Add"}
            </button>
          </>
        }
      >
        <form id="item-form" className="form-stack" onSubmit={submitItem}>
          <label>
            <span>
              Category <RequiredStar />
            </span>
            <select
              required
              value={itemCategoryId}
              onChange={(e) => setItemCategoryId(e.target.value)}
            >
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>
              Item name <RequiredStar />
            </span>
            <input
              required
              autoFocus
              value={itemName}
              onChange={(e) => setItemName(e.target.value)}
            />
          </label>
        </form>
      </Modal>
      <ConfirmDialog
        open={Boolean(deleteCategoryId)}
        message="The category and all items under it will be removed. Existing expenses keep their category relationship only if the database allows it; otherwise the operation is blocked."
        onCancel={() => setDeleteCategoryId(null)}
        onConfirm={removeCategory}
      />
      <ConfirmDialog
        open={Boolean(deleteItemId)}
        message="This will permanently remove the selected item."
        onCancel={() => setDeleteItemId(null)}
        onConfirm={removeItem}
      />
    </>
  );
}
