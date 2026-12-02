import React from "react";
import Modal from "./Modal";
import { formatDateKolkata } from "../utils/dates";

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
          <p className="muted" style={{ margin: "0 0 12px", fontSize: "0.86rem" }}>
            Last used on <strong>{formatDateKolkata(data.date)}</strong>
            {data.foodTiming ? (
              <>
                {" "}
                for <strong>{data.foodTiming}</strong>
              </>
            ) : null}
          </p>
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Category</th>
                  <th>Amount</th>
                  <th>Location</th>
                </tr>
              </thead>
              <tbody>
                {items.map((it) => (
                  <tr key={it.id}>
                    <td>
                      <strong>{it.itemName}</strong>
                    </td>
                    <td>{it.categoryName}</td>
                    <td>
                      <strong>
                        {it.quantity}
                        {it.unitName ? ` ${it.unitName}` : ""}
                      </strong>
                    </td>
                    <td>{it.locationName || "All"}</td>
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
