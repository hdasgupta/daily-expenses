/**
 * @file frontend/src/lite/autoAnimateShim.js
 * @description Zero-dependency no-op replacement for @formkit/auto-animate in Lite Mode APK.
 */

import { useRef } from "react";

const NOOP_CONTROLLER = {
  enable() {},
  disable() {},
  isEnabled() {
    return false;
  },
};

export default function autoAnimate() {
  return NOOP_CONTROLLER;
}

export function useAutoAnimate() {
  const ref = useRef(null);
  return [ref, () => {}];
}
