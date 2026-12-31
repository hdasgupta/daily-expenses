/**
 * @file frontend/src/pages/IngredientMappings/IngredientMappingModals.jsx
 * @description Recipe-category toggle modal and manual ingredient-mapping modal.
 */

import React from "react";
import Modal from "../../components/Modal/Modal";
import { CheckCircle2, Search } from "lucide-react";
import { api } from "../../lib/api";

export default function IngredientMappingModals({
  catModalOpen,
  setCatModalOpen,
  categories,
  savingCatId,
  handleToggleCategoryAccepted,
  editRow,
  setEditRow,
  savingEdit,
  handleSaveEdit,
  editItemId,
  setEditItemId,
  editSearch,
  setEditSearch,
  filteredItemsForEdit,
}) {
  return (
    <>
      <Modal
        open={catModalOpen}
        title="Recipe Categories"
        onClose={() => setCatModalOpen(false)}
        footer={
          <button type="button" className="primary" onClick={() => setCatModalOpen(false)}>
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
          <p className="muted" style={{ margin: 0, fontSize: "0.85rem" }}>
            Toggle which categories are available for automatic and manual ingredient mapping.
          </p>
          {categories.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>
              No categories found.
            </p>
          ) : (
            categories.map((cat) => {
              const busy = savingCatId === String(cat.id);
              return (
                <div
                  key={cat.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "12px",
                    padding: "8px 10px",
                    border: "1px solid var(--line)",
                    borderRadius: "8px",
                  }}
                >
                  <span style={{ fontWeight: 600 }}>{cat.name}</span>
                  <label
                    className="sliding-toggle"
                    title={
                      cat.accepted
                        ? "Accepted for ingredient mapping"
                        : "Excluded from ingredient mapping"
                    }
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(cat.accepted)}
                      disabled={busy}
                      onChange={async (e) => {
                        const nextVal = e.target.checked;
                        setSavingCatId(String(cat.id));
                        try {
                          await api("/ingredient-mappings/category-visibility", {
                            method: "PUT",
                            body: JSON.stringify({ categoryId: cat.id, accepted: nextVal }),
                            loadingMessage: "Updating recipe categories…",
                          });
                          setCategories((prev) =>
                            prev.map((c) =>
                              String(c.id) === String(cat.id) ? { ...c, accepted: nextVal } : c,
                            ),
                          );
                          await loadMappings({ silent: true, includeMeta: true });
                        } finally {
                          setSavingCatId("");
                        }
                      }}
                    />
                    <span className="sliding-toggle-track" aria-hidden="true" />
                  </label>
                </div>
              );
            })
          )}
        </div>
      </Modal>

      <Modal
        open={Boolean(pickerRow)}
        title={pickerRow ? `Map "${pickerRow.ingredientName}"` : "Map Ingredient"}
        onClose={() => setPickerRow(null)}
      >
        <div className="ing-map-picker-modal">
          <label className="search-box" style={{ width: "100%", marginBottom: "10px" }}>
            <Search size={15} />
            <input
              autoFocus
              placeholder="Search database items or categories…"
              value={pickerSearch}
              onChange={(e) => setPickerSearch(e.target.value)}
            />
          </label>
          <div className="ing-map-picker-list">
            {filteredPickerItems.length === 0 ? (
              <div className="muted" style={{ padding: "16px", textAlign: "center" }}>
                No matching database items found.
              </div>
            ) : (
              filteredPickerItems.map((it) => {
                const isSelected = pickerRow?.itemId === it.id;
                return (
                  <button
                    key={it.id}
                    type="button"
                    className={`ing-map-picker-option ${isSelected ? "selected" : ""}`}
                    onClick={async () => {
                      const targetKey = pickerRow.ingredientKey;
                      setPickerRow(null);
                      await updateRowMapping(targetKey, {
                        action: "manual",
                        itemId: it.id,
                      });
                    }}
                  >
                    <span>
                      <strong>{it.name}</strong>
                      <span className="muted"> · {it.categoryName}</span>
                    </span>
                    {isSelected ? <CheckCircle2 size={16} /> : null}
                  </button>
                );
              })
            )}
          </div>
        </div>
      </Modal>
    </>
  );
}
