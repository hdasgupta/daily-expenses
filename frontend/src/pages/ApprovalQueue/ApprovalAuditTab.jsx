/**
 * @file frontend/src/pages/ApprovalQueue/ApprovalAuditTab.jsx
 * @description Tamper-evident SHA-256 hash-chained approval audit log tab with chain verification.
 */

import React from "react";
import { CheckCircle2, Fingerprint, ShieldAlert, ShieldCheck, XCircle } from "lucide-react";
import { money } from "../../lib/formatters";

export default function ApprovalAuditTab({
  auditRows,
  verifyingChain,
  chainResult,
  onVerifyChain,
}) {
  return (
    <section className="card" style={{ display: "grid", gap: "12px" }}>
      <div className="approval-audit-head">
        <div>
          <strong>Tamper-Evident Approval Audit Trail</strong>
          <small className="muted" style={{ display: "block" }}>
            Every manager sign-off is cryptographically linked to the previous entry via SHA-256.
          </small>
        </div>
        <button
          type="button"
          className="secondary"
          disabled={verifyingChain}
          onClick={onVerifyChain}
          style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
        >
          <ShieldCheck size={15} />
          {verifyingChain ? "Verifying…" : "Verify Hash Chain"}
        </button>
      </div>

      {chainResult ? (
        <div
          className={`approval-chain-banner ${chainResult.valid ? "is-valid" : "is-broken"}`}
          role="status"
        >
          {chainResult.valid ? <ShieldCheck size={16} /> : <ShieldAlert size={16} />}
          <span>
            {chainResult.valid
              ? `Chain intact across ${chainResult.totalEntries} signed record${
                  chainResult.totalEntries === 1 ? "" : "s"
                }.`
              : `Integrity alert at entry #${chainResult.brokenAtId}: ${chainResult.reason}.`}
          </span>
        </div>
      ) : null}

      {!auditRows.length ? (
        <div className="empty-card">No approval decisions recorded yet.</div>
      ) : (
        <div className="approval-audit-list">
          {auditRows.map((row) => {
            const isApproved = row.action === "approved";
            const isRejected = row.action === "rejected";
            return (
              <div key={row.id} className="approval-audit-row">
                <div className="approval-audit-row-top">
                  <div style={{ display: "inline-flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                    {isApproved ? (
                      <CheckCircle2 size={15} style={{ color: "#16a34a" }} />
                    ) : isRejected ? (
                      <XCircle size={15} style={{ color: "#dc2626" }} />
                    ) : (
                      <ShieldCheck size={15} style={{ color: "var(--primary)" }} />
                    )}
                    <strong style={{ textTransform: "capitalize" }}>{row.action.replace(/_/g, " ")}</strong>
                    <span className="approval-type-pill">{row.entity_type.replace(/_/g, " ")}</span>
                    <span className="muted" style={{ fontSize: "0.78rem" }}>#{row.entity_id}</span>
                    {Number(row.amount || 0) > 0 ? (
                      <strong>{money(row.amount)}</strong>
                    ) : null}
                  </div>
                  <span
                    className={`approval-bio-pill ${row.biometric_verified ? "is-verified" : ""}`}
                    title={row.biometric_method}
                  >
                    <Fingerprint size={12} />
                    {row.biometric_verified ? "Biometric Verified" : "Confirmed (Web)"}
                  </span>
                </div>
                <div className="muted" style={{ fontSize: "0.8rem" }}>
                  By <strong>{row.approver_name || "Manager"}</strong> ({row.approver_role || "manager"})
                  {" · "}
                  {new Date(row.created_at).toLocaleString("en-IN")}
                  {row.reason ? ` · "${row.reason}"` : ""}
                </div>
                <div className="approval-hash-line">
                  <span>SHA-256: <code>{String(row.entry_hash || "").slice(0, 18)}…</code></span>
                  <span>Prev: <code>{String(row.prev_hash || "").slice(0, 12)}…</code></span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
