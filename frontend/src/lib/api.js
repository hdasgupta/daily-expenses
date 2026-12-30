/**
 * @file frontend/src/lib/api.js
 * @description Frontend helper library for Api.
 * @exports showToast, api, assetUrl, downloadApiPostBlob, fetchApiArrayBuffer
 */

import { reportClientError } from "./clientErrorReporter";
import {
  MAX_RESPONSE_CACHE_ENTRIES,
  cloneCachedData,
  getCacheTtlMs,
  inFlightGetRequests,
  invalidateCacheForMutation,
  responseCache,
} from "./apiCache";
import { inferLoadingMessage } from "./apiLoadingMessages";
import {
  clearOfflineCache,
  getOfflineCache,
  invalidateOfflineCacheForMutation,
  isCacheableOfflinePath,
  setOfflineCache,
} from "./offlineCache";
import {
  canQueueOfflineMutation,
  enqueueOfflineJob,
  initOfflineSync,
} from "./offlineJobQueue";
const BACKEND_API_BASE_URL = "https://daily-expenses-8pbr.vercel.app/api";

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
const baseUrl = resolvedBaseUrl.replace(/\/$/, "");
initOfflineSync(baseUrl);
let hadNetworkFailure = false;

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

function isNetworkError(error) {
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

async function readCacheWithFallback(key) {
  const hit = await getOfflineCache(key);
  if (hit && hit.data !== undefined) return hit;
  if (memoryCacheFallback.has(key)) {
    return { key, data: memoryCacheFallback.get(key) };
  }
  return null;
}

function writeCacheWithFallback(key, data) {
  memoryCacheFallback.set(key, cloneCachedData(data));
  void setOfflineCache(key, cloneCachedData(data));
}

function isRetryableRequest(path, options) {
  const method = String(options.method || "GET").toUpperCase();

  if (options.retryTransient === false) {
    return false;
  }

  if (["GET", "HEAD", "OPTIONS"].includes(method)) {
    return true;
  }

  return method === "POST" && path === "/auth/login";
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithTransientRetry(url, fetchOptions, path, options) {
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

export async function api(path, options = {}) {
  const token = localStorage.getItem("token");

  const isFormData = options.body instanceof FormData;

  const clientTimezone = getIndiaTimezone();

  const headers = {
    ...(isFormData
      ? {}
      : {
          "Content-Type": "application/json",
        }),
    "X-App-Timezone": clientTimezone,
    ...(options.headers || {}),
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const cleanApiPath = String(path || "")
    .split("?")[0]
    .toLowerCase();
  const isBackgroundRequest =
    Boolean(options.silent) ||
    Boolean(options.background) ||
    Boolean(options.hideLoader) ||
    cleanApiPath === "/scheduler/tick" ||
    cleanApiPath === "/me/last-page" ||
    cleanApiPath === "/client-errors" ||
    cleanApiPath === "/marketing-locations/track-selection" ||
    cleanApiPath.startsWith("/pagination/") ||
    cleanApiPath.endsWith("/preferences");

  const isTelemetryRequest =
    cleanApiPath === "/scheduler/tick" ||
    cleanApiPath === "/me/last-page" ||
    cleanApiPath === "/client-errors" ||
    cleanApiPath === "/marketing-locations/track-selection";
  const trackAjaxActivity = !isTelemetryRequest && typeof window !== "undefined";

  if (trackAjaxActivity) {
    window.dispatchEvent(new CustomEvent("app:api:request-start", { detail: { path } }));
  }

  const showLoader = !isBackgroundRequest;

  if (showLoader) {
    const resolvedMessage = options.loadingMessage || inferLoadingMessage(path, options.method);
    window.dispatchEvent(
      new CustomEvent("app:api:start", {
        detail: {
          message: resolvedMessage,
          path,
          method: options.method || "GET",
        },
      }),
    );
  }

  const method = String(options.method || "GET").toUpperCase();
  const isGet = method === "GET" && !isFormData && !options.signal;
  const cacheKey = isGet ? `${token || "anon"}:${path}` : null;
  const cacheTtlMs = isGet ? getCacheTtlMs(path, options) : 0;

  try {
    if (cacheKey && cacheTtlMs > 0) {
      const cached = responseCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        return cloneCachedData(cached.data);
      }
      if (cached) {
        responseCache.delete(cacheKey);
      }
    }

    const {
      retryTransient,
      transientRetries,
      noCache,
      cache,
      skipOfflineQueue,
      offlineLabel,
      ...requestOptions
    } = options;

    const isOfflineNow = typeof navigator !== "undefined" && navigator.onLine === false;

    // If offline and GET request is cacheable, serve persistent IndexedDB cache right away
    if (isOfflineNow && isGet && isCacheableOfflinePath(path)) {
      const offlineHit = await readCacheWithFallback(cacheKey);
      if (offlineHit && offlineHit.data !== undefined) {
        return cloneCachedData(offlineHit.data);
      }
    }

    // If offline and mutation is queueable, persist job in sequential FIFO queue
    if (isOfflineNow && canQueueOfflineMutation(path, method, { ...options, skipOfflineQueue })) {
      const queued = await enqueueOfflineJob({
        path,
        method,
        body: requestOptions.body,
        headers,
        label: offlineLabel,
        baseUpdatedAt: options.baseUpdatedAt || null,
        baseRecord: options.baseRecord || null,
        changedFields: options.changedFields || null,
      });
      if (!options.silentToast && !options.silent) {
        showToast("information", "Saved offline. Will sync automatically when back online.");
      }
      return { offlineQueued: true, jobId: queued.id, id: queued.tempId || undefined, tempId: queued.tempId || null };
    }

    const executeRequest = async () => {
      let response = await fetchWithTransientRetry(
        `${baseUrl}${path}`,
        {
          ...requestOptions,
          headers,
        },
        path,
        {
          retryTransient,
          transientRetries,
        },
      );

      if (response.status === 404 && String(path).includes("diet-chart")) {
        const legacyPath = String(path).replaceAll("diet-chart", "food-chart");
        response = await fetchWithTransientRetry(
          `${baseUrl}${legacyPath}`,
          {
            ...requestOptions,
            headers,
          },
          legacyPath,
          {
            retryTransient,
            transientRetries,
          },
        );
      }

      if (hadNetworkFailure && typeof window !== "undefined") {
        hadNetworkFailure = false;
        window.dispatchEvent(new CustomEvent("app:network-restored"));
      }
      const text = await response.text();
      return {
        ok: response.ok,
        status: response.status,
        text,
      };
    };

    let result;
    if (cacheKey) {
      let pending = inFlightGetRequests.get(cacheKey);
      if (!pending) {
        pending = executeRequest().finally(() => {
          inFlightGetRequests.delete(cacheKey);
        });
        inFlightGetRequests.set(cacheKey, pending);
      }
      result = await pending;
    } else {
      result = await executeRequest();
      if (["POST", "PUT", "PATCH", "DELETE"].includes(method)) {
        invalidateCacheForMutation(path);
        void invalidateOfflineCacheForMutation(path);
      }
    }

    const { ok, status, text } = result;

    let data = null;

    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = {
        raw: text,
      };
    }

    /*
     * Never silently accept the frontend's index.html
     * as an API response.
     */
    if (typeof text === "string" && text.trimStart().toLowerCase().startsWith("<!doctype html")) {
      throw new Error(
        `The API request ${path} was routed to the frontend instead of the backend. API base URL: ${baseUrl}`,
      );
    }

    if (!ok) {
      if (status === 401) {
        const isOfflineNow = typeof navigator !== "undefined" && navigator.onLine === false;
        const sentToken = String(token || "").trim();
        const isAuthEndpoint = String(path || "").startsWith("/auth/");
        if (!isOfflineNow && sentToken && !isAuthEndpoint) {
          responseCache.clear();
          void clearOfflineCache();
          window.dispatchEvent(
            new CustomEvent("app:auth-expired", {
              detail: { token: sentToken },
            }),
          );
        }
      }

      throw new Error(data?.error || `Request failed (${status}) for ${path}`);
    }

    if (cacheKey && cacheTtlMs > 0) {
      if (responseCache.size >= MAX_RESPONSE_CACHE_ENTRIES) {
        const oldestKey = responseCache.keys().next().value;
        if (oldestKey) responseCache.delete(oldestKey);
      }
      responseCache.set(cacheKey, {
        data: cloneCachedData(data),
        expiresAt: Date.now() + cacheTtlMs,
      });
    }

    if (isGet && isCacheableOfflinePath(path)) {
      writeCacheWithFallback(cacheKey, data);
    }

    if (options.toast) {
      showToast(options.toast.type || "information", options.toast.message || "Done.");
    } else if (
      ["POST", "PUT", "PATCH", "DELETE"].includes(String(options.method || "GET").toUpperCase()) &&
      !options.silentToast &&
      !options.silent
    ) {
      showToast("success", "Operation completed successfully.");
    }

    return data;
  } catch (error) {
    const isFetchFailure = isNetworkError(error);
    if (isFetchFailure && typeof window !== "undefined") {
      hadNetworkFailure = true;
      window.dispatchEvent(new CustomEvent("app:network-failure"));
    }

    if (isFetchFailure && isGet && isCacheableOfflinePath(path)) {
      const offlineHit = await readCacheWithFallback(cacheKey);
      if (offlineHit && offlineHit.data !== undefined) {
        if (!options.silent && !options.silentToast) {
          showToast("information", "Network unavailable — showing cached data.");
        }
        return cloneCachedData(offlineHit.data);
      }
    }

    if (
      isFetchFailure &&
      canQueueOfflineMutation(path, method, { ...options, skipOfflineQueue: options.skipOfflineQueue })
    ) {
      let queued = null;
      try {
        queued = await enqueueOfflineJob({
          path,
          method,
          body: options.body,
          headers,
          label: options.offlineLabel,
          baseUpdatedAt: options.baseUpdatedAt || null,
          baseRecord: options.baseRecord || null,
          changedFields: options.changedFields || null,
        });
      } catch {
        queued = null;
      }
      if (!queued) {
        const fallbackId = `mem-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        queued = { id: fallbackId, tempId: null };
        memoryQueueFallback.push({
          id: fallbackId,
          path,
          method,
          body: options.body,
          label: options.offlineLabel,
          createdAt: Date.now(),
        });
      }
      if (!options.silentToast && !options.silent) {
        showToast("information", "Saved offline. Will sync automatically when back online.");
      }
      return { offlineQueued: true, jobId: queued.id, id: queued.tempId || undefined, tempId: queued.tempId || null };
    }
    const message = isFetchFailure
      ? `Unable to reach the backend API at ${baseUrl} (${error.message}). Verify the backend and API proxy configuration.`
      : error.message;

    let loginEmail = null;
    if (path === "/auth/login" && typeof options.body === "string") {
      try {
        loginEmail = JSON.parse(options.body)?.email || null;
      } catch {
        // Ignore malformed request bodies.
      }
    }

    // Backend HTTP failures are reported by the backend error handler.
    // Report only failures that can occur entirely on the client side, such
    // as a network outage or an API request accidentally receiving the SPA.
    if (
      !options.silent &&
      (isFetchFailure || String(message || "").includes("routed to the frontend"))
    ) {
      void reportClientError({
        category: "frontend-api-runtime",
        error,
        message,
        path,
        method: String(options.method || "GET").toUpperCase(),
        userEmail: loginEmail,
      });
    }

    if (!options.silent) {
      showToast("error", message);
    }

    throw new Error(message);
  } finally {
    if (trackAjaxActivity) {
      window.dispatchEvent(new CustomEvent("app:api:request-end", { detail: { path } }));
    }
    if (showLoader) {
      window.dispatchEvent(new CustomEvent("app:api:end"));
    }
  }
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

function getIndiaTimezone() {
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
