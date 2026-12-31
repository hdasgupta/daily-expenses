/**
 * @file frontend/src/components/OfflineSyncBar/OfflineSyncBar.jsx
 * @description Compact status bar showing offline mode, queued/syncing jobs, and failed job retry controls.
 * @exports OfflineSyncBar
 */

import React, { useCallback, useEffect, useState } from "react";
import { AlertCircle, CloudOff, RefreshCw, Trash2, X } from "lucide-react";
import {
  OFFLINE_QUEUE_EVENT,
  cancelOfflineSync,
  clearFailedJobs,
  flushOfflineQueue,
  forceStopOfflineJob,
  forceStopOfflineSync,
  listOfflineJobs,
  removeOfflineJob,
  retryAllFailedJobs,
  retryOfflineJob,
} from "../../lib/offlineJobQueue";
import "./offlineSyncBar.css";

export default function OfflineSyncBar() {
  const [online, setOnline] = useState(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );
  const [jobs, setJobs] = useState([]);
  const [syncing, setSyncing] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const refresh = useCallback(async () => {
    const all = await listOfflineJobs();
    setJobs(all);
  }, []);

  useEffect(() => {
    void refresh();
    const onQueueChange = (e) => {
      if (typeof e?.detail?.syncing === "boolean") setSyncing(e.detail.syncing);
      if (typeof e?.detail?.online === "boolean") setOnline(e.detail.online);
      void refresh();
    };
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);

    window.addEventListener(OFFLINE_QUEUE_EVENT, onQueueChange);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener(OFFLINE_QUEUE_EVENT, onQueueChange);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [refresh]);

  const pendingCount = jobs.filter((j) => j.status === "pending" || j.status === "syncing").length;
  const failedJobs = jobs.filter((j) => j.status === "failed");
  const failedCount = failedJobs.length;
  const hasSyncingJob = jobs.some((j) => j.status === "syncing");

  // Hide completely when online and nothing is pending, syncing, or failed
  if (online && pendingCount === 0 && failedCount === 0 && !syncing) {
    return null;
  }

  return (
    <div className="offline-sync-wrap" role="status" aria-live="polite">
      <div
        className={`offline-sync-bar${
          failedCount > 0 ? " is-error" : !online ? " is-offline" : " is-syncing"
        }`}
      >
        <div className="offline-sync-summary">
          {failedCount > 0 ? (
            <AlertCircle size={15} />
          ) : !online ? (
            <CloudOff size={15} />
          ) : (
            <RefreshCw size={15} className={syncing ? "offline-spin" : ""} />
          )}
          <span>
            {!online
              ? `Offline mode · Cached data${pendingCount ? ` · ${pendingCount} queued` : ""}`
              : syncing
                ? `Syncing ${pendingCount} offline job${pendingCount === 1 ? "" : "s"}…`
                : failedCount > 0
                  ? `${failedCount} offline job${failedCount === 1 ? "" : "s"} failed`
                  : `${pendingCount} offline job${pendingCount === 1 ? "" : "s"} queued`}
          </span>
        </div>

        <div className="offline-sync-actions">
          {online && syncing ? (
            <button
              type="button"
              className="offline-sync-btn"
              onClick={() => cancelOfflineSync()}
            >
              Cancel
            </button>
          ) : null}
          {syncing || hasSyncingJob ? (
            <button
              type="button"
              className="offline-sync-btn danger"
              onClick={() => void forceStopOfflineSync()}
              title="Force stop active or stuck offline sync jobs"
            >
              Force stop
            </button>
          ) : null}
          {online && pendingCount > 0 && !syncing ? (
            <button
              type="button"
              className="offline-sync-btn"
              onClick={() => void flushOfflineQueue()}
            >
              Sync now
            </button>
          ) : null}
          {jobs.length > 0 ? (
            <button
              type="button"
              className="offline-sync-btn"
              onClick={() => setDrawerOpen((v) => !v)}
            >
              {drawerOpen ? "Hide" : "Details"}
            </button>
          ) : null}
        </div>
      </div>

      {drawerOpen && jobs.length > 0 ? (
        <div className="offline-sync-drawer">
          <div className="offline-sync-drawer-head">
            <strong>Offline Queue ({jobs.length})</strong>
            <div className="offline-sync-actions">
              {syncing || hasSyncingJob ? (
                <button
                  type="button"
                  className="offline-sync-btn danger"
                  onClick={() => void forceStopOfflineSync()}
                >
                  Force stop
                </button>
              ) : null}
              {failedCount > 0 ? (
                <>
                  <button
                    type="button"
                    className="offline-sync-btn"
                    onClick={() => void retryAllFailedJobs()}
                  >
                    Retry all
                  </button>
                  <button
                    type="button"
                    className="offline-sync-btn danger"
                    onClick={() => void clearFailedJobs()}
                  >
                    Clear failed
                  </button>
                </>
              ) : null}
              <button
                type="button"
                className="offline-sync-icon-btn"
                aria-label="Close queue details"
                onClick={() => setDrawerOpen(false)}
              >
                <X size={14} />
              </button>
            </div>
          </div>

          <div className="offline-sync-list">
            {jobs.map((job) => (
              <div
                key={job.id}
                className={`offline-sync-item status-${job.status}`}
              >
                <div className="offline-sync-item-meta">
                  <span className="offline-sync-item-label">{job.label}</span>
                  <span className="offline-sync-item-sub">
                    {job.status === "failed"
                      ? `Failed: ${job.lastError || "Unknown error"}`
                      : job.status === "syncing"
                        ? "Syncing…"
                        : job.lastError || "Waiting for connection"}
                  </span>
                </div>
                <div className="offline-sync-actions">
                  {job.status === "syncing" ? (
                    <button
                      type="button"
                      className="offline-sync-btn danger"
                      onClick={() => void forceStopOfflineJob(job.id)}
                    >
                      Force stop
                    </button>
                  ) : null}
                  {job.status === "failed" ? (
                    <button
                      type="button"
                      className="offline-sync-btn"
                      onClick={() => void retryOfflineJob(job.id)}
                    >
                      Retry
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="offline-sync-icon-btn danger"
                    aria-label={`Remove ${job.label}`}
                    title="Remove job"
                    onClick={() => void removeOfflineJob(job.id)}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
