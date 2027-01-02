/**
 * @file frontend/src/pages/MarketingList/MarketModeBottomBar.jsx
 * @description Sticky thumb-reachable bottom bar for Market Mode: shows live basket total
 *              in Log Expense mode or smart per-category quick-log buttons in Bought Checklist mode.
 */

import React from "react";
import { ShoppingBag, ShoppingCart, Wallet } from "lucide-react";

export default function MarketModeBottomBar({
  bagMode,
  pendingCount,
  boughtCount,
  bagStats,
  basketStats,
  onCheckoutRows,
}) {
  if (bagMode) {
    return (
      <div className="market-mode-basket-bar is-bag-bar" role="region" aria-label="In bag summary">
        <div className="market-mode-basket-summary">
          <div className="market-mode-basket-label">
            <ShoppingBag size={15} />
            <span>
              In Bag: <strong>{boughtCount}</strong> / {pendingCount}
            </span>
          </div>
          <div className="market-mode-basket-total">₹{bagStats.total.toFixed(2)}</div>
        </div>
        {bagStats.groups.length === 1 ? (
          <button
            type="button"
            className="primary market-mode-checkout-btn"
            onClick={() => void onCheckoutRows(bagStats.groups[0].rows, false)}
          >
            <ShoppingCart size={16} />
            <span>
              Log {bagStats.groups[0].catName} ({bagStats.groups[0].rows.length})
            </span>
          </button>
        ) : bagStats.groups.length > 1 ? (
          <div className="mm-bag-checkout-chips" aria-label="Log in-bag items by category">
            {bagStats.groups.map((g) => (
              <button
                key={g.catKey}
                type="button"
                className="mm-bag-cat-checkout-btn"
                onClick={() => void onCheckoutRows(g.rows, false)}
              >
                <ShoppingCart size={14} />
                <span>
                  Log {g.catName} ({g.rows.length} · ₹{g.total.toFixed(0)})
                </span>
              </button>
            ))}
          </div>
        ) : (
          <button type="button" className="primary market-mode-checkout-btn" disabled>
            <ShoppingBag size={16} />
            <span>Tap items to bag</span>
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="market-mode-basket-bar" role="region" aria-label="Live basket total">
      <div className="market-mode-basket-summary">
        <div className="market-mode-basket-label">
          <Wallet size={15} />
          <span>
            Basket: <strong>{basketStats.checkedCount}</strong> / {pendingCount}
          </span>
        </div>
        <div className="market-mode-basket-total">₹{basketStats.basketTotal.toFixed(2)}</div>
        {basketStats.multiCategory ? (
          <small className="market-mode-basket-hint">
            Select 1 category at a time to log expense
          </small>
        ) : null}
      </div>
      <button
        type="button"
        className="primary market-mode-checkout-btn"
        disabled={basketStats.checkedCount === 0 || basketStats.multiCategory}
        onClick={() => void onCheckoutRows(basketStats.checkedRows, basketStats.multiCategory)}
      >
        <ShoppingCart size={16} />
        <span>Log Expense ({basketStats.checkedCount})</span>
      </button>
    </div>
  );
}
