import { isGesturesEnabled } from "./useGesturesPreference";
/**
 * @file frontend/src/hooks/useSwipePagination.js
 * @description Custom React hook for Use Swipe Pagination.
 * @exports SWIPE_HOLD_MS, startLongPressSwipe, useSwipePagination
 */

import { useEffect, useRef } from "react";
import { useAutoAnimate } from "@formkit/auto-animate/react";

export const SWIPE_HOLD_MS = 1000;
const MOVE_CANCEL_PX = 14;

/**
 * Attaches a 1-second tap-and-hold swipe gesture to `container` on touchstart.
 * - Moving > 14px before 1s cancels the hold so normal scrolling works untouched.
 * - Holding still for >= 1s arms swipe pagination and locks horizontal scrolling
 *   (both via non-passive touchmove preventDefault and overflowX lock on the
 *   touched .table-scroll wrapper) until touchend / touchcancel.
 */
export function startLongPressSwipe({
  event,
  stateRef,
  canStepPrev,
  canStepNext,
  onStep,
  stopPropagationOnSwipe = false,
}) {
  if (!isGesturesEnabled()) return;
  const cleanup = () => {
    const cur = stateRef.current;
    if (!cur) return;
    if (cur.timer) {
      clearTimeout(cur.timer);
      cur.timer = null;
    }
    if (cur.lockedScrollEl) {
      cur.lockedScrollEl.style.overflowX = cur.prevOverflowX ?? "";
      cur.lockedScrollEl.style.touchAction = cur.prevTouchAction ?? "";
      cur.lockedScrollEl = null;
    }
    if (cur.container && cur.onMove) {
      cur.container.removeEventListener("touchmove", cur.onMove);
    }
    if (cur.onEnd) {
      window.removeEventListener("touchend", cur.onEnd);
      window.removeEventListener("touchcancel", cur.onCancel);
    }
    cur.container = null;
    cur.onMove = null;
    cur.onEnd = null;
    cur.onCancel = null;
    cur.ignore = true;
    cur.armed = false;
  };

  cleanup();

  if (!event.touches || event.touches.length !== 1) return cleanup;
  if (!canStepPrev && !canStepNext) return cleanup;

  const touch = event.touches[0];
  const container = event.currentTarget;
  const target = event.target;
  const scrollEl =
    target && typeof target.closest === "function" ? target.closest(".table-scroll") : null;

  const state = {
    x: touch.clientX,
    y: touch.clientY,
    lastX: touch.clientX,
    lastY: touch.clientY,
    t: Date.now(),
    armed: false,
    ignore: false,
    timer: null,
    container,
    lockedScrollEl: null,
    prevOverflowX: "",
    prevTouchAction: "",
    onMove: null,
    onEnd: null,
    onCancel: null,
  };

  state.timer = setTimeout(() => {
    if (state.ignore) return;
    state.armed = true;
    state.timer = null;
    // Lock horizontal scrolling on the table scroll wrapper while swipe is armed
    if (scrollEl) {
      state.lockedScrollEl = scrollEl;
      state.prevOverflowX = scrollEl.style.overflowX;
      state.prevTouchAction = scrollEl.style.touchAction;
      scrollEl.style.overflowX = "hidden";
      scrollEl.style.touchAction = "pan-y";
    }
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      try {
        navigator.vibrate(30);
      } catch {
        // ignore unsupported vibrate errors
      }
    }
  }, SWIPE_HOLD_MS);

  state.onMove = (moveEvent) => {
    if (state.ignore || !moveEvent.touches || !moveEvent.touches.length) return;
    const t = moveEvent.touches[0];
    state.lastX = t.clientX;
    state.lastY = t.clientY;
    const dx = t.clientX - state.x;
    const dy = t.clientY - state.y;

    if (!state.armed) {
      if (Math.hypot(dx, dy) > MOVE_CANCEL_PX) {
        cleanup();
      }
      return;
    }

    // Armed after 1s hold: stop horizontal scrolling during swipe
    if (moveEvent.cancelable) {
      moveEvent.preventDefault();
    }
    if (stopPropagationOnSwipe) {
      moveEvent.stopPropagation();
    }
  };

  state.onEnd = (endEvent) => {
    if (state.ignore) {
      cleanup();
      return;
    }
    const wasArmed = state.armed;
    const endTouch = endEvent?.changedTouches?.[0];
    const endX = endTouch ? endTouch.clientX : state.lastX;
    const endY = endTouch ? endTouch.clientY : state.lastY;
    const dx = endX - state.x;
    const dy = endY - state.y;
    const heldMs = Date.now() - state.t;

    cleanup();

    if (!wasArmed && heldMs < SWIPE_HOLD_MS) return;

    const swipeThreshold = Math.min(
      120,
      Math.max(70, Math.round((typeof window !== "undefined" ? window.innerWidth : 390) * 0.22)),
    );
    if (Math.abs(dx) < swipeThreshold || Math.abs(dx) <= Math.abs(dy) * 1.4) {
      return;
    }

    const stepPrev = dx > 0 && canStepPrev;
    const stepNext = dx < 0 && canStepNext;
    if (!stepPrev && !stepNext) return;

    if (stopPropagationOnSwipe && endEvent && typeof endEvent.stopPropagation === "function") {
      endEvent.stopPropagation();
    }
    onStep(stepPrev ? -1 : 1);
  };

  state.onCancel = () => {
    cleanup();
  };

  stateRef.current = state;
  if (container && typeof container.addEventListener === "function") {
    container.addEventListener("touchmove", state.onMove, { passive: false });
  }
  window.addEventListener("touchend", state.onEnd, { passive: true });
  window.addEventListener("touchcancel", state.onCancel, { passive: true });

  return cleanup;
}

export function useSwipePagination({
  page,
  total,
  pageSize,
  setPage,
  disabled = false,
  stopPropagationOnSwipe = false,
}) {
  const swipeRef = useRef(null);
  const cleanupRef = useRef(null);
  const safePageSize = Math.max(1, Number(pageSize) || 10);
  const pageCount = Math.max(1, Math.ceil((Number(total) || 0) / safePageSize));
  const currentPage = Math.min(Math.max(1, Number(page) || 1), pageCount);

  const [rowsRef] = useAutoAnimate();

  useEffect(() => {
    return () => {
      if (typeof cleanupRef.current === "function") {
        cleanupRef.current();
        cleanupRef.current = null;
      }
    };
  }, []);

  const onTouchStart = (e) => {
    if (disabled || pageCount <= 1 || !e.touches || e.touches.length !== 1) {
      if (typeof cleanupRef.current === "function") cleanupRef.current();
      return;
    }
    const target = e.target;
    const isInsideModal = Boolean(
      e.currentTarget &&
      typeof e.currentTarget.closest === "function" &&
      e.currentTarget.closest(".modal-backdrop"),
    );
    if (
      target &&
      typeof target.closest === "function" &&
      (target.closest("input, select, textarea") ||
        (!isInsideModal && target.closest(".modal-backdrop")))
    ) {
      if (typeof cleanupRef.current === "function") cleanupRef.current();
      return;
    }

    cleanupRef.current = startLongPressSwipe({
      event: e,
      stateRef: swipeRef,
      canStepPrev: currentPage > 1,
      canStepNext: currentPage < pageCount,
      stopPropagationOnSwipe,
      onStep: (delta) => setPage(currentPage + delta),
    });
  };

  // Handled internally via window touchend listener registered on touchstart
  const onTouchEnd = () => {};

  return {
    rowsRef,
    style: { touchAction: "pan-y" },
    onTouchStart,
    onTouchEnd,
  };
}
