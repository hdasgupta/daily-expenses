/**
 * @file frontend/src/lib/appUpdater.js
 * @description Checks GitHub Releases for the latest Android APK of hdasgupta/daily-expenses, downloads it via native AppUpdaterPlugin, and launches the Android package installer.
 * @exports GITHUB_REPO, isNativeAndroid, compareVersions, checkForAndroidUpdate, downloadUpdateSilently, downloadAndInstallUpdate, installCachedUpdate, cleanupCachedApks, triggerManualUpdateCheck
 */

import { Capacitor, registerPlugin } from "@capacitor/core";
import { APP_VERSION } from "./appVersion";
import { APP_APK_PREFIX, APP_ROLE, APP_UPDATE_CHANNEL, IS_LITE_APP } from "./appRole";

export const GITHUB_REPO = "hdasgupta/daily-expenses";
const GITHUB_LATEST_RELEASE_URL = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`;
const MANUAL_CHECK_EVENT = "daily-expenses:check-app-update";

const AppUpdater = registerPlugin("AppUpdater");

export function isNativeAndroid() {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
  } catch {
    return false;
  }
}

export function isAppUpdaterPluginAvailable() {
  try {
    return isNativeAndroid() && Capacitor.isPluginAvailable("AppUpdater");
  } catch {
    return false;
  }
}

function normalizeVersionParts(value) {
  const cleaned = String(value || "")
    .trim()
    .replace(/^v/i, "")
    .split("-")[0];
  if (!cleaned) return [];
  return cleaned
    .split(".")
    .map((part) => Number.parseInt(part, 10))
    .filter((n) => Number.isFinite(n));
}

export function compareVersions(remoteVersion, localVersion) {
  const a = normalizeVersionParts(remoteVersion);
  const b = normalizeVersionParts(localVersion);
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i += 1) {
    const av = a[i] ?? 0;
    const bv = b[i] ?? 0;
    if (av > bv) return 1;
    if (av < bv) return -1;
  }
  return 0;
}

export async function getInstalledAppVersion() {
  if (isAppUpdaterPluginAvailable()) {
    try {
      const info = await AppUpdater.getInstalledVersion();
      if (info?.versionName) return String(info.versionName);
    } catch {
      // Fallback to bundled APP_VERSION
    }
  }
  return String(APP_VERSION || "0.0.0");
}

export function formatBytes(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return "";
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export async function fetchCommitsBetweenVersions(currentVersion, latestTag) {
  const baseVer = String(currentVersion || "")
    .trim()
    .replace(/^v/i, "");
  const headTag = String(latestTag || "").trim();
  if (!baseVer || !headTag) return [];
  const baseTag = `v${baseVer}`;
  if (baseTag.toLowerCase() === headTag.toLowerCase()) return [];

  try {
    const compareUrl = `https://api.github.com/repos/${GITHUB_REPO}/compare/${encodeURIComponent(baseTag)}...${encodeURIComponent(headTag)}`;
    const res = await fetch(compareUrl, {
      headers: { Accept: "application/vnd.github+json" },
      cache: "no-store",
    });
    if (!res.ok) return [];
    const data = await res.json();
    const rawCommits = Array.isArray(data?.commits) ? data.commits : [];
    return rawCommits
      .slice()
      .reverse()
      .map((c) => {
        const fullMessage = String(c?.commit?.message || "").trim();
        const message = fullMessage.split(/\r?\n/)[0].trim();
        return {
          sha: String(c?.sha || "").slice(0, 7),
          message,
          date: String(c?.commit?.author?.date || ""),
          author: String(c?.commit?.author?.name || c?.author?.login || ""),
        };
      })
      .filter((c) => Boolean(c.message));
  } catch {
    return [];
  }
}

