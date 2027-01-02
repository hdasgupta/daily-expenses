/**
 * @file frontend/src/pages/MarketingList/MarketBoughtChecklistBar.jsx
 * @description Thumb-friendly 2-tab switcher (Bought Checklist first, Log Expense second),
 *              live shopping progress bar, and To Buy / In Bag filter tabs for Market Mode.
 */

import React from "react";
import { RotateCcw, ShoppingBag, ShoppingCart } from "lucide-react";
import { triggerHaptic } from "../../lib/haptics";

export default function MarketBoughtChecklistBar({
  enabled,
  onSelectMode,
  filter,
  onChangeFilter,
  totalPending,
  boughtCount,
  boughtTotal,
  onClearBought,
}) {
  const toBuyCount = Math.max(0, totalPending - boughtCount);
  const pct = totalPending > 0 ? Math.round((boughtCount / totalPending) * 100) : 0;

  return (
    <div className="mm-bag-panel">
      <div className="mm-mode-tabs" role="tablist" aria-label="Market mode tabs">
        <button
          type="button"
          role="tab"
          aria-selected={enabled}
          className={`mm-mode-tab is-bag${enabled ? " is-active" : ""}`}
          onClick={() => {
            if (enabled) return;
            triggerHaptic("light");
            onSelectMode(true);
          }}
        >
          <ShoppingBag size={16} aria-hidden="true" />
          <span className="mm-mode-tab-label">Bought Checklist</span>
          {boughtCount > 0 && <span className="mm-mode-tab-badge">{boughtCount}</span>}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={!enabled}
          className={`mm-mode-tab is-expense${!enabled ? " is-active" : ""}`}
          onClick={() => {
            if (!enabled) return;
            triggerHaptic("light");
            onSelectMode(false);
          }}
        >
          <ShoppingCart size={16} aria-hidden="true" />
          <span className="mm-mode-tab-label">Log Expense</span>
        </button>
      </div>

      {enabled && (
        <div className="mm-bag-dashboard">
          <div className="mm-bag-progress-head">
            <div className="mm-bag-progress-label">
              <strong>
                {boughtCount} / {totalPending}
              </strong>{" "}
              <span>in bag</span>
              {boughtTotal > 0 ? (
                <span className="mm-bag-est-total">· Est. ₹{boughtTotal.toFixed(2)}</span>
              ) : null}
            </div>
            <div className="mm-bag-progress-actions">
              <span className="mm-bag-pct">{pct}%</span>
              {boughtCount > 0 && (
                <button
                  type="button"
                  className="mm-bag-clear-btn"
                  onClick={() => {
                    triggerHaptic("light");
                    onClearBought();
                  }}
                >
                  <RotateCcw size={13} />
                  <span>Reset</span>
                </button>
              )}
            </div>
          </div>

          <div
            className="mm-bag-progress-track"
            role="progressbar"
            aria-valuenow={pct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Bought checklist progress"
          >
            <div
              className={`mm-bag-progress-fill${pct === 100 ? " is-complete" : ""}`}
              style={{ width: `${pct}%` }}
            />
          </div>

          <div className="mm-bag-filter-row" role="tablist" aria-label="Filter checklist items">
            <button
              type="button"
              role="tab"
              aria-selected={filter === "all"}
              className={`mm-bag-filter-pill${filter === "all" ? " is-active" : ""}`}
              onClick={() => {
                triggerHaptic("light");
                onChangeFilter("all");
              }}
            >
              All ({totalPending})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filter === "to-buy"}
              className={`mm-bag-filter-pill${filter === "to-buy" ? " is-active" : ""}`}
              onClick={() => {
                triggerHaptic("light");
                onChangeFilter("to-buy");
              }}
            >
              To Buy ({toBuyCount})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filter === "in-bag"}
              className={`mm-bag-filter-pill${filter === "in-bag" ? " is-active" : ""}`}
              onClick={() => {
                triggerHaptic("light");
                onChangeFilter("in-bag");
              }}
            >
              In Bag ({boughtCount})
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
