/**
 * @file frontend/src/pages/MarketingVsRecipe/MvrRecipeStockModal.jsx
 * @description Recipe ingredient stock breakdown modal for Marketing vs Recipe.
 */

import React from "react";
import Modal from "../../components/Modal/Modal";
import { formatInventoryAmount } from "../../lib/formatters";
import { formatDayHeader } from "./mvrHelpers";

export default function MvrRecipeStockModal({
  selectedRecipeModal,
  setSelectedRecipeModal,
}) {
  return (
      <Modal
        open={Boolean(selectedRecipeModal)}
        title={
          selectedRecipeModal
            ? `${selectedRecipeModal.recipeName} (${formatDayHeader(selectedRecipeModal.date)} · ${selectedRecipeModal.meal})`
            : ""
        }
        onClose={() => setSelectedRecipeModal(null)}
        footer={
          <button type="button" className="secondary" onClick={() => setSelectedRecipeModal(null)}>
            Close
          </button>
        }
      >
        {selectedRecipeModal
          ? (() => {
              const proj = selectedRecipeModal.projection;
              const items = Array.isArray(proj?.items) ? proj.items : [];
              if (!items.length) {
                return (
                  <p className="muted" style={{ margin: 0 }}>
                    {proj?.alreadyDeducted
                      ? "No stock-out items recorded for this recipe."
                      : "No probable stock-out items found for this recipe yet."}
                  </p>
                );
              }
              return (
                <div className="mvr-table-wrap">
                  {proj?.alreadyDeducted ? (
                    <p
                      className="muted"
                      style={{ marginTop: 0, marginBottom: 10, fontSize: "0.85rem" }}
                    >
                      Recorded stock-out list for this recipe.
                    </p>
                  ) : null}
                  <table className="mvr-table">
                    <thead>
                      <tr>
                        <th>Item</th>
                        <th>Stock Out Amount</th>
                        <th>Total Amount in Stock</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((it) => {
                        const outText =
                          Number(it.stockOutAmount) > 0
                            ? formatInventoryAmount(it.stockOutAmount, it.stockOutUnitName)
                            : "—";
                        const totalText = formatInventoryAmount(it.totalInStock, it.stockUnitName);
                        const showProjected =
                          !proj?.alreadyDeducted &&
                          Math.abs(
                            Number(it.projectedInStock || 0) - Number(it.totalInStock || 0),
                          ) > 1e-6;
                        return (
                          <tr key={`${it.itemId}-${it.itemName}`}>
                            <td>
                              <strong
                                style={{
                                  color: it.isEnough ? "#15803d" : "var(--danger)",
                                }}
                              >
                                {it.itemName}
                              </strong>
                            </td>
                            <td>{outText}</td>
                            <td>
                              <div>{totalText}</div>
                              {showProjected ? (
                                <div className="muted" style={{ fontSize: "0.75rem" }}>
                                  Projected at meal:{" "}
                                  {formatInventoryAmount(it.projectedInStock, it.stockUnitName)}
                                </div>
                              ) : null}
                              {!proj?.alreadyDeducted && Number(it.plannedPurchaseAdded || 0) > 0 ? (
                                <div style={{ fontSize: "0.75rem", color: "#15803d" }}>
                                  Incl. to be purchased: +
                                  {formatInventoryAmount(it.plannedPurchaseAdded, it.stockUnitName)}
                                </div>
                              ) : null}
                            </td>
                            <td>
                              <span
                                className={`mvr-status-pill ${
                                  it.isEnough ? "is-purchased" : "is-insufficient"
                                }`}
                              >
                                {it.isEnough ? "Enough" : "Insufficient"}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              );
            })()
          : null}
      </Modal>
  );
}
