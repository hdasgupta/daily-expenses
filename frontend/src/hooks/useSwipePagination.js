import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useAutoAnimate } from "@formkit/auto-animate/react";

export function useSwipePagination({
  page,
  total,
  pageSize,
  setPage,
  disabled = false,
  stopPropagationOnSwipe = false,
  dataKey,
}) {
  const swipeRef = useRef({ x: 0, y: 0, t: 0, ignore: true });
  const safePageSize = Math.max(1, Number(pageSize) || 10);
  const pageCount = Math.max(1, Math.ceil((Number(total) || 0) / safePageSize));
  const currentPage = Math.min(Math.max(1, Number(page) || 1), pageCount);

  const hasDataKey = dataKey !== undefined;
  const prevPageRef = useRef(currentPage);
  const prevDataKeyRef = useRef(dataKey);
  const pendingDirectionRef = useRef(null);
  const rafRef = useRef(0);
  const clearTimerRef = useRef(0);
  const [rowsRef] = useAutoAnimate({
    duration: 360,
    easing: "cubic-bezier(0.22, 1, 0.36, 1)",
  });
  const [animState, setAnimState] = useState("");
  const animStateRef = useRef("");
  animStateRef.current = animState;

  const triggerAnimation = useCallback((direction) => {
    if (typeof window === "undefined") return;
    if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
    if (clearTimerRef.current) window.clearTimeout(clearTimerRef.current);

    const nextClass = direction === "prev" ? "in-prev" : "in-next";
    const scheduleClear = () => {
      clearTimerRef.current = window.setTimeout(() => {
        setAnimState("");
      }, 440);
    };

    if (animStateRef.current === "in-next" || animStateRef.current === "in-prev") {
      setAnimState("");
      rafRef.current = window.requestAnimationFrame(() => {
        setAnimState(nextClass);
        scheduleClear();
      });
    } else {
      setAnimState(nextClass);
      scheduleClear();
    }
  }, []);

  useEffect(() => {
    return () => {
      if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
      if (clearTimerRef.current) window.clearTimeout(clearTimerRef.current);
    };
  }, []);

  useLayoutEffect(() => {
    const pageChanged = currentPage !== prevPageRef.current;
    const dataChanged = hasDataKey && dataKey !== prevDataKeyRef.current;

    if (pageChanged) {
      pendingDirectionRef.current = currentPage > prevPageRef.current ? "next" : "prev";
      prevPageRef.current = currentPage;
    }

    if (hasDataKey) {
      if (dataChanged) {
        prevDataKeyRef.current = dataKey;
        if (pendingDirectionRef.current) {
          const dir = pendingDirectionRef.current;
          pendingDirectionRef.current = null;
          triggerAnimation(dir);
        }
      }
      // If dataKey has NOT changed yet, strictly wait until the API fetch completes and updates dataKey!
      return;
    }

    if (pageChanged && pendingDirectionRef.current) {
      const dir = pendingDirectionRef.current;
      pendingDirectionRef.current = null;
      triggerAnimation(dir);
    }
  }, [currentPage, dataKey, hasDataKey, triggerAnimation]);

  const onTouchStart = (e) => {
    if (disabled || pageCount <= 1 || !e.touches || e.touches.length !== 1) {
      swipeRef.current = { x: 0, y: 0, t: 0, ignore: true };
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
      swipeRef.current = { x: 0, y: 0, t: 0, ignore: true };
      return;
    }
    const touch = e.touches[0];
    swipeRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      t: Date.now(),
      ignore: false,
    };
  };

  const onTouchEnd = (e) => {
    const start = swipeRef.current;
    if (!start || start.ignore || !e.changedTouches || !e.changedTouches.length) return;
    swipeRef.current.ignore = true;
    if (disabled || pageCount <= 1) return;

    const touch = e.changedTouches[0];
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    const dt = Date.now() - start.t;
    const longSwipeThreshold = Math.min(
      180,
      Math.max(135, Math.round((typeof window !== "undefined" ? window.innerWidth : 390) * 0.35)),
    );

    if (dt > 900 || Math.abs(dx) < longSwipeThreshold || Math.abs(dx) <= Math.abs(dy) * 1.6) {
      return;
    }

    const canStepPrev = dx > 0 && currentPage > 1;
    const canStepNext = dx < 0 && currentPage < pageCount;
    if (!canStepPrev && !canStepNext) {
      return;
    }

    if (stopPropagationOnSwipe && typeof e.stopPropagation === "function") {
      e.stopPropagation();
    }

    setPage(canStepPrev ? currentPage - 1 : currentPage + 1);
  };

  return {
    rowsRef,
    style: { touchAction: "pan-y" },
    onTouchStart,
    onTouchEnd,
    ...(animState ? { "data-page-anim": animState } : {}),
  };
}
