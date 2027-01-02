/**
 * @file frontend/src/lite/useSwipePaginationShim.js
 * @description No-op replacement for useSwipePagination in Lite Mode APK (no gesture listeners).
 */

import { useRef } from "react";

export const SWIPE_HOLD_MS = 1000;

export function startLongPressSwipe() {}

export function useSwipePagination() {
  const ref = useRef(null);
  return {
    swipeRef: ref,
    containerRef: ref,
    listRef: ref,
    bindSwipe: {},
  };
}
