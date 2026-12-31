/**
 * @file frontend/src/pages/RecipeMaster/RecipeMasterModals.jsx
 * @description Stock-out breakdown modal and last stock-out history modal for RecipeMaster.
 */

import React from "react";
import { flushSync } from "react-dom";
import {
  AlertTriangle,
  Copy,
  PackageMinus,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import Modal from "../../components/Modal/Modal";
import RequiredStar from "../../components/RequiredStar/RequiredStar";
import { formatDateKolkata } from "../../utils/dates";
export function RecipeMasterModals({
  copyPlannedFromRecipe,
  copySourceRecipe,
  copyableRecipeGroups,
  copyingFromRecipe,
  plannedCategories,
  plannedError,
  plannedItemSelectRefs,
  plannedItemsByCat,
  plannedLoading,
  plannedPrefillDate,
  plannedRecipe,
  plannedRows,
  plannedSaving,
  plannedThresholdWarning,
  plannedUnits,
  prefillPlannedFromLastStockOut,
  savePlannedStockOut,
  setCopySourceRecipe,
  setPlannedError,
  setPlannedRecipe,
  setPlannedRows,
  setPlannedThresholdWarning,
  stockStatusByItemId,
  submitPlannedStockOut,
}) {
  return (
    <>
      <Modal
        open={Boolean(plannedRecipe)}
        title={`Planned Stock Out — ${plannedRecipe?.name || "Recipe"}`}
        onClose={() => {
          if (!plannedSaving) {
            setPlannedRecipe(null);
            setPlannedRows([]);
            setPlannedError("");
          }
        }}
        footer={
          <>
            {plannedRecipe?.hasRecentStockOut && (
              <button
                type="button"
                className="secondary"
                disabled={plannedLoading || plannedSaving}
                onClick={() => void prefillPlannedFromLastStockOut()}
              >
                Load Last Stock Out
              </button>
            )}
            <button
              type="button"
              className="secondary"
              disabled={plannedSaving}
              onClick={() => {
                setPlannedRecipe(null);
                setPlannedRows([]);
                setPlannedError("");
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="secondary"
              disabled={plannedLoading || plannedSaving}
              title="Save current planned items without closing this popup"
              onClick={() => void submitPlannedStockOut(false, true)}
            >
              {plannedSaving ? "Saving…" : "Save & Keep Open"}
            </button>
            <button
              type="submit"
              form="rm-planned-stock-out-form"
              className="primary"
              disabled={plannedLoading || plannedSaving}
            >
              {plannedSaving ? "Saving…" : "Save Planned Stock Out"}
            </button>
          </>
        }
      >
        {plannedLoading ? (
          <p className="muted" style={{ margin: 0 }}>
            Loading planned stock-out items…
          </p>
        ) : (
          <form
            id="rm-planned-stock-out-form"
            className="fc-batch-inv-form"
            onSubmit={savePlannedStockOut}
          >
            <p
              className="muted"
              style={{ margin: "0 0 6px", fontSize: "0.78rem", lineHeight: 1.25 }}
            >
              {plannedPrefillDate ? (
                <>
                  No planned list saved yet — pre-filled from last Stock Out on{" "}
                  <strong>{formatDateKolkata(plannedPrefillDate)}</strong>. Edit and save below.
                </>
              ) : (
                "Register items below to pre-fill by default when registering Stock Out from Diet Chart. Edit, add, or remove items anytime."
              )}
            </p>
            {plannedError && (
              <p className="error" style={{ margin: "0 0 6px", fontSize: "0.82rem" }}>
                {plannedError}
              </p>
            )}
            {!plannedRows.some((r) => Boolean(r.itemId)) && copyableRecipeGroups.total > 0 ? (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "6px",
                  flexWrap: "wrap",
                  marginBottom: "8px",
                  padding: "6px 8px",
                  borderRadius: "8px",
                  border: "1px solid var(--line)",
                  background: "var(--soft, rgba(148, 163, 184, 0.08))",
                }}
              >
                <select
                  aria-label="Copy items from similar recipe"
                  value={copySourceRecipe}
                  disabled={plannedSaving || copyingFromRecipe}
                  onChange={(ev) => setCopySourceRecipe(ev.target.value)}
                  style={{ flex: "1 1 220px", minWidth: 0 }}
                >
                  <option value="">Copy items from similar recipe…</option>
                  {copyableRecipeGroups.similar.length > 0 ? (
                    <optgroup label="Similar Recipes">
                      {copyableRecipeGroups.similar.map((r) => (
                        <option key={r.name} value={r.name}>
                          {r.name} ({r.hasPlannedStockOut ? "Planned" : "Stock Out"})
                        </option>
                      ))}
                    </optgroup>
                  ) : null}
                  {copyableRecipeGroups.others.length > 0 ? (
                    <optgroup label="Other Recipes with Stock Out">
                      {copyableRecipeGroups.others.map((r) => (
                        <option key={r.name} value={r.name}>
                          {r.name} ({r.hasPlannedStockOut ? "Planned" : "Stock Out"})
                        </option>
                      ))}
                    </optgroup>
                  ) : null}
                </select>
                <button
                  type="button"
                  className="secondary"
                  disabled={!copySourceRecipe || plannedSaving || copyingFromRecipe}
                  onClick={() => void copyPlannedFromRecipe()}
                >
                  <Copy size={14} /> {copyingFromRecipe ? "Copying…" : "Copy Items"}
                </button>
              </div>
            ) : null}
            <div className="table-scroll">
              <table className="data-table fc-batch-inv-table">
                <thead>
                  <tr>
                    <th>
                      Item <RequiredStar show={plannedRows.some((r) => Boolean(r.itemId))} />
                    </th>
                    <th style={{ width: "74px" }}>
                      Qty <RequiredStar show={plannedRows.some((r) => Boolean(r.itemId))} />
                    </th>
                    <th style={{ width: "92px" }}>Unit</th>
                    <th style={{ width: "30px" }} />
                  </tr>
                </thead>
                <tbody>
                  {plannedRows.map((row) => {
                    const invCats = plannedCategories.filter((c) => c.show_in_inventory !== false);
                    const recipeMarked = invCats.filter((c) => c.is_recipe_category === true);
                    const baseCats = recipeMarked.length > 0 ? recipeMarked : invCats;
                    const extraCatIds = new Set(
                      plannedRows.map((r) => String(r.categoryId || "")).filter(Boolean),
                    );
                    const visibleCats = invCats.filter(
                      (c) =>
                        baseCats.some((b) => String(b.id) === String(c.id)) ||
                        extraCatIds.has(String(c.id)),
                    );
                    return (
                      <tr key={row.key}>
                        <td>
                          <select
                            ref={(el) => {
                              if (el) plannedItemSelectRefs.current[row.key] = el;
                              else delete plannedItemSelectRefs.current[row.key];
                            }}
                            required={Boolean(row.quantity)}
                            aria-label="Item"
                            value={row.itemId}
                            onChange={(ev) => {
                              const nextItemId = ev.target.value;
                              const matchedCat = visibleCats.find((c) =>
                                (plannedItemsByCat[String(c.id)] || []).some(
                                  (it) => String(it.id) === String(nextItemId),
                                ),
                              );
                              const catItems = matchedCat
                                ? plannedItemsByCat[String(matchedCat.id)] || []
                                : Object.values(plannedItemsByCat).flat();
                              const matched = catItems.find(
                                (it) => String(it.id) === String(nextItemId),
                              );
                              const statusBal = nextItemId
                                ? stockStatusByItemId?.[String(nextItemId)]
                                : null;
                              let autoUnitId = "";
                              if (
                                statusBal?.unitId &&
                                plannedUnits.some((u) => String(u.id) === String(statusBal.unitId))
                              ) {
                                autoUnitId = String(statusBal.unitId);
                              } else if (statusBal?.unitName) {
                                const normName = String(statusBal.unitName).trim().toLowerCase();
                                const foundUnit = plannedUnits.find(
                                  (u) =>
                                    String(u.name || "")
                                      .trim()
                                      .toLowerCase() === normName,
                                );
                                if (foundUnit) autoUnitId = String(foundUnit.id);
                              }
                              if (!autoUnitId && matched?.unit_id) {
                                autoUnitId = String(matched.unit_id);
                              }
                              setPlannedRows((prev) =>
                                prev.map((r) =>
                                  r.key === row.key
                                    ? {
                                        ...r,
                                        itemId: nextItemId,
                                        categoryId: matchedCat
                                          ? String(matchedCat.id)
                                          : matched?.category_id
                                            ? String(matched.category_id)
                                            : r.categoryId,
                                        unitId: nextItemId ? autoUnitId || r.unitId : "",
                                      }
                                    : r,
                                ),
                              );
                            }}
                          >
                            <option value="">Select item</option>
                            {visibleCats.map((cat) => {
                              const catItems = plannedItemsByCat[String(cat.id)] || [];
                              if (!catItems.length) return null;
                              return (
                                <optgroup key={cat.id} label={cat.name}>
                                  {catItems.map((it) => (
                                    <option key={it.id} value={it.id}>
                                      {it.name}
                                    </option>
                                  ))}
                                </optgroup>
                              );
                            })}
                          </select>
                        </td>
                        <td>
                          <input
                            type="number"
                            step="0.001"
                            min="0.001"
                            required={Boolean(row.itemId)}
                            aria-label="Quantity"
                            value={row.quantity}
                            onChange={(ev) => {
                              const val = ev.target.value;
                              setPlannedRows((prev) =>
                                prev.map((r) => (r.key === row.key ? { ...r, quantity: val } : r)),
                              );
                            }}
                          />
                        </td>
                        <td>
                          <select
                            aria-label="Unit"
                            value={row.unitId}
                            onChange={(ev) => {
                              const val = ev.target.value;
                              setPlannedRows((prev) =>
                                prev.map((r) => (r.key === row.key ? { ...r, unitId: val } : r)),
                              );
                            }}
                          >
                            <option value="">Unit</option>
                            {plannedUnits.map((u) => (
                              <option key={u.id} value={u.id}>
                                {u.name}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="icon-button danger-soft"
                            title="Remove row"
                            aria-label="Remove row"
                            onClick={() =>
                              setPlannedRows((prev) =>
                                prev.length <= 1
                                  ? [
                                      {
                                        ...prev[0],
                                        categoryId: "",
                                        itemId: "",
                                        quantity: "",
                                        unitId: "",
                                      },
                                    ]
                                  : prev.filter((r) => r.key !== row.key),
                              )
                            }
                          >
                            <Trash2 size={15} />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "6px",
                marginTop: "6px",
                flexWrap: "wrap",
              }}
            >
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  const newKey = `plan-${Date.now()}-${plannedRows.length}`;
                  flushSync(() => {
                    setPlannedRows((prev) => [
                      ...prev,
                      {
                        key: newKey,
                        categoryId: "",
                        itemId: "",
                        quantity: "",
                        unitId: "",
                      },
                    ]);
                  });
                  const sel = plannedItemSelectRefs.current[newKey];
                  if (sel) {
                    sel.scrollIntoView({ block: "nearest", behavior: "smooth" });
                    sel.focus({ preventScroll: true });
                    if (typeof sel.showPicker === "function") {
                      try {
                        sel.showPicker();
                      } catch {
                        // ignore if browser blocks showPicker
                      }
                    }
                  }
                }}
              >
                <Plus size={14} /> Add Item
              </button>
            </div>
          </form>
        )}
      </Modal>
      <Modal
        open={Boolean(plannedThresholdWarning)}
        title={
          plannedThresholdWarning?.hasOutOfRange ? (
            <span
              style={{ display: "inline-flex", alignItems: "center", gap: "8px", color: "#d97706" }}
            >
              <AlertTriangle size={18} />
              Review Planned Stock Out (Out of Threshold)
            </span>
          ) : (
            `Review Planned Stock Out — ${plannedThresholdWarning?.recipeName || ""}`
          )
        }
        onClose={() => {
          if (!plannedSaving) setPlannedThresholdWarning(null);
        }}
        footer={
          <>
            <button
              type="button"
              className="secondary"
              disabled={plannedSaving}
              onClick={() => setPlannedThresholdWarning(null)}
            >
              Back &amp; Edit
            </button>
            <button
              type="button"
              className="primary"
              disabled={plannedSaving}
              onClick={() =>
                void submitPlannedStockOut(true, Boolean(plannedThresholdWarning?.keepOpen))
              }
            >
              {plannedSaving ? "Saving…" : "Confirm & Save"}
            </button>
          </>
        }
      >
        <p style={{ marginTop: 0, fontSize: "0.85rem" }}>
          Review planned quantities vs. threshold (−20% of min to +20% of max across all recipes’
          actual stock-outs) for <strong>{plannedThresholdWarning?.recipeName}</strong>:
        </p>
        <div className="table-scroll">
          <table className="data-table recipe-last-stockout-table">
            <thead>
              <tr>
                <th>Item</th>
                <th>Planned</th>
                <th>Threshold (−20% Min – +20% Max)</th>
              </tr>
            </thead>
            <tbody>
              {(plannedThresholdWarning?.report || []).map((row) => {
                const showBase =
                  row.plannedBaseQty != null &&
                  row.baseUnit &&
                  String(row.plannedUnit || "")
                    .trim()
                    .toLowerCase() !==
                    String(row.baseUnit || "")
                      .trim()
                      .toLowerCase();
                return (
                  <tr
                    key={row.itemId}
                    style={!row.inRange ? { background: "rgba(217, 119, 6, 0.12)" } : undefined}
                  >
                    <td>
                      <strong>{row.itemName}</strong>
                      {!row.inRange && (
                        <div style={{ fontSize: "0.74rem", color: "#b45309", fontWeight: 600 }}>
                          Outside threshold
                        </div>
                      )}
                    </td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      <strong>
                        {row.plannedQty} {row.plannedUnit}
                      </strong>
                      {showBase && (
                        <div className="muted" style={{ fontSize: "0.74rem" }}>
                          ({row.plannedBaseQty} {row.baseUnit})
                        </div>
                      )}
                    </td>
                    <td style={{ whiteSpace: "nowrap", textAlign: "left" }}>
                      {row.hasHistory ? (
                        <>
                          <strong>
                            {row.minThresholdQty}–{row.maxThresholdQty} {row.unit}
                          </strong>
                          <div className="muted" style={{ fontSize: "0.74rem" }}>
                            Used: {row.minQty}–{row.maxQty} {row.unit} ({row.batchCount})
                          </div>
                        </>
                      ) : (
                        <span className="muted">No actual stock-out history</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Modal>
    </>
  );
}
