import React, { useEffect, useRef, useState } from "react";
import { CheckCircle2, ChevronRight, Info, TriangleAlert, X, XCircle } from "lucide-react";

const icons = { information: Info, warning: TriangleAlert, success: CheckCircle2, error: XCircle };
const TOAST_DURATION_MS = 10000;

export default function Toast() {
  const [queue, setQueue] = useState([]);
  const [paused, setPaused] = useState(false);
  const remainingRef = useRef(TOAST_DURATION_MS);
  const startedAtRef = useRef(0);

  useEffect(() => {
    const onToast = (event) => {
      const type = ["information", "warning", "success", "error"].includes(event.detail?.type)
        ? event.detail.type
        : "information";
      const message = String(event.detail?.message || "").trim();
      if (!message) return;

      setQueue((current) => {
        const last = current[current.length - 1];
        if (last && last.type === type && last.message === message) {
          return current;
        }
        return [
          ...current,
          {
            id: crypto.randomUUID(),
            type,
            message,
          },
        ];
      });
    };

    window.addEventListener("app:toast", onToast);
    return () => window.removeEventListener("app:toast", onToast);
  }, []);

  const activeToast = queue[0] || null;
  const activeId = activeToast?.id || null;

  useEffect(() => {
    remainingRef.current = TOAST_DURATION_MS;
  }, [activeId]);

  useEffect(() => {
    if (!activeId || paused) return undefined;
    startedAtRef.current = Date.now();
    const timer = window.setTimeout(() => {
      setQueue((current) => current.slice(1));
    }, Math.max(50, remainingRef.current));

    return () => {
      window.clearTimeout(timer);
      const elapsed = Date.now() - startedAtRef.current;
      remainingRef.current = Math.max(0, remainingRef.current - elapsed);
    };
  }, [activeId, paused]);

  if (!activeToast) return null;

  const Icon = icons[activeToast.type];
  const pendingCount = queue.length - 1;

  const dismissCurrent = () => {
    setPaused(false);
    setQueue((current) => current.slice(1));
  };

  const clearAll = () => {
    setPaused(false);
    setQueue([]);
  };

  return (
    <div className="toast-stack">
      <div
        className={`toast toast-${activeToast.type}${paused ? " is-paused" : ""}`}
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
              <span className="toast-queue-pill">
                1 of {queue.length} (+{pendingCount} queued)
              </span>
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
