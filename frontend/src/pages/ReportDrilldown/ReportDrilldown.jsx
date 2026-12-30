/**
 * @file frontend/src/pages/ReportDrilldown/ReportDrilldown.jsx
 * @description React page component for Report Drilldown.
 * @exports ReportDrilldown
 */

import { money, formatExpenseType } from "../../lib/formatters.js";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ExternalLink, Filter } from "lucide-react";
import { useStickyFilterBanner } from "../../hooks/useStickyFilterBanner";
import { api } from "../../lib/api";
import ProofViewer from "../../components/ProofViewer/ProofViewer";
import { usePersistedModalState } from "../../hooks/usePersistedModalState";
import { formatDateKolkata } from "../../utils/dates";

const REPORT_DRILLDOWN_PAYLOAD_KEY = "reports_drilldown_payload_v1";

function proofFileName(row) {
  const date = row.expense_date ? String(row.expense_date).slice(0, 10) : "expense";
  const item = String(row.item || "proof")
    .trim()
    .replace(/[^a-z0-9]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
  return `expense-proof-${date}-${item || "proof"}.pdf`;
}

function readDrilldownPayload() {
  try {
    const raw = sessionStorage.getItem(REPORT_DRILLDOWN_PAYLOAD_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

export default function ReportDrilldown({ navigate }) {
  const [payload] = useState(() => readDrilldownPayload());
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(Boolean(payload));
  const [error, setError] = useState("");
  const [proofViewer, setProofViewer] = usePersistedModalState("proofViewer", null);

  const headerAnchorRef = useRef(null);
  const { stickyHeaderOffset, showFloatingBanner } = useStickyFilterBanner(headerAnchorRef, [
    Boolean(data),
    loading,
  ]);

  useEffect(() => {
    if (!payload) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError("");

    api("/reports/drilldown", {
      method: "POST",
      body: JSON.stringify({
        config: payload.config || {},
        groupBy: payload.groupBy || [],
        groupValues: payload.groupValues || {},
      }),
      loadingMessage: "Loading raw data for report group…",
    })
      .then((res) => {
        if (!cancelled) {
          setData(res);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err?.message || "Unable to load drilldown data.");
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [payload]);

  const openProof = (row) => {
    const expId = row.expense_id || row.id || null;
    if (!row.proof_url && !expId) return;
    setProofViewer({
      expenseId: expId,
      url: row.proof_url || "",
      title: row.item ? `${row.item} — Proof` : "Expense proof",
      fileName: proofFileName(row),
    });
  };

  const displayChips = useMemo(() => {
    const groupChips = Array.isArray(payload?.groupChips) ? payload.groupChips : [];
    const filterChips = Array.isArray(payload?.filterChips) ? payload.filterChips : [];

    const classifyChip = (chip, isGroup) => {
      const labelLower = String(chip?.label || "")
        .trim()
        .toLowerCase();
      const valStr = String(chip?.value || "").trim();
      const itemCount = valStr
        ? valStr
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean).length
        : 1;

      if (labelLower === "date") {
        return { dimension: "time", rank: 4, count: 1, isGroup };
      }
      if (labelLower === "week") {
        return { dimension: "time", rank: 3, count: 1, isGroup };
      }
      if (labelLower === "date range") {
        const parts = valStr.split("→").map((s) => s.trim());
        const sameDay = parts.length === 2 && parts[0] && parts[0] === parts[1];
        return { dimension: "time", rank: sameDay ? 4 : 2, count: sameDay ? 1 : 2, isGroup };
      }
      if (labelLower === "month") {
        return { dimension: "time", rank: 2, count: 1, isGroup };
      }
      if (labelLower === "year") {
        return { dimension: "time", rank: 1, count: 1, isGroup };
      }
      if (labelLower === "category" || labelLower === "categories") {
        return { dimension: "category", rank: 1, count: isGroup ? 1 : itemCount, isGroup };
      }
      if (labelLower === "item" || labelLower === "items") {
        return { dimension: "item", rank: 1, count: isGroup ? 1 : itemCount, isGroup };
      }
      if (labelLower === "survivor" || labelLower === "survivors") {
        return { dimension: "survivor", rank: 1, count: isGroup ? 1 : itemCount, isGroup };
      }
      return { dimension: `other:${labelLower}`, rank: 1, count: itemCount, isGroup };
    };

    const bestByDim = new Map();
    const order = [];

    const consider = (chip, isGroup) => {
      if (!chip || !chip.label) return;
      const meta = classifyChip(chip, isGroup);
      const existing = bestByDim.get(meta.dimension);
      if (!existing) {
        bestByDim.set(meta.dimension, { chip, meta });
        order.push(meta.dimension);
        return;
      }
      const prev = existing.meta;
      // Keep the chip with fewer values (smaller count), or higher specificity rank (for time),
      // preferring the group chip on exact ties.
      const shouldReplace =
        meta.dimension === "time"
          ? meta.rank > prev.rank || (meta.rank === prev.rank && meta.isGroup && !prev.isGroup)
          : meta.count < prev.count || (meta.count === prev.count && meta.isGroup && !prev.isGroup);
      if (shouldReplace) {
        bestByDim.set(meta.dimension, { chip, meta });
      }
    };

    for (const c of groupChips) consider(c, true);
    for (const c of filterChips) consider(c, false);

    return order.map((dim) => bestByDim.get(dim).chip);
  }, [payload]);

  const stickyFilterText = useMemo(() => {
    const parts = displayChips.map((c) => `${c.label}: ${c.value}`);
    if (data) {
      parts.push(`${data.rows?.length || 0} row(s) · ${money(data.total)}`);
    }
    return parts.join(" · ");
  }, [displayChips, data]);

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
            onClick={() => navigate("/report")}
          >
            <ArrowLeft size={17} />
            Back to Report
          </button>

          <h1>Report Drilldown</h1>
          <p>Raw expense records matching the selected summarised report group.</p>
        </div>
      </div>

      {payload ? (
        <div className="card" ref={headerAnchorRef} style={{ marginBottom: "14px" }}>
          <div className="card-title" style={{ marginBottom: "10px" }}>
            <strong style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
              <Filter size={16} />
              Filters &amp; Selected Group
            </strong>
            {data ? (
              <span>
                {data.rows?.length || 0} row(s) · total {money(data.total)}
              </span>
            ) : null}
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
            {displayChips.length ? (
              displayChips.map((chip, idx) => (
                <span className="chip" key={`chip-${idx}`}>
                  <strong>{chip.label}:</strong>&nbsp;{chip.value}
                </span>
              ))
            ) : (
              <span className="chip" style={{ opacity: 0.8 }}>
                No filters applied
              </span>
            )}
          </div>
        </div>
      ) : null}

      {!payload ? (
        <div className="empty-card">
          No report group selected. Go back to the Report page and click the drill-down icon on any
          summarised row.
        </div>
      ) : null}

      {loading ? <div className="empty-card">Loading matching expense data…</div> : null}

      {!loading && error ? <div className="empty-card">{error}</div> : null}

      {!loading && !error && payload && data ? (
        <div className="card dashboard-drilldown-card">
          <div className="card-title">
            <strong>Raw Expense Data</strong>
            <span>
              {data.rows?.length || 0} raw row(s) · total expense {money(data.total)}
            </span>
          </div>

          {data.rows?.length ? (
            <div className="table-scroll">
              <table className="data-table report-drilldown-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Location</th>
                    <th>Category</th>
                    <th>Item</th>
                    <th className="number-cell">Qty</th>
                    <th>Unit</th>
                    <th>Survivor</th>
                    <th>Expense type</th>
                    <th className="number-cell">Amount</th>
                    <th>Comment</th>
                    <th>Proof</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((row, index) => (
                    <tr key={`${row.expense_id || row.id || index}-${index}`}>
                      <td>{formatDateKolkata(row.expense_date)}</td>
                      <td>{row.location || "—"}</td>
                      <td>{row.category || "—"}</td>
                      <td>{row.item || "—"}</td>
                      <td className="number-cell">
                        {row.quantity != null ? String(row.quantity) : "—"}
                      </td>
                      <td>{row.unit || "—"}</td>
                      <td>{row.survivor || "—"}</td>
                      <td>{formatExpenseType(row.expense_type ?? row.expenseType)}</td>
                      <td className="number-cell">{money(row.expense_amount ?? row.total_cost)}</td>
                      <td style={{ whiteSpace: "pre-line" }}>
                        {row.comment
                          ? String(row.comment)
                              .split(/\r?\n/)
                              .map((line, idx, arr) => (
                                <span key={idx}>
                                  {line}
                                  {idx < arr.length - 1 ? <br /> : null}
                                </span>
                              ))
                          : "—"}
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
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="empty-card">No matching expense data.</div>
          )}
        </div>
      ) : null}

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
