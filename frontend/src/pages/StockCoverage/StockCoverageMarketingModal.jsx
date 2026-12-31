/**
 * @file frontend/src/pages/StockCoverage/StockCoverageMarketingModal.jsx
 * @description Add-to-Marketing-List modal with schedule navigation and approximate cost estimation.
 */

import React from "react";
import { ChevronLeft, ChevronRight, ShoppingCart, X } from "lucide-react";
import {
  calculateApproximateCostFromHistory,
  formatMarketingWeekdays,
  getNextMarketingDate,
  getPrevMarketingDate,
} from "../../lib/marketingSchedule";
import { fmtLongDate, fmtQty } from "./stockCoverageHelpers";

export default function StockCoverageMarketingModal({
  getWeekdaysForLocation,
  handleSubmitMarketingModal,
  locationId,
  locations,
  marketingHistoryRows,
  marketingModal,
  marketingSaving,
  metaCategories,
  metaUnits,
  selectedLocationName,
  setMarketingModal,
}) {
  return (
    <>
      {marketingModal
        ? (() => {
            const locWeekdays = getWeekdaysForLocation(marketingModal.locationId);
            const prevDate = getPrevMarketingDate(marketingModal.purchaseDate, locWeekdays);
            const nextDate = getNextMarketingDate(marketingModal.purchaseDate, locWeekdays);
            const chosenLoc = locations.find(
              (l) => String(l.id) === String(marketingModal.locationId),
            );
            return (
              <div
                className="diet-modal-backdrop"
                role="dialog"
                aria-modal="true"
                aria-label={`Add ${marketingModal.item?.itemName || "item"} to Marketing List`}
                onClick={() => !marketingSaving && setMarketingModal(null)}
              >
                <div
                  className="diet-modal"
                  style={{ maxWidth: "460px", width: "94vw" }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <header>
                    <div>
                      <h3 style={{ margin: 0 }}>Add to Marketing List</h3>
                      <div className="diet-muted" style={{ fontSize: "0.82rem", marginTop: "2px" }}>
                        {marketingModal.item?.itemName}
                        {marketingModal.item?.overallStatus === "shortfall"
                          ? ` · Final bal ${fmtQty(marketingModal.item?.finalBalance)}`
                          : ""}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="icon-button"
                      aria-label="Close"
                      disabled={marketingSaving}
                      onClick={() => setMarketingModal(null)}
                    >
                      <X size={18} />
                    </button>
                  </header>

                  <form onSubmit={handleSubmitMarketingModal} className="cov-mkt-form">
                    <div className="cov-mkt-readonly-wrap">
                      <div className="cov-mkt-readonly-grid">
                        <div className="cov-mkt-field">
                          <span>Location</span>
                          <div className="cov-mkt-readonly-box">
                            {chosenLoc?.name || selectedLocationName || "—"}
                          </div>
                        </div>
                        <div className="cov-mkt-field">
                          <span>Category</span>
                          {marketingModal.categoryName || marketingModal.categoryLoading ? (
                            <div className="cov-mkt-readonly-box">
                              {marketingModal.categoryName || "Loading…"}
                            </div>
                          ) : (
                            <select
                              value={marketingModal.categoryId || ""}
                              onChange={(e) => {
                                const nextCatId = e.target.value;
                                const nextCatName =
                                  metaCategories.find((c) => String(c.id) === String(nextCatId))
                                    ?.name || "";
                                setMarketingModal((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        categoryId: nextCatId,
                                        categoryName: nextCatName,
                                      }
                                    : prev,
                                );
                              }}
                            >
                              <option value="">Select category…</option>
                              {metaCategories.map((c) => (
                                <option key={c.id} value={String(c.id)}>
                                  {c.name}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      </div>
                      <small className="diet-muted cov-mkt-days-hint">
                        Marketing days:{" "}
                        {locWeekdays.length
                          ? formatMarketingWeekdays(locWeekdays)
                          : "Not set (stepping daily)"}
                      </small>
                    </div>

                    <div className="cov-mkt-field">
                      <span>Marketing Date</span>
                      <div className="cov-mkt-date-stepper">
                        <button
                          type="button"
                          className="cov-mkt-shift-btn"
                          disabled={!prevDate || marketingSaving}
                          onClick={() =>
                            prevDate &&
                            setMarketingModal((prev) =>
                              prev ? { ...prev, purchaseDate: prevDate } : prev,
                            )
                          }
                          title={
                            prevDate
                              ? `Shift to previous marketing date (${fmtLongDate(prevDate)})`
                              : "Already at the earliest allowed marketing date"
                          }
                        >
                          <ChevronLeft size={16} />
                          <span>Prev</span>
                        </button>
                        <div className="cov-mkt-date-display">
                          <strong>{fmtLongDate(marketingModal.purchaseDate)}</strong>
                          <span>{marketingModal.purchaseDate}</span>
                        </div>
                        <button
                          type="button"
                          className="cov-mkt-shift-btn"
                          disabled={marketingSaving}
                          onClick={() =>
                            setMarketingModal((prev) =>
                              prev ? { ...prev, purchaseDate: nextDate } : prev,
                            )
                          }
                          title={`Shift to next marketing date (${fmtLongDate(nextDate)})`}
                        >
                          <span>Next</span>
                          <ChevronRight size={16} />
                        </button>
                      </div>
                    </div>

                    <div className="cov-mkt-qty-row">
                      <label className="cov-mkt-field">
                        <span>Quantity</span>
                        <input
                          type="number"
                          step="any"
                          min="0"
                          value={marketingModal.quantity}
                          onChange={(e) => {
                            const nextQty = e.target.value;
                            setMarketingModal((prev) => {
                              if (!prev) return prev;
                              const est = calculateApproximateCostFromHistory(
                                {
                                  itemId: prev.item?.itemId || "",
                                  itemName: prev.item?.itemName || "",
                                  quantity: nextQty,
                                  unitId: prev.unitId,
                                },
                                marketingHistoryRows,
                                metaUnits,
                              );
                              return {
                                ...prev,
                                quantity: nextQty,
                                price: est.value || prev.price,
                                priceHint: est.hint || prev.priceHint,
                              };
                            });
                          }}
                        />
                      </label>
                      <label className="cov-mkt-field">
                        <span>Unit</span>
                        <select
                          value={marketingModal.unitId}
                          onChange={(e) => {
                            const nextUnitId = e.target.value;
                            setMarketingModal((prev) => {
                              if (!prev) return prev;
                              const est = calculateApproximateCostFromHistory(
                                {
                                  itemId: prev.item?.itemId || "",
                                  itemName: prev.item?.itemName || "",
                                  quantity: prev.quantity,
                                  unitId: nextUnitId,
                                },
                                marketingHistoryRows,
                                metaUnits,
                              );
                              return {
                                ...prev,
                                unitId: nextUnitId,
                                price: est.value || prev.price,
                                priceHint: est.hint || prev.priceHint,
                              };
                            });
                          }}
                        >
                          <option value="">
                            {marketingModal.unitLabel
                              ? `Default (${marketingModal.unitLabel})`
                              : "Unit"}
                          </option>
                          {metaUnits.map((u) => (
                            <option key={u.id} value={String(u.id)}>
                              {u.name}
                              {u.symbol ? ` (${u.symbol})` : ""}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    <label className="cov-mkt-field">
                      <span>Price (₹)</span>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="0.00"
                        value={marketingModal.price}
                        onChange={(e) =>
                          setMarketingModal((prev) =>
                            prev
                              ? { ...prev, price: e.target.value, priceHint: "Edited manually" }
                              : prev,
                          )
                        }
                      />
                      {marketingModal.priceHint ? (
                        <small className="diet-muted">{marketingModal.priceHint}</small>
                      ) : null}
                    </label>

                    <div className="cov-mkt-actions">
                      <button
                        type="button"
                        className="cov-refresh-btn"
                        disabled={marketingSaving}
                        onClick={() => setMarketingModal(null)}
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="cov-mkt-submit-btn"
                        disabled={marketingSaving || !marketingModal.categoryId}
                      >
                        <ShoppingCart size={15} />
                        <span>{marketingSaving ? "Adding…" : "Add to Marketing List"}</span>
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            );
          })()
        : null}
    </>
  );
}
