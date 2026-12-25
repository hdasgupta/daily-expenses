/**
 * @file frontend/src/lib/download.js
 * @description Frontend helper library for Download.
 * @exports saveOrOpenBlob, openRemoteFile, downloadPdf
 */

import { Capacitor, registerPlugin } from "@capacitor/core";

const FileCache = registerPlugin("FileCache");
import { Directory, Filesystem } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";

const RENDER_API_BASE_URL = "https://daily-expenses-8pbr.vercel.app/api";

function isNativePlatform() {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

function getBaseUrl() {
  const configuredBaseUrl = String(import.meta.env.VITE_API_BASE_URL || "").trim();

  return (configuredBaseUrl || (isNativePlatform() ? RENDER_API_BASE_URL : "/api")).replace(
    /\/$/,
    "",
  );
}

function getClientTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
  } catch {
    return "Asia/Kolkata";
  }
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onloadend = () => {
      try {
        const result = String(reader.result || "");

        const commaIndex = result.indexOf(",");

        resolve(commaIndex >= 0 ? result.slice(commaIndex + 1) : result);
      } catch (error) {
        reject(error);
      }
    };

    reader.onerror = () => {
      reject(reader.error || new Error("Unable to read the downloaded file."));
    };

    reader.readAsDataURL(blob);
  });
}

function sanitizeFileName(value) {
  return String(value || "file")
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

function extensionFromMimeType(mimeType) {
  const type = String(mimeType || "").toLowerCase();

  if (type.includes("spreadsheetml.sheet") || type.includes("excel")) return "xlsx";
  if (type.includes("ms-excel")) return "xls";
  if (type.includes("text/html")) return "html";
  if (type.includes("text/csv")) return "csv";
  if (type.includes("zip")) return "zip";
  if (type.includes("pdf")) return "pdf";
  if (type.includes("png")) return "png";
  if (type.includes("jpeg") || type.includes("jpg")) {
    return "jpg";
  }
  if (type.includes("webp")) return "webp";

  return "";
}

function extensionFromUrl(url) {
  try {
    const pathname = new URL(url).pathname;

    const match = pathname.match(/\.([a-z0-9]+)$/i);

    return match?.[1]?.toLowerCase() || "";
  } catch {
    return "";
  }
}

function buildFileName(fileName, mimeType, url) {
  const safeName = sanitizeFileName(fileName || "expense-proof");

  if (safeName.includes(".")) {
    return safeName;
  }

  const extension = extensionFromMimeType(mimeType) || extensionFromUrl(url) || "pdf";

  return `${safeName}.${extension}`;
}

function mimeTypeFromFileName(fileName, fallbackType = "") {
  const lower = String(fileName || "").toLowerCase();
  if (lower.endsWith(".xlsx")) {
    return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  }
  if (lower.endsWith(".xls")) {
    return "application/vnd.ms-excel";
  }
  if (lower.endsWith(".html") || lower.endsWith(".htm")) {
    return "text/html";
  }
  if (lower.endsWith(".csv")) {
    return "text/csv";
  }
  if (lower.endsWith(".pdf")) {
    return "application/pdf";
  }
  if (lower.endsWith(".zip")) {
    return "application/zip";
  }
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".webp")) return "image/webp";
  return fallbackType || "application/octet-stream";
}

async function openNativeFile(blob, fileName) {
  const base64 = await blobToBase64(blob);
  const mimeType = mimeTypeFromFileName(fileName, blob?.type || "");

  // Prefer native FileCachePlugin (ACTION_VIEW "Open with" chooser) so spreadsheet/PDF
  // apps like Google Sheets, Microsoft Excel, and Mi Spreadsheet appear properly.
  try {
    if (Capacitor.isPluginAvailable("FileCache")) {
      await FileCache.cacheAndOpen({
        fileName,
        data: base64,
        mimeType,
      });
      return;
    }
  } catch (err) {
    const msg = String(err?.message || "").toLowerCase();
    // If plugin truly found no viewer app, fall through to Share sheet so user can still save/send
    if (!msg.includes("not implemented") && !msg.includes("no installed application")) {
      throw err;
    }
  }

  // Fallback for older APKs without FileCachePlugin registered
  await Filesystem.writeFile({
    path: fileName,
    data: base64,
    directory: Directory.Cache,
    recursive: true,
  });

  const { uri } = await Filesystem.getUri({
    path: fileName,
    directory: Directory.Cache,
  });

  await Share.share({
    title: fileName,
    files: [uri],
    dialogTitle: "Open with",
  });
}

