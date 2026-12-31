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

function getUserLocationStorageKey(userId) {
  const clean = String(userId ?? "").trim();
  return clean ? `${GLOBAL_LOCATION_STORAGE_KEY}:user:${clean}` : "";
}

export function hasUserSavedLocationFilter(userId) {
  if (typeof window === "undefined") return false;
  const key = getUserLocationStorageKey(userId);
  if (!key) return false;
  try {
    return window.localStorage.getItem(key) !== null;
  } catch {
    return false;
  }
}

export function getUserSavedLocationFilter(userId) {
  if (typeof window === "undefined") {
    return { id: "", name: "All", isLocked: false };
  }
  const key = getUserLocationStorageKey(userId);
  if (!key) return { id: "", name: "All", isLocked: false };
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return { id: "", name: "All", isLocked: false };
    return normalizeFilter(JSON.parse(raw));
  } catch {
    return { id: "", name: "All", isLocked: false };
  }
}

export function setUserSavedLocationFilter(userId, nextValue) {
  const normalized = normalizeFilter(nextValue);
  if (typeof window !== "undefined") {
    const key = getUserLocationStorageKey(userId);
    if (key) {
      try {
        window.localStorage.setItem(
          key,
          JSON.stringify({ id: normalized.id, name: normalized.name }),
        );
      } catch {
        // ignore storage errors
      }
    }
  }
  return normalized;
}

export function setGlobalLocationFilter(nextValue, options = {}) {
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
    if (options?.userId != null && String(options.userId).trim()) {
      setUserSavedLocationFilter(options.userId, normalized);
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

function normalizeLocationIdList(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return [...new Set(raw.map((v) => String(v ?? "").trim()).filter(Boolean))];
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith("[")) {
      try {
        return normalizeLocationIdList(JSON.parse(trimmed));
      } catch {
        // fallback below
      }
    }
    return [
      ...new Set(
        trimmed
          .replace(/^\{|\}$/g, "")
          .split(",")
          .map((s) => s.replace(/^["']|["']$/g, "").trim())
          .filter(Boolean),
      ),
    ];
  }
  return [];
}

export function getUserRestrictedLocationIds(user) {
  if (!user || typeof user !== "object") return [];
  const candidates = [
    user.allowedLocationIds,
    user.allowed_location_ids,
    user.locationIds,
    user.location_ids,
    user.locations,
  ];
  for (const cand of candidates) {
    const list = normalizeLocationIdList(cand);
    if (list.length) return list;
  }
  const single = String(
    user.locationId ?? user.location_id ?? user.assigned_location_id ?? "",
  ).trim();
  return single ? [single] : [];
}
