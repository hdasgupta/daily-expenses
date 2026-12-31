/**
 * @file frontend/src/pages/Inventory/InventoryBalancesSection.jsx
 * @description Stock balances table, KPI cards, and quick actions for Inventory.
 */

/**
 * @file frontend/src/pages/Inventory/InventorySections.jsx
 * @description Filter card, Stock Balances section, and Transactions section for Inventory.
 */

import React from "react";
import {
  AlertTriangle,
  ArrowDownCircle,
  ChevronDown,
  ChevronRight,
  Filter,
  LocateFixed,
  Package,
  PackagePlus,
  PackageX,
  Pin,
  PinOff,
  Plus,
  RotateCcw,
  Search,
  ShoppingBasket,
  SlidersHorizontal,
  Trash2,
  Upload,
} from "lucide-react";
import Pagination from "../../components/Pagination/Pagination";
import { formatLocationOptionLabel, recordLocationSelection } from "../../lib/locationTracker";
import { api, showToast } from "../../lib/api";
import { formatDateKolkata } from "../../utils/dates";
import { SOURCE_LABELS, TXN_LABELS, formatInventoryAmount } from "./inventoryHelpers";


export function InventoryBalancesSection(props) {
  const {
    activeTab, categoryId, effectiveStockPageSize, handleSectionTouchEnd, handleSectionTouchStart, loading,
    locationId, openMovementModal, openOrderModal, pinningId, rows, safeStockPage,
    setActiveTab, setPinningId, setReorderInput, setReorderModal, setRows, setStockPage,
    setStockPageSize, setStockSearch, setStockSortCol, setStockSortDir, stockLocationTab, stockPageCount,
    stockSearch, stockSortCol, stockSortDir, stockSwipeAnim, stockSwipeRef, stockTotal,
    summary, visibleStockRows,
  } = props;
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
