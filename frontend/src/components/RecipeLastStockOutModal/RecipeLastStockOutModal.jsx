/**
 * @file frontend/src/components/RecipeLastStockOutModal/RecipeLastStockOutModal.jsx
 * @description Shared React UI component for Recipe Last Stock Out Modal.
 * @exports RecipeLastStockOutModal
 */

import React from "react";
import Modal from "../Modal/Modal";
import { formatDateKolkata } from "../../utils/dates";
import { formatInventoryAmount } from "../../lib/inventoryFormat";

export default function RecipeLastStockOutModal({ open, loading, data, recipeName, onClose }) {
  const items = Array.isArray(data?.items) ? data.items : [];
  return (
    <Modal
      open={open}
      title={`Last Stock Out — ${data?.recipeName || recipeName || "Recipe"}`}
      onClose={onClose}
      footer={
        <button type="button" className="primary" onClick={onClose}>
          Close
        </button>
      }
    >
      {loading ? (
        <p className="muted" style={{ margin: 0 }}>
          Loading last stock out items…
        </p>
      ) : !items.length ? (
        <p className="muted" style={{ margin: 0 }}>
          No stock out has been recorded for this recipe yet.
        </p>
      ) : (
        <div>
          <p className="muted" style={{ margin: "0 0 10px", fontSize: "0.86rem" }}>
            Last used on <strong>{formatDateKolkata(data.date)}</strong>
            {data.foodTiming ? (
              <>
                {" "}
                for <strong>{data.foodTiming}</strong>
              </>
            ) : null}
          </p>
          <div className="table-scroll">
            <table className="data-table recipe-last-stockout-table">
              <thead>
                <tr>
                  <th className="recipe-stockout-col-item">Item</th>
                  <th>Amount</th>
                  <th style={{ textAlign: "right" }}>Approx Price</th>
                </tr>
              </thead>
              <tbody>
                {items.map((it) => (
                  <tr key={it.id}>
                    <td className="recipe-stockout-col-item">
                      <div className="recipe-stockout-item-wrap">
                        <strong>{it.itemName}</strong>
                        {it.categoryName ? (
                          <span className="recipe-stockout-cat-badge">{it.categoryName}</span>
                        ) : null}
                      </div>
                    </td>
                    <td>
                      <strong>{formatInventoryAmount(it.quantity, it.unitName)}</strong>
                    </td>
                    <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                      <strong>
                        {it.approxPrice != null ? `₹${Number(it.approxPrice).toFixed(2)}` : "—"}
                      </strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Modal>
  );
}
