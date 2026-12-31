/**
 * @file frontend/src/pages/StockCoverage/StockCoverageTableCard.jsx
 * @description 7-day stock coverage matrix table with pagination and quick add-to-marketing triggers.
 */

import React from "react";
import { ChevronRight, ShoppingCart } from "lucide-react";
import Pagination from "../../components/Pagination/Pagination";
import { fmtQty, fmtShortDate } from "./stockCoverageHelpers";

export default function StockCoverageTableCard({
  activeTab,
  locationId,
  startDate,
  currentPage,
  data,
  dayCols,
  error,
  loading,
  openAddToMarketingModal,
  page,
  pageSize,
  pagedRows,
  pagination,
  rows,
  setCellModal,
  setPage,
  setTableCollapsed,
  tableCollapsed,
}) {
  return (
      <section className="card" style={{ marginTop: "12px", padding: "12px" }}>
        <button
          type="button"
          className="sec-section-toggle"
          aria-expanded={!tableCollapsed}
          onClick={() => setTableCollapsed((prev) => !prev)}
          style={{ marginBottom: tableCollapsed ? 0 : "10px" }}
        >
          <span className="sec-section-toggle-title">
            <ChevronRight size={16} className={`sec-chevron${!tableCollapsed ? " is-open" : ""}`} />
            <span>Week Coverage Table ({rows.length})</span>
          </span>
        </button>
        <div
          className={`sec-collapse${!tableCollapsed ? " is-open" : ""}`}
          aria-hidden={tableCollapsed}
        >
          <div className="sec-collapse-inner">
            {error ? (
              <div className="diet-error" style={{ marginBottom: "10px" }}>
                {error}
              </div>
            ) : null}

            {loading ? (
              <p className="diet-muted" style={{ margin: 0, fontSize: "0.88rem" }}>
                Calculating week cumulative stock coverage…
              </p>
            ) : !rows.length ? (
              <p className="diet-muted" style={{ margin: 0, fontSize: "0.88rem" }}>
                {activeTab === "shortfall"
                  ? "No shortfalls found for the selected week window."
                  : activeTab === "covered"
                    ? "No items covered by pending purchases for the selected week window."
                    : activeTab === "in_stock"
                      ? "No items fully covered by current stock for the selected week window."
                      : "No planned recipe stock-outs or pending purchases found for the selected week window."}
              </p>
            ) : (
              <div style={{ overflowX: "auto", width: "100%" }}>
                <table
                  className="data-table"
                  style={{ width: "100%", fontSize: "0.8rem", minWidth: "760px" }}
                >
                  <thead>
                    <tr>
                      <th className="cov-sticky-col">Item</th>
                      <th>Opening</th>
                      {dayCols.map((d) => (
                        <th key={d} style={{ whiteSpace: "nowrap", textAlign: "center" }}>
                          {fmtShortDate(d)}
                        </th>
                      ))}
                      <th>7d Buy</th>
                      <th>7d Plan</th>
                      <th>Final Bal</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagedRows.map((it) => {
                      const statusTextClass =
                        it.overallStatus === "shortfall"
                          ? "cov-text-shortfall"
                          : it.overallStatus === "covered"
                            ? "cov-text-covered"
                            : it.overallStatus === "in_stock"
                              ? "cov-text-in-stock"
                              : "";
                      return (
                        <tr key={it.key}>
                          <td className="cov-sticky-col" style={{ minWidth: "130px" }}>
                            <strong className={statusTextClass || undefined}>{it.itemName}</strong>
                            {it.hasMismatch ? (
                              <div className="diet-muted" style={{ fontSize: "0.7rem" }}>
                                Unit mismatch
                              </div>
                            ) : it.firstShortfallDate ? (
                              <div className="cov-text-shortfall" style={{ fontSize: "0.7rem" }}>
                                Short from {fmtShortDate(it.firstShortfallDate)}
                              </div>
                            ) : null}
                            {!it.hasMismatch ? (
                              <button
                                type="button"
                                className={`cov-add-mkt-btn${it.overallStatus === "shortfall" ? " is-shortfall" : ""}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void openAddToMarketingModal(it);
                                }}
                                title="Add item to Marketing List on nearest marketing date"
                              >
                                <ShoppingCart size={12} />
                                <span>
                                  {it.overallStatus === "shortfall"
                                    ? "Add Shortfall"
                                    : "Add to List"}
                                </span>
                              </button>
                            ) : null}
                          </td>
                          <td style={{ whiteSpace: "nowrap" }}>
                            <div>{fmtQty(it.initialStock)}</div>
                            {Number(it.priorPending?.value) > 0 ? (
                              <div
                                className="cov-text-buy"
                                style={{ fontSize: "0.68rem" }}
                                title="Pending marketing list items from the prior week carried forward"
                              >
                                +{fmtQty(it.priorPending)} carried
                              </div>
                            ) : null}
                          </td>
                          {(it.daily || []).map((cell) => {
                            const cellBgClass =
                              cell.status === "shortfall"
                                ? "cov-cell-shortfall"
                                : cell.status === "covered"
                                  ? "cov-cell-covered"
                                  : cell.status === "in_stock"
                                    ? "cov-cell-in-stock"
                                    : "";
                            const cellFgClass =
                              cell.status === "shortfall"
                                ? "cov-text-shortfall"
                                : cell.status === "covered"
                                  ? "cov-text-covered"
                                  : cell.status === "in_stock"
                                    ? "cov-text-in-stock"
                                    : "";
                            const tip = cell.hasActivity
                              ? `${fmtShortDate(cell.date)}: Open ${fmtQty(cell.opening)} + Buy ${fmtQty(cell.toPurchase)} − Plan ${fmtQty(cell.planned)} = ${fmtQty(cell.closing)}${cell.recipes?.length ? ` (${cell.recipes.join(", ")})` : ""}`
                              : `${fmtShortDate(cell.date)}: Balance ${fmtQty(cell.closing)}`;
                            return (
                              <td
                                key={cell.date}
                                title={`${tip}${cell.withinTolerance ? " (within −2% tolerance)" : ""} — Click to view recipe breakdown`}
                                className={cellBgClass || undefined}
                                role="button"
                                tabIndex={0}
                                onClick={() =>
                                  setCellModal({
                                    itemName: it.itemName,
                                    hasMismatch: it.hasMismatch,
                                    cell,
                                  })
                                }
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" || e.key === " ") {
                                    e.preventDefault();
                                    setCellModal({
                                      itemName: it.itemName,
                                      hasMismatch: it.hasMismatch,
                                      cell,
                                    });
                                  }
                                }}
                                style={{
                                  textAlign: "center",
                                  whiteSpace: "nowrap",
                                  padding: "4px 6px",
                                  cursor: "pointer",
                                }}
                              >
                                <div
                                  className={cellFgClass || undefined}
                                  style={{ fontWeight: 700 }}
                                >
                                  {it.hasMismatch ? "Check" : fmtQty(cell.closing)}
                                </div>
                                {cell.hasActivity && !it.hasMismatch ? (
                                  <div style={{ fontSize: "0.68rem", lineHeight: 1.2 }}>
                                    {Number(cell.toPurchase?.value) > 0 ? (
                                      <span className="cov-text-buy" style={{ marginRight: "3px" }}>
                                        +{fmtQty(cell.toPurchase)}
                                      </span>
                                    ) : null}
                                    {Number(cell.planned?.value) > 0 ? (
                                      <span className="diet-muted">−{fmtQty(cell.planned)}</span>
                                    ) : null}
                                  </div>
                                ) : null}
                              </td>
                            );
                          })}
                          <td className="cov-text-buy" style={{ whiteSpace: "nowrap" }}>
                            {Number(it.totalToPurchase?.value) > 0
                              ? `+${fmtQty(it.totalToPurchase)}`
                              : "—"}
                          </td>
                          <td style={{ whiteSpace: "nowrap" }}>
                            {Number(it.totalPlanned?.value) > 0
                              ? `−${fmtQty(it.totalPlanned)}`
                              : "—"}
                          </td>
                          <td
                            className={statusTextClass || undefined}
                            style={{ whiteSpace: "nowrap", fontWeight: 700 }}
                          >
                            {it.hasMismatch ? "Check" : fmtQty(it.finalBalance)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {!loading ? (
              <div style={{ marginTop: "12px" }}>
                <Pagination
                  page={currentPage}
                  total={rows.length}
                  pageSize={pageSize}
                  setPage={setPage}
                  setPageSize={pagination.setPageSize}
                  search={pagination.search}
                  setSearch={pagination.setSearch}
                  sortColumn={pagination.sortColumn}
                  sortDirection={pagination.sortDirection}
                  setSort={pagination.setSort}
                  sortOptions={[
                    { value: "status", label: "Status" },
                    { value: "itemName", label: "Item Name" },
                    { value: "finalBalance", label: "Final Balance" },
                    { value: "totalPlanned", label: "7d Planned" },
                    { value: "totalToPurchase", label: "7d To Purchase" },
                  ]}
                  resetKey={`${activeTab}|${startDate}|${locationId}`}
                />
              </div>
            ) : null}
          </div>
        </div>
      </section>
  );
}
