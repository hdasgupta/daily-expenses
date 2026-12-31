/**
 * @file frontend/src/pages/ApprovalQueue/ApprovalAuditTrailSection.jsx
 * @description Tamper-evident SHA-256 hash-chained approval audit trail viewer & verifier.
 */

import React from "react";
import { AlertTriangle, CheckCircle2, Fingerprint, RefreshCw, ShieldCheck } from "lucide-react";
import { money } from "../../lib/formatters";
import { formatDateKolkata } from "../../utils/dates";

const TYPE_LABELS = {
  high_value_expense: "High-Value Expense",
  bulk_edit: "Bulk Edit",
  recipe_request: "Recipe Request",
};

const ACTION_LABELS = {
  queued: "Queued",
  approved: "Approved",
  rejected: "Rejected",
  recipe_acknowledged: "Recipe Approved",
  recipe_rejected: "Recipe Rejected",
};

function shortHash(h) {
  const s = String(h || "");
  if (s === "GENESIS") return "GENESIS";
  return s.length > 14 ? `${s.slice(0, 8)}…${s.slice(-6)}` : s;
}

export default function ApprovalAuditTrailSection({
  auditRows = [],
  verification = null,
  loading = false,
  verifying = false,
  onVerify,
}) {
  const isIntact = verification ? Boolean(verification.valid) : true;

  return (
    <section className="card" style={{ display: "grid", gap: "12px" }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "10px",
          flexWrap: "wrap",
        }}
      >
        <div>
          <h2 style={{ margin: 0, fontSize: "1.05rem", display: "inline-flex", alignItems: "center", gap: "6px" }}>
            <ShieldCheck size={17} />
            Tamper-Evident Approval Audit Trail
          </h2>
          <p className="muted" style={{ margin: "2px 0 0", fontSize: "0.82rem" }}>
            Every sign-off is cryptographically linked via SHA-256 hash chaining.
          </p>
        </div>

        <button
          type="button"
          className="secondary"
          disabled={verifying || loading}
          onClick={onVerify}
          style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
        >
          <RefreshCw size={14} className={verifying ? "spin" : ""} />
          {verifying ? "Verifying…" : "Verify Hash Chain"}
        </button>
      </div>

      {verification ? (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "8px",
            padding: "8px 12px",
            borderRadius: "10px",
            border: `1px solid ${isIntact ? "color-mix(in srgb, #16a34a 45%, var(--line))" : "color-mix(in srgb, #dc2626 55%, var(--line))"}`,
            background: isIntact
              ? "color-mix(in srgb, #16a34a 10%, var(--card))"
              : "color-mix(in srgb, #dc2626 12%, var(--card))",
            fontSize: "0.82rem",
          }}
        >
          <span style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontWeight: 600 }}>
            {isIntact ? (
              <>
                <CheckCircle2 size={16} style={{ color: "#16a34a" }} />
                SHA-256 Chain Intact ({verification.totalEntries} ledger entr{verification.totalEntries === 1 ? "y" : "ies"})
              </>
            ) : (
              <>
                <AlertTriangle size={16} style={{ color: "#dc2626" }} />
                Tampering Detected at Entry #{verification.brokenAtId}
              </>
            )}
          </span>
          <code style={{ fontSize: "0.75rem", opacity: 0.85 }}>
            Head: {shortHash(verification.latestHash)}
          </code>
        </div>
      ) : null}

      {loading && !auditRows.length ? (
        <div className="empty-card">Loading audit trail…</div>
      ) : !auditRows.length ? (
        <div className="empty-card">No approval audit entries recorded yet.</div>
      ) : (
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Timestamp</th>
                <th>Type</th>
                <th>Action</th>
                <th>Actor</th>
                <th>Biometric</th>
                <th>Amount / Details</th>
                <th>SHA-256 Hash</th>
              </tr>
            </thead>
            <tbody>
              {auditRows.map((row) => (
                <tr key={row.id}>
                  <td>{row.id}</td>
                  <td style={{ whiteSpace: "nowrap", fontSize: "0.8rem" }}>
                    {formatDateKolkata(String(row.created_at_iso || row.created_at || "").slice(0, 10))}
                    <div className="muted" style={{ fontSize: "0.72rem" }}>
                      {String(row.created_at_iso || "").slice(11, 19)} UTC
                    </div>
                  </td>
                  <td>{TYPE_LABELS[row.request_type] || row.request_type}</td>
                  <td>
                    <strong>{ACTION_LABELS[row.action] || row.action}</strong>
                  </td>
                  <td>
                    <div>{row.actor_name || "—"}</div>
                    {row.actor_role ? (
                      <small className="muted" style={{ textTransform: "capitalize" }}>
                        {row.actor_role}
                      </small>
                    ) : null}
                  </td>
                  <td>
                    {row.biometric_verified ? (
                      <span
                        className="badge"
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "4px",
                          color: "#16a34a",
                          fontWeight: 600,
                        }}
                      >
                        <Fingerprint size={12} /> Verified
                      </span>
                    ) : (
                      <span className="muted" style={{ fontSize: "0.76rem" }}>
                        {row.biometric_method || "Web / Fallback"}
                      </span>
                    )}
                  </td>
                  <td style={{ fontSize: "0.8rem" }}>
                    {row.amount != null ? <strong>{money(row.amount)}</strong> : null}
                    {row.details?.title || row.details?.recipeName ? (
                      <div>{row.details.title || row.details.recipeName}</div>
                    ) : null}
                    {row.details?.note || row.details?.reason ? (
                      <small className="muted">{row.details.note || row.details.reason}</small>
                    ) : null}
                  </td>
                  <td style={{ fontFamily: "monospace", fontSize: "0.72rem" }}>
                    <div title={row.entry_hash}>{shortHash(row.entry_hash)}</div>
                    <div className="muted" title={`Prev: ${row.prev_hash}`}>
                      ← {shortHash(row.prev_hash)}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
