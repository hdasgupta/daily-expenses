/**
 * @file frontend/src/pages/IngredientMappings/IngredientMappings.jsx
 * @description React page component for Ingredient Mappings.
 * @exports IngredientMappings
 */

import React, { useEffect, useMemo, useRef, useState } from "react";
import { usePersistedModalState } from "../../hooks/usePersistedModalState";
import {
  Ban,
  CheckCircle2,
  Link2,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import { api } from "../../lib/api";
import Pagination from "../../components/Pagination/Pagination";
import Modal from "../../components/Modal/Modal";
import { usePagination } from "../../hooks/usePagination";
import { useSwipePagination } from "../../hooks/useSwipePagination";

const STATUS_LABELS = {
  auto: "Auto",
  manual: "Manual",
  skipped: "Skipped",
  unmapped: "Unmapped",
};

export default function IngredientMappings() {
  const pagination = usePagination("ingredient-mappings", "recipe_count");
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const swipeProps = useSwipePagination({
    page,
    total,
    pageSize: pagination.pageSize,
    setPage,
    dataKey: rows,
  });
  const [statusFilter, setStatusFilter] = useState("all");
  const [summary, setSummary] = useState({
    totalUnique: 0,
    autoMapped: 0,
    manualMapped: 0,
    skipped: 0,
    unmapped: 0,
  });
  const [dbItems, setDbItems] = useState([]);
  const [categories, setCategories] = useState([]);
  const [catModalOpen, setCatModalOpen] = usePersistedModalState("catModalOpen", false);
  const [savingCatId, setSavingCatId] = useState("");
  const [savingKey, setSavingKey] = useState("");
  const [autoMapping, setAutoMapping] = useState(false);

  // Searchable item picker modal state
  const [pickerRow, setPickerRow] = usePersistedModalState("pickerRow", null);
  const [pickerSearch, setPickerSearch] = useState("");

  const loadSeqRef = useRef(0);
  const initialLoadedRef = useRef(false);

  const loadMappings = async ({ silent = initialLoadedRef.current } = {}) => {
    if (!pagination.ready) return;
    const reqId = ++loadSeqRef.current;
    const params = new URLSearchParams({
      page: String(page),
      pageSize: String(pagination.pageSize),
      search: String(pagination.search || ""),
      status: statusFilter,
      sortColumn: String(pagination.sortColumn || "recipe_count"),
      sortDirection: String(pagination.sortDirection || "desc"),
    });
    const res = await api(`/ingredient-mappings?${params.toString()}`, {
      loadingMessage: silent ? undefined : "Loading ingredient mappings…",
      silent,
    }).finally(() => {
      initialLoadedRef.current = true;
    });
    if (reqId !== loadSeqRef.current) return;
    setRows(Array.isArray(res?.rows) ? res.rows : []);
    setTotal(Number(res?.total || 0));
    if (res?.summary) setSummary(res.summary);
    if (Array.isArray(res?.items)) setDbItems(res.items);
    if (Array.isArray(res?.categories)) setCategories(res.categories);
  };

  useEffect(() => {
    loadMappings().catch(() => {});
  }, [
    page,
    statusFilter,
    pagination.pageSize,
    pagination.search,
    pagination.sortColumn,
    pagination.sortDirection,
    pagination.ready,
  ]);

  useEffect(() => {
    setPage(1);
  }, [pagination.search, pagination.pageSize, statusFilter]);

  const groupedItems = useMemo(() => {
    const groups = new Map();
    for (const item of dbItems) {
      const cat = item.categoryName || "Other";
      if (!groups.has(cat)) groups.set(cat, []);
      groups.get(cat).push(item);
    }
    return Array.from(groups.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [dbItems]);

  const filteredPickerItems = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    if (!q) return dbItems.slice(0, 120);
    return dbItems
      .filter(
        (it) =>
          it.name.toLowerCase().includes(q) ||
          String(it.categoryName || "")
            .toLowerCase()
            .includes(q),
      )
      .slice(0, 120);
  }, [dbItems, pickerSearch]);

  const updateRowMapping = async (ingredientKey, payload) => {
    setSavingKey(ingredientKey);
    try {
      await api("/ingredient-mappings", {
        method: "PUT",
        body: JSON.stringify({ ingredientKey, ...payload }),
        loadingMessage: "Saving mapping…",
      });
      await loadMappings({ silent: true });
    } finally {
      setSavingKey("");
    }
  };

  const handleRunAutoMap = async () => {
    setAutoMapping(true);
    try {
      await api("/ingredient-mappings/auto-map", {
        method: "POST",
        loadingMessage: "Running auto-map across ingredients…",
      });
      await loadMappings({ silent: true });
    } finally {
      setAutoMapping(false);
    }
  };

  return (
    <div
      className="page-stack"
      style={swipeProps.style}
      onTouchStart={swipeProps.onTouchStart}
      onTouchEnd={swipeProps.onTouchEnd}
    >
      <div className="card">
        <div className="card-header-row">
          <div>
            <h2>
              <Link2 size={20} style={{ marginRight: 8, verticalAlign: "-3px" }} />
              Ingredient Mapping
            </h2>
            <p className="muted" style={{ margin: "4px 0 0" }}>
              Unique ingredients from Recipe Master are auto-mapped to database items. You can
              override any mapping manually or skip ingredients that do not need tracking.
            </p>
          </div>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <button
              type="button"
              className="secondary"
              onClick={() => setCatModalOpen(true)}
              title="Choose which categories are used for recipes and ingredient mapping"
            >
              <SlidersHorizontal size={15} />
              Categories for Recipes
              {categories.length
                ? ` (${categories.filter((c) => c.accepted).length}/${categories.length})`
                : ""}
            </button>
            <button
              type="button"
              className="secondary"
              disabled={autoMapping}
              onClick={handleRunAutoMap}
              title="Run automatic matching only for unmapped ingredients"
            >
              <Sparkles size={15} />
              {autoMapping ? "Auto-Mapping…" : "Auto-Map Unmapped"}
            </button>
          </div>
        </div>

        <div className="ing-map-summary-grid">
          {[
            { key: "all", label: "Total Unique", value: summary.totalUnique },
            { key: "auto", label: "Auto Mapped", value: summary.autoMapped },
            { key: "manual", label: "Manual Mapped", value: summary.manualMapped },
            { key: "skipped", label: "Skipped", value: summary.skipped },
            { key: "unmapped", label: "Unmapped", value: summary.unmapped },
          ].map((stat) => (
            <button
              key={stat.key}
              type="button"
              className={`ing-map-stat-card ${statusFilter === stat.key ? "active" : ""}`}
              onClick={() => setStatusFilter(stat.key)}
            >
              <span className="ing-map-stat-label">{stat.label}</span>
              <strong className="ing-map-stat-value">{stat.value}</strong>
            </button>
          ))}
        </div>

        <Pagination
          page={page}
          total={total}
          pageSize={pagination.pageSize}
          setPage={setPage}
          setPageSize={pagination.setPageSize}
          search={pagination.search}
          setSearch={pagination.setSearch}
          sortColumn={pagination.sortColumn}
          sortDirection={pagination.sortDirection}
          setSort={pagination.setSort}
          sortOptions={[
            { value: "recipe_count", label: "Recipe Usage" },
            { value: "ingredient_name", label: "Ingredient Name" },
            { value: "mapping_status", label: "Status" },
            { value: "item_name", label: "Mapped Item" },
          ]}
        />

        <div className="table-scroll" style={{ marginTop: "12px" }}>
          <table className="data-table ing-map-table">
            <thead>
              <tr>
                <th>Recipe Ingredient</th>
                <th>Status</th>
                <th>Mapped Database Item</th>
                <th style={{ width: "180px" }}>Actions</th>
              </tr>
            </thead>
            <tbody ref={swipeProps.rowsRef}>
              {rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={4}
                    style={{ textAlign: "center", padding: "24px" }}
                    className="muted"
                  >
                    No ingredients match this filter.
                  </td>
                </tr>
              ) : (
                rows.map((row) => {
                  const isBusy = savingKey === row.ingredientKey;
                  const isSkipped = row.mappingStatus === "skipped";
                  return (
                    <tr key={row.ingredientKey}>
                      <td>
                        <div className="ing-map-name">{row.ingredientName}</div>
                        <div className="ing-map-meta">
                          <span>
                            {row.recipeCount} recipe{row.recipeCount === 1 ? "" : "s"}
                          </span>
                          {row.units?.length ? <span> · Units: {row.units.join(", ")}</span> : null}
                        </div>
                      </td>
                      <td>
                        <span className={`ing-map-badge status-${row.mappingStatus}`}>
                          {STATUS_LABELS[row.mappingStatus] || row.mappingStatus}
                        </span>
                      </td>
                      <td>
                        <div className="ing-map-select-row">
                          <select
                            value={row.itemId ? String(row.itemId) : ""}
                            disabled={isBusy}
                            onChange={(e) => {
                              const nextId = e.target.value;
                              if (!nextId) {
                                void updateRowMapping(row.ingredientKey, { action: "unmap" });
                              } else {
                                void updateRowMapping(row.ingredientKey, {
                                  action: "manual",
                                  itemId: Number(nextId),
                                });
                              }
                            }}
                          >
                            <option value="">
                              {isSkipped ? "— Skipped —" : "— Select database item —"}
                            </option>
                            {groupedItems.map(([catName, catItems]) => (
                              <optgroup key={catName} label={catName}>
                                {catItems.map((it) => (
                                  <option key={it.id} value={String(it.id)}>
                                    {it.name}
                                  </option>
                                ))}
                              </optgroup>
                            ))}
                          </select>
                          <button
                            type="button"
                            className="secondary ing-map-pick-btn"
                            disabled={isBusy}
                            title="Search & pick database item"
                            onClick={() => {
                              setPickerRow(row);
                              setPickerSearch(row.ingredientName.split("(")[0].trim());
                            }}
                          >
                            <Search size={14} />
                          </button>
                        </div>
                      </td>
                      <td>
                        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                          {isSkipped ? (
                            <button
                              type="button"
                              className="secondary"
                              disabled={isBusy}
                              onClick={() =>
                                void updateRowMapping(row.ingredientKey, { action: "unmap" })
                              }
                            >
                              <RotateCcw size={14} />
                              Unskip
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="secondary"
                              disabled={isBusy}
                              onClick={() =>
                                void updateRowMapping(row.ingredientKey, { action: "skip" })
                              }
                              title="Skip mapping for this ingredient"
                            >
                              <Ban size={14} />
                              Skip
                            </button>
                          )}
                          {row.itemId ? (
                            <button
                              type="button"
                              className="secondary"
                              disabled={isBusy}
                              onClick={() =>
                                void updateRowMapping(row.ingredientKey, { action: "unmap" })
                              }
                              title="Clear mapped item"
                            >
                              <X size={14} />
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div style={{ marginTop: "12px" }}>
          <Pagination
            page={page}
            total={total}
            pageSize={pagination.pageSize}
            setPage={setPage}
            setPageSize={pagination.setPageSize}
            search={pagination.search}
            setSearch={pagination.setSearch}
            sortColumn={pagination.sortColumn}
            sortDirection={pagination.sortDirection}
            setSort={pagination.setSort}
            sortOptions={[
              { value: "recipe_count", label: "Recipe Usage" },
              { value: "ingredient_name", label: "Ingredient Name" },
              { value: "mapping_status", label: "Status" },
              { value: "item_name", label: "Mapped Item" },
            ]}
          />
        </div>
      </div>

      <Modal
        open={catModalOpen}
        title="Categories for Recipes"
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
                            loadingMessage: "Updating categories for recipes…",
                          });
                          setCategories((prev) =>
                            prev.map((c) =>
                              String(c.id) === String(cat.id) ? { ...c, accepted: nextVal } : c,
                            ),
                          );
                          await loadMappings({ silent: true });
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
    </div>
  );
}
