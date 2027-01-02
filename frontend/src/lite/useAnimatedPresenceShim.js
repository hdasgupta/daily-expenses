/**
 * @file frontend/src/lite/useAnimatedPresenceShim.js
 * @description Instant synchronous mount/unmount replacement for useAnimatedPresence in Lite Mode APK.
 */

export function useAnimatedPresence(value) {
  const isOpen = Boolean(value);
  return {
    mounted: isOpen,
    closing: false,
    value: isOpen ? value : null,
  };
}
