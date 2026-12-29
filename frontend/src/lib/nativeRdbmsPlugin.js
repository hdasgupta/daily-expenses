/**
 * @file frontend/src/lib/nativeRdbmsPlugin.js
 * @description Async Capacitor plugin handle for Android Jetpack Room (LocalRdbmsPlugin.kt).
 * @exports getNativeRdbmsPlugin
 */

import { Capacitor, registerPlugin } from "@capacitor/core";

const LocalRdbms = registerPlugin("LocalRdbms");

export function getNativeRdbmsPlugin() {
  try {
    if (
      typeof window !== "undefined" &&
      Capacitor.isNativePlatform() &&
      Capacitor.isPluginAvailable("LocalRdbms")
    ) {
      return LocalRdbms;
    }
  } catch {
    // ignore outside Capacitor runtime
  }
  return null;
}
