/**
 * @file frontend/src/pages/RecipeRequest/RecipeRequestListAndModals.jsx
 * @description Submitted recipe requests list, status filters, and reject/delete/acknowledge modals.
 */

import React from "react";
import { CheckCircle2, Clock, MapPin, Trash2, XCircle } from "lucide-react";
import Modal from "../../components/Modal/Modal";
import ConfirmDialog from "../../components/ConfirmDialog/ConfirmDialog";
import RecipeRequestAckDietModal from "../../components/RecipeRequestAckDietModal/RecipeRequestAckDietModal";
import { formatDisplayDate, formatTimestamp, todayIsoKolkata } from "./recipeRequestHelpers";

export default function RecipeRequestListAndModals({
  effectiveMinDate,
  ackDietModalData,
  confirmDelete,
  confirmReject,
  deleteTarget,
  deleting,
  handleAcknowledge,
  isManagerOrAdmin,
  isOffline,
  loadingList,
  offlineJobs,
  pendingCount,
  rejectReason,
  rejectTarget,
  rejecting,
  requests,
  setAckDietModalData,
  setDeleteTarget,
  setRejectReason,
  setRejectTarget,
  setStatusFilter,
  statusFilter,
  user,
}) {
  return (
    <>
      <section className="card recipe-request-card">
        <div className="recipe-request-list-header">
          <div>
            <h3>{isManagerOrAdmin ? "All Recipe Requests" : "My Recipe Requests"}</h3>
            <span className="recipe-request-count">
              {pendingCount} pending
            </span>
          </div>
          <div className="settings-segmented" role="group" aria-label="Filter status">
            {["all", "pending", "acknowledged", "rejected"].map((st) => (
              <button
                key={st}
                type="button"
                className={statusFilter === st ? "active" : ""}
                onClick={() => setStatusFilter(st)}
              >
                {st === "all" ? "All" : st === "pending" ? "Pending" : st === "acknowledged" ? "Acknowledged" : "Rejected"}
              </button>
            ))}
          </div>
        </div>

        {(() => {
          const todayIso = todayIsoKolkata();
          const offlineRows = offlineJobs
            .map((job) => {
              let payload = null;
              try {
                payload = job.body ? JSON.parse(job.body) : null;
              } catch {
                payload = null;
              }
              if (!payload) return null;
              const reqDate = String(payload.requestDate || effectiveMinDate).slice(0, 10);
              if (isOffline && reqDate !== todayIso && reqDate !== effectiveMinDate) return null;
              return {
                id: job.tempId || `offline:${job.id}`,
                offlineJobId: job.id,
                isOffline: true,
                offlineStatus: job.status || "pending",
                offlineError: job.lastError || null,
                status: "pending",
                source: payload.recipeId ? "recipe_master" : "custom",
                requestDate: reqDate,
                dietTiming: payload.dietTiming || "Breakfast",
                locationName: payload.locationName || "",
                recipeName: payload.recipeName || "Recipe request",
                notes: payload.notes || "",
                requestedByName: user?.fullName || user?.name || "",
                createdAt: job.createdAt || Date.now(),
              };
            })
            .filter(Boolean)
            .filter((row) => statusFilter === "all" || row.status === statusFilter);
          const mergedRequests = [...offlineRows, ...requests];

          if (loadingList && mergedRequests.length === 0) {
            return <p className="recipe-request-empty">Loading recipe requests…</p>;
          }
          if (mergedRequests.length === 0) {
            return <p className="recipe-request-empty">No recipe requests found.</p>;
          }
          return (
            <div className="recipe-request-list">
              {mergedRequests.map((item) => {
              const isPending = item.status === "pending";
              const isRejected = item.status === "rejected";
              const canDelete = isManagerOrAdmin || isPending || isRejected;
              const statusClass = isPending ? "is-pending" : isRejected ? "is-rejected" : "is-ack";
              return (
                <article
                  key={item.id}
                  className={`recipe-request-item ${statusClass}`}
                >
                  <div className="recipe-request-item-main">
                    <div className="recipe-request-item-top">
                      <strong>{item.recipeName}</strong>
                      <span className={`recipe-request-badge ${statusClass}`}>
                        {isPending ? (
                          <Clock size={12} />
                        ) : isRejected ? (
                          <XCircle size={12} />
                        ) : (
                          <CheckCircle2 size={12} />
                        )}
                        {isPending ? "Pending" : isRejected ? "Rejected" : "Acknowledged"}
                      </span>
                      <span className="recipe-request-source-tag">
                        {item.source === "recipe_master" ? "Recipe Master" : "Custom"}
                      </span>
                      {item.isOffline ? (
                        <span
                          className={`offline-data-badge status-${item.offlineStatus || "pending"}`}
                          title={
                            item.offlineStatus === "failed"
                              ? `Sync failed: ${item.offlineError || "Unknown error"}`
                              : "Added offline — will sync automatically when back online"
                          }
                        >
                          {item.offlineStatus === "failed" ? "Offline · Failed" : "Offline"}
                        </span>
                      ) : null}
                    </div>
                    <div className="recipe-request-meta">
                      <span>{formatDisplayDate(item.requestDate)}</span>
                      <span>• {item.dietTiming}</span>
                      {item.locationName ? (
                        <span className="recipe-request-loc">
                          <MapPin size={12} /> {item.locationName}
                        </span>
                      ) : null}
                      {isManagerOrAdmin && item.requestedByName ? (
                        <span>• By {item.requestedByName}</span>
                      ) : null}
                      {item.createdAt ? <span>• {formatTimestamp(item.createdAt)}</span> : null}
                    </div>
                    {item.notes ? <p className="recipe-request-notes">{item.notes}</p> : null}
                    {isRejected && item.rejectionReason ? (
                      <p className="recipe-request-reject-reason">
                        Reason: {item.rejectionReason}
                      </p>
                    ) : null}
                  </div>
                  <div className="recipe-request-item-actions">
                    {isManagerOrAdmin && isPending ? (
                      <>
                        <button
                          type="button"
                          className="primary small"
                          onClick={() => handleAcknowledge(item.id)}
                        >
                          <CheckCircle2 size={14} />
                          <span>Acknowledge</span>
                        </button>
                        <button
                          type="button"
                          className="danger small"
                          onClick={() => {
                            setRejectTarget(item);
                            setRejectReason("");
                          }}
                        >
                          <XCircle size={14} />
                          <span>Reject</span>
                        </button>
                      </>
                    ) : null}
                    {canDelete ? (
                      <button
                        type="button"
                        className="secondary small icon-only"
                        title="Delete request"
                        aria-label="Delete request"
                        onClick={() => setDeleteTarget(item)}
                      >
                        <Trash2 size={14} />
                      </button>
                    ) : null}
                  </div>
                </article>
              );
              })}
            </div>
          );
        })()}
      </section>

      <Modal
        open={Boolean(rejectTarget)}
        title="Reject Recipe Request"
        onClose={() => {
          if (!rejecting) {
            setRejectTarget(null);
            setRejectReason("");
          }
        }}
        footer={
          <>
            <button
              type="button"
              className="secondary"
              disabled={rejecting}
              onClick={() => {
                setRejectTarget(null);
                setRejectReason("");
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="danger"
              disabled={rejecting}
              onClick={confirmReject}
            >
              {rejecting ? "Rejecting…" : "Reject Request"}
            </button>
          </>
        }
      >
        <form onSubmit={confirmReject} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <p style={{ margin: 0 }}>
            {rejectTarget
              ? `Reject "${rejectTarget.recipeName}" (${rejectTarget.dietTiming}, ${formatDisplayDate(rejectTarget.requestDate)})?`
              : ""}
          </p>
          <label>
            <span>Reason (optional)</span>
            <textarea
              rows={2}
              maxLength={300}
              placeholder="Optional reason for rejecting this request..."
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
            />
          </label>
        </form>
      </Modal>

      <RecipeRequestAckDietModal
        open={Boolean(ackDietModalData)}
        data={ackDietModalData}
        onClose={() => setAckDietModalData(null)}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Remove Recipe Request"
        message={
          deleteTarget
            ? `Are you sure you want to remove "${deleteTarget.recipeName}" (${deleteTarget.dietTiming}, ${formatDisplayDate(deleteTarget.requestDate)})?`
            : ""
        }
        busy={deleting}
        onCancel={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        onConfirm={confirmDelete}
      />
    </>
  );
}
