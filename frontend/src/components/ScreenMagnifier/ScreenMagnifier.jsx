import { GESTURES_CHANGED_EVENT, isGesturesEnabled } from "../../hooks/useGesturesPreference";
/**
 * @file frontend/src/components/ScreenMagnifier/ScreenMagnifier.jsx
 * @description Shared React UI component for Screen Magnifier.
 * @exports ScreenMagnifier
 */

import React, { useEffect, useRef, useState } from "react";

const LENS_SIZE = 176;
const LENS_RADIUS = LENS_SIZE / 2;
const ZOOM_SCALE = 2.2;
const DOUBLE_TAP_WINDOW_MS = 420;
const SINGLE_TAP_DELAY_MS = 200;
const DOUBLE_TAP_MAX_DIST = 52;
const HOLD_DURATION_MS = 1000;
const PRE_ACTIVATE_MOVE_TOLERANCE = 24;

function buildClonedViewport() {
  const rootEl = document.getElementById("root");
  if (!rootEl) return null;

  const clone = rootEl.cloneNode(true);
  clone.removeAttribute("id");

  // Sync live form field values (value/checked/selected) BEFORE removing overlay nodes so indices match 1:1
  const origInputs = rootEl.querySelectorAll("input, textarea, select");
  const cloneInputs = clone.querySelectorAll("input, textarea, select");
  const len = Math.min(origInputs.length, cloneInputs.length);
  for (let i = 0; i < len; i += 1) {
    const src = origInputs[i];
    const dst = cloneInputs[i];
    if (src.tagName === "INPUT") {
      if (src.type === "checkbox" || src.type === "radio") {
        dst.checked = src.checked;
        if (src.checked) dst.setAttribute("checked", "checked");
        else dst.removeAttribute("checked");
      } else {
        dst.value = src.value;
        dst.setAttribute("value", src.value);
      }
    } else if (src.tagName === "TEXTAREA") {
      dst.value = src.value;
      dst.textContent = src.value;
    } else if (src.tagName === "SELECT") {
      dst.selectedIndex = src.selectedIndex;
    }
  }

  // Preserve inner scroll offsets for scrollable containers (tables, modals, etc.)
  if (rootEl.scrollTop > 0 || rootEl.scrollLeft > 0) {
    clone.dataset.magScrollTop = String(rootEl.scrollTop);
    clone.dataset.magScrollLeft = String(rootEl.scrollLeft);
  }
  const origAll = rootEl.querySelectorAll("*");
  const cloneAll = clone.querySelectorAll("*");
  const allLen = Math.min(origAll.length, cloneAll.length);
  for (let i = 0; i < allLen; i += 1) {
    const sTop = origAll[i].scrollTop;
    const sLeft = origAll[i].scrollLeft;
    if (sTop > 0 || sLeft > 0) {
      cloneAll[i].dataset.magScrollTop = String(sTop);
      cloneAll[i].dataset.magScrollLeft = String(sLeft);
    }
  }

  // Copy <canvas> pixel buffers (e.g. PDF viewer pages) since cloneNode(true) leaves canvases blank
  const origCanvases = rootEl.querySelectorAll("canvas");
  const cloneCanvases = clone.querySelectorAll("canvas");
  const canvasLen = Math.min(origCanvases.length, cloneCanvases.length);
  for (let i = 0; i < canvasLen; i += 1) {
    const srcCanvas = origCanvases[i];
    const dstCanvas = cloneCanvases[i];
    try {
      if (srcCanvas.width > 0 && srcCanvas.height > 0) {
        dstCanvas.width = srcCanvas.width;
        dstCanvas.height = srcCanvas.height;
        const ctx = dstCanvas.getContext("2d");
        if (ctx) ctx.drawImage(srcCanvas, 0, 0);
      }
    } catch {
      // Ignore tainted canvas errors
    }
  }

  // Remove any magnifier overlay elements inside the clone after index-based syncing
  clone.querySelectorAll("[data-magnifier-overlay='true']").forEach((el) => el.remove());

  return clone;
}

