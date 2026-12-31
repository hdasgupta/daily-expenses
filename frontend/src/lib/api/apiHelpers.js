/**
 * @file frontend/src/lib/api/apiHelpers.js
 * @description Base URL resolution, toast emitter, transient retry fetch, timezone, and binary download helpers.
 */

import { getOfflineCache, setOfflineCache } from "../offlineCache";
import { cloneCachedData } from "../apiCache";
import { initOfflineSync } from "../offlineJobQueue";

const BACKEND_API_BASE_URL = "https://daily-expenses-neon.vercel.app/api";

function isCapacitorNative() {
  if (typeof window === "undefined") {
    return false;
  }

  const capacitor = window.Capacitor;

  /*
   * Standard Capacitor detection.
   */
  if (capacitor) {
    try {
      if (typeof capacitor.isNativePlatform === "function" && capacitor.isNativePlatform()) {
        return true;
      }

      if (typeof capacitor.getPlatform === "function" && capacitor.getPlatform() !== "web") {
        return true;
      }

      /*
       * Older Capacitor builds expose isNativePlatform
       * as a boolean rather than a function.
       */
      if (capacitor.isNativePlatform === true) {
        return true;
      }
    } catch {
      // Continue with fallback detection.
    }
  }

  /*
   * Capacitor Android WebView fallback.
   *
   * The Android application is packaged with Capacitor,
   * so an Android WebView should use the Render backend
   * rather than the Vite/SPA /api path.
   */
  const userAgent = String(window.navigator?.userAgent || "").toLowerCase();

  if (
    userAgent.includes("android") &&
    (userAgent.includes("wv") || userAgent.includes("capacitor"))
  ) {
    return true;
  }

  /*
   * Native Capacitor protocols.
   */
  const protocol = String(window.location.protocol || "").toLowerCase();

  if (protocol === "capacitor:" || protocol === "ionic:") {
    return true;
  }

  return false;
}

const configuredBaseUrl = String(import.meta.env.VITE_API_BASE_URL || "").trim();
const isNative = isCapacitorNative();
const isVercelWeb =
  !isNative &&
  typeof window !== "undefined" &&
  /\.vercel\.app$/i.test(String(window.location?.hostname || ""));
const useDirectBackend = isNative || (Boolean(import.meta.env.PROD) && !isVercelWeb);

/*
 * On deployed Vercel web (daily-expenses-wbffmh.vercel.app), route through
 * same-origin /api so frontend/vercel.json proxies server-to-server without
 * browser CORS preflight or cross-origin 502/504 fetch failures. Use the
 * direct backend URL for Capacitor Android builds.
 */
const requestedBaseUrl = isVercelWeb
  ? "/api"
  : configuredBaseUrl || (useDirectBackend ? BACKEND_API_BASE_URL : "/api");
const resolvedBaseUrl =
  useDirectBackend && /^\/api\/?$/i.test(requestedBaseUrl)
    ? BACKEND_API_BASE_URL
    : requestedBaseUrl;
export const baseUrl = resolvedBaseUrl.replace(/\/$/, "");
initOfflineSync(baseUrl);

const TRANSIENT_STATUS_CODES = new Set([502, 503, 504]);

const DEFAULT_RETRY_DELAYS_MS = [1000, 2000, 4000];

export function showToast(type, message, options = {}) {
  const detail = {
    type,
    message,
  };
  if (options && typeof options === "object") {
    if (Number.isFinite(Number(options.durationMs)) && Number(options.durationMs) > 0) {
      detail.durationMs = Number(options.durationMs);
    }
    if (options.action && typeof options.action.onClick === "function") {
      detail.action = {
        label: String(options.action.label || "Undo"),
        onClick: options.action.onClick,
      };
    }
  }
  window.dispatchEvent(
    new CustomEvent("app:toast", {
      detail,
    }),
  );
}

const memoryCacheFallback = new Map();
const memoryQueueFallback = [];

export function isNetworkError(error) {
  if (!error) return false;
  if (error.name === "AbortError" || error.name === "TimeoutError") return true;
  if (error instanceof TypeError) return true;
  const msg = String(error?.message || "").toLowerCase();
  return (
    msg.includes("fetch") ||
    msg.includes("network") ||
    msg.includes("load failed") ||
    msg.includes("failed to fetch") ||
    msg.includes("offline") ||
    msg.includes("internet") ||
    msg.includes("dns") ||
    msg.includes("timed out") ||
    msg.includes("socket")
  );
}

export async function readCacheWithFallback(key) {
  const hit = await getOfflineCache(key);
  if (hit && hit.data !== undefined) return hit;
  if (memoryCacheFallback.has(key)) {
    return { key, data: memoryCacheFallback.get(key) };
  }
  return null;
}

export function writeCacheWithFallback(key, data) {
  memoryCacheFallback.set(key, cloneCachedData(data));
  void setOfflineCache(key, cloneCachedData(data));
}

export function isRetryableRequest(path, options) {
  const method = String(options.method || "GET").toUpperCase();

  if (options.retryTransient === false) {
    return false;
  }

  if (["GET", "HEAD", "OPTIONS"].includes(method)) {
    return true;
  }

  return method === "POST" && path === "/auth/login";
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function fetchWithTransientRetry(url, fetchOptions, path, options) {
  const retries = isRetryableRequest(path, options)
    ? Number(options.transientRetries ?? DEFAULT_RETRY_DELAYS_MS.length)
    : 0;

  let lastResponse = null;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const response = await fetch(url, fetchOptions);

      lastResponse = response;

      if (!TRANSIENT_STATUS_CODES.has(response.status) || attempt >= retries) {
        return response;
      }

      await sleep(DEFAULT_RETRY_DELAYS_MS[Math.min(attempt, DEFAULT_RETRY_DELAYS_MS.length - 1)]);
    } catch (error) {
      if (attempt >= retries) {
        throw error;
      }

      await sleep(DEFAULT_RETRY_DELAYS_MS[Math.min(attempt, DEFAULT_RETRY_DELAYS_MS.length - 1)]);
    }
  }

  return lastResponse;
}


export function assetUrl(path) {
  return `${baseUrl}${path}`;
}

export async function downloadApiPostBlob(path, body = {}) {
  const token = localStorage.getItem("token");
  const headers = {
    "Content-Type": "application/json",
    "X-Timezone": getIndiaTimezone(),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (data?.error) msg = data.error;
    } catch {
      // ignore non-JSON error
    }
    throw new Error(msg);
  }
  return res.blob();
}

export async function fetchApiArrayBuffer(path) {
  const token = localStorage.getItem("token");
  const headers = {
    "X-Timezone": getIndiaTimezone(),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${baseUrl}${path}`, { headers });
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (data?.error) msg = data.error;
    } catch {
      // ignore non-JSON error
    }
    throw new Error(msg);
  }
  return res.arrayBuffer();
}

export function getIndiaTimezone() {
  try {
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;

    if (timezone === "Asia/Kolkata" || timezone === "Asia/Calcutta") {
      return "Asia/Kolkata";
    }

    const offset = -new Date().getTimezoneOffset();

    if (offset === 330) {
      return "Asia/Kolkata";
    }

    return timezone || "Asia/Kolkata";
  } catch {
    return "Asia/Kolkata";
  }
}
