/**
 * @file frontend/src/hooks/useHapticsPreference.js
 * @description Global preference helper to enable or disable Android haptic feedback on key actions.
 * @exports HAPTICS_STORAGE_KEY, HAPTICS_CHANGED_EVENT, isHapticsEnabled, setHapticsEnabled, useHapticsEnabled
 */

import { useEffect, useState } from "react";

export const HAPTICS_STORAGE_KEY = "ui:haptics_enabled";
export const HAPTICS_CHANGED_EVENT = "ui:haptics-changed";

export function isHapticsEnabled() {
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(HAPTICS_STORAGE_KEY) !== "false";
  } catch {
    return true;
  }
}

export function setHapticsEnabled(enabled) {
  const next = Boolean(enabled);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(HAPTICS_STORAGE_KEY, next ? "true" : "false");
    } catch {
      // ignore storage errors
    }
    try {
      window.dispatchEvent(new CustomEvent(HAPTICS_CHANGED_EVENT, { detail: { enabled: next } }));
    } catch {
      // ignore
    }
  }
}

export function useHapticsEnabled() {
  const [enabled, setEnabled] = useState(() => isHapticsEnabled());
  useEffect(() => {
    const onChanged = (e) => {
      const next = typeof e?.detail?.enabled === "boolean" ? e.detail.enabled : isHapticsEnabled();
      setEnabled(next);
    };
    window.addEventListener(HAPTICS_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(HAPTICS_CHANGED_EVENT, onChanged);
  }, []);
  return enabled;
}