function findMatchingApkAsset(assets, latestVersion = "") {
  const list = Array.isArray(assets) ? assets : [];
  const exactExpected = latestVersion ? `${APP_APK_PREFIX}-${latestVersion}.apk`.toLowerCase() : "";
  if (exactExpected) {
    const exactMatch = list.find((a) => String(a?.name || "").trim().toLowerCase() === exactExpected);
    if (exactMatch) return exactMatch;
  }

  if (APP_ROLE || IS_LITE_APP) {
    const prefix = `${APP_APK_PREFIX}-`.toLowerCase();
    return (
      list.find((a) => {
        const name = String(a?.name || "").trim().toLowerCase();
        return name.startsWith(prefix) && name.endsWith(".apk");
      }) || null
    );
  }

  // Generic (universal) app: match daily-expenses-<version>.apk and never a role-specific APK.
  return (
    list.find((a) => {
      const name = String(a?.name || "").trim().toLowerCase();
      return /^daily-expenses-\d.*\.apk$/i.test(name);
    }) || null
  );
}

const RELEASE_CACHE_KEY = "daily-expenses:latest-release-cache";
const RELEASE_CACHE_TTL_MS = 10 * 60 * 1000;

function readCachedRelease({ ignoreTtl = false } = {}) {
  try {
    const raw = localStorage.getItem(RELEASE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.release) return null;
    if (!ignoreTtl && Date.now() - Number(parsed.cachedAt || 0) > RELEASE_CACHE_TTL_MS) {
      return null;
    }
    return parsed.release;
  } catch {
    return null;
  }
}

function writeCachedRelease(release) {
  try {
    localStorage.setItem(
      RELEASE_CACHE_KEY,
      JSON.stringify({ cachedAt: Date.now(), release }),
    );
  } catch {
    // Ignore storage failures
  }
}

function formatRateLimitError(response) {
  const remaining = response.headers.get("x-ratelimit-remaining");
  const resetRaw = response.headers.get("x-ratelimit-reset");
  if (response.status === 429 || remaining === "0" || response.status === 403) {
    if (resetRaw) {
      const resetMs = Number.parseInt(resetRaw, 10) * 1000;
      const mins = Math.max(1, Math.ceil((resetMs - Date.now()) / 60000));
      if (Number.isFinite(mins) && mins <= 120) {
        return `Update check temporarily rate-limited by GitHub. Please try again in ~${mins} min.`;
      }
    }
    return "Update check temporarily rate-limited by GitHub. Please wait a few minutes and try again.";
  }
  return `Could not check GitHub releases (HTTP ${response.status}).`;
}

export async function checkForAndroidUpdate({ forceFresh = false } = {}) {
  const currentVersion = await getInstalledAppVersion();
  let release = forceFresh ? null : readCachedRelease({ ignoreTtl: false });

  if (!release) {
    const response = await fetch(GITHUB_LATEST_RELEASE_URL, {
      headers: {
        Accept: "application/vnd.github+json",
      },
      cache: "no-store",
    });

    if (!response.ok) {
      if (response.status === 403 || response.status === 429) {
        const stale = readCachedRelease({ ignoreTtl: true });
        if (stale) {
          release = stale;
        } else {
          throw new Error(formatRateLimitError(response));
        }
      } else {
        throw new Error(`Could not check GitHub releases (HTTP ${response.status}).`);
      }
    } else {
      release = await response.json();
      writeCachedRelease(release);
    }
  }
  const tagName = String(release?.tag_name || "").trim();
  const latestVersion = tagName.replace(/^v/i, "");
  const assets = Array.isArray(release?.assets) ? release.assets : [];
  const apkAsset = findMatchingApkAsset(assets, latestVersion);

  const updateAvailable =
    Boolean(latestVersion) &&
    Boolean(apkAsset?.browser_download_url) &&
    compareVersions(latestVersion, currentVersion) > 0;

  const changes = updateAvailable ? await fetchCommitsBetweenVersions(currentVersion, tagName) : [];

  return {
    updateAvailable,
    currentVersion,
    latestVersion: latestVersion || tagName || "unknown",
    tagName,
    releaseName: String(release?.name || tagName || "Latest Release"),
    releaseUrl: String(release?.html_url || `https://github.com/${GITHUB_REPO}/releases/latest`),
    publishedAt: String(release?.published_at || ""),
    notes: String(release?.body || "").trim(),
    changes,
    apkUrl: apkAsset ? String(apkAsset.browser_download_url || "") : "",
    updateChannel: APP_UPDATE_CHANNEL,
    apkPrefix: APP_APK_PREFIX,
    apkName: apkAsset ? String(apkAsset.name || `${APP_APK_PREFIX}-${latestVersion}.apk`) : "",
    apkSize: apkAsset ? Number(apkAsset.size || 0) : 0,
  };
}

