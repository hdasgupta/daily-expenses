/**
 * @file frontend/src/components/Toast/Toast.jsx
 * @description Shared React UI component for Toast.
 * @exports Toast
 */

import React, { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Info,
  TriangleAlert,
  X,
  XCircle,
} from "lucide-react";

const icons = { information: Info, warning: TriangleAlert, success: CheckCircle2, error: XCircle };
const ERROR_TOAST_DURATION_MS = 5000;
const DEFAULT_TOAST_DURATION_MS = 2000;

export default function Toast() {
  const [queue, setQueue] = useState([]);
  const [paused, setPaused] = useState(false);
  const [showQueued, setShowQueued] = useState(false);
  const remainingRef = useRef(DEFAULT_TOAST_DURATION_MS);
  const startedAtRef = useRef(0);

  useEffect(() => {
    const onToast = (event) => {
      const type = ["information", "warning", "success", "error"].includes(event.detail?.type)
        ? event.detail.type
        : "information";
      const message = String(event.detail?.message || "").trim();
      if (!message) return;

      setQueue((current) => [
        ...current,
        {
          id: crypto.randomUUID(),
          type,
          message,
        },
      ]);
    };

    window.addEventListener("app:toast", onToast);
    return () => window.removeEventListener("app:toast", onToast);
  }, []);

  const activeToast = queue[0] || null;
  const activeId = activeToast?.id || null;
  const activeDurationMs =
    activeToast?.type === "error" ? ERROR_TOAST_DURATION_MS : DEFAULT_TOAST_DURATION_MS;
  const pendingToasts = queue.slice(1);
  const isPaused = paused || showQueued;

  useEffect(() => {
    remainingRef.current = activeDurationMs;
  }, [activeId, activeDurationMs]);

  useEffect(() => {
    if (pendingToasts.length === 0 && showQueued) {
      setShowQueued(false);
    }
  }, [pendingToasts.length, showQueued]);

  useEffect(() => {
    if (!activeId || isPaused) return undefined;
    startedAtRef.current = Date.now();
    const timer = window.setTimeout(
      () => {
        setQueue((current) => current.slice(1));
      },
      Math.max(50, remainingRef.current),
    );

    return () => {
      window.clearTimeout(timer);
      const elapsed = Date.now() - startedAtRef.current;
      remainingRef.current = Math.max(0, remainingRef.current - elapsed);
    };
  }, [activeId, isPaused]);

  if (!activeToast) return null;

  const Icon = icons[activeToast.type];
  const pendingCount = pendingToasts.length;

  const dismissCurrent = () => {
    setPaused(false);
    setQueue((current) => current.slice(1));
  };

  const clearAll = () => {
    setPaused(false);
    setShowQueued(false);
    setQueue([]);
  };

  const removeQueued = (id) => {
    setQueue((current) => current.filter((item) => item.id !== id));
  };

  return (
    <div className="toast-stack">
      <div
        className={`toast toast-${activeToast.type}${isPaused ? " is-paused" : ""}`}
        key={activeToast.id}
        role="status"
        aria-live="polite"
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
      >
        <Icon size={18} />
        <div className="toast-body">
          <span>{activeToast.message}</span>
          {pendingCount > 0 ? (
            <div className="toast-queue-bar">
              <button
                type="button"
                className="toast-queue-pill"
                aria-expanded={showQueued}
                onClick={() => setShowQueued((v) => !v)}
                title={showQueued ? "Hide queued notifications" : "View queued notifications"}
              >
                <span>
                  1 of {queue.length} (+{pendingCount} queued)
                </span>
                {showQueued ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
              </button>
              <div className="toast-queue-actions">
                <button
                  type="button"
                  className="toast-queue-btn"
                  onClick={dismissCurrent}
                  title="Show next notification"
                >
                  <span>Next</span>
                  <ChevronRight size={13} />
                </button>
                <button
                  type="button"
                  className="toast-queue-btn toast-queue-clear"
                  onClick={clearAll}
                  title="Dismiss all notifications"
                >
                  Clear all
                </button>
              </div>
            </div>
          ) : null}
          {showQueued && pendingCount > 0 ? (
            <ul className="toast-queued-list">
              {pendingToasts.map((item) => {
                const QIcon = icons[item.type];
                return (
                  <li key={item.id} className={`toast-queued-item toast-queued-${item.type}`}>
                    <QIcon size={13} />
                    <span className="toast-queued-msg">{item.message}</span>
                    <button
                      type="button"
                      className="toast-queued-remove"
                      onClick={() => removeQueued(item.id)}
                      title="Remove from queue"
                      aria-label="Remove queued notification"
                    >
                      <X size={12} />
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
          <div className="toast-progress" />
        </div>
        <button
          className="icon-button"
          type="button"
          onClick={dismissCurrent}
          title={pendingCount > 0 ? "Dismiss & show next" : "Dismiss"}
          aria-label="Dismiss notification"
        >
          <X size={15} />
        </button>
      </div>
    </div>
  );
}
