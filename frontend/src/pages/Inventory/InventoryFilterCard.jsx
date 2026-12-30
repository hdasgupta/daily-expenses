/**
 * @file frontend/src/pages/Inventory/InventoryFilterCard.jsx
 * @description Collapsible filter card for Inventory balances and transactions.
 */

/**
 * @file frontend/src/pages/Inventory/InventorySections.jsx
 * @description Filter card, Stock Balances section, and Transactions section for Inventory.
 */

import React from "react";
import { ChevronDown, ChevronRight, Filter, LocateFixed, PackagePlus, Pin, Plus, RotateCcw, Search, Trash2, Upload } from "lucide-react";
import Pagination from "../../components/Pagination/Pagination";
import { formatLocationOptionLabel, recordLocationSelection } from "../../lib/locationTracker";
import { formatDateKolkata } from "../../utils/dates";
import { SOURCE_LABELS, TXN_LABELS, formatInventoryAmount } from "./inventoryHelpers";


export function InventoryFilterCard(props) {
  const {
    filterCardRef, filtersCollapsed, setFiltersCollapsed, activeTab, locations, locationId,
    setLocationId, globalLocation, userChoseLocationRef, setAutoLocationHint, handleUseGps,
    gpsDetecting, autoLocationHint, filterCategoryId, setFilterCategoryId, categories,
    stockFilter, setStockFilter, balanceSearch, setBalanceSearch, txnType, setTxnType,
    txnSearch, setTxnSearch, fromDate, setFromDate, toDate, setToDate, setBalancePage, setTxnPage,
  } = props;
  return (
      <div className="card" ref={filterCardRef} style={{ marginBottom: 14 }}>
        <button
          type="button"
          className="collapsible-form-toggle"
          aria-expanded={!filtersCollapsed}
          onClick={() => setFiltersCollapsed((v) => !v)}
          style={!filtersCollapsed ? { marginBottom: 10 } : undefined}
        >
          <span className="collapsible-form-toggle-left">
            <span>Filters</span>
          </span>
          {filtersCollapsed ? <ChevronRight size={17} /> : <ChevronDown size={17} />}
        </button>
        {!filtersCollapsed ? (
          <>
            <div className="inventory-subtabs" role="tablist" aria-label="Inventory location tabs">
              {locations.map((loc) => {
                const locKey = String(loc.id);
                return (
                  <button
                    key={loc.id}
                    type="button"
                    role="tab"
                    aria-selected={stockLocationTab === locKey}
                    disabled={globalLocation.isLocked}
                    className={`inventory-subtab-btn${(globalLocation.isLocked ? globalLocation.id : stockLocationTab) === locKey ? " is-active" : ""}`}
                    onClick={() => {
                      if (globalLocation.isLocked) return;
                      setStockLocationTab(locKey);
                      setTxnLocationScope(locKey);
                      setStockPage(1);
                      setTxnPage(1);
                    }}
                  >
                    <span>{loc.name}</span>
                  </button>
                );
              })}
            </div>

            <div className="inventory-stock-cat-bar" style={{ marginBottom: 0 }}>
              <label className="inventory-stock-cat-label">
                <span>Category</span>
                <select
                  value={categoryId}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCategoryId(val);
                    setTxnCategoryId(val);
                    setStockPage(1);
                    setTxnPage(1);
                  }}
                >
                  <option value="">All categories</option>
                  {inventoryCategories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </>
        ) : null}
      </div>
  );
}
