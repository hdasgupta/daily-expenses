/**
 * @file frontend/src/lib/whatsappShare.js
 * @description Frontend helper library for Whatsapp Share.
 * @exports shareOnWhatsApp
 */

import { showToast } from "./api";

export async function shareOnWhatsApp(text, emptyMessage = "Nothing to share yet.") {
  const cleanText = String(text || "").trim();
  if (!cleanText) {
    showToast(emptyMessage, "error");
    return false;
  }

  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(cleanText);
    }
  } catch {
    // Clipboard write is best-effort
  }

  const waUrl = `https://wa.me/?text=${encodeURIComponent(cleanText)}`;
  try {
    const opened = window.open(waUrl, "_blank", "noopener,noreferrer");
    if (!opened) {
      window.location.href = waUrl;
    }
  } catch {
    window.location.href = waUrl;
  }

  showToast("Opening WhatsApp (also copied to clipboard).", "success");
  return true;
}
