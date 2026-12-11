import { reportClientError } from "./clientErrorReporter";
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

const TRANSIENT_STATUS_CODES = new Set([502, 503, 504]);

const DEFAULT_RETRY_DELAYS_MS = [1000, 2000, 4000];

// Deduplicate concurrent identical GET requests and cache static/semi-static metadata.
const inFlightGetRequests = new Map();
const responseCache = new Map();
const MAX_RESPONSE_CACHE_ENTRIES = 40;

function getCacheTtlMs(path, options) {
  if (options.noCache || options.cache === false) return 0;
  const cleanPath = String(path || "")
    .split("?")[0]
    .toLowerCase();
  if (cleanPath === "/recipes") return 5 * 60 * 1000;
  if (
    cleanPath === "/meta/categories" ||
    cleanPath === "/meta/units" ||
    cleanPath === "/marketing-locations"
  ) {
    return 30 * 1000;
  }
  return 0;
}

function invalidateCacheForMutation(path) {
  const cleanPath = String(path || "")
    .split("?")[0]
    .toLowerCase();
  if (cleanPath.startsWith("/auth/")) {
    responseCache.clear();
    return;
  }
  if (cleanPath.startsWith("/food-chart") || cleanPath.startsWith("/recipes") || cleanPath.startsWith("/inventory")) {
    for (const key of responseCache.keys()) {
      if (key.includes(":/recipes")) responseCache.delete(key);
    }
  }
  if (
    cleanPath.startsWith("/meta") ||
    cleanPath.startsWith("/categories") ||
    cleanPath.startsWith("/units") ||
    cleanPath.startsWith("/marketing-locations") ||
    cleanPath.startsWith("/bulk-upload") ||
    cleanPath.startsWith("/inventory/recipe-categories") ||
    cleanPath.startsWith("/ingredient-mappings")
  ) {
    for (const key of responseCache.keys()) {
      if (
        key.includes(":/meta/categories") ||
        key.includes(":/meta/units") ||
        key.includes(":/marketing-locations")
      ) {
        responseCache.delete(key);
      }
    }
  }
}

function cloneCachedData(data) {
  if (data === null || typeof data !== "object") return data;
  if (typeof structuredClone === "function") {
    return structuredClone(data);
  }
  return JSON.parse(JSON.stringify(data));
}

export function showToast(type, message) {
  window.dispatchEvent(
    new CustomEvent("app:toast", {
      detail: {
        type,
        message,
      },
    }),
  );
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

function inferLoadingMessage(path, method = "GET") {
  const cleanPath = String(path || "")
    .split("?")[0]
    .toLowerCase();
  const verb = String(method || "GET").toUpperCase();

  if (cleanPath.startsWith("/auth/login")) return "Verifying credentials & signing in…";
  if (cleanPath.startsWith("/auth/")) return "Updating authentication…";
  if (cleanPath.startsWith("/marketing-list")) {
    if (verb === "POST") return "Saving item to marketing list…";
    if (verb === "PUT") return "Updating marketing list item…";
    if (verb === "DELETE") return "Removing marketing list item…";
    return "Fetching marketing list items…";
  }
  if (cleanPath.startsWith("/marketing-locations")) {
    return verb === "GET" ? "Loading shopping locations…" : "Saving shopping location…";
  }
  if (cleanPath.startsWith("/expenses")) {
    if (cleanPath.includes("/proof")) return "Uploading expense proof document…";
    if (verb === "POST") return "Saving expense & survivor shares…";
    if (verb === "PUT") return "Updating expense record…";
    if (verb === "DELETE") return "Deleting expense record…";
    return "Loading expenses for selected date…";
  }
  if (cleanPath.startsWith("/food-chart")) {
    if (verb === "POST") return "Adding recipe to diet chart…";
    if (verb === "PUT") return "Updating diet chart servings…";
    if (verb === "DELETE") return "Clearing diet chart entries…";
    return "Loading planned meals for diet chart…";
  }
  if (cleanPath.startsWith("/recipes")) {
    if (verb === "GET") return "Loading recipe catalogue…";
    return "Saving recipe changes…";
  }
  if (cleanPath.startsWith("/inventory")) {
    return verb === "GET" ? "Loading inventory…" : "Updating inventory…";
  }
  if (cleanPath.startsWith("/price-trend")) {
    return "Calculating 1-unit approximate price trend…";
  }
  if (cleanPath.startsWith("/order-frequency")) {
    return "Calculating weekly order frequency…";
  }
  if (cleanPath.startsWith("/recipe-frequency")) {
    return "Calculating 4-week recipe ingredient usage…";
  }
  if (cleanPath.startsWith("/dashboard")) {
    return "Aggregating dashboard totals & charts…";
  }
  if (cleanPath.startsWith("/reports/export-pdf")) return "Generating PDF report…";
  if (cleanPath.startsWith("/reports/email-pdf")) return "Generating & emailing report PDF…";
  if (cleanPath.startsWith("/reports")) {
    return verb === "POST" ? "Running report query…" : "Loading saved report settings…";
  }
  if (cleanPath.startsWith("/scheduled-reports")) {
    return verb === "GET" ? "Loading scheduled report jobs…" : "Updating scheduled report job…";
  }
  if (cleanPath.startsWith("/job-status")) return "Checking scheduled jobs & execution history…";
  if (cleanPath.startsWith("/bulk-upload")) return "Processing bulk upload file…";
  if (cleanPath.startsWith("/meta/categories")) return "Loading categories…";
  if (cleanPath.startsWith("/meta/items")) return "Loading items for category…";
  if (cleanPath.startsWith("/meta/units")) return "Loading measurement units…";
  if (cleanPath.startsWith("/meta/survivors")) return "Loading survivors…";
  if (cleanPath.startsWith("/users")) return "Managing user accounts…";
  if (cleanPath.startsWith("/survivors")) return "Updating survivor records…";
  return verb === "GET" ? "Fetching data from server…" : "Saving changes to server…";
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

  const cleanApiPath = String(path || "").split("?")[0].toLowerCase();
  const isBackgroundRequest =
    Boolean(options.background) ||
    Boolean(options.hideLoader) ||
    cleanApiPath === "/scheduler/tick" ||
    cleanApiPath === "/me/last-page" ||
    cleanApiPath === "/client-errors" ||
    cleanApiPath === "/marketing-locations/track-selection" ||
    cleanApiPath.startsWith("/pagination/") ||
    cleanApiPath.endsWith("/preferences");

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

    const { retryTransient, transientRetries, noCache, cache, ...requestOptions } = options;

    const executeRequest = async () => {
      const response = await fetchWithTransientRetry(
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
        responseCache.clear();
        window.dispatchEvent(
          new CustomEvent("app:auth-expired", {
            detail: { token },
          }),
        );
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
    const isFetchFailure = error instanceof TypeError && error.message.includes("fetch");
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
    if (showLoader) {
      window.dispatchEvent(new CustomEvent("app:api:end"));
    }
  }
}

export function assetUrl(path) {
  return `${baseUrl}${path}`;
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
