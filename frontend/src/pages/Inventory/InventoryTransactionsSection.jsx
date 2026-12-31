/**
 * @file frontend/src/pages/Inventory/InventoryTransactionsSection.jsx
 * @description Paginated inventory transactions history section.
 */

/**
 * @file frontend/src/pages/Inventory/InventorySections.jsx
 * @description Filter card, Stock Balances section, and Transactions section for Inventory.
 */

import React from "react";
import {
  ArrowDownCircle,
  ArrowUpCircle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Filter,
  LocateFixed,
  PackagePlus,
  Pin,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  Upload,
} from "lucide-react";
import Pagination from "../../components/Pagination/Pagination";
import { formatLocationOptionLabel, recordLocationSelection } from "../../lib/locationTracker";
import { formatDateKolkata, shiftIsoDate, todayKolkata } from "../../utils/dates";
import { SOURCE_LABELS, TXN_LABELS, formatInventoryAmount } from "./inventoryHelpers";


export function InventoryTransactionsSection(props) {
  const {
    deletingStockOutId, effectiveTxnPageSize, handleSectionTouchEnd, handleSectionTouchStart, isOffline, loadTransactions,
    locationId, safeTxnPage, setDeleteStockOutTarget, setTxnDateFilter, setTxnPage, setTxnPageSize,
    setTxnSearch, setTxnSortCol, setTxnSortDir, setTxnTab, stockOutSummary, triggerTxnDateSwipe,
    txnContentRef, txnCounts, txnDateFilter, txnError, txnLoading, txnLocationScope,
    txnPageCount, txnSearch, txnSortCol, txnSortDir, txnSwipeAnim, txnSwipeRef,
    txnTab, txnTotal, visibleTxns,
  } = props;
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
