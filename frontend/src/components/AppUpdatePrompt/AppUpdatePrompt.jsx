/**
 * @file frontend/src/components/AppUpdatePrompt/AppUpdatePrompt.jsx
 * @description Checks GitHub releases for a newer Android APK on startup (and manually via event), shows download progress, and automatically launches the Android package installer after downloading.
 * @exports AppUpdatePrompt
 */

import React, { useCallback, useEffect, useState } from "react";
import { Download, RefreshCw } from "lucide-react";
import Modal from "../Modal/Modal";
import { showToast } from "../../lib/api";
import {
  MANUAL_CHECK_EVENT,
  checkForAndroidUpdate,
  downloadAndInstallUpdate,
  formatBytes,
  installCachedUpdate,
  isNativeAndroid,
} from "../../lib/appUpdater";

export default function AppUpdatePrompt() {
  const [updateInfo, setUpdateInfo] = useState(null);
  const [open, setOpen] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState({ percent: -1, receivedBytes: 0, totalBytes: 0 });
  const [permissionRequiredFile, setPermissionRequiredFile] = useState("");
  const [errorText, setErrorText] = useState("");

  const runCheck = useCallback(async ({ manual = false } = {}) => {
    try {
      const result = await checkForAndroidUpdate();
      if (result.updateAvailable) {
        setUpdateInfo(result);
        setPermissionRequiredFile("");
        setErrorText("");
        setOpen(true);
      } else if (manual) {
        showToast("info", `App is up to date (v${result.currentVersion}).`);
      }
    } catch (err) {
      if (manual) {
        showToast("error", err?.message || "Could not check for app updates.");
      }
    }
  }, []);

  useEffect(() => {
    // Auto-check shortly after startup on native Android only
    if (!isNativeAndroid()) return undefined;
    const timer = window.setTimeout(() => {
      void runCheck({ manual: false });
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [runCheck]);

  useEffect(() => {
    const onManualCheck = () => {
      void runCheck({ manual: true });
    };
    window.addEventListener(MANUAL_CHECK_EVENT, onManualCheck);
    return () => window.removeEventListener(MANUAL_CHECK_EVENT, onManualCheck);
  }, [runCheck]);

  const handleDownloadAndInstall = async () => {
    if (!updateInfo) return;
    setErrorText("");
    setDownloading(true);
    setProgress({ percent: 0, receivedBytes: 0, totalBytes: updateInfo.apkSize || 0 });
    try {
      const result = await downloadAndInstallUpdate(updateInfo, (p) => setProgress(p));
      if (result?.status === "permission_required") {
        setPermissionRequiredFile(result.fileName || updateInfo.apkName);
        showToast(
          "info",
          'Allow "Install unknown apps" for Daily Expenses, then tap Install Now.',
        );
      } else if (result?.status === "installer_launched") {
        showToast("success", "Update downloaded. Opening installer…");
      } else if (result?.status === "opened_in_browser") {
        showToast("info", "Opening APK download link in browser.");
        setOpen(false);
      }
    } catch (err) {
      setErrorText(err?.message || "Failed to download or install the update.");
    } finally {
      setDownloading(false);
    }
  };

  const handleRetryInstall = async () => {
    if (!permissionRequiredFile) return;
    setErrorText("");
    try {
      const result = await installCachedUpdate(permissionRequiredFile);
      if (result?.status === "permission_required") {
        showToast(
          "info",
          'Please enable "Install unknown apps" for Daily Expenses in Settings first.',
        );
      } else {
        setPermissionRequiredFile("");
        showToast("success", "Opening Android installer…");
      }
    } catch (err) {
      setErrorText(err?.message || "Unable to open the downloaded APK.");
    }
  };

  if (!open || !updateInfo) return null;

  const sizeText = formatBytes(updateInfo.apkSize);
  const pct = progress.percent >= 0 ? progress.percent : null;

  return (
    <Modal
      open={open}
      title="App Update Available"
      onClose={() => {
        if (!downloading) setOpen(false);
      }}
    >
      <div className="form-stack" style={{ gap: "12px" }}>
        <p style={{ margin: 0 }}>
          A newer version of <strong>Daily Expenses</strong> is available on GitHub:
        </p>
        <div className="card" style={{ padding: "10px 12px" }}>
          <div style={{ fontWeight: 700 }}>{updateInfo.releaseName}</div>
          <div className="muted" style={{ fontSize: "0.88rem", marginTop: "4px" }}>
            Current: <strong>v{updateInfo.currentVersion}</strong> → Latest:{" "}
            <strong>v{updateInfo.latestVersion}</strong>
            {sizeText ? ` · ${sizeText}` : ""}
          </div>
        </div>

        {downloading ? (
          <div>
            <div style={{ fontSize: "0.88rem", marginBottom: "6px" }}>
              Downloading update{pct !== null ? ` (${pct}%)` : "…"}
              {progress.receivedBytes > 0 ? ` · ${formatBytes(progress.receivedBytes)}` : ""}
              {progress.totalBytes > 0 ? ` / ${formatBytes(progress.totalBytes)}` : ""}
            </div>
            <div
              style={{
                width: "100%",
                height: "8px",
                borderRadius: "999px",
                background: "var(--line, #d4e0ec)",
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  width: pct !== null ? `${pct}%` : "45%",
                  height: "100%",
                  background: "var(--primary, #0f766e)",
                  transition: "width 0.15s ease",
                }}
              />
            </div>
          </div>
        ) : null}

        {permissionRequiredFile ? (
          <div className="notice">
            Enable <strong>Install unknown apps</strong> for Daily Expenses in Android Settings,
            then come back and tap <strong>Install Now</strong>.
          </div>
        ) : null}

        {errorText ? <div className="error-banner">{errorText}</div> : null}

        <div className="form-actions" style={{ justifyContent: "flex-end", gap: "8px" }}>
          <button
            type="button"
            className="secondary"
            disabled={downloading}
            onClick={() => setOpen(false)}
          >
            Later
          </button>
          {permissionRequiredFile ? (
            <button type="button" className="primary" onClick={() => void handleRetryInstall()}>
              <RefreshCw size={15} />
              <span>Install Now</span>
            </button>
          ) : (
            <button
              type="button"
              className="primary"
              disabled={downloading}
              onClick={() => void handleDownloadAndInstall()}
            >
              <Download size={15} />
              <span>{downloading ? "Downloading…" : "Download & Install"}</span>
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}