export async function downloadUpdateSilently(updateInfo, onProgress) {
  if (!updateInfo?.apkUrl || !isAppUpdaterPluginAvailable()) {
    return null;
  }

  let handle = null;
  try {
    if (typeof onProgress === "function") {
      handle = await AppUpdater.addListener("downloadProgress", (event) => {
        onProgress({
          receivedBytes: Number(event?.receivedBytes || 0),
          totalBytes: Number(event?.totalBytes || 0),
          percent: Number(event?.percent ?? -1),
        });
      });
    }

    const result = await AppUpdater.downloadApkSilently({
      url: updateInfo.apkUrl,
      fileName: updateInfo.apkName || `${APP_APK_PREFIX}-${updateInfo.latestVersion}.apk`,
      expectedSize: Number(updateInfo.apkSize || 0),
    });
    return result || { status: "ready", fileName: updateInfo.apkName };
  } finally {
    if (handle && typeof handle.remove === "function") {
      await handle.remove().catch(() => {});
    }
  }
}

export async function downloadAndInstallUpdate(updateInfo, onProgress) {
  if (!updateInfo?.apkUrl) {
    throw new Error("No APK download link found in the latest GitHub release.");
  }

  if (!isAppUpdaterPluginAvailable()) {
    window.open(updateInfo.apkUrl, "_blank", "noopener,noreferrer");
    return { status: "opened_in_browser", fileName: updateInfo.apkName };
  }

  let handle = null;
  try {
    if (typeof onProgress === "function") {
      handle = await AppUpdater.addListener("downloadProgress", (event) => {
        onProgress({
          receivedBytes: Number(event?.receivedBytes || 0),
          totalBytes: Number(event?.totalBytes || 0),
          percent: Number(event?.percent ?? -1),
        });
      });
    }

    const result = await AppUpdater.downloadAndInstallApk({
      url: updateInfo.apkUrl,
      fileName: updateInfo.apkName || `${APP_APK_PREFIX}-${updateInfo.latestVersion}.apk`,
      expectedSize: Number(updateInfo.apkSize || 0),
    });
    return result || { status: "installer_launched", fileName: updateInfo.apkName };
  } finally {
    if (handle && typeof handle.remove === "function") {
      await handle.remove().catch(() => {});
    }
  }
}

export async function installCachedUpdate(fileName) {
  if (!isAppUpdaterPluginAvailable()) {
    throw new Error("Direct APK installation is only available in the updated Android app.");
  }
  return AppUpdater.installCachedApk({ fileName });
}

export async function cleanupCachedApks(latestVersion = "", { keepNewer = true } = {}) {
  if (!isAppUpdaterPluginAvailable()) return { deletedCount: 0 };
  try {
    return await AppUpdater.cleanupInstalledOrOldApks({
      latestVersion: String(latestVersion || ""),
      keepNewer: Boolean(keepNewer),
    });
  } catch {
    return { deletedCount: 0 };
  }
}

export function triggerManualUpdateCheck() {
  window.dispatchEvent(new CustomEvent(MANUAL_CHECK_EVENT));
}

export { MANUAL_CHECK_EVENT };
