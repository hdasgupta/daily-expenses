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
import { api } from "../../lib/api";
import Pagination from "../../components/Pagination/Pagination";
import Modal from "../../components/Modal/Modal";
import ProofViewer from "../../components/ProofViewer/ProofViewer";
import { usePagination } from "../../hooks/usePagination";
import { usePersistedModalState } from "../../hooks/usePersistedModalState";
import { useSwipePagination } from "../../hooks/useSwipePagination";

function dateValue(value) {
  if (!value) return "—";

  const raw = String(value);

  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);

  if (!match) return raw;

  const [, year, month, day] = match;

  const numericYear = Number(year);

  const numericMonth = Number(month);

  const numericDay = Number(day);

  if (numericMonth < 1 || numericMonth > 12 || numericDay < 1 || numericDay > 31) {
    return raw;
  }

  const date = new Date(Date.UTC(numericYear, numericMonth - 1, numericDay, 12));

  if (Number.isNaN(date.getTime())) {
    return raw;
  }

  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

function readRoute() {
  const parts = window.location.pathname.split("/").filter(Boolean);

  return {
    reportKey: parts[2],

    selection: new URLSearchParams(window.location.search).get("selection"),
  };
}

function proofFileName(row) {
  const date = row.expense_date ? String(row.expense_date).slice(0, 10) : "expense";

  const item = String(row.item || "proof")
    .trim()
    .replace(/[^a-z0-9]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();

  return `expense-proof-${date}-${item || "proof"}.pdf`;
}

export default function DashboardDrilldown({ navigate }) {
  const { reportKey, selection: encoded } = readRoute();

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
  }, [reportKey, encoded]);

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

      <Modal
        open={Boolean(marketingItemsModalRow)}
        title="Related Marketing List Items"
        onClose={() => setMarketingItemsModalRow(null)}
        footer={
          <button type="button" className="primary" onClick={() => setMarketingItemsModalRow(null)}>
            Close
          </button>
        }
      >
        {marketingItemsModalRow
          ? (() => {
              const items = Array.isArray(marketingItemsModalRow.marketing_items)
                ? marketingItemsModalRow.marketing_items
                : [];
              const expenseLabel =
                marketingItemsModalRow.item ||
                marketingItemsModalRow.category ||
                `Expense #${marketingItemsModalRow.expense_id || marketingItemsModalRow.id || ""}`;
              return (
                <div style={{ display: "grid", gap: "12px" }}>
                  <div
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      gap: "6px 12px",
                      fontSize: "0.85rem",
                      padding: "10px 12px",
                      borderRadius: "10px",
                      background: "rgba(23, 105, 170, 0.08)",
                      border: "1px solid var(--border, rgba(127,127,127,0.18))",
                    }}
                  >
                    <strong>{expenseLabel}</strong>
                    {marketingItemsModalRow.expense_date ? (
                      <span style={{ opacity: 0.8 }}>
                        {dateValue(marketingItemsModalRow.expense_date)}
                      </span>
                    ) : null}
                    {(marketingItemsModalRow.expense_amount ?? marketingItemsModalRow.total_cost) !=
                    null ? (
                      <strong style={{ marginLeft: "auto" }}>
                        {money(
                          marketingItemsModalRow.expense_amount ??
                            marketingItemsModalRow.total_cost,
                        )}
                      </strong>
                    ) : null}
                  </div>

                  {items.length === 0 ? (
                    <div
                      style={{
                        padding: "20px 14px",
                        textAlign: "center",
                        fontSize: "0.9rem",
                        opacity: 0.75,
                        border: "1px dashed var(--border, rgba(127,127,127,0.3))",
                        borderRadius: "10px",
                      }}
                    >
                      No marketing list items are linked to this expense.
                    </div>
                  ) : (
                    <div style={{ display: "grid", gap: "8px" }}>
                      {items.map((it, idx) => {
                        const qty =
                          it.quantity != null && it.quantity !== ""
                            ? `${Number(it.quantity)}${it.unitName ? ` ${it.unitName}` : ""}`
                            : "";
                        const purchasedQty =
                          it.purchasedQuantity != null && it.purchasedQuantity !== ""
                            ? `${Number(it.purchasedQuantity)}${it.purchasedUnitName ? ` ${it.purchasedUnitName}` : ""}`
                            : "";
                        return (
                          <div
                            key={it.id || `${it.itemName}-${idx}`}
                            style={{
                              padding: "10px 12px",
                              borderRadius: "10px",
                              border: "1px solid var(--border, rgba(127,127,127,0.2))",
                              display: "grid",
                              gap: "4px",
                            }}
                          >
                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "space-between",
                                gap: "8px",
                              }}
                            >
                              <strong style={{ fontSize: "0.94rem" }}>
                                {it.itemName || "Unnamed item"}
                              </strong>
                              {it.status ? (
                                <span
                                  style={{
                                    fontSize: "0.72rem",
                                    fontWeight: 700,
                                    textTransform: "capitalize",
                                    padding: "2px 8px",
                                    borderRadius: "999px",
                                    background:
                                      it.status === "purchased"
                                        ? "rgba(22, 163, 74, 0.14)"
                                        : "rgba(245, 158, 11, 0.16)",
                                    color: it.status === "purchased" ? "#15803d" : "#b45309",
                                    whiteSpace: "nowrap",
                                  }}
                                >
                                  {it.status}
                                </span>
                              ) : null}
                            </div>
                            <div
                              style={{
                                display: "flex",
                                flexWrap: "wrap",
                                gap: "4px 12px",
                                fontSize: "0.82rem",
                                opacity: 0.85,
                              }}
                            >
                              {it.categoryName ? <span>{it.categoryName}</span> : null}
                              {qty ? <span>Planned: {qty}</span> : null}
                              {purchasedQty ? <span>Purchased: {purchasedQty}</span> : null}
                              {it.approximateCost != null && it.approximateCost !== "" ? (
                                <span>Est: ₹{Number(it.approximateCost).toFixed(2)}</span>
                              ) : null}
                              {items.length === 1 &&
                              it.expensePrice != null &&
                              it.expensePrice !== "" ? (
                                <span>Actual: ₹{Number(it.expensePrice).toFixed(2)}</span>
                              ) : null}
                              {it.purchaseDate ? <span>Date: {it.purchaseDate}</span> : null}
                              {it.locationName ? <span>{it.locationName}</span> : null}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })()
          : null}
      </Modal>

      <Modal
        open={Boolean(commentModalRow)}
        title="Comment"
        onClose={() => setCommentModalRow(null)}
        footer={
          <button type="button" className="primary" onClick={() => setCommentModalRow(null)}>
            Close
          </button>
        }
      >
        {commentModalRow ? (
          <div style={{ display: "grid", gap: "10px" }}>
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: "6px 12px",
                fontSize: "0.84rem",
                opacity: 0.8,
              }}
            >
              <strong>
                {commentModalRow.item ||
                  commentModalRow.category ||
                  `Expense #${commentModalRow.expense_id || commentModalRow.id || ""}`}
              </strong>
              {commentModalRow.expense_date ? (
                <span>{dateValue(commentModalRow.expense_date)}</span>
              ) : null}
            </div>
            <div
              style={{
                padding: "12px 14px",
                borderRadius: "10px",
                background: "rgba(23, 105, 170, 0.08)",
                border: "1px solid var(--border, rgba(127,127,127,0.2))",
                whiteSpace: "pre-wrap",
                lineHeight: 1.55,
                fontSize: "0.93rem",
                overflowWrap: "anywhere",
              }}
            >
              {String(commentModalRow.comment || "").trim()}
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(shareModalRow)}
        title="Expense Shares"
        onClose={() => setShareModalRow(null)}
        footer={
          <button type="button" className="primary" onClick={() => setShareModalRow(null)}>
            Close
          </button>
        }
      >
        {shareModalRow
          ? (() => {
              const rowTotalCost = Number(
                shareModalRow.total_cost ?? shareModalRow.expense_amount ?? 0,
              );
              let entries = [];
              if (shareModalRow.share_price != null) {
                const amount = Number(shareModalRow.share_price);
                const pct =
                  Number.isFinite(amount) && rowTotalCost > 0
                    ? (amount / rowTotalCost) * 100
                    : null;
                entries = [
                  {
                    name: shareModalRow.survivor || "Survivor",
                    amount,
                    pct,
                  },
                ];
              } else {
                const raw = String(shareModalRow.share ?? "").trim();
                const lines = raw
                  ? raw
                      .replace(/,\s*(?=[^,\n]+:\s*₹)/g, "\n")
                      .split(/\r?\n/)
                      .map((l) => l.trim())
                      .filter(Boolean)
                  : [];
                entries = lines.map((line) => {
                  const m = line.match(/^(.+?):\s*₹?\s*([\d.,]+)(?:\s*\(([\d.,]+)\s*%\))?\s*$/);
                  if (m) {
                    const amount = Number(m[2].replace(/,/g, ""));
                    const pct =
                      m[3] != null && m[3] !== ""
                        ? Number(m[3].replace(/,/g, ""))
                        : Number.isFinite(amount) && rowTotalCost > 0
                          ? (amount / rowTotalCost) * 100
                          : null;
                    return { name: m[1].trim(), amount, pct };
                  }
                  return { name: line, amount: null, pct: null };
                });
              }
              const total = entries.reduce(
                (sum, e) => sum + (Number.isFinite(e.amount) ? e.amount : 0),
                0,
              );
              const totalPct = entries.reduce(
                (sum, e) => sum + (Number.isFinite(e.pct) ? e.pct : 0),
                0,
              );
              const allAmt = entries.every((e) => Number.isFinite(e.amount));
              const allPct = entries.every((e) => Number.isFinite(e.pct));
              return (
                <div style={{ display: "grid", gap: "12px" }}>
                  <div
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      gap: "6px 12px",
                      fontSize: "0.84rem",
                      opacity: 0.85,
                    }}
                  >
                    <strong>
                      {shareModalRow.item ||
                        shareModalRow.category ||
                        `Expense #${shareModalRow.expense_id || shareModalRow.id || ""}`}
                    </strong>
                    {shareModalRow.expense_date ? (
                      <span>{dateValue(shareModalRow.expense_date)}</span>
                    ) : null}
                  </div>
                  <div className="table-scroll">
                    <table className="data-table" style={{ width: "100%" }}>
                      <thead>
                        <tr>
                          <th>Survivor</th>
                          <th className="number-cell">Amount</th>
                          <th className="number-cell">%</th>
                        </tr>
                      </thead>
                      <tbody>
                        {entries.map((e, idx) => (
                          <tr key={`${e.name}-${idx}`}>
                            <td>{e.name}</td>
                            <td className="number-cell">
                              {Number.isFinite(e.amount) ? money(e.amount) : "—"}
                            </td>
                            <td className="number-cell">
                              {Number.isFinite(e.pct) ? `${e.pct.toFixed(2)}%` : "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      {entries.length > 1 && allAmt ? (
                        <tfoot>
                          <tr>
                            <th>Total</th>
                            <th className="number-cell">{money(total)}</th>
                            <th className="number-cell">
                              {allPct ? `${totalPct.toFixed(2)}%` : "—"}
                            </th>
                          </tr>
                        </tfoot>
                      ) : null}
                    </table>
                  </div>
                </div>
              );
            })()
          : null}
      </Modal>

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
