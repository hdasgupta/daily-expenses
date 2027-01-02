/**
 * @file frontend/src/components/AppUpdatePrompt/AppUpdatePrompt.jsx
 * @description Silently checks GitHub releases and pre-downloads the latest Android APK in the background, then shows a one-tap Install Now prompt once ready.
 * @exports AppUpdatePrompt
 */

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Download, RefreshCw } from "lucide-react";
import Modal from "../Modal/Modal";
import { showToast } from "../../lib/api";
import {
  MANUAL_CHECK_EVENT,
  checkForAndroidUpdate,
  cleanupCachedApks,
  downloadAndInstallUpdate,
  downloadUpdateSilently,
  formatBytes,
  installCachedUpdate,
  isAppUpdaterPluginAvailable,
  isNativeAndroid,
} from "../../lib/appUpdater";

export const APK_DOWNLOAD_PROGRESS_EVENT = "daily-expenses:apk-download-progress";
export const AUTO_UPDATE_STORAGE_KEY = "ui:auto_update_enabled";
export const AUTO_UPDATE_CHANGED_EVENT = "ui:auto-update-changed";

export function isAutoUpdateEnabled() {
  try {
    return window.localStorage.getItem(AUTO_UPDATE_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

export default function AppUpdatePrompt() {
  const [updateInfo, setUpdateInfo] = useState(null);
  const [open, setOpen] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [readyFileName, setReadyFileName] = useState("");
  const [progress, setProgress] = useState({ percent: -1, receivedBytes: 0, totalBytes: 0 });
  const [permissionRequired, setPermissionRequired] = useState(false);
  const [errorText, setErrorText] = useState("");
  const silentStartedRef = useRef(false);

  useEffect(() => {
    try {
      window.dispatchEvent(
        new CustomEvent(APK_DOWNLOAD_PROGRESS_EVENT, {
          detail: {
            downloading,
            percent: Number(progress?.percent ?? -1),
            receivedBytes: Number(progress?.receivedBytes || 0),
            totalBytes: Number(progress?.totalBytes || 0),
            version: updateInfo?.latestVersion || "",
          },
        }),
      );
    } catch {
      // ignore
    }
  }, [downloading, progress, updateInfo]);

  const runCheck = useCallback(async ({ manual = false } = {}) => {
    if (manual) {
      showToast("info", "Checking for app updates…");
    }
    try {
      const result = await checkForAndroidUpdate({ forceFresh: manual });
      if (!result.updateAvailable) {
        // Delete any previously downloaded APK now that the installed version is up to date
        void cleanupCachedApks(result.latestVersion, { keepNewer: false });
        if (manual) {
          showToast("info", `App is up to date (v${result.currentVersion}).`);
        }
        return;
      }
      // Clean out any older cached APKs while preserving the latest release APK if present
      void cleanupCachedApks(result.latestVersion, { keepNewer: true });

      setUpdateInfo(result);
      setErrorText("");
      setPermissionRequired(false);

      // On native Android with the updater plugin, silently pre-download in the background
      if (isAppUpdaterPluginAvailable()) {
        if (silentStartedRef.current) {
          if (manual) setOpen(true);
          return;
        }
        silentStartedRef.current = true;
        setDownloading(true);
        setProgress({ percent: 0, receivedBytes: 0, totalBytes: result.apkSize || 0 });
        if (manual) setOpen(true);

        try {
          const dl = await downloadUpdateSilently(result, (p) => setProgress(p));
          if (dl?.status === "ready") {
            setReadyFileName(dl.fileName || result.apkName);
            setOpen(true);
          }
        } catch (dlErr) {
          silentStartedRef.current = false;
          if (manual) {
            setErrorText(dlErr?.message || "Failed to download the update.");
          }
        } finally {
          setDownloading(false);
        }
      } else {
        setOpen(true);
      }
    } catch (err) {
      if (manual) {
        showToast("error", err?.message || "Could not check for app updates.");
      }
    }
  }, []);

  useEffect(() => {
    // Auto-check and silently pre-download shortly after startup on native Android only when enabled
    if (!isNativeAndroid() || !isAutoUpdateEnabled()) return undefined;
    const timer = window.setTimeout(() => {
      void runCheck({ manual: false });
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [runCheck]);

  useEffect(() => {
    const onAutoUpdateChanged = (e) => {
      if (!isNativeAndroid()) return;
      if (e?.detail?.enabled && !silentStartedRef.current) {
        void runCheck({ manual: false });
      }
    };
    window.addEventListener(AUTO_UPDATE_CHANGED_EVENT, onAutoUpdateChanged);
    return () => window.removeEventListener(AUTO_UPDATE_CHANGED_EVENT, onAutoUpdateChanged);
  }, [runCheck]);

  useEffect(() => {
    const onManualCheck = () => {
      void runCheck({ manual: true });
    };
    window.addEventListener(MANUAL_CHECK_EVENT, onManualCheck);
    return () => window.removeEventListener(MANUAL_CHECK_EVENT, onManualCheck);
  }, [runCheck]);

  const handleInstallReady = async () => {
    if (!readyFileName) return;
    setErrorText("");
    try {
      const result = await installCachedUpdate(readyFileName);
      if (result?.status === "permission_required") {
        setPermissionRequired(true);
        showToast(
          "info",
          'Enable "Install unknown apps" for Daily Expenses, then tap Install Now.',
        );
      } else {
        setPermissionRequired(false);
        showToast("success", "Opening Android installer…");
      }
    } catch (err) {
      setErrorText(err?.message || "Unable to open the downloaded APK.");
    }
  };

  const handleDownloadAndInstall = async () => {
    if (!updateInfo) return;
    setErrorText("");
    setDownloading(true);
    setProgress({ percent: 0, receivedBytes: 0, totalBytes: updateInfo.apkSize || 0 });
    try {
      const result = await downloadAndInstallUpdate(updateInfo, (p) => setProgress(p));
      if (result?.status === "permission_required") {
        setReadyFileName(result.fileName || updateInfo.apkName);
        setPermissionRequired(true);
        showToast("info", 'Allow "Install unknown apps" for Daily Expenses, then tap Install Now.');
      } else if (result?.status === "installer_launched") {
        setReadyFileName(result.fileName || updateInfo.apkName);
        showToast("success", "Opening installer…");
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

  if (!open || !updateInfo) return null;

  const sizeText = formatBytes(updateInfo.apkSize);
  const pct = progress.percent >= 0 ? progress.percent : null;
  const isReady = Boolean(readyFileName) && !downloading;

  return (
    <Modal
      open={open}
      title={isReady ? "Update Ready to Install" : "App Update Available"}
      onClose={() => {
        if (!downloading) setOpen(false);
      }}
    >
      <div className="form-stack" style={{ gap: "12px" }}>
        <p style={{ margin: 0 }}>
          {isReady
            ? "The latest Daily Expenses APK has already been downloaded in the background:"
            : "A newer version of Daily Expenses is available on GitHub:"}
        </p>
        <div className="card" style={{ padding: "10px 12px" }}>
          <div style={{ fontWeight: 700 }}>{updateInfo.releaseName}</div>
          <div className="muted" style={{ fontSize: "0.88rem", marginTop: "4px" }}>
            Current: <strong>v{updateInfo.currentVersion}</strong> → Latest:{" "}
            <strong>v{updateInfo.latestVersion}</strong>
            {sizeText ? ` · ${sizeText}` : ""}
          </div>
        </div>

        {(Array.isArray(updateInfo.changes) && updateInfo.changes.length > 0) ||
        updateInfo.notes ? (
          <div
            className="card"
            style={{
              padding: "10px 12px",
              maxHeight: "200px",
              overflowY: "auto",
              display: "grid",
              gap: "8px",
            }}
          >
            <div style={{ fontWeight: 700, fontSize: "0.86rem" }}>
              What&apos;s changed
              {Array.isArray(updateInfo.changes) && updateInfo.changes.length > 0
                ? ` (${updateInfo.changes.length} commit${updateInfo.changes.length === 1 ? "" : "s"})`
                : ""}
            </div>
            {Array.isArray(updateInfo.changes) && updateInfo.changes.length > 0 ? (
              <ul
                style={{
                  margin: 0,
                  paddingLeft: "18px",
                  display: "grid",
                  gap: "6px",
                  fontSize: "0.84rem",
                  lineHeight: 1.4,
                }}
              >
                {updateInfo.changes.map((c, idx) => (
                  <li key={c.sha || idx}>
                    <span>{c.message}</span>
                    {c.sha ? (
                      <span className="muted" style={{ fontSize: "0.75rem", marginLeft: "6px" }}>
                        ({c.sha})
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <div
                style={{
                  fontSize: "0.84rem",
                  whiteSpace: "pre-wrap",
                  lineHeight: 1.45,
                  opacity: 0.9,
                }}
              >
                {updateInfo.notes}
              </div>
            )}
          </div>
        ) : null}

        {downloading ? (
          <div>
            <div style={{ fontSize: "0.88rem", marginBottom: "6px" }}>
              Downloading in background{pct !== null ? ` (${pct}%)` : "…"}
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

        {permissionRequired ? (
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
          {isReady ? (
            <button type="button" className="primary" onClick={() => void handleInstallReady()}>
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

export function isAutoUpdateCheckEnabled() {
  try {
    const raw = localStorage.getItem(AUTO_UPDATE_STORAGE_KEY);
    if (raw === null) return true;
    return raw === "true" || raw === "1";
  } catch {
    return true;
  }
}

export function setAutoUpdateCheckEnabled(enabled) {
  try {
    localStorage.setItem(AUTO_UPDATE_STORAGE_KEY, enabled ? "true" : "false");
    window.dispatchEvent(new CustomEvent(AUTO_UPDATE_CHANGED_EVENT, { detail: { enabled: Boolean(enabled) } }));
  } catch {
    // ignore storage errors
  }
}

export function triggerManualUpdateCheck() {
  try {
    window.dispatchEvent(new CustomEvent(MANUAL_CHECK_EVENT, { detail: { manual: true } }));
  } catch {
    // ignore
  }
}
