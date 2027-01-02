/**
 * @file frontend/src/lite/useSwipeTransitionShim.js
 * @description Instant no-animation replacement for useSwipeTransition in Lite Mode APK.
 */

import { useCallback } from "react";

export function useSwipeTransition() {
  return useCallback((_dir, updateFn) => {
    if (typeof updateFn === "function") updateFn();
  }, []);
}
