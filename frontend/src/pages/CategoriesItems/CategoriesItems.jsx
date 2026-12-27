/**
 * @file frontend/src/pages/CategoriesItems/CategoriesItems.jsx
 * @description React page component for Categories Items.
 * @exports CategoriesItems
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import RequiredStar from "../../components/RequiredStar/RequiredStar";
import { usePersistedModalState } from "../../hooks/usePersistedModalState";
import { CloudOff, Edit3, Plus, RotateCcw, Tags, Trash2 } from "lucide-react";
import { api } from "../../lib/api";
import {
  OFFLINE_QUEUE_EVENT,
  listOfflineJobs,
  removeOfflineJobWithDependents,
} from "../../lib/offlineJobQueue";
import Pagination from "../../components/Pagination/Pagination";
import Modal from "../../components/Modal/Modal";
import ConfirmDialog from "../../components/ConfirmDialog/ConfirmDialog";
import { usePagination } from "../../hooks/usePagination";
import { useSwipePagination } from "../../hooks/useSwipePagination";

export default function CategoriesItems() {
  const pagination = usePagination("items", "name");
  const [categories, setCategories] = useState([]);
  const [categoryId, setCategoryId] = useState("");
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const swipeProps = useSwipePagination({
    page,
    total,
    pageSize: pagination.pageSize,
    setPage,
    disabled: !categoryId,
    dataKey: items,
  });
  const [categoryModal, setCategoryModal] = usePersistedModalState("categoryModal", null);
  const [categoryName, setCategoryName] = usePersistedModalState("categoryName", "");
  const [categoryShowInInventory, setCategoryShowInInventory] = usePersistedModalState(
    "categoryShowInInventory",
    true,
  );
  const [itemModal, setItemModal] = usePersistedModalState("itemModal", null);
  const [itemName, setItemName] = usePersistedModalState("itemName", "");
  const [itemCategoryId, setItemCategoryId] = usePersistedModalState("itemCategoryId", "");
  const [itemShowInInventory, setItemShowInInventory] = usePersistedModalState(
    "itemShowInInventory",
    true,
  );
  const [deleteCategoryId, setDeleteCategoryId] = usePersistedModalState("deleteCategoryId", null);
  const [deleteItemId, setDeleteItemId] = usePersistedModalState("deleteItemId", null);
  const [offlineItemJobs, setOfflineItemJobs] = useState([]);

  const refreshOfflineItemJobs = useCallback(async () => {
    const jobs = await listOfflineJobs();
    const itemCreates = jobs
      .filter((job) => {
        const clean = String(job?.path || "").split("?")[0].toLowerCase();
        return job.method === "POST" && clean === "/items";
      })
      .map((job) => {
        let payload = {};
        try {
          payload = job.body ? JSON.parse(job.body) : {};
        } catch {
          payload = {};
        }
        return {
          jobId: job.id,
          tempId: job.tempId || null,
          status: job.status || "pending",
          lastError: job.lastError || null,
          categoryId: String(payload.categoryId || ""),
          name: String(payload.name || "").trim(),
          showInInventory: payload.showInInventory !== false,
        };
      })
      .filter((entry) => entry.name && entry.categoryId);
    setOfflineItemJobs(itemCreates);
  }, []);

  const loadCategories = () =>
    api("/categories", { loadingMessage: "Loading categories…" }).then(setCategories);
  const initialItemsLoadedRef = useRef(false);
  const loadItems = async () => {
    if (!categoryId || !pagination.ready) return;
    const isSilent = initialItemsLoadedRef.current;
    try {
      const result = await api(
        `/items?categoryId=${categoryId}&page=${page}&pageSize=${pagination.pageSize}&search=${encodeURIComponent(pagination.search)}&sortColumn=${encodeURIComponent(pagination.sortColumn || "name")}&sortDirection=${pagination.sortDirection}`,
        { silent: isSilent },
      );
      setItems(result.rows);
      setTotal(result.total);
    } finally {
      initialItemsLoadedRef.current = true;
    }
  };

  useEffect(() => {
    loadCategories().catch(() => {});
    void refreshOfflineItemJobs();
    const onQueueChange = (e) => {
      void refreshOfflineItemJobs();
      if (Number(e?.detail?.succeeded || 0) > 0) {
        void loadCategories().catch(() => {});
        void loadItems().catch(() => {});
      }
    };
    window.addEventListener(OFFLINE_QUEUE_EVENT, onQueueChange);
    return () => window.removeEventListener(OFFLINE_QUEUE_EVENT, onQueueChange);
  }, [refreshOfflineItemJobs]);
  useEffect(() => {
    loadItems().catch(() => {});
  }, [
    categoryId,
    page,
    pagination.pageSize,
    pagination.search,
    pagination.sortColumn,
    pagination.sortDirection,
    pagination.ready,
  ]);
  useEffect(() => {
    setPage(1);
  }, [pagination.search, pagination.pageSize, categoryId]);

  const submitCategory = async (event) => {
    event.preventDefault();
    if (categoryModal?.mode === "edit")
      await api(`/categories/${categoryModal.id}`, {
        method: "PUT",
        body: JSON.stringify({ name: categoryName, showInInventory: categoryShowInInventory }),
        loadingMessage: "Updating category…",
      });
    else
      await api("/categories", {
        method: "POST",
        body: JSON.stringify({ name: categoryName, showInInventory: categoryShowInInventory }),
        loadingMessage: "Adding category…",
      });
    await loadCategories();
    setCategoryModal(null);
    setCategoryName("");
  };

  const submitItem = async (event) => {
    event.preventDefault();
    if (itemModal?.mode === "edit")
      await api(`/items/${itemModal.id}`, {
        method: "PUT",
        body: JSON.stringify({
          categoryId: itemCategoryId,
          name: itemName,
          showInInventory: itemShowInInventory,
        }),
        loadingMessage: "Updating item…",
      });
    else
      await api("/items", {
        method: "POST",
        body: JSON.stringify({
          categoryId: itemCategoryId,
          name: itemName,
          showInInventory: itemShowInInventory,
        }),
        loadingMessage: "Adding item…",
      });
    setItemModal(null);
    setItemName("");
    setItemCategoryId(categoryId);
    await Promise.all([loadItems(), loadCategories(), refreshOfflineItemJobs()]);
  };

  const removeCategory = async () => {
    await api(`/categories/${deleteCategoryId}`, {
      method: "DELETE",
      loadingMessage: "Removing category…",
    });
    setDeleteCategoryId(null);
    setCategoryId("");
    await loadCategories();
    setItems([]);
  };

  const removeItem = async () => {
    if (String(deleteItemId || "").startsWith("offline:")) {
      const jobId = String(deleteItemId).slice("offline:".length);
      await removeOfflineJobWithDependents(jobId);
      setDeleteItemId(null);
      await refreshOfflineItemJobs();
      return;
    }
    await api(`/items/${deleteItemId}`, { method: "DELETE", loadingMessage: "Removing item…" });
    setDeleteItemId(null);
    await Promise.all([loadItems(), loadCategories()]);
  };

  const offlineCountByCategory = useMemo(() => {
    const counts = {};
    for (const entry of offlineItemJobs) {
      counts[entry.categoryId] = (counts[entry.categoryId] || 0) + 1;
    }
    return counts;
  }, [offlineItemJobs]);

  const visibleOfflineItems = useMemo(() => {
    if (!categoryId) return [];
    const catName =
      categories.find((c) => String(c.id) === String(categoryId))?.name || "";
    const q = String(pagination.search || "").trim().toLowerCase();
    return offlineItemJobs
      .filter((entry) => {
        if (entry.categoryId !== String(categoryId)) return false;
        if (q && !entry.name.toLowerCase().includes(q)) return false;
        return true;
      })
      .map((entry) => ({
        id: entry.tempId || `offline:${entry.jobId}`,
        offlineJobId: entry.jobId,
        isOffline: true,
        offlineStatus: entry.status,
        offlineError: entry.lastError,
        name: entry.name,
        category_id: entry.categoryId,
        category: catName,
        show_in_inventory: entry.showInInventory,
      }));
  }, [offlineItemJobs, categoryId, categories, pagination.search]);

  const displayItems = useMemo(
    () => (page === 1 ? [...visibleOfflineItems, ...items] : items),
    [page, visibleOfflineItems, items],
  );

  const addCategory = () => {
    setCategoryName("");
    setCategoryShowInInventory(true);
    setCategoryModal({ mode: "add" });
  };
  const editCategory = () => {
    const category = categories.find((item) => String(item.id) === String(categoryId));
    setCategoryName(category?.name || "");
    setCategoryShowInInventory(category?.show_in_inventory !== false);
    setCategoryModal({ mode: "edit", id: categoryId });
  };
  const addItem = () => {
    setItemName("");
    setItemCategoryId(categoryId);
    setItemShowInInventory(true);
    setItemModal({ mode: "add" });
  };

  return (
    <section
      style={swipeProps.style}
      onTouchStart={swipeProps.onTouchStart}
      onTouchEnd={swipeProps.onTouchEnd}
    >
      <div className="page-heading">
        <div>
          <h1>Categories & Items</h1>
          <p>Categories control which items are available in the expense form.</p>
        </div>
      </div>
      <div className="card category-toolbar">
        <label>
          Category
          <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">Select category</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name} (
                {Number(category.total_item_count || 0) +
                  Number(offlineCountByCategory[String(category.id)] || 0)}
                )
                {offlineCountByCategory[String(category.id)]
                  ? ` · ${offlineCountByCategory[String(category.id)]} offline`
                  : ""}
                {category.show_in_inventory === false ? " (Hidden in Inventory)" : ""}
              </option>
            ))}
          </select>
        </label>
        <div className="toolbar-actions">
          <button className="secondary" onClick={addCategory}>
            <Plus size={17} /> Add category
          </button>
          <button className="secondary" disabled={!categoryId} onClick={editCategory}>
            <Edit3 size={17} /> Update category
          </button>
          <button
            className="danger"
            disabled={!categoryId}
            onClick={() => setDeleteCategoryId(categoryId)}
          >
            <Trash2 size={17} /> Remove category
          </button>
        </div>
      </div>

      {categoryId ? (
        <>
          <button className="primary add-row-button" onClick={addItem}>
            <Plus size={18} /> Add item
          </button>
          <Pagination
            page={page}
            setPage={setPage}
            total={total}
            {...pagination}
            sortOptions={[
              { value: "name", label: "Item" },
              { value: "category", label: "Category" },
            ]}
          />
          <div className="list-stack" ref={swipeProps.rowsRef}>
            {displayItems.map((item) => {
              const unitPrice = Number(item.latest_price_per_unit);
              const priceLabel =
                Number.isFinite(unitPrice) && unitPrice > 0
                  ? `Approx ₹${unitPrice.toFixed(2)} / ${item.latest_unit_name || "unit"}`
                  : "";
              const isOffline = Boolean(item.isOffline);
              return (
                <article
                  className={`list-card${isOffline ? " is-offline-item" : ""}`}
                  key={item.id}
                >
                  <div className="list-main">
                    <strong style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "6px" }}>
                      <span>
                        {item.name}
                        {item.show_in_inventory === false ? " (Hidden in Inventory)" : ""}
                      </span>
                      {isOffline ? (
                        <span
                          className={`offline-data-badge status-${item.offlineStatus || "pending"}`}
                          title={
                            item.offlineStatus === "failed"
                              ? `Sync failed: ${item.offlineError || "Unknown error"}`
                              : item.offlineStatus === "syncing"
                                ? "Syncing to server…"
                                : "Added offline — will sync automatically when back online"
                          }
                        >
                          <CloudOff size={12} />
                          {item.offlineStatus === "failed"
                            ? "Offline · Failed"
                            : item.offlineStatus === "syncing"
                              ? "Syncing…"
                              : "Offline"}
                        </span>
                      ) : null}
                      {priceLabel ? (
                        <span
                          style={{
                            fontSize: "0.82rem",
                            fontWeight: 600,
                            color: "var(--primary, #1769aa)",
                          }}
                        >
                          · {priceLabel}
                        </span>
                      ) : null}
                    </strong>
                    <span>
                      {item.category}
                      {isOffline && item.offlineStatus === "failed" && item.offlineError
                        ? ` · ${item.offlineError}`
                        : ""}
                    </span>
                  </div>
                  <div className="row-actions">
                    <button
                      className="icon-button soft"
                      title={isOffline ? "Available to edit after syncing" : "Update item"}
                      disabled={isOffline}
                      onClick={() => {
                        setItemName(item.name);
                        setItemCategoryId(item.category_id);
                        setItemModal({ mode: "edit", id: item.id });
                      }}
                    >
                      <Edit3 size={17} />
                    </button>
                    <button
                      className="icon-button danger-soft"
                      title={isOffline ? "Remove queued offline item" : "Remove item"}
                      onClick={() => setDeleteItemId(item.id)}
                    >
                      <Trash2 size={17} />
                    </button>
                  </div>
                </article>
              );
            })}
            {!displayItems.length ? <div className="empty-card">No items in this category.</div> : null}
          </div>
          <Pagination
            page={page}
            setPage={setPage}
            total={total}
            {...pagination}
            sortOptions={[
              { value: "name", label: "Item" },
              { value: "category", label: "Category" },
            ]}
          />
          <button className="primary add-row-button" onClick={addItem}>
            <Plus size={18} /> Add item
          </button>
        </>
      ) : (
        <div className="empty-card">
          <Tags size={30} />
          <span>Select a category to manage its items.</span>
        </div>
      )}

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
    </section>
  );
}
