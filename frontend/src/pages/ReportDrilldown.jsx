import React, { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ExternalLink, Filter } from "lucide-react";
import { useStickyFilterBanner } from "../hooks/useStickyFilterBanner";
import { api } from "../lib/api";
import ProofViewer from "../components/ProofViewer";
import { formatDateKolkata } from "../utils/dates";

const REPORT_DRILLDOWN_PAYLOAD_KEY = "reports_drilldown_payload_v1";

function money(value) {
  return `₹${Number(value || 0).toFixed(2)}`;
}

function formatExpenseType(value) {
  const normalized = String(value || "")
    .trim()
    .toLowerCase();
  if (normalized === "online") return "Online";
  if (normalized === "cash") return "Cash";
  return value ? String(value) : "—";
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
  const [proofViewer, setProofViewer] = useState(null);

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

  const groupChips = Array.isArray(payload?.groupChips) ? payload.groupChips : [];
  const filterChips = Array.isArray(payload?.filterChips) ? payload.filterChips : [];

  const stickyFilterText = useMemo(() => {
    const parts = [
      ...groupChips.map((c) => `${c.label}: ${c.value}`),
      ...filterChips.map((c) => `${c.label}: ${c.value}`),
    ];
    if (data) {
      parts.push(`${data.rows?.length || 0} row(s) · ${money(data.total)}`);
    }
    return parts.join(" · ");
  }, [groupChips, filterChips, data]);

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
            {groupChips.map((chip, idx) => (
              <span className="chip" key={`group-${idx}`}>
                <strong>{chip.label}:</strong>&nbsp;{chip.value}
              </span>
            ))}
            {filterChips.length ? (
              filterChips.map((chip, idx) => (
                <span className="chip" key={`filter-${idx}`}>
                  <strong>{chip.label}:</strong>&nbsp;{chip.value}
                </span>
              ))
            ) : (
              <span className="chip" style={{ opacity: 0.8 }}>
                No extra filters applied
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
              <table className="data-table dashboard-drilldown-table">
                <thead>
                  <tr>
                    <th>Date</th>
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
                      <td>{row.category || "—"}</td>
                      <td>{row.item || "—"}</td>
                      <td className="number-cell">
                        {row.quantity != null ? String(row.quantity) : "—"}
                      </td>
                      <td>{row.unit || "—"}</td>
                      <td>{row.survivor || "—"}</td>
                      <td>{formatExpenseType(row.expense_type ?? row.expenseType)}</td>
                      <td className="number-cell">
                        {money(row.expense_amount ?? row.total_cost)}
                      </td>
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
