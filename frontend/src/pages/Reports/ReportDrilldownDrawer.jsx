/**
 * @file frontend/src/pages/Reports/ReportDrilldownDrawer.jsx
 * @description Slide-over drawer showing the underlying expense entries and attached receipt proofs
 *              when tapping a summarised row on Reports, without leaving the current report view.
 * @exports ReportDrilldownDrawer
 */

import React, { useEffect, useMemo, useState } from "react";
import { ExternalLink, FileText, Search, X } from "lucide-react";
import { api } from "../../lib/api";
import { formatDateKolkata } from "../../utils/dates.js";
import "./reportDrilldownDrawer.css";

function formatMoney(value) {
  return `₹${Number(value || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function buildProofFileName(row) {
  const date = String(row?.expense_date || row?.date || "").slice(0, 10) || "expense";
  const item = String(row?.item || "proof")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  return `expense-proof-${date}-${item || "proof"}.pdf`;
}

export default function ReportDrilldownDrawer({
  payload,
  onClose,
  onOpenProof,
  onOpenFullPage,
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState("");
  const [proofsOnly, setProofsOnly] = useState(false);

  useEffect(() => {
    if (!payload) return undefined;
    let cancelled = false;
    setLoading(true);
    setError("");
    setRows([]);
    setSearch("");
    setProofsOnly(false);

    api("/reports/drilldown", {
      method: "POST",
      body: JSON.stringify({
        config: payload.config || {},
        groupBy: payload.groupBy || [],
        groupValues: payload.groupValues || {},
      }),
      silent: true,
    })
      .then((res) => {
        if (cancelled) return;
        const list = Array.isArray(res?.rows) ? res.rows : [];
        setRows(list);
        setTotal(
          Number(
            res?.total ??
              list.reduce(
                (sum, r) => sum + Number(r?.expense_amount ?? r?.total_cost ?? r?.amount ?? r?.total ?? 0),
                0,
              ),
          ),
        );
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err?.message || "Unable to load underlying expense entries.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [payload]);

  useEffect(() => {
    if (!payload) return undefined;
    const onKeyDown = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [payload, onClose]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (proofsOnly && !row?.proof_url) return false;
      if (!q) return true;
      const hay = [
        row?.expense_date || row?.date,
        row?.category,
        row?.item,
        row?.location,
        row?.survivor,
        row?.comment,
        row?.payment_mode,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [rows, search, proofsOnly]);

  const proofCount = useMemo(
    () => rows.filter((r) => Boolean(r?.proof_url)).length,
    [rows],
  );

  if (!payload) return null;

  const groupChips = Array.isArray(payload.groupChips) ? payload.groupChips : [];
  const filterChips = Array.isArray(payload.filterChips) ? payload.filterChips : [];
  const displayTotal = rows.length ? total : Number(payload.groupTotal || 0);

  return (
    <div
      className="report-drilldown-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Summarised Row Drill-Down"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <aside className="report-drilldown-drawer">
        <header className="report-drilldown-head">
          <div className="report-drilldown-head-title">
            <h3>Group Drill-Down</h3>
            <div className="report-drilldown-chips">
              {groupChips.map((chip, idx) => (
                <span key={`g-${idx}`} className="report-drilldown-chip is-group">
                  <strong>{chip.label}:</strong> {chip.value}
                </span>
              ))}
            </div>
          </div>
          <div className="report-drilldown-head-actions">
            {typeof onOpenFullPage === "function" && (
              <button
                type="button"
                className="icon-button soft"
                title="Open full drill-down page"
                aria-label="Open full drill-down page"
                onClick={() => onOpenFullPage(payload)}
              >
                <ExternalLink size={16} />
              </button>
            )}
            <button
              type="button"
              className="icon-button"
              title="Close drawer"
              aria-label="Close drawer"
              onClick={onClose}
            >
              <X size={18} />
            </button>
          </div>
        </header>

        <div className="report-drilldown-summary">
          <div className="report-drilldown-stat">
            <span>Total</span>
            <strong>{formatMoney(displayTotal)}</strong>
          </div>
          <div className="report-drilldown-stat">
            <span>Entries</span>
            <strong>{loading ? "…" : filteredRows.length}</strong>
          </div>
          <div className="report-drilldown-stat">
            <span>Proofs</span>
            <strong>{loading ? "…" : proofCount}</strong>
          </div>
        </div>

        {filterChips.length > 0 && (
          <div className="report-drilldown-filters">
            {filterChips.map((chip, idx) => (
              <span key={`f-${idx}`} className="report-drilldown-chip">
                {chip.label}: {chip.value}
              </span>
            ))}
          </div>
        )}

        <div className="report-drilldown-toolbar">
          <label className="report-drilldown-search">
            <Search size={14} />
            <input
              type="search"
              placeholder="Filter entries in this group…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <button
            type="button"
            className={`report-drilldown-proof-toggle${proofsOnly ? " active" : ""}`}
            aria-pressed={proofsOnly}
            onClick={() => setProofsOnly((v) => !v)}
          >
            <FileText size={13} />
            <span>Proofs ({proofCount})</span>
          </button>
        </div>

        <div className="report-drilldown-body">
          {loading ? (
            <div className="report-drilldown-state">Loading underlying expenses…</div>
          ) : error ? (
            <div className="report-drilldown-state is-error">{error}</div>
          ) : filteredRows.length === 0 ? (
            <div className="report-drilldown-state">
              No matching expense entries found for this group.
            </div>
          ) : (
            <div className="report-drilldown-list">
              {filteredRows.map((row, idx) => {
                const expId = row.expense_id || row.id || null;
                const hasProof = Boolean(row.proof_url);
                const amountVal = row.expense_amount ?? row.total_cost ?? row.amount ?? row.total ?? 0;
                const dateVal = row.expense_date || row.date || "";
                const qtyText =
                  row.quantity != null && String(row.quantity).trim() !== ""
                    ? `${row.quantity}${row.unit ? ` ${row.unit}` : ""}`
                    : "";
                return (
                  <article
                    key={`${expId || "row"}-${idx}`}
                    className="report-drilldown-item"
                  >
                    <div className="report-drilldown-item-top">
                      <div className="report-drilldown-item-main">
                        <strong>{row.item || row.category || "Expense"}</strong>
                        <span className="report-drilldown-item-meta">
                          {dateVal ? formatDateKolkata(dateVal) : "—"}
                          {row.category && row.item ? ` · ${row.category}` : ""}
                          {row.location ? ` · ${row.location}` : ""}
                        </span>
                      </div>
                      <div className="report-drilldown-item-right">
                        <strong className="report-drilldown-amount">
                          {formatMoney(amountVal)}
                        </strong>
                        {hasProof && typeof onOpenProof === "function" ? (
                          <button
                            type="button"
                            className="report-drilldown-proof-btn"
                            title="View attached receipt proof"
                            onClick={() =>
                              onOpenProof({
                                expenseId: expId,
                                url: row.proof_url || "",
                                title: row.item ? `${row.item} — Proof` : "Expense proof",
                                fileName: buildProofFileName(row),
                              })
                            }
                          >
                            <FileText size={13} />
                            <span>Proof</span>
                          </button>
                        ) : null}
                      </div>
                    </div>
                    {(row.survivor || qtyText || row.payment_mode) && (
                      <div className="report-drilldown-item-sub">
                        {row.survivor ? <span>Survivor: {row.survivor}</span> : null}
                        {qtyText ? <span>Qty: {qtyText}</span> : null}
                        {row.payment_mode ? <span>Mode: {row.payment_mode}</span> : null}
                      </div>
                    )}
                    {row.comment ? (
                      <div className="report-drilldown-item-comment">{row.comment}</div>
                    ) : null}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
