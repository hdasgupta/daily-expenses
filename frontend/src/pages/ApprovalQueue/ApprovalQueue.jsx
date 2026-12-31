/**
 * @file frontend/src/pages/ApprovalQueue/ApprovalQueue.jsx
 * @description Biometric-Protected Approval Queue for manager/admin sign-offs on
 *              high-value expenses, bulk edits, and Recipe Requests.
 * @exports ApprovalQueue
 */

import React, { useCallback, useEffect, useState } from "react";
import {
  Check,
  Fingerprint,
  Plus,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from "lucide-react";
import Modal from "../../components/Modal/Modal";
import { useGlobalLocationFilter } from "../../hooks/useGlobalLocationFilter";
import { api, showToast } from "../../lib/api";
import { isNativeBiometricAvailable, requireBiometricGate } from "../../lib/biometricGate";
import { money } from "../../lib/formatters";
import ApprovalAuditTab from "./ApprovalAuditTab";
import "./approvalQueue.css";

const TYPE_LABELS = {
  all: "All Pending",
  high_value_expense: "High-Value Expenses",
  recipe_request: "Recipe Requests",
  bulk_edit: "Bulk Edits",
};

function makeNonce() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function ApprovalQueue() {
  const globalLocation = useGlobalLocationFilter();
  const [activeTab, setActiveTab] = useState("queue");
  const [typeFilter, setTypeFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [queueData, setQueueData] = useState({
    threshold: 2000,
    counts: { total: 0, highValueExpenses: 0, recipeRequests: 0, bulkEdits: 0 },
    items: [],
  });
  const [auditRows, setAuditRows] = useState([]);
  const [bioInfo, setBioInfo] = useState({ available: false, status: "web" });
  const [busyKey, setBusyKey] = useState("");
  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectReason, setRejectReason] = useState("");
  const [thresholdInput, setThresholdInput] = useState("2000");
  const [savingThreshold, setSavingThreshold] = useState(false);
  const [verifyingChain, setVerifyingChain] = useState(false);
  const [chainResult, setChainResult] = useState(null);
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkTitle, setBulkTitle] = useState("");
  const [bulkSummary, setBulkSummary] = useState("");
  const [bulkAmount, setBulkAmount] = useState("");

  useEffect(() => {
    void isNativeBiometricAvailable({ allowDeviceCredential: true }).then(setBioInfo);
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (globalLocation.isLocked && globalLocation.id) {
        qs.set("locationId", globalLocation.id);
      }
      if (typeFilter !== "all") {
        qs.set("type", typeFilter);
      }
      const [qRes, aRes] = await Promise.all([
        api(`/approvals/queue?${qs.toString()}`, { silent: true }),
        api("/approvals/audit?limit=100", { silent: true }),
      ]);
      if (qRes) {
        setQueueData(qRes);
        setThresholdInput(String(qRes.threshold ?? 2000));
      }
      setAuditRows(Array.isArray(aRes?.rows) ? aRes.rows : []);
    } catch (err) {
      showToast("error", err?.message || "Unable to load approval queue.");
    } finally {
      setLoading(false);
    }
  }, [globalLocation.isLocked, globalLocation.id, typeFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const executeDecision = async (item, decision, reason = "") => {
    const verb = decision === "approve" ? "Approve" : "Reject";
    const gate = await requireBiometricGate({
      title: `${verb} ${TYPE_LABELS[item.entityType] || "Item"}`,
      subtitle: "Manager biometric sign-off required",
      description: `${item.title}${item.amount ? ` (${money(item.amount)})` : ""}`,
      allowDeviceCredential: true,
    });
    if (!gate.allowed) {
      showToast("error", gate.message || "Biometric sign-off cancelled.");
      return false;
    }

    setBusyKey(item.queueKey);
    try {
      const res = await api("/approvals/decide", {
        method: "POST",
        body: JSON.stringify({
          entityType: item.entityType,
          entityId: item.entityId,
          decision,
          reason,
          amount: item.amount || 0,
          locationId: item.locationId || null,
          title: item.title,
          biometricVerified: !gate.bypassed,
          biometricMethod: gate.bypassed ? "web_fallback" : "android_biometric_prompt",
          biometricNonce: makeNonce(),
        }),
        loadingMessage: `${verb === "Approve" ? "Approving" : "Rejecting"} with audit seal…`,
      });
      const hashPreview = String(res?.auditEntry?.entry_hash || "").slice(0, 10);
      showToast(
        "success",
        `${verb === "Approve" ? "Approved" : "Rejected"} & sealed (SHA-256: ${hashPreview}…).`,
      );
      await loadData();
      return true;
    } catch (err) {
      showToast("error", err?.message || "Failed to record approval decision.");
      return false;
    } finally {
      setBusyKey("");
    }
  };

  const handleSaveThreshold = async (e) => {
    e.preventDefault();
    const num = Number(thresholdInput);
    if (!Number.isFinite(num) || num < 0) {
      showToast("error", "Enter a valid non-negative amount.");
      return;
    }
    const gate = await requireBiometricGate({
      title: "Update Approval Threshold",
      subtitle: `Set high-value expense threshold to ${money(num)}`,
      allowDeviceCredential: true,
    });
    if (!gate.allowed) {
      showToast("error", gate.message || "Biometric sign-off cancelled.");
      return;
    }
    setSavingThreshold(true);
    try {
      await api("/approvals/threshold", {
        method: "PUT",
        body: JSON.stringify({
          threshold: num,
          biometricVerified: !gate.bypassed,
          biometricMethod: gate.bypassed ? "web_fallback" : "android_biometric_prompt",
          biometricNonce: makeNonce(),
        }),
        loadingMessage: "Updating threshold…",
      });
      showToast("success", `High-value expense threshold updated to ${money(num)}.`);
      await loadData();
    } catch (err) {
      showToast("error", err?.message || "Failed to update threshold.");
    } finally {
      setSavingThreshold(false);
    }
  };

  const handleVerifyChain = async () => {
    setVerifyingChain(true);
    try {
      const res = await api("/approvals/verify-chain", { silent: true });
      setChainResult(res || null);
      showToast(
        res?.valid ? "success" : "error",
        res?.valid
          ? `Audit chain verified (${res.totalEntries} entries intact).`
          : `Audit chain broken at entry #${res?.brokenAtId}.`,
      );
    } catch (err) {
      showToast("error", err?.message || "Unable to verify audit chain.");
    } finally {
      setVerifyingChain(false);
    }
  };

  const handleSubmitBulkRequest = async (e) => {
    e.preventDefault();
    if (!bulkTitle.trim()) return;
    try {
      await api("/approvals/queue", {
        method: "POST",
        body: JSON.stringify({
          entityType: "bulk_edit",
          title: bulkTitle.trim(),
          summary: bulkSummary.trim(),
          amount: Number(bulkAmount || 0) || 0,
          locationId: globalLocation.isLocked ? globalLocation.id : null,
        }),
        loadingMessage: "Queuing approval request…",
      });
      setBulkModalOpen(false);
      setBulkTitle("");
      setBulkSummary("");
      setBulkAmount("");
      showToast("success", "Bulk edit request queued for biometric sign-off.");
      await loadData();
    } catch (err) {
      showToast("error", err?.message || "Failed to queue bulk edit request.");
    }
  };

  return (
    <div className="approval-queue-page">
      <div className="page-heading">
        <div>
          <h1>Biometric Approval Queue</h1>
          <p>
            Manager sign-offs for high-value expenses, bulk edits, and Recipe Requests with a
            tamper-evident SHA-256 audit log.
          </p>
        </div>
        <div className="form-actions">
          <span className={`approval-bio-pill ${bioInfo.available ? "is-verified" : ""}`}>
            <Fingerprint size={14} />
            {bioInfo.available ? "BiometricGate Active" : "Web Fallback Mode"}
          </span>
          <button
            type="button"
            className="secondary"
            onClick={() => setBulkModalOpen(true)}
            style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
          >
            <Plus size={15} />
            Queue Bulk Edit
          </button>
          <button
            type="button"
            className="secondary"
            disabled={loading}
            onClick={() => void loadData()}
            style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
          >
            <RefreshCw size={15} className={loading ? "spin" : ""} />
            Refresh
          </button>
        </div>
      </div>

      <div className="approval-kpi-grid">
        <div className="card approval-kpi-card">
          <span className="muted">Total Pending</span>
          <strong>{queueData.counts?.total || 0}</strong>
        </div>
        <div className="card approval-kpi-card">
          <span className="muted">High-Value (&ge; {money(queueData.threshold || 0)})</span>
          <strong>{queueData.counts?.highValueExpenses || 0}</strong>
        </div>
        <div className="card approval-kpi-card">
          <span className="muted">Recipe Requests</span>
          <strong>{queueData.counts?.recipeRequests || 0}</strong>
        </div>
        <div className="card approval-kpi-card">
          <span className="muted">Bulk Edits</span>
          <strong>{queueData.counts?.bulkEdits || 0}</strong>
        </div>
      </div>

      <div className="approval-tabs-bar">
        <button
          type="button"
          className={`approval-tab-btn${activeTab === "queue" ? " is-active" : ""}`}
          onClick={() => setActiveTab("queue")}
        >
          <ShieldCheck size={15} />
          Pending Queue ({queueData.counts?.total || 0})
        </button>
        <button
          type="button"
          className={`approval-tab-btn${activeTab === "audit" ? " is-active" : ""}`}
          onClick={() => setActiveTab("audit")}
        >
          <Fingerprint size={15} />
          Audit Log ({auditRows.length})
        </button>
      </div>

      {activeTab === "queue" ? (
        <section className="card" style={{ display: "grid", gap: "12px" }}>
          <div className="approval-toolbar">
            <div className="approval-filter-pills">
              {Object.entries(TYPE_LABELS).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`approval-pill-btn${typeFilter === key ? " is-active" : ""}`}
                  onClick={() => setTypeFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>
            <form onSubmit={handleSaveThreshold} className="approval-threshold-form">
              <SlidersHorizontal size={14} className="muted" />
              <span className="muted" style={{ fontSize: "0.78rem" }}>Threshold ₹</span>
              <input
                type="number"
                min="0"
                step="100"
                value={thresholdInput}
                onChange={(e) => setThresholdInput(e.target.value)}
                style={{ width: "92px", padding: "4px 8px" }}
              />
              <button type="submit" className="secondary" disabled={savingThreshold}>
                Save
              </button>
            </form>
          </div>

          {loading ? (
            <div className="empty-card">Loading pending approvals…</div>
          ) : !queueData.items?.length ? (
            <div className="empty-card">No pending items requiring sign-off.</div>
          ) : (
            <div className="approval-list">
              {queueData.items.map((item) => {
                const isBusy = busyKey === item.queueKey;
                return (
                  <div key={item.queueKey} className="approval-item-card">
                    <div className="approval-item-info">
                      <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                        <span className="approval-type-pill">
                          {TYPE_LABELS[item.entityType] || item.entityType}
                        </span>
                        <strong>{item.title}</strong>
                        {item.amount > 0 ? (
                          <span className="approval-amount">{money(item.amount)}</span>
                        ) : null}
                      </div>
                      <div className="muted" style={{ fontSize: "0.82rem", marginTop: "4px" }}>
                        {item.locationName} · Requested by {item.requestedBy}
                        {item.summary ? ` · ${item.summary}` : ""}
                      </div>
                    </div>
                    <div className="approval-item-actions">
                      <button
                        type="button"
                        className="primary"
                        disabled={isBusy}
                        onClick={() => void executeDecision(item, "approve")}
                        style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}
                      >
                        <Fingerprint size={14} />
                        <Check size={14} />
                        {isBusy ? "Signing…" : "Approve"}
                      </button>
                      <button
                        type="button"
                        className="danger"
                        disabled={isBusy}
                        onClick={() => {
                          setRejectTarget(item);
                          setRejectReason("");
                        }}
                        style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}
                      >
                        <X size={14} />
                        Reject
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      ) : (
        <ApprovalAuditTab
          auditRows={auditRows}
          verifyingChain={verifyingChain}
          chainResult={chainResult}
          onVerifyChain={handleVerifyChain}
        />
      )}

      <Modal
        open={Boolean(rejectTarget)}
        title={`Reject — ${rejectTarget?.title || ""}`}
        onClose={() => setRejectTarget(null)}
        footer={
          <>
            <button type="button" className="secondary" onClick={() => setRejectTarget(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="danger"
              disabled={!rejectTarget || Boolean(busyKey)}
              onClick={async () => {
                if (!rejectTarget) return;
                const ok = await executeDecision(rejectTarget, "reject", rejectReason);
                if (ok) setRejectTarget(null);
              }}
            >
              Confirm Biometric Reject
            </button>
          </>
        }
      >
        <label style={{ display: "grid", gap: "6px" }}>
          <span>Rejection reason (recorded in SHA-256 audit log)</span>
          <textarea
            rows={3}
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder="Optional reason for rejection…"
          />
        </label>
      </Modal>

      <Modal
        open={bulkModalOpen}
        title="Queue Bulk Edit for Biometric Sign-Off"
        onClose={() => setBulkModalOpen(false)}
        footer={
          <>
            <button type="button" className="secondary" onClick={() => setBulkModalOpen(false)}>
              Cancel
            </button>
            <button type="submit" form="bulk-approval-form" className="primary">
              Queue Request
            </button>
          </>
        }
      >
        <form id="bulk-approval-form" onSubmit={handleSubmitBulkRequest} style={{ display: "grid", gap: "10px" }}>
          <label style={{ display: "grid", gap: "4px" }}>
            <span>Title *</span>
            <input
              type="text"
              required
              value={bulkTitle}
              onChange={(e) => setBulkTitle(e.target.value)}
              placeholder="e.g., Bulk update December grocery category"
            />
          </label>
          <label style={{ display: "grid", gap: "4px" }}>
            <span>Affected Amount (₹, optional)</span>
            <input
              type="number"
              min="0"
              step="0.01"
              value={bulkAmount}
              onChange={(e) => setBulkAmount(e.target.value)}
              placeholder="0"
            />
          </label>
          <label style={{ display: "grid", gap: "4px" }}>
            <span>Summary / Details</span>
            <textarea
              rows={3}
              value={bulkSummary}
              onChange={(e) => setBulkSummary(e.target.value)}
              placeholder="Describe the bulk edit scope…"
            />
          </label>
        </form>
      </Modal>
    </div>
  );
}
