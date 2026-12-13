import { useCallback, useEffect, useRef, useState } from "react";

export function useSwipePagination({
  page,
  total,
  pageSize,
  setPage,
  disabled = false,
  stopPropagationOnSwipe = false,
}) {
  const swipeRef = useRef({ x: 0, y: 0, t: 0, ignore: true });
  const safePageSize = Math.max(1, Number(pageSize) || 10);
  const pageCount = Math.max(1, Math.ceil((Number(total) || 0) / safePageSize));
  const currentPage = Math.min(Math.max(1, Number(page) || 1), pageCount);

  const prevPageRef = useRef(currentPage);
  const pendingDirectionRef = useRef(null);
  const inFlightCountRef = useRef(0);
  const rafRef = useRef(0);
  const clearTimerRef = useRef(0);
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
      }, 240);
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
    if (typeof window === "undefined") return undefined;

    const onRequestStart = () => {
      inFlightCountRef.current += 1;
    };

    const onRequestEnd = () => {
      inFlightCountRef.current = Math.max(0, inFlightCountRef.current - 1);
      if (inFlightCountRef.current === 0 && pendingDirectionRef.current) {
        const dir = pendingDirectionRef.current;
        pendingDirectionRef.current = null;
        Promise.resolve().then(() => {
          triggerAnimation(dir);
        });
      }
    };

    window.addEventListener("app:api:request-start", onRequestStart);
    window.addEventListener("app:api:request-end", onRequestEnd);
    return () => {
      window.removeEventListener("app:api:request-start", onRequestStart);
      window.removeEventListener("app:api:request-end", onRequestEnd);
      if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
      if (clearTimerRef.current) window.clearTimeout(clearTimerRef.current);
    };
  }, [triggerAnimation]);

  useEffect(() => {
    if (currentPage === prevPageRef.current) return undefined;
    const direction = currentPage > prevPageRef.current ? "next" : "prev";
    prevPageRef.current = currentPage;
    pendingDirectionRef.current = direction;

    if (inFlightCountRef.current > 0) {
      setAnimState("waiting");
      return undefined;
    }

    let cancelled = false;
    const rafId = window.requestAnimationFrame(() => {
      if (cancelled) return;
      if (inFlightCountRef.current > 0) {
        setAnimState("waiting");
        return;
      }
      if (pendingDirectionRef.current) {
        const dir = pendingDirectionRef.current;
        pendingDirectionRef.current = null;
        triggerAnimation(dir);
      }
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
    };
  }, [currentPage, triggerAnimation]);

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
    style: { touchAction: "pan-y" },
    onTouchStart,
    onTouchEnd,
    ...(animState ? { "data-page-anim": animState } : {}),
  };
}
