/**
 * @file backend/src/services/mail/mailTransport.js
 * @description Low-level HTTP/HTTPS transport, retry policy, and response validation for email API.
 */

import http from "node:http";
import https from "node:https";
import { env, DEFAULT_EMAIL_API_URL, DEFAULT_EMAIL_API_KEY } from "../../config/env.js";

const isVercel = process.env.VERCEL === "1";
export const EMAIL_API_MAX_RETRIES = isVercel ? 1 : 2;
export const EMAIL_API_RETRY_DELAYS_MS = isVercel ? [800] : [1500, 4000];
const EMAIL_REQUEST_TIMEOUT_MS = isVercel ? 12000 : 20000;

function sanitizeUrl(rawUrl) {
  const cleaned = String(rawUrl ?? "")
    .trim()
    .replace(/^['"`]+|['"`]+$/g, "")
    .trim();
  if (!cleaned) return "";
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
  } catch {
    // Fall through to empty string if invalid URL
  }
  return "";
}

export function getCandidateEmailUrls() {
  const configured = sanitizeUrl(env.emailApiUrl);
  const fallback = sanitizeUrl(DEFAULT_EMAIL_API_URL);
  return [...new Set([configured, fallback].filter(Boolean))];
}

export function logEmailEvent(event, details = {}) {
  console.log(
    JSON.stringify({
      event,
      timestamp: new Date().toISOString(),
      ...details,
    }),
  );
}

export function isRetryableStatus(status) {
  return status === 408 || status === 429 || status >= 500;
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function stripHtmlTags(html) {
  return String(html || "")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function formatNetworkError(error) {
  if (!error) return "Unknown network error";
  const base = error.message || String(error);
  const cause = error.cause;
  if (cause) {
    const causeMsg = cause.message || cause.code || String(cause);
    if (causeMsg && !base.includes(causeMsg)) {
      return `${base} (${causeMsg})`;
    }
  }
  if (error.code && !base.includes(error.code)) {
    return `${base} (${error.code})`;
  }
  return base;
}

function evaluateEmailApiResponse({ status, statusText, text }) {
  if (status < 200 || status >= 300) {
    return {
      ok: false,
      errorReason: `HTTP ${status}${statusText ? ` ${statusText}` : ""}${
        text ? `: ${String(text).slice(0, 400)}` : ""
      }`,
    };
  }

  const trimmed = String(text || "").trim();
  if (!trimmed) {
    return { ok: true };
  }

  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (
        parsed &&
        typeof parsed === "object" &&
        (parsed.ok === false ||
          parsed.success === false ||
          String(parsed.status || "").toLowerCase() === "error" ||
          String(parsed.result || "").toLowerCase() === "error" ||
          (typeof parsed.error === "string" && parsed.error.trim().length > 0))
      ) {
        return {
          ok: false,
          errorReason: String(parsed.error || parsed.message || parsed.reason || trimmed).slice(
            0,
            500,
          ),
        };
      }
    } catch {
      // Non-JSON text body; continue inspection
    }
  }

  const lower = trimmed.toLowerCase();
  if (lower.startsWith("<!doctype html") || lower.startsWith("<html")) {
    if (
      lower.includes("accounts.google.com/servicelogin") ||
      lower.includes("sign in - google accounts")
    ) {
      return {
        ok: false,
        errorReason:
          "Google Apps Script Web App redirected to Google Sign-In. Ensure the deployment has 'Who has access: Anyone'.",
      };
    }

    const errorMatch = trimmed.match(
      /(Exception:[^<]+|ReferenceError:[^<]+|TypeError:[^<]+|SyntaxError:[^<]+|Script function not found:[^<]+|Authorization is required[^<]*|Limit exceeded:[^<]+)/i,
    );
    if (errorMatch) {
      return {
        ok: false,
        errorReason: `Google Apps Script error: ${errorMatch[1].trim()}`,
      };
    }
  }

  return { ok: true };
}

/**
 * Primary HTTP transport using standard fetch() WITHOUT passing an AbortSignal
 * (passing AbortSignal.timeout() on Vercel's instrumented fetch throws a cross-realm
 * TypeError: fetch failed). Uses Promise.race for timeout protection instead.
 */
async function sendEmailViaFetch(targetUrl, bodyString, timeoutMs = EMAIL_REQUEST_TIMEOUT_MS) {
  let timer = null;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`Email API fetch timed out after ${timeoutMs}ms`));
    }, timeoutMs);
  });

  try {
    const fetchPromise = (async () => {
      const response = await fetch(targetUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/plain, */*",
        },
        body: bodyString,
        redirect: "follow",
      });
      const text = await response.text();
      return {
        status: response.status,
        statusText: response.statusText || "",
        text,
      };
    })();

    return await Promise.race([fetchPromise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function rawHttpRequest(
  urlString,
  { method = "GET", headers = {}, body = null, timeoutMs = EMAIL_REQUEST_TIMEOUT_MS } = {},
) {
  return new Promise((resolve, reject) => {
    let parsedUrl;
    try {
      parsedUrl = new URL(urlString);
    } catch {
      reject(new Error(`Invalid Email API URL: ${urlString}`));
      return;
    }

    const transport = parsedUrl.protocol === "https:" ? https : http;
    const bodyBuffer =
      body != null ? (Buffer.isBuffer(body) ? body : Buffer.from(String(body), "utf8")) : null;

    const requestHeaders = {
      Accept: "application/json, text/plain, */*",
      "User-Agent": "Mozilla/5.0 (compatible; DailyExpensesScheduler/2.0)",
      ...headers,
    };

    if (bodyBuffer) {
      requestHeaders["Content-Length"] = String(bodyBuffer.length);
    }

    const req = transport.request(
      parsedUrl,
      {
        method,
        headers: requestHeaders,
        servername: parsedUrl.hostname,
        agent: false,
        timeout: timeoutMs,
      },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          resolve({
            status: res.statusCode || 0,
            statusText: res.statusMessage || "",
            headers: res.headers || {},
            text,
          });
        });
        res.on("error", reject);
      },
    );

    req.on("timeout", () => {
      req.destroy(new Error(`Email API request timed out after ${timeoutMs}ms`));
    });

    req.on("error", reject);

    if (bodyBuffer && bodyBuffer.length > 0) {
      req.write(bodyBuffer);
    }
    req.end();
  });
}

