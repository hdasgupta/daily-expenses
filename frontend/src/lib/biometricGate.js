/**
 * @file frontend/src/lib/biometricGate.js
 * @description Frontend wrapper around the native Android BiometricGate Capacitor plugin
 * (androidx.biometric.BiometricPrompt) for authorizing high-impact admin actions.
 * @exports isNativeBiometricAvailable, requireBiometricGate
 */

import { Capacitor, registerPlugin } from "@capacitor/core";

const BiometricGate = registerPlugin("BiometricGate");

function isAndroidNative() {
  try {
    return (
      typeof Capacitor !== "undefined" &&
      Capacitor.isNativePlatform() &&
      Capacitor.getPlatform() === "android" &&
      typeof BiometricGate?.authenticate === "function"
    );
  } catch {
    return false;
  }
}

export async function isNativeBiometricAvailable({ allowDeviceCredential = true } = {}) {
  if (!isAndroidNative()) {
    return {
      available: false,
      biometryAvailable: false,
      deviceCredentialAvailable: false,
      status: "web",
    };
  }
  try {
    const res = await BiometricGate.isAvailable({ allowDeviceCredential });
    return {
      available: Boolean(res?.available),
      biometryAvailable: Boolean(res?.biometryAvailable),
      deviceCredentialAvailable: Boolean(res?.deviceCredentialAvailable),
      status: String(res?.status || "unknown"),
    };
  } catch {
    return {
      available: false,
      biometryAvailable: false,
      deviceCredentialAvailable: false,
      status: "error",
    };
  }
}

/**
 * Prompts the user with Android's native BiometricPrompt (fingerprint/face/device lock)
 * before high-impact admin operations. Gracefully bypasses on Web or devices without
 * enrolled biometrics/screen-lock so non-biometric environments remain functional.
 */
export async function requireBiometricGate({
  title = "Confirm Admin Action",
  subtitle = "Authenticate with fingerprint or face unlock",
  description = "",
  negativeButtonText = "Cancel",
  allowDeviceCredential = true,
} = {}) {
  const availability = await isNativeBiometricAvailable({ allowDeviceCredential });
  if (!availability.available) {
    return {
      allowed: true,
      bypassed: true,
      reason: availability.status,
    };
  }

  try {
    const res = await BiometricGate.authenticate({
      title,
      subtitle,
      description,
      negativeButtonText,
      allowDeviceCredential,
    });
    if (res?.authenticated) {
      return {
        allowed: true,
        bypassed: false,
      };
    }
    if (res?.unavailable) {
      return {
        allowed: true,
        bypassed: true,
        reason: res.status || "unavailable",
      };
    }
    return {
      allowed: false,
      bypassed: false,
      cancelled: Boolean(res?.cancelled),
      message: res?.cancelled
        ? "Biometric authorization cancelled."
        : res?.errorMessage || "Biometric authentication failed.",
    };
  } catch (err) {
    return {
      allowed: false,
      bypassed: false,
      cancelled: false,
      message: err?.message || "Biometric authentication failed.",
    };
  }
}