export default function ScreenMagnifier() {
  const [lensState, setLensState] = useState(null); // { x, y, scrollX, scrollY }
  const snapshotRef = useRef(null);
  const lastTapEndRef = useRef({ time: 0, x: 0, y: 0 });
  const holdTimerRef = useRef(null);
  const holdStartPosRef = useRef({ x: 0, y: 0 });
  const activeRef = useRef(false);
  const pendingTapRef = useRef({ timer: null, target: null, clientX: 0, clientY: 0, time: 0 });
  const bypassClickRef = useRef(false);
  const suppressNextClickRef = useRef(false);
  const lastTouchTimeRef = useRef(0);

  useEffect(() => {
    const clearPendingTap = () => {
      if (pendingTapRef.current.timer) {
        window.clearTimeout(pendingTapRef.current.timer);
        pendingTapRef.current.timer = null;
      }
      pendingTapRef.current.target = null;
    };

    const clearHoldTimer = () => {
      if (holdTimerRef.current) {
        window.clearTimeout(holdTimerRef.current);
        holdTimerRef.current = null;
      }
    };

    const deactivate = () => {
      clearHoldTimer();
      if (activeRef.current) {
        activeRef.current = false;
        setLensState(null);
      }
    };

    const activateAt = (x, y) => {
      clearPendingTap();
      activeRef.current = true;
      try {
        window.getSelection?.()?.removeAllRanges?.();
      } catch {
        // ignore selection clear errors
      }
      if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
        try {
          navigator.vibrate(25);
        } catch {
          // ignore vibration errors
        }
      }
      setLensState({
        x,
        y,
        scrollX: window.scrollX || 0,
        scrollY: window.scrollY || 0,
      });
    };

    const startDoubleTapHoldCheck = (x, y) => {
      clearHoldTimer();
      const now = Date.now();
      const prev = lastTapEndRef.current;
      const dist = Math.hypot(x - prev.x, y - prev.y);
      if (now - prev.time <= DOUBLE_TAP_WINDOW_MS && dist <= DOUBLE_TAP_MAX_DIST) {
        clearPendingTap();
        suppressNextClickRef.current = true;
        holdStartPosRef.current = { x, y };
        holdTimerRef.current = window.setTimeout(() => {
          holdTimerRef.current = null;
          activateAt(holdStartPosRef.current.x, holdStartPosRef.current.y);
        }, HOLD_DURATION_MS);
      }
    };

    const onTouchStart = (e) => {
      if (!isGesturesEnabled()) {
        deactivate();
        return;
      }
      lastTouchTimeRef.current = Date.now();
      if (e.touches.length !== 1) {
        deactivate();
        return;
      }
      const touch = e.touches[0];
      startDoubleTapHoldCheck(touch.clientX, touch.clientY);
    };

    const onTouchMove = (e) => {
      if (e.touches.length !== 1) {
        deactivate();
        return;
      }
      const touch = e.touches[0];
      if (activeRef.current) {
        e.preventDefault();
        setLensState((prev) =>
          prev
            ? { ...prev, x: touch.clientX, y: touch.clientY }
            : {
                x: touch.clientX,
                y: touch.clientY,
                scrollX: window.scrollX || 0,
                scrollY: window.scrollY || 0,
              },
        );
        return;
      }
      if (holdTimerRef.current) {
        const dist = Math.hypot(
          touch.clientX - holdStartPosRef.current.x,
          touch.clientY - holdStartPosRef.current.y,
        );
        if (dist > PRE_ACTIVATE_MOVE_TOLERANCE) {
          clearHoldTimer();
        } else {
          holdStartPosRef.current = { x: touch.clientX, y: touch.clientY };
        }
      }
    };

    const onTouchEnd = (e) => {
      lastTouchTimeRef.current = Date.now();
      const touch = e.changedTouches?.[0];
      if (activeRef.current) {
        deactivate();
        lastTapEndRef.current = { time: 0, x: 0, y: 0 };
        return;
      }
      clearHoldTimer();
      if (touch) {
        lastTapEndRef.current = {
          time: Date.now(),
          x: touch.clientX,
          y: touch.clientY,
        };
      }
    };

    const onMouseDown = (e) => {
      if (e.button !== 0) return;
      if (Date.now() - lastTouchTimeRef.current < 800) return;
      startDoubleTapHoldCheck(e.clientX, e.clientY);
    };

    const onMouseMove = (e) => {
      if (Date.now() - lastTouchTimeRef.current < 800) return;
      if (activeRef.current) {
        e.preventDefault();
        setLensState((prev) =>
          prev
            ? { ...prev, x: e.clientX, y: e.clientY }
            : {
                x: e.clientX,
                y: e.clientY,
                scrollX: window.scrollX || 0,
                scrollY: window.scrollY || 0,
              },
        );
        return;
      }
      if (holdTimerRef.current) {
        const dist = Math.hypot(
          e.clientX - holdStartPosRef.current.x,
          e.clientY - holdStartPosRef.current.y,
        );
        if (dist > PRE_ACTIVATE_MOVE_TOLERANCE) {
          clearHoldTimer();
        } else {
          holdStartPosRef.current = { x: e.clientX, y: e.clientY };
        }
      }
    };

    const onMouseUp = (e) => {
      if (Date.now() - lastTouchTimeRef.current < 800) return;
      if (activeRef.current) {
        deactivate();
        lastTapEndRef.current = { time: 0, x: 0, y: 0 };
        return;
      }
      clearHoldTimer();
      lastTapEndRef.current = {
        time: Date.now(),
        x: e.clientX,
        y: e.clientY,
      };
    };

    const onCaptureClick = (e) => {
      if (bypassClickRef.current) {
        bypassClickRef.current = false;
        return;
      }
      if (!e.isTrusted) return;
      if (activeRef.current) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      const target = e.target;
      if (
        target &&
        typeof target.closest === "function" &&
        target.closest(
          "input, select, textarea, option, label, [contenteditable='true'], .pdf-viewer-btn, .app-version-button, .expense-sticky-date-banner, .report-sticky-filter-banner, .marketing-sticky-date-banner, .diet-sticky-date-banner, .recipe-sticky-filter-banner, .requirements-section-toggle, .requirements-subsection-toggle, .requirements-subsubsection-toggle, .requirements-bullet-toggle, .requirements-toggle-all-btn",
        )
      ) {
        return;
      }
      if (suppressNextClickRef.current) {
        suppressNextClickRef.current = false;
        clearPendingTap();
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      if (pendingTapRef.current.timer) {
        clearPendingTap();
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }

      e.preventDefault();
      e.stopImmediatePropagation();
      const clientX = e.clientX || 0;
      const clientY = e.clientY || 0;
      pendingTapRef.current = {
        target,
        clientX,
        clientY,
        time: Date.now(),
        timer: window.setTimeout(() => {
          const pending = pendingTapRef.current;
          pendingTapRef.current = { timer: null, target: null, clientX: 0, clientY: 0, time: 0 };
          if (activeRef.current || !pending.target || !pending.target.isConnected) return;
          const clickTarget =
            (typeof pending.target.closest === "function" &&
              pending.target.closest("button, a, [role='button']")) ||
            pending.target;
          bypassClickRef.current = true;
          try {
            if (typeof clickTarget.click === "function") {
              clickTarget.click();
            } else {
              clickTarget.dispatchEvent(
                new MouseEvent("click", {
                  bubbles: true,
                  cancelable: true,
                  view: window,
                  clientX: pending.clientX,
                  clientY: pending.clientY,
                }),
              );
            }
          } finally {
            bypassClickRef.current = false;
          }
        }, SINGLE_TAP_DELAY_MS),
      };
    };

    document.addEventListener("click", onCaptureClick, true);
    const onGesturesChanged = (ev) => {
      if (ev?.detail?.enabled === false) deactivate();
    };
    window.addEventListener(GESTURES_CHANGED_EVENT, onGesturesChanged);
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: false });
    window.addEventListener("touchend", onTouchEnd, { passive: true });
    window.addEventListener("touchcancel", deactivate, { passive: true });
    window.addEventListener("mousedown", onMouseDown);
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    window.addEventListener("blur", deactivate);

    return () => {
      clearPendingTap();
      clearHoldTimer();
      document.removeEventListener("click", onCaptureClick, true);
      window.removeEventListener(GESTURES_CHANGED_EVENT, onGesturesChanged);
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("touchcancel", deactivate);
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
      window.removeEventListener("blur", deactivate);
    };
  }, []);

  useEffect(() => {
    const container = snapshotRef.current;
    if (!lensState || !container) return;
    container.innerHTML = "";
    const clone = buildClonedViewport();
    if (!clone) return;
    container.appendChild(clone);
    const applyScrollOffsets = () => {
      void container.offsetWidth;
      container.querySelectorAll("[data-mag-scroll-top], [data-mag-scroll-left]").forEach((el) => {
        el.scrollTop = Number(el.dataset.magScrollTop || 0);
        el.scrollLeft = Number(el.dataset.magScrollLeft || 0);
      });
    };
    applyScrollOffsets();
    const rafId = window.requestAnimationFrame(applyScrollOffsets);
    return () => window.cancelAnimationFrame(rafId);
  }, [Boolean(lensState)]); // rebuild snapshot once each time magnifier activates

  if (!lensState) return null;

  const vw =
    typeof document !== "undefined" && document.documentElement?.clientWidth
      ? document.documentElement.clientWidth
      : typeof window !== "undefined"
        ? window.innerWidth
        : 360;
  const vh = typeof window !== "undefined" ? window.innerHeight : 640;

  // Position the circular lens slightly above the finger so the fingertip doesn't obscure the zoomed view,
  // while still sampling the exact coordinates under the finger (lensState.x, lensState.y).
  const lensLeft = Math.max(8, Math.min(vw - LENS_SIZE - 8, lensState.x - LENS_RADIUS));
  const preferredTop = lensState.y - LENS_SIZE * 0.72;
  const lensTop =
    preferredTop >= 8
      ? Math.min(vh - LENS_SIZE - 8, preferredTop)
      : Math.min(vh - LENS_SIZE - 8, lensState.y + 18);

  const tx = LENS_RADIUS - lensState.x * ZOOM_SCALE;
  const ty = LENS_RADIUS - lensState.y * ZOOM_SCALE;
  const bodyBg =
    typeof window !== "undefined"
      ? window.getComputedStyle(document.body).backgroundColor || "#0b1524"
      : "#0b1524";

  return (
    <div
      className="screen-magnifier-lens"
      data-magnifier-overlay="true"
      aria-hidden="true"
      style={{
        left: `${lensLeft}px`,
        top: `${lensTop}px`,
        width: `${LENS_SIZE}px`,
        height: `${LENS_SIZE}px`,
        background: bodyBg,
      }}
    >
      <div
        className="screen-magnifier-viewport"
        style={{
          width: `${vw}px`,
          height: `${vh}px`,
          transform: `translate(${tx}px, ${ty}px) scale(${ZOOM_SCALE})`,
        }}
      >
        <div
          ref={snapshotRef}
          style={{
            position: "relative",
            width: `${vw}px`,
            marginLeft: `${-lensState.scrollX}px`,
            marginTop: `${-lensState.scrollY}px`,
          }}
        />
      </div>
      <div className="screen-magnifier-reticle" />
    </div>
  );
}