async function sendEmailViaNodeHttps(targetUrl, bodyString, timeoutMs = EMAIL_REQUEST_TIMEOUT_MS) {
  let currentUrl = targetUrl;
  let method = "POST";
  let body = bodyString;
  let headers = { "Content-Type": "application/json" };

  for (let redirectCount = 0; redirectCount <= 5; redirectCount += 1) {
    const response = await rawHttpRequest(currentUrl, {
      method,
      headers,
      body,
      timeoutMs,
    });

    const { status, statusText, text } = response;
    const location = response.headers?.location;

    if ([301, 302, 303, 307, 308].includes(status) && location) {
      currentUrl = new URL(location, currentUrl).toString();
      if (status === 301 || status === 302 || status === 303) {
        method = "GET";
        body = null;
        headers = {};
      }
      continue;
    }

    return {
      status,
      statusText,
      text,
    };
  }

  throw new Error("Email API exceeded maximum redirects");
}

export async function sendEmailHttpRequest(targetUrl, bodyString) {
  let rawResult;
  try {
    rawResult = await sendEmailViaFetch(targetUrl, bodyString, EMAIL_REQUEST_TIMEOUT_MS);
  } catch (fetchErr) {
    logEmailEvent("email_api_fetch_fallback_to_https", {
      url: targetUrl,
      fetchError: formatNetworkError(fetchErr),
    });
    rawResult = await sendEmailViaNodeHttps(targetUrl, bodyString, EMAIL_REQUEST_TIMEOUT_MS);
  }

  const evaluation = evaluateEmailApiResponse(rawResult);
  return {
    ok: evaluation.ok,
    status: rawResult.status,
    statusText: rawResult.statusText,
    text: rawResult.text,
    errorReason: evaluation.errorReason || null,
  };
}

