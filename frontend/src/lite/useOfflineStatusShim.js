/**
 * @file frontend/src/lite/useOfflineStatusShim.js
 * @description No-op offline status hook for Lite Mode APK (always online / no offline mode).
 */

export function useOfflineStatus() {
  return false;
}
