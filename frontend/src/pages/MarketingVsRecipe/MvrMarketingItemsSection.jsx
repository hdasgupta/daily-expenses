/**
 * @file frontend/src/pages/MarketingVsRecipe/MvrMarketingItemsSection.jsx
 * @description Weekly purchased marketing items section with pagination and swipe navigation.
 */

import React from "react";
import { ChevronRight, ClipboardList } from "lucide-react";
import Pagination from "../../components/Pagination/Pagination";
import { formatInventoryAmount } from "../../lib/formatters";

export default function MvrMarketingItemsSection({
  handleMktTouchEnd,
  handleMktTouchStart,
  loading,
  mktPagination,
  mktPanelCollapsed,
  mktSwipe,
  mktTableWrapRef,
  pagedMarketingItems,
  purchasedMarketingItems,
  recipeCategoryNames,
  safeMktPage,
  selectedLocationName,
  setMktPage,
  setMktPanelCollapsed,
  sortedFilteredMarketingItems,
}) {
  return (
        <section
          className="card mvr-panel"
          aria-label="Selected week marketing list"
          style={{ touchAction: "pan-y" }}
          onTouchStart={handleMktTouchStart}
          onTouchEnd={handleMktTouchEnd}
        >
          <div
            className="mvr-panel-header"
            role="button"
            tabIndex={0}
            aria-expanded={!mktPanelCollapsed}
            style={{ cursor: "pointer" }}
            onClick={() => setMktPanelCollapsed((prev) => !prev)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                setMktPanelCollapsed((prev) => !prev);
              }
            }}
          >
            <div className="mvr-panel-title">
              <ChevronRight
                size={16}
                className={`sec-chevron${!mktPanelCollapsed ? " is-open" : ""}`}
              />
              <ClipboardList size={18} />
              <h2>Selected Week&apos;s Marketing List</h2>
              <span className="mvr-readonly-badge">Read Only</span>
            </div>
            <span className="mvr-count-pill">
              {purchasedMarketingItems.length}{" "}
              {purchasedMarketingItems.length === 1 ? "item" : "items"}
            </span>
          </div>
          <div
            className={`sec-collapse${!mktPanelCollapsed ? " is-open" : ""}`}
            aria-hidden={mktPanelCollapsed}
          >
            <div className="sec-collapse-inner">
              {recipeCategoryNames.length > 0 ? (
                <div className="mvr-hint muted">
                  Recipe Categories: {recipeCategoryNames.join(", ")}
                </div>
              ) : !loading ? (
                <div className="mvr-hint muted">No recipe categories selected in Inventory.</div>
              ) : null}

              {loading ? (
                <p className="muted">Loading marketing list…</p>
              ) : purchasedMarketingItems.length === 0 ? (
                <p className="muted">
                  No purchased or planned recipe-category items for {selectedLocationName} in this
                  week.
                </p>
              ) : (
                <>
                  <Pagination
                    page={safeMktPage}
                    total={sortedFilteredMarketingItems.length}
                    pageSize={mktPagination.pageSize}
                    setPage={setMktPage}
                    setPageSize={mktPagination.setPageSize}
                    search={mktPagination.search}
                    setSearch={mktPagination.setSearch}
                    sortColumn={mktPagination.sortColumn}
                    sortDirection={mktPagination.sortDirection}
                    setSort={mktPagination.setSort}
                    sortOptions={[
                      { value: "itemName", label: "Item Name" },
                      { value: "stockQty", label: "Currently In Stock" },
                    ]}
                  />
                  <div className="mvr-table-wrap" ref={mktTableWrapRef}>
                    <table className="mvr-table">
                      <thead>
                        <tr>
                          <th>Marketing Item</th>
                          <th>Currently In Stock</th>
                        </tr>
                      </thead>
                      <tbody ref={mktSwipe.rowsRef}>
                        {pagedMarketingItems.length === 0 ? (
                          <tr>
                            <td colSpan={2} className="muted">
                              No matching items for &ldquo;{mktPagination.search}&rdquo;.
                            </td>
                          </tr>
                        ) : (
                          pagedMarketingItems.map((row) => {
                            const stockText = row.stock
                              ? formatInventoryAmount(row.stock.qty, row.stock.unitName)
                              : "—";
                            const stockStatus =
                              row.stock?.status ||
                              (row.stock
                                ? Number(row.stock.qty || 0) <= 0
                                  ? "out_of_stock"
                                  : Number(row.stock.reorderLevel || 0) > 0 &&
                                      Number(row.stock.qty || 0) <=
                                        Number(row.stock.reorderLevel || 0)
                                    ? "low_stock"
                                    : "in_stock"
                                : "out_of_stock");
                            const stockColorClass =
                              stockStatus === "in_stock"
                                ? "is-stock-green"
                                : stockStatus === "low_stock"
                                  ? "is-stock-amber"
                                  : "is-stock-red";
                            return (
                              <tr key={row.key}>
                                <td>
                                  <strong className={`mvr-mkt-item-name ${stockColorClass}`}>
                                    {row.itemName}
                                  </strong>
                                  {!row.hasPurchased && row.hasPlanned ? (
                                    <span className="mvr-planned-badge">Planned</span>
                                  ) : null}
                                </td>
                                <td>{stockText}</td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                  <Pagination
                    page={safeMktPage}
                    total={sortedFilteredMarketingItems.length}
                    pageSize={mktPagination.pageSize}
                    setPage={setMktPage}
                    setPageSize={mktPagination.setPageSize}
                    search={mktPagination.search}
                    setSearch={mktPagination.setSearch}
                    sortColumn={mktPagination.sortColumn}
                    sortDirection={mktPagination.sortDirection}
                    setSort={mktPagination.setSort}
                    sortOptions={[
                      { value: "itemName", label: "Item Name" },
                      { value: "stockQty", label: "Currently In Stock" },
                    ]}
                  />
                </>
              )}
            </div>
          </div>
        </section>
  );
}
