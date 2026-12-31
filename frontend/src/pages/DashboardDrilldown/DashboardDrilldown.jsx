/**
 * @file frontend/src/pages/DashboardDrilldown/DashboardDrilldown.jsx
 * @description React page component for Dashboard Drilldown.
 * @exports DashboardDrilldown
 */

import { money, formatExpenseType } from "../../lib/formatters.js";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ExternalLink,
  Filter,
  MessageSquareText,
  ShoppingCart,
  Users,
} from "lucide-react";
import { useStickyFilterBanner } from "../../hooks/useStickyFilterBanner";
import { useGlobalLocationFilter } from "../../hooks/useGlobalLocationFilter";
import { api } from "../../lib/api";
import Pagination from "../../components/Pagination/Pagination";
import Modal from "../../components/Modal/Modal";
import ProofViewer from "../../components/ProofViewer/ProofViewer";
import { usePagination } from "../../hooks/usePagination";
import { usePersistedModalState } from "../../hooks/usePersistedModalState";
import { useSwipePagination } from "../../hooks/useSwipePagination";

import { dateValue, proofFileName, readRoute } from "./drilldownHelpers";
import DashboardDrilldownModals from "./DashboardDrilldownModals";

export default function DashboardDrilldown({ navigate }) {
  const { reportKey, selection: encoded } = readRoute();
  const globalLocation = useGlobalLocationFilter();

  const [data, setData] = useState(null);

  const [loading, setLoading] = useState(true);

  const [proofViewer, setProofViewer] = usePersistedModalState("proofViewer", null);
  const [marketingItemsModalRow, setMarketingItemsModalRow] = useState(null);
  const [commentModalRow, setCommentModalRow] = useState(null);
  const [shareModalRow, setShareModalRow] = useState(null);
  const [page, setPage] = useState(1);
  const pagination = usePagination("dashboard_drilldown", "expense_date", "desc");

  const headerAnchorRef = useRef(null);
  const { stickyHeaderOffset, showFloatingBanner } = useStickyFilterBanner(headerAnchorRef, [
    Boolean(data),
    loading,
  ]);

  useEffect(() => {
    let selection = {};

    try {
      selection = encoded ? JSON.parse(encoded) : {};
    } catch {
      selection = {};
    }
    if (globalLocation.isLocked) {
      selection = { ...selection, locations: [globalLocation.id] };
    }

    api("/dashboard/query", {
      method: "POST",

      body: JSON.stringify({
        reportKey,
        mode: "drilldown",
        selection,
      }),

      loadingMessage: "Loading dashboard drilldown…",
    })
      .then((result) => {
        /*
         * Backend now returns detail rows
         * newest-first. Keep that order.
         *
         * The explicit client sort also
         * protects the UI if another
         * backend path ever returns the
         * rows in a different order.
         */
        if (result && Array.isArray(result.rows)) {
          const rows = [...result.rows];

          rows.sort((a, b) => {
            const left = String(a?.expense_date || "");

            const right = String(b?.expense_date || "");

            const dateCompare = right.localeCompare(left);

            if (dateCompare !== 0) {
              return dateCompare;
            }

            const leftId = Number(a?.expense_id ?? a?.id ?? 0);

            const rightId = Number(b?.expense_id ?? b?.id ?? 0);

            return rightId - leftId;
          });

          setData({
            ...result,
            rows,
          });

          return;
        }

        setData(result);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [reportKey, encoded, globalLocation.isLocked, globalLocation.id]);

  useEffect(() => {
    setPage(1);
  }, [reportKey, encoded, pagination.search, pagination.pageSize]);

  const filteredAndSortedRows = useMemo(() => {
    const rawRows = Array.isArray(data?.rows) ? data.rows : [];
    const term = String(pagination.search || "")
      .trim()
      .toLowerCase();

    const filtered = term
      ? rawRows.filter((row) =>
          [
            row.expense_date,
            dateValue(row.expense_date),
            row.category,
            row.item,
            row.survivor,
            formatExpenseType(row.expense_type ?? row.expenseType),
            row.expense_amount ?? row.total_cost,
            row.share_price ?? row.share,
            row.comment,
          ]
            .map((v) => String(v ?? "").toLowerCase())
            .some((v) => v.includes(term)),
        )
      : [...rawRows];

    const col = pagination.sortColumn || "expense_date";
    const dir = pagination.sortDirection === "asc" ? 1 : -1;

    filtered.sort((a, b) => {
      if (col === "expense_amount") {
        const diff =
          (Number(a?.expense_amount ?? a?.total_cost ?? 0) -
            Number(b?.expense_amount ?? b?.total_cost ?? 0)) *
          dir;
        if (diff !== 0) return diff;
      } else if (col === "share_price") {
        const aShare = a?.share_price != null ? Number(a.share_price) : 0;
        const bShare = b?.share_price != null ? Number(b.share_price) : 0;
        const diff = (aShare - bShare) * dir;
        if (diff !== 0) return diff;
      } else if (col === "expense_date") {
        const cmp =
          String(a?.expense_date || "").localeCompare(String(b?.expense_date || "")) * dir;
        if (cmp !== 0) return cmp;
      } else {
        const cmp =
          String(a?.[col] || "").localeCompare(String(b?.[col] || ""), undefined, {
            sensitivity: "base",
          }) * dir;
        if (cmp !== 0) return cmp;
      }
      return (
        (Number(b?.expense_id ?? b?.id ?? 0) - Number(a?.expense_id ?? a?.id ?? 0)) *
        (col === "expense_date" ? dir : 1)
      );
    });

    return filtered;
  }, [data?.rows, pagination.search, pagination.sortColumn, pagination.sortDirection]);

  const totalPages = Math.max(
    1,
    Math.ceil(filteredAndSortedRows.length / Math.max(1, Number(pagination.pageSize) || 10)),
  );
  const safePage = Math.min(Math.max(1, Number(page) || 1), totalPages);

  const pagedRows = useMemo(() => {
    const size = Math.max(1, Number(pagination.pageSize) || 10);
    const start = (safePage - 1) * size;
    return filteredAndSortedRows.slice(start, start + size);
  }, [filteredAndSortedRows, safePage, pagination.pageSize]);

  const swipeProps = useSwipePagination({
    page: safePage,
    total: filteredAndSortedRows.length,
    pageSize: pagination.pageSize,
    setPage,
  });

  const openProof = (row) => {
    const expId = row.expense_id || row.id || null;
    if (!row.proof_url && !expId) {
      return;
    }

    setProofViewer({
      expenseId: expId,
      url: row.proof_url || "",
      title: row.item ? `${row.item} — Proof` : "Expense proof",
      fileName: proofFileName(row),
    });
  };

  const stickyFilterText = useMemo(() => {
    if (!data?.title) return "";
    return `${data.title} · ${data.rows?.length || 0} row(s) · ${money(data.total)}`;
  }, [data]);

  return (
    <section>
      {showFloatingBanner && stickyFilterText ? (
        <div className="report-sticky-filter-banner" style={{ top: `${stickyHeaderOffset}px` }}>
          <Filter size={15} />
          <span>{stickyFilterText}</span>
        </div>
      ) : null}
      <div className="page-heading">
        <div>
          <button
            className="secondary dashboard-back-button"
            type="button"
            onClick={() => navigate(`/dashboard/report/${reportKey}`)}
          >
            <ArrowLeft size={17} />
            Back to Dashboard Detail
          </button>

          <h1>Dashboard Drilldown</h1>

          <p>Raw expense rows corresponding to the selected dashboard summary.</p>
        </div>
      </div>

      {loading ? <div className="empty-card">Loading matching expense data…</div> : null}

      {!loading && data ? (
        <div
          className="card dashboard-drilldown-card"
          style={swipeProps.style}
          onTouchStart={swipeProps.onTouchStart}
          onTouchEnd={swipeProps.onTouchEnd}
        >
          <div className="card-title" ref={headerAnchorRef}>
            <strong>{data.title}</strong>

            <span>
              {pagination.search
                ? `${filteredAndSortedRows.length} of ${data.rows?.length || 0}`
                : data.rows?.length || 0}{" "}
              raw row(s) · total expense {money(data.total)}
            </span>
          </div>

          {data.rows?.length ? (
            <>
              <Pagination
                page={safePage}
                total={filteredAndSortedRows.length}
                pageSize={pagination.pageSize}
                setPage={setPage}
                setPageSize={pagination.setPageSize}
                search={pagination.search}
                setSearch={pagination.setSearch}
                sortColumn={pagination.sortColumn}
                sortDirection={pagination.sortDirection}
                setSort={pagination.setSort}
                sortOptions={[
                  { value: "expense_date", label: "Date" },
                  { value: "category", label: "Category" },
                  { value: "item", label: "Item" },
                  { value: "survivor", label: "Survivor" },
                  { value: "expense_type", label: "Expense type" },
                  { value: "expense_amount", label: "Expense" },
                  { value: "share_price", label: "Share" },
                ]}
              />
              <div className="table-scroll">
                <table className="data-table dashboard-drilldown-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Category</th>
                      <th>Item</th>
                      <th>Survivor</th>
                      <th>Expense type</th>
                      <th className="number-cell">Expense</th>
                      <th className="number-cell">Share</th>
                      <th>Comment</th>
                      <th>Proof</th>
                      <th>Marketing</th>
                    </tr>
                  </thead>

                  <tbody ref={swipeProps.rowsRef}>
                    {pagedRows.length === 0 ? (
                      <tr>
                        <td colSpan={10} className="muted">
                          No matching expense rows for &ldquo;{pagination.search}&rdquo;.
                        </td>
                      </tr>
                    ) : (
                      pagedRows.map((row, index) => (
                        <tr key={`${row.expense_id || row.id || index}-${index}`}>
                          <td>{dateValue(row.expense_date)}</td>

                          <td>{row.category || "—"}</td>

                          <td>{row.item || "—"}</td>

                          <td>{row.survivor || "—"}</td>

                          <td>{formatExpenseType(row.expense_type ?? row.expenseType)}</td>

                          <td className="number-cell">
                            {money(row.expense_amount ?? row.total_cost)}
                          </td>

                          <td style={{ textAlign: "center" }}>
                            {(() => {
                              const hasShare =
                                row.share_price != null || Boolean(String(row.share ?? "").trim());
                              if (!hasShare) return "—";
                              const count =
                                row.share_price != null
                                  ? 1
                                  : String(row.share ?? "")
                                      .replace(/,\s*(?=[^,\n]+:\s*₹)/g, "\n")
                                      .split(/\r?\n/)
                                      .filter((l) => l.trim()).length;
                              return (
                                <button
                                  className="icon-button soft"
                                  type="button"
                                  style={{ position: "relative" }}
                                  title={count > 0 ? `View shares (${count})` : "View shares"}
                                  aria-label="View shares"
                                  onClick={() => setShareModalRow(row)}
                                >
                                  <Users size={15} />
                                  {count > 0 ? (
                                    <span
                                      style={{
                                        position: "absolute",
                                        top: "-4px",
                                        right: "-4px",
                                        minWidth: "16px",
                                        height: "16px",
                                        padding: "0 4px",
                                        borderRadius: "999px",
                                        fontSize: "10px",
                                        fontWeight: 700,
                                        lineHeight: "16px",
                                        textAlign: "center",
                                        background: "var(--primary, #1769aa)",
                                        color: "#fff",
                                      }}
                                    >
                                      {count}
                                    </span>
                                  ) : null}
                                </button>
                              );
                            })()}
                          </td>

                          <td>
                            {String(row.comment || "").trim() ? (
                              <button
                                className="icon-button soft"
                                type="button"
                                title="View comment"
                                aria-label="View comment"
                                onClick={() => setCommentModalRow(row)}
                              >
                                <MessageSquareText size={15} />
                              </button>
                            ) : (
                              "—"
                            )}
                          </td>

                          <td>
                            {row.proof_url ? (
                              <button
                                className="icon-button soft"
                                type="button"
                                title="Open proof"
                                aria-label="Open proof"
                                onClick={() => openProof(row)}
                              >
                                <ExternalLink size={15} />
                              </button>
                            ) : (
                              "—"
                            )}
                          </td>

                          <td>
                            {(() => {
                              const items = Array.isArray(row.marketing_items)
                                ? row.marketing_items
                                : [];
                              return (
                                <button
                                  className="icon-button soft"
                                  type="button"
                                  style={{ position: "relative" }}
                                  title={
                                    items.length > 0
                                      ? `View related marketing list items (${items.length})`
                                      : "View related marketing list items"
                                  }
                                  aria-label="View related marketing list items"
                                  onClick={() => setMarketingItemsModalRow(row)}
                                >
                                  <ShoppingCart size={15} />
                                  {items.length > 0 ? (
                                    <span
                                      style={{
                                        position: "absolute",
                                        top: "-4px",
                                        right: "-4px",
                                        minWidth: "16px",
                                        height: "16px",
                                        padding: "0 4px",
                                        borderRadius: "999px",
                                        fontSize: "10px",
                                        fontWeight: 700,
                                        lineHeight: "16px",
                                        textAlign: "center",
                                        background: "var(--primary, #1769aa)",
                                        color: "#fff",
                                      }}
                                    >
                                      {items.length}
                                    </span>
                                  ) : null}
                                </button>
                              );
                            })()}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              <Pagination
                page={safePage}
                total={filteredAndSortedRows.length}
                pageSize={pagination.pageSize}
                setPage={setPage}
                setPageSize={pagination.setPageSize}
                search={pagination.search}
                setSearch={pagination.setSearch}
                sortColumn={pagination.sortColumn}
                sortDirection={pagination.sortDirection}
                setSort={pagination.setSort}
                sortOptions={[
                  { value: "expense_date", label: "Date" },
                  { value: "category", label: "Category" },
                  { value: "item", label: "Item" },
                  { value: "survivor", label: "Survivor" },
                  { value: "expense_type", label: "Expense type" },
                  { value: "expense_amount", label: "Expense" },
                  { value: "share_price", label: "Share" },
                ]}
              />
            </>
          ) : (
            <div className="empty-card">No matching expense data.</div>
          )}
        </div>
      ) : null}

      <DashboardDrilldownModals
        marketingItemsModalRow={marketingItemsModalRow}
        setMarketingItemsModalRow={setMarketingItemsModalRow}
        commentModalRow={commentModalRow}
        setCommentModalRow={setCommentModalRow}
        shareModalRow={shareModalRow}
        setShareModalRow={setShareModalRow}
      />

      <ProofViewer
        expenseId={proofViewer?.expenseId || null}
        url={proofViewer?.url || ""}
        title={proofViewer?.title || "Expense proof"}
        fileName={proofViewer?.fileName || "expense-proof.pdf"}
        onClose={() => setProofViewer(null)}
      />
    </section>
  );
}
