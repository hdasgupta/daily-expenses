/**
 * @file frontend/src/pages/ApprovalQueue/ApprovalQueue.jsx
 * @description Biometric-Protected Approval Queue for Admin/Manager sign-offs on high-value expenses,
 *              bulk edits, and recipe requests with a tamper-evident SHA-256 audit log.
 * @exports ApprovalQueue
 */

import React, { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Fingerprint,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  XCircle,
} from "lucide-react";
import Modal from "../../components/Modal/Modal";
import { api, showToast } from "../../lib/api";
import { isNativeBiometricAvailable, requireBiometricGate } from "../../lib/biometricGate";
import { money } from "../../lib/formatters";
import { useGlobalLocationFilter } from "../../hooks/useGlobalLocationFilter";
import { formatDateKolkata } from "../../utils/dates";
import ApprovalAuditTrailSection from "./ApprovalAuditTrailSection";

const TYPE_OPTIONS = [
  { key: "", label: "All Types" },
  { key: "high_value_expense", label: "High-Value Expenses" },
  { key: "bulk_edit", label: "Bulk Edits" },
  { key: "recipe_request", label: "Recipe Requests" },
];

const TYPE_BADGE = {
  high_value_expense: "High-Value Expense",
  bulk_edit: "Bulk Edit",
  recipe_request: "Recipe Request",
};

