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

export default defineConfig({
  plugins: [react()],
  define: {
    __APP_VERSION__: JSON.stringify(resolveCommitTimestampVersion()),
    __REQUIREMENTS_MD__: JSON.stringify(readRequirementsMarkdown()),
  },
  build: {
    target: "es2020",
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
