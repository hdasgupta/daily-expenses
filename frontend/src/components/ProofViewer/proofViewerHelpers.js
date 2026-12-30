/**
 * @file frontend/src/components/ProofViewer/proofViewerHelpers.js
 * @description Platform detection, API base URL, PDF byte check, and Blob-to-base64 helpers.
 */

const BACKEND_API_BASE_URL = "https://daily-expenses-8pbr.vercel.app/api";

export function isCapacitorNative() {
  try {
    if (typeof window === "undefined") return false;
    if (Capacitor.isNativePlatform()) return true;
    const ua = String(window.navigator?.userAgent || "").toLowerCase();
    return ua.includes("android") && (ua.includes("wv") || ua.includes("capacitor"));
  } catch {
    return false;
  }
}

export function getApiBaseUrl() {
  const configured = String(import.meta.env.VITE_API_BASE_URL || "").trim();
  const isNative = isCapacitorNative();
  const isVercelWeb =
    !isNative &&
    typeof window !== "undefined" &&
    /\.vercel\.app$/i.test(String(window.location?.hostname || ""));
  if (isVercelWeb) return "/api";
  if (configured) return configured.replace(/\/$/, "");
  return isNative || import.meta.env.PROD ? BACKEND_API_BASE_URL : "/api";
}

export function isPdfBytes(bytes) {
  if (!bytes || bytes.length < 4) return false;
  // %PDF
  return bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
}

export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || "");
      const idx = result.indexOf(",");
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(reader.error || new Error("Unable to read file."));
    reader.readAsDataURL(blob);
  });
}

