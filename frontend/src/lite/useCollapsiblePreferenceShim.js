/**
 * @file frontend/src/lite/useCollapsiblePreferenceShim.js
 * @description No-op replacement for useCollapsiblePreference in Lite Mode APK (collapsibility permanently disabled).
 */

const NOOP = () => {};
const EMPTY_MAP = {};

export function isCollapsibilityEnabled() {
  return false;
}

export function useGlobalCollapsibility() {
  return false;
}

export function useCollapsibleState() {
  return [false, NOOP];
}

export function useCollapsibleMap() {
  return [EMPTY_MAP, NOOP];
}

export function getCollapsiblePref() {
  return false;
}

export function setCollapsiblePref() {}
