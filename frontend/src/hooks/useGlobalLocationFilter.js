/**
 * @file frontend/src/hooks/useGlobalLocationFilter.js
 * @description Global Settings location filter/lock preference. When set to a specific location,
 *              all pages force-select that location, disable location dropdowns/tabs, and disable GPS.
 * @exports GLOBAL_LOCATION_STORAGE_KEY, GLOBAL_LOCATION_CHANGED_EVENT, getGlobalLocationFilter, setGlobalLocationFilter, useGlobalLocationFilter
 */

import { useEffect, useState } from "react";

export const GLOBAL_LOCATION_STORAGE_KEY = "ui:global_location_filter_v1";
export const GLOBAL_LOCATION_CHANGED_EVENT = "ui:global-location-changed";

function normalizeFilter(raw) {
  if (!raw || typeof raw !== "object") {
    return { id: "", name: "All", isLocked: false };
  }
  const cleanId = String(raw.id ?? "").trim();
  if (!cleanId || cleanId.toLowerCase() === "all") {
    return { id: "", name: "All", isLocked: false };
  }
  const cleanName = String(raw.name || "").trim() || `Location #${cleanId}`;
  return { id: cleanId, name: cleanName, isLocked: true };
}

export function getGlobalLocationFilter() {
  if (typeof window === "undefined") {
    return { id: "", name: "All", isLocked: false };
  }
  try {
    const raw = window.localStorage.getItem(GLOBAL_LOCATION_STORAGE_KEY);
    if (!raw) return { id: "", name: "All", isLocked: false };
    return normalizeFilter(JSON.parse(raw));
  } catch {
    return { id: "", name: "All", isLocked: false };
  }
}

export function setGlobalLocationFilter(nextValue) {
  const normalized = normalizeFilter(nextValue);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(
        GLOBAL_LOCATION_STORAGE_KEY,
        JSON.stringify({ id: normalized.id, name: normalized.name }),
      );
    } catch {
      // ignore storage errors
    }
    try {
      window.dispatchEvent(
        new CustomEvent(GLOBAL_LOCATION_CHANGED_EVENT, { detail: normalized }),
      );
    } catch {
      // ignore
    }
  }
  return normalized;
}

export function useGlobalLocationFilter() {
  const [filter, setFilter] = useState(() => getGlobalLocationFilter());

  useEffect(() => {
    const onChanged = (event) => {
      const next = event?.detail ? normalizeFilter(event.detail) : getGlobalLocationFilter();
      setFilter((prev) =>
        prev.id === next.id && prev.name === next.name && prev.isLocked === next.isLocked
          ? prev
          : next,
      );
    };
    const onStorage = (event) => {
      if (event.key && event.key !== GLOBAL_LOCATION_STORAGE_KEY) return;
      onChanged(null);
    };
    window.addEventListener(GLOBAL_LOCATION_CHANGED_EVENT, onChanged);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(GLOBAL_LOCATION_CHANGED_EVENT, onChanged);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  return filter;
}
