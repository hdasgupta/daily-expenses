import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const IS_LITE_BUILD =
  String(process.env.VITE_APP_ROLE || "").trim().toLowerCase() === "lite" ||
  String(process.env.VITE_APP_LITE || "").trim().toLowerCase() === "true";

function formatIstCommitVersion(date) {
  const istParts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const map = Object.fromEntries(istParts.map((p) => [p.type, p.value]));
  const hour = map.hour === "24" ? "00" : map.hour;
  return `${map.year}.${map.month}.${map.day}.${hour}.${map.minute}`;
}

function resolveCommitTimestampVersion() {
  if (process.env.VITE_APP_VERSION) {
    return String(process.env.VITE_APP_VERSION).trim();
  }

  try {
    const out = execSync("git log -1 --format=%ct", {
      cwd: path.resolve(process.cwd(), ".."),
      stdio: ["ignore", "pipe", "ignore"],
    })
      .toString()
      .trim();
    const epochSeconds = Number.parseInt(out, 10);
    if (Number.isFinite(epochSeconds) && epochSeconds > 0) {
      return formatIstCommitVersion(new Date(epochSeconds * 1000));
    }
  } catch {
    // Not a git checkout or git is unavailable
  }

  return formatIstCommitVersion(new Date());
}

function readRequirementsMarkdown() {
  try {
    return fs.readFileSync(path.resolve(process.cwd(), "..", "REQUIREMENTS.md"), "utf8");
  } catch {
    return "";
  }
}

const APP_VERSION = resolveCommitTimestampVersion();
const BUILD_ID = `${APP_VERSION}-${Date.now()}`;

function webBuildVersionPlugin() {
  return {
    name: "de-web-build-version",
    transformIndexHtml(html) {
      return html.replace(
        /<meta\s+name=["']app-build-version["']\s+content=["'][^"']*["']\s*\/?\s*>/i,
        `<meta name="app-build-version" content="${APP_VERSION}" data-build-id="${BUILD_ID}" />`,
      );
    },
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: "version.json",
        source: JSON.stringify(
          {
            version: APP_VERSION,
            buildId: BUILD_ID,
            builtAt: new Date().toISOString(),
          },
          null,
          2,
        ),
      });
    },
  };
}

const liteAliases = IS_LITE_BUILD
  ? [
      { find: /^@formkit\/auto-animate(\/react)?$/, replacement: path.resolve(process.cwd(), "src/lite/autoAnimateShim.js") },
      { find: "recharts", replacement: path.resolve(process.cwd(), "src/lite/rechartsShim.jsx") },
      { find: /^pdfjs-dist(\/.*)?$/, replacement: path.resolve(process.cwd(), "src/lite/pdfjsShim.js") },
      { find: /^.*\/LayoutSettingsModal(\.jsx)?$/, replacement: path.resolve(process.cwd(), "src/lite/EmptySettingsModal.jsx") },
      { find: /^.*\/useSectionReveal(\.js)?$/, replacement: path.resolve(process.cwd(), "src/lite/useSectionRevealShim.js") },
      { find: /^.*\/useAnimatedPresence(\.js)?$/, replacement: path.resolve(process.cwd(), "src/lite/useAnimatedPresenceShim.js") },
      { find: /^.*\/useSwipePagination(\.js)?$/, replacement: path.resolve(process.cwd(), "src/lite/useSwipePaginationShim.js") },
      { find: /^.*\/useSwipeTransition(\.js)?$/, replacement: path.resolve(process.cwd(), "src/lite/useSwipeTransitionShim.js") },
      { find: /^.*\/ocrEngine(\.js)?$/, replacement: path.resolve(process.cwd(), "src/lite/ocrEngineShim.js") },
      { find: /^.*\/OfflineSyncBar(\.jsx)?$/, replacement: path.resolve(process.cwd(), "src/lite/EmptyOfflineSyncBar.jsx") },
      { find: /^.*\/useOfflineStatus(\.js)?$/, replacement: path.resolve(process.cwd(), "src/lite/useOfflineStatusShim.js") },
      { find: /^.*\/offlineCache(\.js)?$/, replacement: path.resolve(process.cwd(), "src/lite/offlineCacheShim.js") },
      { find: /^.*\/offlineJobQueue(\.js)?$/, replacement: path.resolve(process.cwd(), "src/lite/offlineJobQueueShim.js") },
      { find: /^.*\/offlineWarmup(\.js)?$/, replacement: path.resolve(process.cwd(), "src/lite/offlineWarmupShim.js") },
      { find: /^.*\/localDb(\.js)?$/, replacement: path.resolve(process.cwd(), "src/lite/localDbShim.js") },
      { find: /^.*\/deltaSync(\.js)?$/, replacement: path.resolve(process.cwd(), "src/lite/deltaSyncShim.js") },
      { find: /^.*\/androidRdbmsStorage(\.js)?$/, replacement: path.resolve(process.cwd(), "src/lite/emptyShim.js") },
      { find: /^.*\/RajaChatbot(\.jsx)?$/, replacement: path.resolve(process.cwd(), "src/lite/EmptyRajaChatbot.jsx") },
      { find: /^.*\/useAutoCollapsibleSections(\.js)?$/, replacement: path.resolve(process.cwd(), "src/lite/useAutoCollapsibleSectionsShim.js") },
      { find: /^.*\/useCollapsiblePreference(\.js)?$/, replacement: path.resolve(process.cwd(), "src/lite/useCollapsiblePreferenceShim.js") },
      { find: /^.*\/RequirementsModal(\.jsx)?$/, replacement: path.resolve(process.cwd(), "src/lite/EmptyComponent.jsx") },
      { find: /^.*\/ScreenMagnifier(\.jsx)?$/, replacement: path.resolve(process.cwd(), "src/lite/EmptyComponent.jsx") },
      { find: /^.*\/(dietAndStockHtml|periodicalDietCostHtml|plannedVsActualHtml|recipeMasterHtml)(\.js)?$/, replacement: path.resolve(process.cwd(), "src/lite/htmlExportsShim.js") },
    ]
  : [];

export default defineConfig({
  plugins: [react(), webBuildVersionPlugin()],
  resolve: liteAliases.length ? { alias: liteAliases } : undefined,
  define: {
    __APP_VERSION__: JSON.stringify(APP_VERSION),
    __REQUIREMENTS_MD__: JSON.stringify(IS_LITE_BUILD ? "" : readRequirementsMarkdown()),
    ...(IS_LITE_BUILD ? { "console.debug": "(() => {})", "console.info": "(() => {})" } : {}),
  },
  build: {
    target: "es2020",
    sourcemap: false,
    cssMinify: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/pdfjs-dist")) return "vendor-pdfjs";
          if (id.includes("node_modules/recharts")) return "vendor-recharts";
          return undefined;
        },
      },
    },
  },
  server: {
    host: "0.0.0.0",
    port: 5173,
    proxy: {
      "/api": {
        target: "http://localhost:4000",
        changeOrigin: true,
      },
    },
  },
});
