
let _pdfjsPromise = null;
async function loadPdfjs() {
  if (typeof window === "undefined") return null;
  if (!_pdfjsPromise) {
    _pdfjsPromise = Promise.all([
      import("pdfjs-dist"),
      import("pdfjs-dist/build/pdf.worker.min.mjs?url").catch(() => null),
    ]).then(([lib, workerMod]) => {
      const workerUrl = (workerMod && workerMod.default) ||
        new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
      if (lib && lib.GlobalWorkerOptions && workerUrl) {
        lib.GlobalWorkerOptions.workerSrc = workerUrl;
      }
      return lib;
    });
  }
  return _pdfjsPromise;
}

/**
 * @file frontend/vite.config.js
 * @description Source module for Vite.config.
 */

import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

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

export default defineConfig({
  plugins: [react(), webBuildVersionPlugin()],
  define: {
    __APP_VERSION__: JSON.stringify(APP_VERSION),
    __REQUIREMENTS_MD__: JSON.stringify(readRequirementsMarkdown()),
  },
  build: {
    target: "es2020",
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
