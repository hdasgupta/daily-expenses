/**
 * @file frontend/src/hooks/useGesturesPreference.js
 * @description Global preference helper to enable or pause touch/pointer gestures across the application.
 * @exports GESTURES_STORAGE_KEY, GESTURES_CHANGED_EVENT, isGesturesEnabled, setGesturesEnabled, useGesturesEnabled
 */

import { useEffect, useState } from "react";
import { IS_LITE_APP } from "../lib/appRole";

export const GESTURES_STORAGE_KEY = "ui:gestures_enabled";
export const GESTURES_CHANGED_EVENT = "ui:gestures-changed";

export function isGesturesEnabled() {
  if (IS_LITE_APP) return false;
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(GESTURES_STORAGE_KEY) !== "false";
  } catch {
    return true;
  }
}

export function setGesturesEnabled(enabled) {
  const next = Boolean(enabled);
  if (typeof document !== "undefined") {
    document.documentElement.classList.toggle("gestures-paused", !next);
  }
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(GESTURES_STORAGE_KEY, next ? "true" : "false");
    } catch {
      // ignore storage errors
    }
    try {
      window.dispatchEvent(new CustomEvent(GESTURES_CHANGED_EVENT, { detail: { enabled: next } }));
    } catch {
      // ignore
    }
  }
}

export function useGesturesEnabled() {
  const [enabled, setEnabled] = useState(() => isGesturesEnabled());
  useEffect(() => {
    const onChanged = (e) => {
      const next = typeof e?.detail?.enabled === "boolean" ? e.detail.enabled : isGesturesEnabled();
      setEnabled(next);
    };
    window.addEventListener(GESTURES_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(GESTURES_CHANGED_EVENT, onChanged);
  }, []);
  return enabled;
}
