/**
 * @file frontend/src/lib/haptics.js
 * @description Triggers subtle Android haptic feedback on key user actions, respecting the Settings toggle.
 * @exports triggerHaptic
 */

import { Capacitor, registerPlugin } from "@capacitor/core";
import { isHapticsEnabled } from "../hooks/useHapticsPreference";

const HapticFeedback = registerPlugin("HapticFeedback");

const WEB_PATTERNS = {
  light: 12,
  success: [14, 38, 22],
  undo: [12, 30, 14],
  warning: 22,
  error: [28, 45, 28],
};

function isAndroidPlatform() {
  try {
    if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android") return true;
  } catch {
    // ignore
  }
  try {
    return typeof navigator !== "undefined" && /android/i.test(navigator.userAgent || "");
  } catch {
    return false;
  }
}

export function triggerHaptic(pattern = "light") {
  if (typeof window === "undefined") return;
  if (!isHapticsEnabled()) return;
  if (!isAndroidPlatform()) return;

  const cleanPattern = Object.prototype.hasOwnProperty.call(WEB_PATTERNS, pattern)
    ? pattern
    : "light";

  try {
    if (
      Capacitor.isNativePlatform() &&
      Capacitor.getPlatform() === "android" &&
      Capacitor.isPluginAvailable("HapticFeedback")
    ) {
      void HapticFeedback.vibrate({ pattern: cleanPattern }).catch(() => {});
      return;
    }
  } catch {
    // fall through to Web Vibration API on Android browsers
  }

  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate(WEB_PATTERNS[cleanPattern]);
    }
  } catch {
    // ignore unsupported vibration errors
  }
}