export async function saveOrOpenBlob(blob, fileName = "document.pdf") {
  const safeName = buildFileName(fileName, blob?.type || "application/pdf", "");

  if (isNativePlatform()) {
    await openNativeFile(blob, safeName);
    return { native: true, fileName: safeName };
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = safeName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { native: false, fileName: safeName };
}

export async function openRemoteFile(url, fileName = "expense-proof") {
  if (!url) {
    throw new Error("Proof file URL is not available.");
  }

  /*
   * Android / Capacitor:
   *
   * Fetch the remote S3-compatible object,
   * write it into the application's Cache
   * directory, obtain a native content URI,
   * and hand it to Android's share/open sheet.
   */
  if (isNativePlatform()) {
    const response = await fetch(url);

    if (!response.ok) {
      throw new Error(`Unable to open proof (${response.status}).`);
    }

    const blob = await response.blob();

    const finalFileName = buildFileName(fileName, blob.type, url);

    await openNativeFile(blob, finalFileName);

    return;
  }

  /*
   * Browser:
   *
   * Keep normal browser behaviour.
   */
  window.open(url, "_blank", "noopener,noreferrer");
}

export async function downloadPdf(path, body, loadingMessage = "Preparing PDF report…") {
  const token = localStorage.getItem("token");

  const headers = {
    "Content-Type": "application/json",
    "X-App-Timezone": getClientTimezone(),
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  window.dispatchEvent(
    new CustomEvent("app:api:start", {
      detail: {
        message: loadingMessage,
      },
    }),
  );

  try {
    const response = await fetch(`${getBaseUrl()}${path}`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const text = await response.text();

      let message = `Request failed (${response.status})`;

      try {
        message = JSON.parse(text)?.error || message;
      } catch {
        // Keep the default HTTP error.
      }

      if (response.status === 401) {
        window.dispatchEvent(
          new CustomEvent("app:auth-expired", {
            detail: { token },
          }),
        );
      }

      throw new Error(message);
    }

    const blob = await response.blob();
    const contentType = String(response.headers.get("content-type") || blob?.type || "").toLowerCase();
    const isHtml = contentType.includes("text/html");
    const disposition = String(response.headers.get("content-disposition") || "");
    const matchName = disposition.match(/filename="?([^";]+)"?/i);
    const downloadFileName =
      (matchName && matchName[1]) || (isHtml ? "expense-report.html" : "expense-report.pdf");

    if (isNativePlatform()) {
      await openNativeFile(blob, downloadFileName);

      window.dispatchEvent(
        new CustomEvent("app:toast", {
          detail: {
            type: "success",
            message: isHtml
              ? "Interactive HTML report is ready to open."
              : "Report PDF is ready to open.",
          },
        }),
      );

      return;
    }

    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");

    link.href = url;
    link.download = downloadFileName;

    document.body.appendChild(link);
    link.click();
    link.remove();

    URL.revokeObjectURL(url);

    window.dispatchEvent(
      new CustomEvent("app:toast", {
        detail: {
          type: "success",
          message: "Report PDF downloaded.",
        },
      }),
    );
  } catch (error) {
    window.dispatchEvent(
      new CustomEvent("app:toast", {
        detail: {
          type: "error",
          message: error?.message || "Unable to download the PDF.",
        },
      }),
    );

    throw error;
  } finally {
    window.dispatchEvent(new CustomEvent("app:api:end"));
  }
}
