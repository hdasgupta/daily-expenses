/**
 * @file frontend/src/hooks/usePaginationPreference.js
 * @description Global preference helper to toggle list pagination on or show all items without pagination.
 * @exports PAGINATION_STORAGE_KEY, PAGINATION_CHANGED_EVENT, ALL_ITEMS_PAGE_SIZE, isPaginationEnabled, setPaginationEnabled, usePaginationEnabled
 */

import { useEffect, useState } from "react";

export const PAGINATION_STORAGE_KEY = "ui:pagination_enabled";
export const PAGINATION_CHANGED_EVENT = "ui:pagination-changed";
export const ALL_ITEMS_PAGE_SIZE = 100000;

export function isPaginationEnabled() {
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(PAGINATION_STORAGE_KEY) !== "false";
  } catch {
    return true;
  }
}

export function setPaginationEnabled(enabled) {
  const next = Boolean(enabled);
  if (typeof document !== "undefined") {
    document.documentElement.classList.toggle("no-pagination", !next);
  }
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(PAGINATION_STORAGE_KEY, next ? "true" : "false");
    } catch {
      // ignore storage errors
    }
    try {
      window.dispatchEvent(new CustomEvent(PAGINATION_CHANGED_EVENT, { detail: { enabled: next } }));
    } catch {
      // ignore
    }
  }
}

export function usePaginationEnabled() {
  const [enabled, setEnabled] = useState(() => isPaginationEnabled());
  useEffect(() => {
    const onChanged = (e) => {
      const next =
        typeof e?.detail?.enabled === "boolean" ? e.detail.enabled : isPaginationEnabled();
      setEnabled(next);
    };
    window.addEventListener(PAGINATION_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(PAGINATION_CHANGED_EVENT, onChanged);
  }, []);
  return enabled;
}
