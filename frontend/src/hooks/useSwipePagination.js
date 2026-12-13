import { useRef } from "react";
import { useAutoAnimate } from "@formkit/auto-animate/react";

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

  const [rowsRef] = useAutoAnimate();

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
  };
}
