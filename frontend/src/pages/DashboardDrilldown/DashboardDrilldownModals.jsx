/**
 * @file frontend/src/pages/DashboardDrilldown/DashboardDrilldownModals.jsx
 * @description Related marketing items, comment, and survivor share breakdown modals for Dashboard Drilldown.
 */

import React from "react";
import Modal from "../../components/Modal/Modal";
import { money } from "../../lib/formatters";
import { dateValue } from "./drilldownHelpers";

export default function DashboardDrilldownModals({
  marketingItemsModalRow,
  setMarketingItemsModalRow,
  commentModalRow,
  setCommentModalRow,
  shareModalRow,
  setShareModalRow,
}) {
  return (
    <>
      <Modal
        open={Boolean(marketingItemsModalRow)}
        title="Related Marketing List Items"
        onClose={() => setMarketingItemsModalRow(null)}
        footer={
          <button type="button" className="primary" onClick={() => setMarketingItemsModalRow(null)}>
            Close
          </button>
        }
      >
        {marketingItemsModalRow
          ? (() => {
              const items = Array.isArray(marketingItemsModalRow.marketing_items)
                ? marketingItemsModalRow.marketing_items
                : [];
              const expenseLabel =
                marketingItemsModalRow.item ||
                marketingItemsModalRow.category ||
                `Expense #${marketingItemsModalRow.expense_id || marketingItemsModalRow.id || ""}`;
              return (
                <div style={{ display: "grid", gap: "12px" }}>
                  <div
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      gap: "6px 12px",
                      fontSize: "0.85rem",
                      padding: "10px 12px",
                      borderRadius: "10px",
                      background: "rgba(23, 105, 170, 0.08)",
                      border: "1px solid var(--border, rgba(127,127,127,0.18))",
                    }}
                  >
                    <strong>{expenseLabel}</strong>
                    {marketingItemsModalRow.expense_date ? (
                      <span style={{ opacity: 0.8 }}>
                        {dateValue(marketingItemsModalRow.expense_date)}
                      </span>
                    ) : null}
                    {(marketingItemsModalRow.expense_amount ?? marketingItemsModalRow.total_cost) !=
                    null ? (
                      <strong style={{ marginLeft: "auto" }}>
                        {money(
                          marketingItemsModalRow.expense_amount ??
                            marketingItemsModalRow.total_cost,
                        )}
                      </strong>
                    ) : null}
                  </div>

                  {items.length === 0 ? (
                    <div
                      style={{
                        padding: "20px 14px",
                        textAlign: "center",
                        fontSize: "0.9rem",
                        opacity: 0.75,
                        border: "1px dashed var(--border, rgba(127,127,127,0.3))",
                        borderRadius: "10px",
                      }}
                    >
                      No marketing list items are linked to this expense.
                    </div>
                  ) : (
                    <div style={{ display: "grid", gap: "8px" }}>
                      {items.map((it, idx) => {
                        const qty =
                          it.quantity != null && it.quantity !== ""
                            ? `${Number(it.quantity)}${it.unitName ? ` ${it.unitName}` : ""}`
                            : "";
                        const purchasedQty =
                          it.purchasedQuantity != null && it.purchasedQuantity !== ""
                            ? `${Number(it.purchasedQuantity)}${it.purchasedUnitName ? ` ${it.purchasedUnitName}` : ""}`
                            : "";
                        return (
                          <div
                            key={it.id || `${it.itemName}-${idx}`}
                            style={{
                              padding: "10px 12px",
                              borderRadius: "10px",
                              border: "1px solid var(--border, rgba(127,127,127,0.2))",
                              display: "grid",
                              gap: "4px",
                            }}
                          >
                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "space-between",
                                gap: "8px",
                              }}
                            >
                              <strong style={{ fontSize: "0.94rem" }}>
                                {it.itemName || "Unnamed item"}
                              </strong>
                              {it.status ? (
                                <span
                                  style={{
                                    fontSize: "0.72rem",
                                    fontWeight: 700,
                                    textTransform: "capitalize",
                                    padding: "2px 8px",
                                    borderRadius: "999px",
                                    background:
                                      it.status === "purchased"
                                        ? "rgba(22, 163, 74, 0.14)"
                                        : "rgba(245, 158, 11, 0.16)",
                                    color: it.status === "purchased" ? "#15803d" : "#b45309",
                                    whiteSpace: "nowrap",
                                  }}
                                >
                                  {it.status}
                                </span>
                              ) : null}
                            </div>
                            <div
                              style={{
                                display: "flex",
                                flexWrap: "wrap",
                                gap: "4px 12px",
                                fontSize: "0.82rem",
                                opacity: 0.85,
                              }}
                            >
                              {it.categoryName ? <span>{it.categoryName}</span> : null}
                              {qty ? <span>Planned: {qty}</span> : null}
                              {purchasedQty ? <span>Purchased: {purchasedQty}</span> : null}
                              {it.approximateCost != null && it.approximateCost !== "" ? (
                                <span>Est: ₹{Number(it.approximateCost).toFixed(2)}</span>
                              ) : null}
                              {items.length === 1 &&
                              it.expensePrice != null &&
                              it.expensePrice !== "" ? (
                                <span>Actual: ₹{Number(it.expensePrice).toFixed(2)}</span>
                              ) : null}
                              {it.purchaseDate ? <span>Date: {it.purchaseDate}</span> : null}
                              {it.locationName ? <span>{it.locationName}</span> : null}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })()
          : null}
      </Modal>

      <Modal
        open={Boolean(commentModalRow)}
        title="Comment"
        onClose={() => setCommentModalRow(null)}
        footer={
          <button type="button" className="primary" onClick={() => setCommentModalRow(null)}>
            Close
          </button>
        }
      >
        {commentModalRow ? (
          <div style={{ display: "grid", gap: "10px" }}>
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: "6px 12px",
                fontSize: "0.84rem",
                opacity: 0.8,
              }}
            >
              <strong>
                {commentModalRow.item ||
                  commentModalRow.category ||
                  `Expense #${commentModalRow.expense_id || commentModalRow.id || ""}`}
              </strong>
              {commentModalRow.expense_date ? (
                <span>{dateValue(commentModalRow.expense_date)}</span>
              ) : null}
            </div>
            <div
              style={{
                padding: "12px 14px",
                borderRadius: "10px",
                background: "rgba(23, 105, 170, 0.08)",
                border: "1px solid var(--border, rgba(127,127,127,0.2))",
                whiteSpace: "pre-wrap",
                lineHeight: 1.55,
                fontSize: "0.93rem",
                overflowWrap: "anywhere",
              }}
            >
              {String(commentModalRow.comment || "").trim()}
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(shareModalRow)}
        title="Expense Shares"
        onClose={() => setShareModalRow(null)}
        footer={
          <button type="button" className="primary" onClick={() => setShareModalRow(null)}>
            Close
          </button>
        }
      >
        {shareModalRow
          ? (() => {
              const rowTotalCost = Number(
                shareModalRow.total_cost ?? shareModalRow.expense_amount ?? 0,
              );
              let entries = [];
              if (shareModalRow.share_price != null) {
                const amount = Number(shareModalRow.share_price);
                const pct =
                  Number.isFinite(amount) && rowTotalCost > 0
                    ? (amount / rowTotalCost) * 100
                    : null;
                entries = [
                  {
                    name: shareModalRow.survivor || "Survivor",
                    amount,
                    pct,
                  },
                ];
              } else {
                const raw = String(shareModalRow.share ?? "").trim();
                const lines = raw
                  ? raw
                      .replace(/,\s*(?=[^,\n]+:\s*₹)/g, "\n")
                      .split(/\r?\n/)
                      .map((l) => l.trim())
                      .filter(Boolean)
                  : [];
                entries = lines.map((line) => {
                  const m = line.match(/^(.+?):\s*₹?\s*([\d.,]+)(?:\s*\(([\d.,]+)\s*%\))?\s*$/);
                  if (m) {
                    const amount = Number(m[2].replace(/,/g, ""));
                    const pct =
                      m[3] != null && m[3] !== ""
                        ? Number(m[3].replace(/,/g, ""))
                        : Number.isFinite(amount) && rowTotalCost > 0
                          ? (amount / rowTotalCost) * 100
                          : null;
                    return { name: m[1].trim(), amount, pct };
                  }
                  return { name: line, amount: null, pct: null };
                });
              }
              const total = entries.reduce(
                (sum, e) => sum + (Number.isFinite(e.amount) ? e.amount : 0),
                0,
              );
              const totalPct = entries.reduce(
                (sum, e) => sum + (Number.isFinite(e.pct) ? e.pct : 0),
                0,
              );
              const allAmt = entries.every((e) => Number.isFinite(e.amount));
              const allPct = entries.every((e) => Number.isFinite(e.pct));
              return (
                <div style={{ display: "grid", gap: "12px" }}>
                  <div
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      gap: "6px 12px",
                      fontSize: "0.84rem",
                      opacity: 0.85,
                    }}
                  >
                    <strong>
                      {shareModalRow.item ||
                        shareModalRow.category ||
                        `Expense #${shareModalRow.expense_id || shareModalRow.id || ""}`}
                    </strong>
                    {shareModalRow.expense_date ? (
                      <span>{dateValue(shareModalRow.expense_date)}</span>
                    ) : null}
                  </div>
                  <div className="table-scroll">
                    <table className="data-table" style={{ width: "100%" }}>
                      <thead>
                        <tr>
                          <th>Survivor</th>
                          <th className="number-cell">Amount</th>
                          <th className="number-cell">%</th>
                        </tr>
                      </thead>
                      <tbody>
                        {entries.map((e, idx) => (
                          <tr key={`${e.name}-${idx}`}>
                            <td>{e.name}</td>
                            <td className="number-cell">
                              {Number.isFinite(e.amount) ? money(e.amount) : "—"}
                            </td>
                            <td className="number-cell">
                              {Number.isFinite(e.pct) ? `${e.pct.toFixed(2)}%` : "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      {entries.length > 1 && allAmt ? (
                        <tfoot>
                          <tr>
                            <th>Total</th>
                            <th className="number-cell">{money(total)}</th>
                            <th className="number-cell">
                              {allPct ? `${totalPct.toFixed(2)}%` : "—"}
                            </th>
                          </tr>
                        </tfoot>
                      ) : null}
                    </table>
                  </div>
                </div>
              );
            })()
          : null}
      </Modal>
    </>
  );
}
