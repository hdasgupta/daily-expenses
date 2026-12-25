/**
 * @file frontend/src/lib/navigationHistory.js
 * @description Frontend helper library for Navigation History.
 * @exports readNavHistory, writeNavHistory, pushNavHistoryEntry, normalizePath, currentLocation, isCapacitorNative, +5 more
 */

import { api } from "./api";

export const LAST_AUTHENTICATED_PATH_KEY = "daily-expenses:last-authenticated-path";
export const NAV_HISTORY_KEY = "daily-expenses:nav-history";
const MAX_NAV_HISTORY = 30;

export function readNavHistory() {
  try {
    const raw = localStorage.getItem(NAV_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map((p) => String(p || "").trim()).filter(Boolean) : [];
  } catch {
    return [];
  }
}

export function writeNavHistory(stack) {
  try {
    localStorage.setItem(NAV_HISTORY_KEY, JSON.stringify(stack.slice(-MAX_NAV_HISTORY)));
  } catch {
    // Ignore storage failures
  }
}

export function pushNavHistoryEntry(url) {
  const clean = String(url || "").trim();
  if (!clean || clean === "/") return;
  const stack = readNavHistory();
  if (stack[stack.length - 1] !== clean) {
    stack.push(clean);
    writeNavHistory(stack);
  }
}

export function normalizePath(pathname) {
  const cleanPath = String(pathname || "/").split("?")[0];
  const result = cleanPath.replace(/\/+/g, "/").replace(/\/$/, "");

  return result || "/";
}

export function currentLocation() {
  const pathname = normalizePath(window.location.pathname);

  const search = String(window.location.search || "");

  return `${pathname}${search}`;
}

export function isCapacitorNative() {
  if (typeof window === "undefined") {
    return false;
  }

  const capacitor = window.Capacitor;

  if (capacitor) {
    try {
      if (typeof capacitor.isNativePlatform === "function" && capacitor.isNativePlatform()) {
        return true;
      }

      if (typeof capacitor.getPlatform === "function" && capacitor.getPlatform() !== "web") {
        return true;
      }

      if (capacitor.isNativePlatform === true) {
        return true;
      }
    } catch {
      // Continue with fallback detection.
    }
  }

  const userAgent = String(window.navigator?.userAgent || "").toLowerCase();

  if (
    userAgent.includes("android") &&
    (userAgent.includes("wv") || userAgent.includes("capacitor"))
  ) {
    return true;
  }

  const protocol = String(window.location.protocol || "").toLowerCase();

  return protocol === "capacitor:" || protocol === "ionic:";
}

export function getStoredAuthenticatedPath() {
  try {
    const value = String(localStorage.getItem(LAST_AUTHENTICATED_PATH_KEY) || "").trim();

    return value || null;
  } catch {
    return null;
  }
}

let lastSyncedServerPath = "";

export function syncLastOpenedPageToServer(path) {
  const normalizedPath = String(path || "").trim();
  if (!normalizedPath || normalizedPath === "/" || !localStorage.getItem("token")) {
    return;
  }
  if (lastSyncedServerPath === normalizedPath) {
    return;
  }
  lastSyncedServerPath = normalizedPath;
  api("/me/last-page", {
    method: "PUT",
    body: JSON.stringify({ path: normalizedPath }),
    silent: true,
    silentToast: true,
  }).catch(() => {});
}

export function storeAuthenticatedPath(path, syncServer = true) {
  try {
    const normalizedPath = String(path || "").trim();

    if (!normalizedPath || normalizedPath === "/") {
      return;
    }

    localStorage.setItem(LAST_AUTHENTICATED_PATH_KEY, normalizedPath);
    if (syncServer) {
      syncLastOpenedPageToServer(normalizedPath);
    }
  } catch {
    // Ignore storage failures.
  }
}

export function clearStoredAuthenticatedPath() {
  try {
    localStorage.removeItem(LAST_AUTHENTICATED_PATH_KEY);
    localStorage.removeItem(NAV_HISTORY_KEY);
  } catch {
    // Ignore storage failures.
  }
}

export function setLastSyncedServerPath(path) {
  lastSyncedServerPath = String(path || "").trim();
}
