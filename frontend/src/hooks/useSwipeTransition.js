/**
 * @file frontend/src/hooks/useSwipeTransition.js
 * @description Custom React hook for Use Swipe Transition.
 * @exports useSwipeTransition
 */

import { useCallback, useEffect, useRef } from "react";

function isReducedMotionPreferred() {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * Animates `targetRef.current` with a smooth directional swipe-out -> swipe-in
 * whenever `value` (date, week, month) changes or `triggerTransition(dir, updateFn)` is called.
 */
export function useSwipeTransition(value, targetRef) {
  const prevValueRef = useRef(value);
  const pendingDirRef = useRef(null);
  const timerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  useEffect(() => {
    const prev = prevValueRef.current;
    if (value === prev) return;

    const dir =
      pendingDirRef.current || (String(value || "") > String(prev || "") ? "next" : "prev");
    prevValueRef.current = value;
    pendingDirRef.current = null;

    if (isReducedMotionPreferred()) return;
    const el = targetRef?.current;
    if (!el || typeof el.animate !== "function") return;

    const inX = dir === "next" ? "32px" : "-32px";
    try {
      el._periodSwipeAnim?.cancel?.();
    } catch {
      // ignore
    }
    el._periodSwipeAnim = el.animate(
      [
        { transform: `translateX(${inX})`, opacity: 0 },
        { transform: "translateX(0)", opacity: 1 },
      ],
      {
        duration: 240,
        easing: "cubic-bezier(0.22, 1, 0.36, 1)",
        fill: "none",
      },
    );
  }, [value, targetRef]);

  const triggerTransition = useCallback(
    (dir, updateFn) => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }

      const normalizedDir = dir === "prev" ? "prev" : "next";
      pendingDirRef.current = normalizedDir;

      const el = targetRef?.current;
      if (isReducedMotionPreferred() || !el || typeof el.animate !== "function") {
        updateFn();
        return;
      }

      const outX = normalizedDir === "next" ? "-28px" : "28px";
      try {
        el._periodSwipeAnim?.cancel?.();
      } catch {
        // ignore
      }
      el._periodSwipeAnim = el.animate(
        [
          { transform: "translateX(0)", opacity: 1 },
          { transform: `translateX(${outX})`, opacity: 0 },
        ],
        {
          duration: 130,
          easing: "cubic-bezier(0.4, 0, 1, 1)",
          fill: "forwards",
        },
      );

      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        updateFn();
      }, 130);
    },
    [targetRef],
  );

  return triggerTransition;
}
