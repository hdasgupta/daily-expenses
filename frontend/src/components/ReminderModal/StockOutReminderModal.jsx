/**
 * @file frontend/src/components/ReminderModal/StockOutReminderModal.jsx
 * @description Daily stock-out, marketing list, pinned low-stock, and no-recipe reminder modal.
 */

import React from "react";
import {
  AlertTriangle,
  Bell,
  Calendar,
  CalendarX2,
  Check,
  Clock,
  MapPin,
  ShoppingCart,
  UtensilsCrossed,
} from "lucide-react";
import Modal from "../Modal/Modal";
import {
  formatQtyUnit,
  formatReadableDate,
  formatReadableDateWithWeekday,
} from "./reminderModalHelpers";

export default function StockOutReminderModal({
  stockOutReminder,
  title,
  dismiss,
  notifPerm,
  handleEnableNotifications,
  hasMissingMeals,
  missingMeals,
  hasMarketingPending,
  marketingItems,
  hasPinnedLowStock,
  pinnedLowStockItems,
  hasNoRecipe,
  noRecipeDates,
  isManagerOrAdmin,
  markSectionRead,
  navigate,
}) {
  return (
    <Modal
      open={Boolean(stockOutReminder)}
      title={title}
      onClose={dismiss}
      footer={
        <div
          style={{
            display: "flex",
            gap: "8px",
            alignItems: "center",
            flexWrap: "wrap",
            justifyContent: "flex-end",
            width: "100%",
          }}
        >
          {notifPerm === "default" ? (
            <button
              type="button"
              className="secondary"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                whiteSpace: "nowrap",
              }}
              onClick={handleEnableNotifications}
            >
              <Bell size={14} />
              <span>Enable alerts</span>
            </button>
          ) : null}
          <button type="button" className="primary sorm-close-btn" onClick={dismiss}>
            Got it
          </button>
        </div>
      }
    >
      {stockOutReminder ? (
        <div className="sorm-container">
          <div className="sorm-meta-bar">
            {stockOutReminder.locationName ? (
              <span className="sorm-meta-pill">
                <MapPin size={13} />
                <span>{stockOutReminder.locationName}</span>
              </span>
            ) : null}
            <span className="sorm-meta-pill">
              <Calendar size={13} />
              <span>{formatReadableDate(stockOutReminder.today)}</span>
            </span>
          </div>

          {hasMissingMeals ? (
            <section className="sorm-section is-diet">
              <header className="sorm-section-head">
                <div className="sorm-section-title">
                  <span className="sorm-icon-badge is-diet">
                    <UtensilsCrossed size={15} />
                  </span>
                  <div>
                    <h3>Stock Out</h3>
                    <p>Missing today&apos;s entries</p>
                  </div>
                </div>
                <div className="sorm-section-actions">
                  <span className="sorm-count-pill is-diet">{missingMeals.length}</span>
                  <button
                    type="button"
                    className="sorm-open-btn is-diet"
                    onClick={() => {
                      dismiss();
                      navigate("/diet-chart");
                    }}
                  >
                    Open
                  </button>
                </div>
              </header>
              <div className="sorm-list">
                {missingMeals.map((item) => (
                  <div className="sorm-meal-card" key={item.meal}>
                    <div className="sorm-meal-card-top">
                      <span className="sorm-meal-tag">{item.meal}</span>
                      {item.reminderTimeLabel ? (
                        <span className="sorm-time-chip">From {item.reminderTimeLabel}</span>
                      ) : null}
                    </div>
                    {item.missingRecipes?.length ? (
                      <div className="sorm-recipe-chips">
                        {item.missingRecipes.map((recName, idx) => (
                          <span className="sorm-recipe-chip" key={`${item.meal}-${recName}-${idx}`}>
                            {recName}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="sorm-empty-note">No entries yet</p>
                    )}
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {hasMarketingPending ? (
            <section className="sorm-section is-marketing">
              <header className="sorm-section-head">
                <div className="sorm-section-title">
                  <span className="sorm-icon-badge is-marketing">
                    <ShoppingCart size={15} />
                  </span>
                  <div>
                    <h3>Marketing</h3>
                    <p>
                      Pending purchase
                      {stockOutReminder.marketingReminder?.reminderTimeLabel
                        ? ` · From ${stockOutReminder.marketingReminder.reminderTimeLabel}`
                        : ""}
                    </p>
                  </div>
                </div>
                <div className="sorm-section-actions">
                  <span className="sorm-count-pill is-marketing">{marketingItems.length}</span>
                  <button
                    type="button"
                    className="sorm-open-btn is-marketing"
                    onClick={() => {
                      dismiss();
                      navigate("/marketing-list");
                    }}
                  >
                    Open
                  </button>
                </div>
              </header>
              <div className="sorm-list">
                {marketingItems.map((item, idx) => {
                  const qtyLabel = formatQtyUnit(item.quantity, item.unitName);
                  return (
                    <div className="sorm-item-row" key={item.id || `${item.itemName}-${idx}`}>
                      <span className="sorm-item-name">{item.itemName}</span>
                      {qtyLabel ? (
                        <span className="sorm-qty-pill">{qtyLabel}</span>
                      ) : (
                        <span className="sorm-status-pill is-pending">Pending</span>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          ) : null}

          {hasPinnedLowStock ? (
            <section className="sorm-section is-stock">
              <header className="sorm-section-head">
                <div className="sorm-section-title">
                  <span className="sorm-icon-badge is-stock">
                    <AlertTriangle size={15} />
                  </span>
                  <div>
                    <h3>Low Stock</h3>
                    <p>
                      Needs restock
                      {stockOutReminder.pinnedLowStockReminder?.reminderTimeLabel
                        ? ` · From ${stockOutReminder.pinnedLowStockReminder.reminderTimeLabel}`
                        : ""}
                    </p>
                  </div>
                </div>
                <div className="sorm-section-actions">
                  <span className="sorm-count-pill is-stock">{pinnedLowStockItems.length}</span>
                  {isManagerOrAdmin ? (
                    <button
                      type="button"
                      className="sorm-open-btn is-stock"
                      onClick={() => {
                        dismiss();
                        navigate("/inventory");
                      }}
                    >
                      Open
                    </button>
                  ) : null}
                </div>
              </header>
              <div className="sorm-list">
                {pinnedLowStockItems.map((item, idx) => {
                  const isOut = item.status === "out_of_stock";
                  return (
                    <div className="sorm-item-row" key={item.id || `${item.itemName}-${idx}`}>
                      <div className="sorm-item-main">
                        <span className="sorm-item-name">{item.itemName}</span>
                        <span className="sorm-item-sub">
                          On hand: {formatQtyUnit(item.quantityOnHand, item.unitName) || "0"}
                          {item.reorderLevel > 0
                            ? ` · Reorder at ${formatQtyUnit(item.reorderLevel, item.unitName)}`
                            : ""}
                        </span>
                      </div>
                      <span className={`sorm-status-pill ${isOut ? "is-out" : "is-low"}`}>
                        {isOut ? "Out" : "Low"}
                      </span>
                    </div>
                  );
                })}
              </div>
              <div className="sorm-section-footer">
                <button
                  type="button"
                  className="sorm-read-btn is-stock"
                  aria-label="Mark Pinned Low & Out of Stock as read"
                  onClick={() => markSectionRead("pinned")}
                >
                  <Check size={14} />
                  <span>Read</span>
                </button>
              </div>
            </section>
          ) : null}

          {hasNoRecipe ? (
            <section className="sorm-section is-no-recipe">
              <header className="sorm-section-head">
                <div className="sorm-section-title">
                  <span className="sorm-icon-badge is-no-recipe">
                    <CalendarX2 size={15} />
                  </span>
                  <div>
                    <h3>No Recipes</h3>
                    <p>
                      Next 7 days
                      {stockOutReminder.noRecipeReminder?.reminderTimeLabel
                        ? ` · From ${stockOutReminder.noRecipeReminder.reminderTimeLabel}`
                        : ""}
                    </p>
                  </div>
                </div>
                <div className="sorm-section-actions">
                  <span className="sorm-count-pill is-no-recipe">{noRecipeDates.length}</span>
                  <button
                    type="button"
                    className="sorm-open-btn is-no-recipe"
                    onClick={() => {
                      dismiss();
                      navigate("/diet-chart");
                    }}
                  >
                    Open
                  </button>
                </div>
              </header>
              <div className="sorm-date-chips">
                {noRecipeDates.map((iso) => (
                  <span className="sorm-date-chip" key={iso}>
                    {formatReadableDateWithWeekday(iso)}
                  </span>
                ))}
              </div>
              <div className="sorm-section-footer">
                <button
                  type="button"
                  className="sorm-read-btn is-no-recipe"
                  aria-label="Mark No Recipes Planned as read"
                  onClick={() => markSectionRead("noRecipe")}
                >
                  <Check size={14} />
                  <span>Read</span>
                </button>
              </div>
            </section>
          ) : null}

          <div className="sorm-hint-footer">
            <Clock size={13} />
            <span>
              Edit times: <strong>Metadata → Reminder Times</strong>
            </span>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
