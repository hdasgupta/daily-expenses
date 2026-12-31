/**
 * @file frontend/src/lib/api.js
 * @description Core authenticated API client with caching, offline queueing, and retry handling.
 * @exports showToast, api, assetUrl, downloadApiPostBlob, fetchApiArrayBuffer
 */

import { reportClientError } from "./clientErrorReporter";

const memoryQueueFallback = [];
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
  invalidateOfflineCacheForMutation,
  isCacheableOfflinePath,
} from "./offlineCache";
import {
  canQueueOfflineMutation,
  enqueueOfflineJob,
} from "./offlineJobQueue";
import {
  assetUrl,
  baseUrl,
  downloadApiPostBlob,
  fetchApiArrayBuffer,
  fetchWithTransientRetry,
  getIndiaTimezone,
  isNetworkError,
  readCacheWithFallback,
  showToast,
  writeCacheWithFallback,
} from "./api/apiHelpers";

export { showToast, assetUrl, downloadApiPostBlob, fetchApiArrayBuffer };

let hadNetworkFailure = false;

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