export default function ApprovalQueue() {
  const globalLocation = useGlobalLocationFilter();
  const [activeTab, setActiveTab] = useState("pending"); // pending | decided | audit
  const [typeFilter, setTypeFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState([]);
  const [counts, setCounts] = useState({ total: 0, high_value_expense: 0, bulk_edit: 0, recipe_request: 0 });
  const [threshold, setThreshold] = useState(5000);
  const [thresholdInput, setThresholdInput] = useState("5000");
  const [savingThreshold, setSavingThreshold] = useState(false);

  const [auditRows, setAuditRows] = useState([]);
  const [verification, setVerification] = useState(null);
  const [verifying, setVerifying] = useState(false);
  const [bioStatus, setBioStatus] = useState({ available: false, status: "web" });

  const [decisionModal, setDecisionModal] = useState(null);
  const [decisionNote, setDecisionNote] = useState("");
  const [deciding, setDeciding] = useState(false);

  useEffect(() => {
    void isNativeBiometricAvailable({ allowDeviceCredential: true }).then(setBioStatus);
  }, []);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    try {
      const statusParam = activeTab === "decided" ? "all" : "pending";
      const qs = new URLSearchParams({ status: statusParam });
      if (typeFilter) qs.set("requestType", typeFilter);
      if (globalLocation.isLocked && globalLocation.id) {
        qs.set("locationId", globalLocation.id);
      }
      const res = await api(`/approvals?${qs.toString()}`, { silent: true });
      const rawItems = Array.isArray(res?.items) ? res.items : [];
      const filteredItems =
        activeTab === "decided" ? rawItems.filter((i) => i.status !== "pending") : rawItems;
      setItems(filteredItems);
      setCounts(res?.counts || { total: 0, high_value_expense: 0, bulk_edit: 0, recipe_request: 0 });
      if (res?.threshold) {
        setThreshold(Number(res.threshold));
        setThresholdInput(String(res.threshold));
      }
    } catch (err) {
      showToast("error", err?.message || "Unable to load approval queue.");
    } finally {
      setLoading(false);
    }
  }, [activeTab, typeFilter, globalLocation.isLocked, globalLocation.id]);

  const loadAudit = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ limit: "120" });
      if (typeFilter) qs.set("requestType", typeFilter);
      const res = await api(`/approvals/audit-log?${qs.toString()}`, { silent: true });
      setAuditRows(Array.isArray(res?.rows) ? res.rows : []);
      setVerification(res?.verification || null);
    } catch (err) {
      showToast("error", err?.message || "Unable to load audit log.");
    } finally {
      setLoading(false);
    }
  }, [typeFilter]);

  useEffect(() => {
    if (activeTab === "audit") {
      void loadAudit();
    } else {
      void loadQueue();
    }
  }, [activeTab, loadQueue, loadAudit]);

  const handleVerifyChain = async () => {
    setVerifying(true);
    try {
      const res = await api("/approvals/audit-log/verify", { silent: true });
      setVerification(res || null);
      if (res?.valid) {
        showToast("success", `Audit chain verified: ${res.totalEntries} entries intact.`);
      } else {
        showToast("error", `Chain integrity failure detected at entry #${res?.brokenAtId}.`);
      }
    } catch (err) {
      showToast("error", err?.message || "Failed to verify audit chain.");
    } finally {
      setVerifying(false);
    }
  };

  const handleSaveThreshold = async (e) => {
    e.preventDefault();
    const num = Number(thresholdInput);
    if (!Number.isFinite(num) || num < 100) {
      showToast("error", "High-value threshold must be at least ₹100.");
      return;
    }
    setSavingThreshold(true);
    try {
      const res = await api("/approvals/threshold", {
        method: "PUT",
        body: JSON.stringify({ threshold: num }),
      });
      setThreshold(Number(res?.threshold || num));
      showToast("success", `High-value expense threshold updated to ${money(res?.threshold || num)}.`);
      void loadQueue();
    } catch (err) {
      showToast("error", err?.message || "Unable to update threshold.");
    } finally {
      setSavingThreshold(false);
    }
  };

  const executeDecision = async (item, decision, note = "") => {
    if (!item || deciding) return;
    const actionLabel = decision === "approved" ? "Approve" : "Reject";
    const bio = await requireBiometricGate({
      title: `${actionLabel} Sign-Off`,
      subtitle: item.title || "Authorize approval decision",
      description:
        item.amount != null
          ? `${actionLabel} ${money(item.amount)} and seal in the tamper-evident audit log.`
          : `${actionLabel} request and seal in the tamper-evident audit log.`,
    });

    if (!bio.allowed) {
      showToast("error", bio.message || "Biometric sign-off cancelled.");
      return;
    }

    setDeciding(true);
    try {
      await api(`/approvals/${encodeURIComponent(item.id)}/decide`, {
        method: "POST",
        body: JSON.stringify({
          decision,
          note: String(note || "").trim(),
          biometricVerified: !bio.bypassed,
          biometricMethod: bio.bypassed ? `web_${bio.reason || "fallback"}` : "android_biometric",
        }),
        loadingMessage: `Recording ${actionLabel.toLowerCase()} sign-off…`,
      });
      showToast(
        "success",
        `${actionLabel}d and recorded in tamper-evident audit log${!bio.bypassed ? " (Biometric Verified)" : ""}.`,
      );
      setDecisionModal(null);
      setDecisionNote("");
      await loadQueue();
    } catch (err) {
      showToast("error", err?.message || "Failed to record approval decision.");
    } finally {
      setDeciding(false);
    }
  };

  return (
    <section style={{ display: "grid", gap: "14px" }}>
      <div className="page-heading">
        <div>
          <h1>Biometric Approval Queue</h1>
          <p>
            Authorize high-value expenses, bulk edits, and recipe requests with native biometric
            sign-off and a SHA-256 tamper-evident audit trail.
          </p>
        </div>
        <div className="form-actions">
          <button
            type="button"
            className="secondary"
            onClick={() => (activeTab === "audit" ? void loadAudit() : void loadQueue())}
            disabled={loading}
          >
            <RefreshCw size={15} className={loading ? "spin" : ""} />
            Refresh
          </button>
        </div>
      </div>

      <div
        className="card"
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "12px",
          padding: "10px 14px",
        }}
      >
        <div style={{ display: "inline-flex", alignItems: "center", gap: "8px", fontSize: "0.86rem" }}>
          <Fingerprint
            size={18}
            style={{ color: bioStatus.available ? "#16a34a" : "var(--primary)" }}
          />
          <span>
            <strong>BiometricGate:</strong>{" "}
            {bioStatus.available
              ? "Active (Android Fingerprint / Face / Device Lock)"
              : "Web Fallback Mode (Native Android BiometricPrompt enforced on APK)"}
          </span>
        </div>

        <form
          onSubmit={handleSaveThreshold}
          style={{ display: "inline-flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}
        >
          <SlidersHorizontal size={14} className="muted" />
          <label style={{ fontSize: "0.8rem", display: "inline-flex", alignItems: "center", gap: "6px" }}>
            <span>High-Value Threshold (₹):</span>
            <input
              type="number"
              min="100"
              step="100"
              value={thresholdInput}
              onChange={(e) => setThresholdInput(e.target.value)}
              style={{ width: "92px", padding: "4px 8px" }}
            />
          </label>
          <button type="submit" className="secondary" disabled={savingThreshold}>
            {savingThreshold ? "Saving…" : "Save"}
          </button>
        </form>
      </div>

      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
          {[
            { id: "pending", label: `Pending Queue (${activeTab === "pending" ? counts.total : "…"})` },
            { id: "decided", label: "Signed History" },
            { id: "audit", label: "Tamper-Evident Audit Log" },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={activeTab === tab.id ? "primary" : "secondary"}
              onClick={() => setActiveTab(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
          {TYPE_OPTIONS.map((opt) => (
            <button
              key={opt.key || "all"}
              type="button"
              className={typeFilter === opt.key ? "primary" : "secondary"}
              style={{ padding: "5px 10px", fontSize: "0.78rem" }}
              onClick={() => setTypeFilter(opt.key)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {activeTab === "audit" ? (
        <ApprovalAuditTrailSection
          auditRows={auditRows}
          verification={verification}
          loading={loading}
          verifying={verifying}
          onVerify={() => void handleVerifyChain()}
        />
      ) : loading && !items.length ? (
        <div className="empty-card">Loading approval queue…</div>
      ) : !items.length ? (
        <div className="empty-card">
          <ShieldCheck size={28} />
          <span>
            {activeTab === "pending"
              ? `No pending approvals (expenses ≥ ${money(threshold)}, bulk edits, or recipe requests).`
              : "No signed approval decisions recorded yet."}
          </span>
        </div>
      ) : (
        <div style={{ display: "grid", gap: "10px" }}>
          {items.map((item) => (
            <article
              key={item.id}
              className="card"
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "12px",
                flexWrap: "wrap",
                padding: "12px 14px",
              }}
            >
              <div style={{ flex: "1 1 260px", minWidth: 0, display: "grid", gap: "4px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                  <span className="badge" style={{ fontSize: "0.74rem" }}>
                    {TYPE_BADGE[item.requestType] || item.requestType}
                  </span>
                  {item.locationName ? (
                    <span className="muted" style={{ fontSize: "0.76rem" }}>
                      {item.locationName}
                    </span>
                  ) : null}
                  {item.amount != null ? (
                    <strong style={{ color: "var(--primary)", fontSize: "0.95rem" }}>
                      {money(item.amount)}
                    </strong>
                  ) : null}
                </div>
                <strong style={{ fontSize: "0.96rem" }}>{item.title}</strong>
                {item.summary ? (
                  <div className="muted" style={{ fontSize: "0.82rem" }}>
                    {item.summary}
                  </div>
                ) : null}
                <div className="muted" style={{ fontSize: "0.76rem" }}>
                  Requested by <strong>{item.requestedByName || "User"}</strong>
                  {item.createdAt ? ` · ${formatDateKolkata(String(item.createdAt).slice(0, 10))}` : ""}
                </div>
                {item.status !== "pending" ? (
                  <div style={{ fontSize: "0.78rem", display: "flex", gap: "8px", flexWrap: "wrap", marginTop: "2px" }}>
                    <strong style={{ color: item.status === "approved" ? "#16a34a" : "#dc2626" }}>
                      {item.status === "approved" ? "Approved" : "Rejected"} by {item.decidedByName || "Manager"}
                    </strong>
                    {item.biometricVerified ? (
                      <span style={{ display: "inline-flex", alignItems: "center", gap: "3px", color: "#16a34a" }}>
                        <Fingerprint size={12} /> Biometric Verified
                      </span>
                    ) : null}
                    {item.decisionNote ? <span className="muted">“{item.decisionNote}”</span> : null}
                  </div>
                ) : null}
              </div>

              {item.status === "pending" ? (
                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="primary"
                    disabled={deciding}
                    onClick={() => void executeDecision(item, "approved")}
                    style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
                  >
                    <Fingerprint size={15} />
                    <CheckCircle2 size={14} />
                    Approve
                  </button>
                  <button
                    type="button"
                    className="secondary danger"
                    disabled={deciding}
                    onClick={() => {
                      setDecisionModal({ item, decision: "rejected" });
                      setDecisionNote("");
                    }}
                    style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
                  >
                    <XCircle size={14} />
                    Reject
                  </button>
                </div>
              ) : null}
            </article>
          ))}
        </div>
      )}

      <Modal
        open={Boolean(decisionModal)}
        title={`Reject — ${decisionModal?.item?.title || "Request"}`}
        onClose={() => {
          if (!deciding) setDecisionModal(null);
        }}
        footer={
          <>
            <button type="button" className="secondary" disabled={deciding} onClick={() => setDecisionModal(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="danger"
              disabled={deciding}
              onClick={() => void executeDecision(decisionModal?.item, "rejected", decisionNote)}
              style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
            >
              <Fingerprint size={14} />
              {deciding ? "Signing…" : "Confirm Reject"}
            </button>
          </>
        }
      >
        <label style={{ display: "grid", gap: "6px" }}>
          <span>Rejection reason (recorded in tamper-evident audit trail)</span>
          <textarea
            rows={3}
            value={decisionNote}
            onChange={(e) => setDecisionNote(e.target.value)}
            placeholder="Optional note or reason for rejection…"
          />
        </label>
      </Modal>
    </section>
  );
}
