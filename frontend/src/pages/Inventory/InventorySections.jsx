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

export function InventoryBalancesSection(props) {
  return (
      <section
        className="card"
        style={{ touchAction: "pan-y" }}
        onTouchStart={handleSectionTouchStart(
          stockSwipeRef,
          safeStockPage,
          stockPageCount,
          setStockPage,
        )}
        onTouchEnd={handleSectionTouchEnd(
          stockSwipeRef,
          safeStockPage,
          stockPageCount,
          setStockPage,
        )}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: "10px",
          }}
        >
          <h2 style={{ margin: 0 }}>Stock On Hand</h2>
          <span style={{ fontSize: "0.85rem", color: "var(--muted)" }}>
            {loading ? "Loading…" : `${stockTotal} item${stockTotal === 1 ? "" : "s"}`}
          </span>
        </div>

        {summary?.staleExpiryCount > 0 ? (
          <div className="inventory-expiry-alert-banner" role="alert">
            <div className="inventory-expiry-alert-head">
              <AlertTriangle size={16} />
              <strong>
                Expiry Alert: {summary.staleExpiryCount} item
                {summary.staleExpiryCount === 1 ? "" : "s"} in stock for 7+ days without stock-out
              </strong>
            </div>
            {Array.isArray(summary.staleExpiryItems) && summary.staleExpiryItems.length ? (
              <div className="inventory-expiry-alert-chips">
                {summary.staleExpiryItems.slice(0, 8).map((item) => (
                  <span
                    key={item.id}
                    className={`inventory-expiry-chip is-${item.expiry_alert_level || "warning"}`}
                    title={
                      item.last_stock_out_date
                        ? `Last stock-out: ${item.last_stock_out_date} (${item.days_without_stock_out} days ago)`
                        : `No stock-out recorded for ${item.days_without_stock_out} days`
                    }
                  >
                    {item.item_name} · {item.days_without_stock_out}d
                  </span>
                ))}
                {summary.staleExpiryCount > 8 ? (
                  <span className="inventory-expiry-chip is-more">
                    +{summary.staleExpiryCount - 8} more
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="inventory-tabs" role="tablist" aria-label="Stock status tabs">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "all"}
            className={`inventory-tab-btn${activeTab === "all" ? " is-active" : ""}`}
            onClick={() => {
              setActiveTab("all");
              setStockPage(1);
            }}
          >
            <Package size={15} />
            <span>All Stock</span>
            <span className="inventory-tab-count">{summary.totalTracked ?? 0}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "in_stock"}
            className={`inventory-tab-btn${activeTab === "in_stock" ? " is-active" : ""}`}
            onClick={() => {
              setActiveTab("in_stock");
              if (stockSortCol === "status") setStockSortCol("item_name");
              setStockPage(1);
            }}
          >
            <Package size={15} />
            <span>In Stock</span>
            <span className="inventory-tab-count">{summary.inStockCount ?? 0}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "low_stock"}
            className={`inventory-tab-btn${activeTab === "low_stock" ? " is-active" : ""}`}
            onClick={() => {
              setActiveTab("low_stock");
              if (stockSortCol === "status") setStockSortCol("item_name");
              setStockPage(1);
            }}
          >
            <AlertTriangle size={15} />
            <span>Low Stock</span>
            <span className="inventory-tab-count">{summary.lowStockCount ?? 0}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "out_of_stock"}
            className={`inventory-tab-btn${activeTab === "out_of_stock" ? " is-active" : ""}`}
            onClick={() => {
              setActiveTab("out_of_stock");
              if (stockSortCol === "status") setStockSortCol("item_name");
              setStockPage(1);
            }}
          >
            <PackageX size={15} />
            <span>Out of Stock</span>
            <span className="inventory-tab-count">{summary.outOfStockCount ?? 0}</span>
          </button>
        </div>

        <Pagination
          resetKey={activeTab}
          page={safeStockPage}
          setPage={setStockPage}
          total={stockTotal}
          pageSize={effectiveStockPageSize}
          setPageSize={(next) => {
            setStockPageSize(next);
            setStockPage(1);
          }}
          search={stockSearch}
          setSearch={(val) => {
            setStockSearch(val);
            setStockPage(1);
          }}
          sortColumn={stockSortCol}
          sortDirection={stockSortDir}
          setSort={(col, dir) => {
            setStockSortCol(col);
            setStockSortDir(dir);
            setStockPage(1);
          }}
          sortOptions={[
            { value: "item_name", label: "Item" },
            { value: "category_name", label: "Category" },
            { value: "location_name", label: "Location" },
            { value: "quantity_on_hand", label: "On Hand" },
            { value: "reorder_level", label: "Reorder Level" },
            ...(activeTab === "all" ? [{ value: "status", label: "Stock Status" }] : []),
          ]}
        />

        <div>
          {visibleStockRows.length ? (
            <div className="inventory-table-wrap">
              <table className="inventory-table inventory-stock-table">
                <thead>
                  <tr>
                    <th className="inventory-col-pin" aria-label="Pin"></th>
                    <th className="inventory-col-item">Item</th>
                    {!stockLocationTab && !locationId ? (
                      <th className="inventory-col-location">Location</th>
                    ) : null}
                    <th>On Hand</th>
                    <th>Reorder Level</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody ref={stockSwipeAnim.rowsRef}>
                  {visibleStockRows.map((row) => (
                    <tr key={row.id} className={row.is_pinned ? "inventory-row-pinned" : undefined}>
                      <td className="inventory-col-pin">
                          <button
                            type="button"
                            className={`inventory-pin-icon-btn${row.is_pinned ? " is-pinned" : ""}`}
                            disabled={pinningId === String(row.id)}
                            title={
                              row.is_pinned
                                ? "Unpin priority item"
                                : "Pin item to top (stays on top across In Stock, Low Stock, and Out of Stock)"
                            }
                            aria-label={
                              row.is_pinned ? `Unpin ${row.item_name}` : `Pin ${row.item_name}`
                            }
                            onClick={async () => {
                              const nextPinned = !row.is_pinned;
                              setPinningId(String(row.id));
                              try {
                                const updated = await api("/inventory/pin", {
                                  method: "PUT",
                                  body: JSON.stringify({ balanceId: row.id, pinned: nextPinned }),
                                  silent: true,
                                });
                                setRows((prev) =>
                                  prev.map((r) =>
                                    String(r.id) === String(row.id)
                                      ? {
                                          ...r,
                                          is_pinned: Boolean(updated?.is_pinned ?? nextPinned),
                                          pinned_at: updated?.pinned_at || null,
                                        }
                                      : r,
                                  ),
                                );
                              } catch (err) {
                                showToast(err.message || "Failed to update pin status.", "error");
                              } finally {
                                setPinningId("");
                              }
                            }}
                          >
                            {row.is_pinned ? <PinOff size={14} /> : <Pin size={14} />}
                          </button>
                      </td>
                      <td className="inventory-col-item">
                        <div className="inventory-item-name-cell">
                          <div className="inventory-item-name-wrap">
                            <strong>{row.item_name}</strong>
                            {activeTab === "all" ? (
                              <span
                                className={`inventory-status-icon-badge is-${row.status || "in_stock"}`}
                                title={
                                  row.status === "out_of_stock"
                                    ? "Out of Stock"
                                    : row.status === "low_stock"
                                      ? "Low Stock"
                                      : "In Stock"
                                }
                                aria-label={
                                  row.status === "out_of_stock"
                                    ? "Out of Stock"
                                    : row.status === "low_stock"
                                      ? "Low Stock"
                                      : "In Stock"
                                }
                              >
                                {row.status === "out_of_stock" ? (
                                  <PackageX size={13} />
                                ) : row.status === "low_stock" ? (
                                  <AlertTriangle size={13} />
                                ) : (
                                  <Package size={13} />
                                )}
                              </span>
                            ) : null}
                            {row.category_name ? (
                              <span className="inventory-cat-badge">{row.category_name}</span>
                            ) : null}
                            {row.is_stale_expiry_alert ? (
                              <span
                                className={`inventory-expiry-badge is-${row.expiry_alert_level || "warning"}`}
                                title={
                                  row.last_stock_out_date
                                    ? `Expiry alert: ${row.days_without_stock_out} days without stock-out (last: ${row.last_stock_out_date})`
                                    : `Expiry alert: in stock ${row.days_without_stock_out} days with no stock-out recorded`
                                }
                              >
                                <AlertTriangle size={11} />
                                {row.days_without_stock_out}d no out
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </td>
                      {!stockLocationTab && !locationId ? (
                        <td className="inventory-col-location">{row.location_name || "All"}</td>
                      ) : null}
                      <td>
                        <strong>
                          {formatInventoryAmount(row.quantity_on_hand, row.unit_name)}
                        </strong>
                      </td>
                      <td>
                        {row.reorder_level > 0
                          ? formatInventoryAmount(row.reorder_level, row.unit_name)
                          : "—"}
                      </td>
                      <td>
                        <div className="inventory-row-actions">
                          <button
                            type="button"
                            className="secondary inventory-mini-btn"
                            onClick={() =>
                              openMovementModal({
                                locationId: row.location_id || "",
                                categoryId: row.category_id,
                                itemId: row.item_id,
                                unitId: row.unit_id,
                                txnType: "stock_out",
                              })
                            }
                            title="Deduct stock"
                          >
                            <ArrowDownCircle size={13} /> Out
                          </button>
                          <button
                            type="button"
                            className="secondary inventory-mini-btn"
                            onClick={() => {
                              setReorderModal(row);
                              setReorderInput(String(row.reorder_level || 0));
                            }}
                            title="Set low-stock reorder level"
                          >
                            <SlidersHorizontal size={13} /> Reorder
                          </button>
                          {(row.status === "low_stock" || row.status === "out_of_stock") && (
                            <button
                              type="button"
                              className="primary inventory-mini-btn"
                              onClick={() => openOrderModal(row)}
                              title="Choose date and add to Marketing List"
                            >
                              <ShoppingBasket size={13} /> Order
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p style={{ color: "var(--muted)", margin: "8px 0" }}>
              {rows.length === 0
                ? 'No inventory items yet. Click "Record Stock Movement" to add stock.'
                : activeTab === "all"
                  ? "No stock items match your filters."
                  : activeTab === "in_stock"
                    ? "No in-stock items match your filters."
                    : "No low-stock or out-of-stock items."}
            </p>
          )}
        </div>

        <Pagination
          resetKey={activeTab}
          page={safeStockPage}
          setPage={setStockPage}
          total={stockTotal}
          pageSize={effectiveStockPageSize}
          setPageSize={(next) => {
            setStockPageSize(next);
            setStockPage(1);
          }}
          search={stockSearch}
          setSearch={(val) => {
            setStockSearch(val);
            setStockPage(1);
          }}
          sortColumn={stockSortCol}
          sortDirection={stockSortDir}
          setSort={(col, dir) => {
            setStockSortCol(col);
            setStockSortDir(dir);
            setStockPage(1);
          }}
          sortOptions={[
            { value: "item_name", label: "Item" },
            { value: "category_name", label: "Category" },
            { value: "location_name", label: "Location" },
            { value: "quantity_on_hand", label: "On Hand" },
            { value: "reorder_level", label: "Reorder Level" },
            ...(activeTab === "all" ? [{ value: "status", label: "Stock Status" }] : []),
          ]}
        />
      </section>
  );
}

export function InventoryTransactionsSection(props) {
  return (
      <section
        className="card"
        style={{ touchAction: "pan-y" }}
        onTouchStart={handleSectionTouchStart(txnSwipeRef, safeTxnPage, txnPageCount, setTxnPage)}
        onTouchEnd={handleSectionTouchEnd(txnSwipeRef, safeTxnPage, txnPageCount, setTxnPage)}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: "10px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <h2 style={{ margin: 0 }}>Recent Stock Movements</h2>
            <span
              style={{
                fontSize: "0.85rem",
                fontWeight: 700,
                color: "var(--primary, #1769aa)",
                background: "var(--soft, rgba(23, 105, 170, 0.08))",
                padding: "2px 8px",
                borderRadius: "999px",
                whiteSpace: "nowrap",
              }}
              title={`Estimated from ${stockOutSummary.pricedCount} of ${stockOutSummary.totalCount} stock-out item(s) using latest Marketing List prices`}
            >
              Stock Out: ₹{Number(stockOutSummary.totalCost || 0).toFixed(2)}
            </span>
          </div>
          <span style={{ fontSize: "0.85rem", color: "var(--muted)" }}>
            {txnLoading ? "Loading…" : `${txnTotal} movement${txnTotal === 1 ? "" : "s"}`}
          </span>
        </div>

        <div
          className="inventory-stock-cat-bar"
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: "8px",
            marginBottom: "10px",
          }}
        >
          <div
            style={{ display: "inline-flex", alignItems: "center", gap: "6px", flexWrap: "nowrap" }}
          >
            <button
              type="button"
              className="icon-button"
              aria-label="Previous date"
              title="Previous date"
              disabled={isOffline}
              onClick={() => {
                triggerTxnDateSwipe("prev", () => {
                  const base = txnDateFilter || todayKolkata();
                  setTxnDateFilter(shiftIsoDate(base, -1));
                  setTxnPage(1);
                });
              }}
            >
              <ChevronLeft size={16} />
            </button>
            <label className="inventory-stock-cat-label" style={{ flex: "0 1 auto" }}>
              <span>Date</span>
              <input
                type="date"
                value={txnDateFilter}
                max={todayKolkata()}
                disabled={isOffline}
                onChange={(e) => {
                  if (isOffline) return;
                  const val = e.target.value;
                  const maxDate = todayKolkata();
                  setTxnDateFilter(val && val > maxDate ? maxDate : val);
                  setTxnPage(1);
                }}
              />
            </label>
            <button
              type="button"
              className="icon-button"
              aria-label="Next date"
              title="Next date"
              disabled={isOffline || !txnDateFilter || txnDateFilter >= todayKolkata()}
              onClick={() => {
                triggerTxnDateSwipe("next", () => {
                  const next = shiftIsoDate(txnDateFilter, 1);
                  const today = todayKolkata();
                  setTxnDateFilter(next > today ? today : next);
                  setTxnPage(1);
                });
              }}
            >
              <ChevronRight size={16} />
            </button>
          </div>
          {txnDateFilter && !isOffline ? (
            <button
              type="button"
              className="secondary"
              style={{ padding: "6px 10px", fontSize: "12px" }}
              onClick={() => {
                setTxnDateFilter("");
                setTxnPage(1);
              }}
            >
              All dates
            </button>
          ) : null}
          {txnDateFilter !== todayKolkata() ? (
            <button
              type="button"
              className="secondary"
              style={{ padding: "6px 10px", fontSize: "12px" }}
              onClick={() => {
                setTxnDateFilter(todayKolkata());
                setTxnPage(1);
              }}
            >
              Today
            </button>
          ) : null}
        </div>

        <div className="inventory-tabs" role="tablist" aria-label="Stock movement type tabs">
          <button
            type="button"
            role="tab"
            aria-selected={txnTab === "stock_in"}
            className={`inventory-tab-btn${txnTab === "stock_in" ? " is-active" : ""}`}
            onClick={() => {
              setTxnTab("stock_in");
              setTxnPage(1);
            }}
          >
            <ArrowUpCircle size={15} />
            <span>Stock In</span>
            <span className="inventory-tab-count">{txnCounts.stock_in}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={txnTab === "stock_out"}
            className={`inventory-tab-btn${txnTab === "stock_out" ? " is-active" : ""}`}
            onClick={() => {
              setTxnTab("stock_out");
              setTxnPage(1);
            }}
          >
            <ArrowDownCircle size={15} />
            <span>Stock Out</span>
            <span className="inventory-tab-count">{txnCounts.stock_out}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={txnTab === "adjustment"}
            className={`inventory-tab-btn${txnTab === "adjustment" ? " is-active" : ""}`}
            onClick={() => {
              setTxnTab("adjustment");
              setTxnPage(1);
            }}
          >
            <SlidersHorizontal size={15} />
            <span>Adjustments</span>
            <span className="inventory-tab-count">{txnCounts.adjustment}</span>
          </button>
        </div>

        {txnError ? (
          <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "10px" }}>
            <span style={{ color: "var(--danger, #dc2626)", fontSize: "0.9rem" }}>{txnError}</span>
            <button type="button" className="secondary" onClick={() => void loadTransactions()}>
              Retry
            </button>
          </div>
        ) : null}
        <Pagination
          resetKey={txnTab}
          page={safeTxnPage}
          setPage={setTxnPage}
          total={txnTotal}
          pageSize={effectiveTxnPageSize}
          setPageSize={(next) => {
            setTxnPageSize(next);
            setTxnPage(1);
          }}
          search={txnSearch}
          setSearch={(val) => {
            setTxnSearch(val);
            setTxnPage(1);
          }}
          sortColumn={txnSortCol}
          sortDirection={txnSortDir}
          setSort={(col, dir) => {
            setTxnSortCol(col);
            setTxnSortDir(dir);
            setTxnPage(1);
          }}
          sortOptions={[
            { value: "txn_date", label: "Date" },
            { value: "item_name", label: "Item" },
            { value: "txn_type", label: "Type" },
            { value: "quantity", label: "Quantity" },
            { value: "source_type", label: "Source" },
          ]}
        />

        <div ref={txnContentRef}>
          {visibleTxns.length ? (
            <div className="inventory-table-wrap">
              <table className="inventory-table inventory-txn-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th className="inventory-col-item">Item</th>
                    {!/^\d+$/.test(String(txnLocationScope || "")) &&
                    !(txnLocationScope === "selected" && locationId) ? (
                      <th className="inventory-col-location">Location</th>
                    ) : null}
                    <th>Quantity</th>
                    <th>Source</th>
                    <th>Notes</th>
                    {txnTab === "stock_out" ? <th>Action</th> : null}
                  </tr>
                </thead>
                <tbody ref={txnSwipeAnim.rowsRef}>
                  {visibleTxns.map((txn) => {
                    const txnDateIso = String(txn.txn_date || "").slice(0, 10);
                    const todayIso = todayKolkata();
                    const minDeletableDate = shiftIsoDate(todayIso, -6);
                    const canDeleteRecentStockOut =
                      txn.txn_type === "stock_out" &&
                      Boolean(txnDateIso) &&
                      txnDateIso >= minDeletableDate &&
                      txnDateIso <= todayIso;
                    return (
                      <tr key={txn.id}>
                        <td>{formatDateKolkata(txn.txn_date)}</td>
                        <td className="inventory-col-item">
                          <div className="inventory-item-cell">
                            <strong>
                              {txn.item_name}
                              {txn.isOffline ? (
                                <span
                                  className={`offline-data-badge status-${txn.offlineStatus || "pending"}`}
                                  style={{ marginLeft: "6px" }}
                                  title={
                                    txn.offlineStatus === "failed"
                                      ? `Sync failed: ${txn.offlineError || "Unknown error"}`
                                      : "Added offline — will sync automatically when back online"
                                  }
                                >
                                  {txn.offlineStatus === "failed" ? "Offline · Failed" : "Offline"}
                                </span>
                              ) : null}
                            </strong>
                            {txn.category_name ? (
                              <div>
                                <span className="inventory-cat-badge">{txn.category_name}</span>
                              </div>
                            ) : null}
                          </div>
                        </td>
                        {!/^\d+$/.test(String(txnLocationScope || "")) &&
                        !(txnLocationScope === "selected" && locationId) ? (
                          <td className="inventory-col-location">{txn.location_name || "All"}</td>
                        ) : null}
                        <td>
                          <strong>
                            {txn.txn_type === "stock_in"
                              ? "+"
                              : txn.txn_type === "stock_out"
                                ? "-"
                                : ""}
                            {formatInventoryAmount(txn.quantity, txn.unit_name)}
                          </strong>
                        </td>
                        <td>{SOURCE_LABELS[txn.source_type] || txn.source_type}</td>
                        <td style={{ color: "var(--muted)" }}>{txn.notes || "—"}</td>
                        {txnTab === "stock_out" ? (
                          <td>
                            {canDeleteRecentStockOut ? (
                              <button
                                type="button"
                                className="icon-button danger-soft"
                                disabled={deletingStockOutId === String(txn.id)}
                                title="Delete stock out & restore inventory"
                                onClick={() => setDeleteStockOutTarget(txn)}
                              >
                                <Trash2 size={15} />
                              </button>
                            ) : (
                              <span style={{ color: "var(--muted)", fontSize: "0.8rem" }}>—</span>
                            )}
                          </td>
                        ) : null}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p style={{ color: "var(--muted)", margin: 0 }}>
              {txnLoading ? "Loading stock movements…" : "No stock movements recorded yet."}
            </p>
          )}
        </div>

        <Pagination
          resetKey={txnTab}
          page={safeTxnPage}
          setPage={setTxnPage}
          total={txnTotal}
          pageSize={effectiveTxnPageSize}
          setPageSize={(next) => {
            setTxnPageSize(next);
            setTxnPage(1);
          }}
          search={txnSearch}
          setSearch={(val) => {
            setTxnSearch(val);
            setTxnPage(1);
          }}
          sortColumn={txnSortCol}
          sortDirection={txnSortDir}
          setSort={(col, dir) => {
            setTxnSortCol(col);
            setTxnSortDir(dir);
            setTxnPage(1);
          }}
          sortOptions={[
            { value: "txn_date", label: "Date" },
            { value: "item_name", label: "Item" },
            { value: "txn_type", label: "Type" },
            { value: "quantity", label: "Quantity" },
            { value: "source_type", label: "Source" },
          ]}
        />
      </section>
  );
}
