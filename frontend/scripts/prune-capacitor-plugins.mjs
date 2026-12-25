/**
 * @file frontend/scripts/prune-capacitor-plugins.mjs
 * @description Strips unused native Capacitor Android plugin Gradle dependencies for role-specific APKs after `cap sync android`.
 */

import fs from "node:fs";
import path from "node:path";

const ROLE = String(process.env.VITE_APP_ROLE || "")
  .trim()
  .toLowerCase();

// Only strip plugins for roles guaranteed not to invoke them.
// Reviewer uses saveOrOpenBlob() on Manipulation pages (MarketingVsRecipe, PeriodicalDietCost, StockOutVariance).
const ROLE_EXCLUDED_PLUGINS = {
  guest: [
    { project: ":capacitor-filesystem", pkg: "@capacitor/filesystem" },
    { project: ":capacitor-share", pkg: "@capacitor/share" },
  ],
};

const excluded = ROLE_EXCLUDED_PLUGINS[ROLE];
if (!excluded || excluded.length === 0) {
  console.log(`[prune-capacitor-plugins] Role "${ROLE || "universal"}" keeps all native plugins.`);
  process.exit(0);
}

const androidDir = path.resolve(process.cwd(), "android");
const settingsFile = path.join(androidDir, "capacitor.settings.gradle");
const buildFile = path.join(androidDir, "app", "capacitor.build.gradle");
const pluginsJsonFile = path.join(androidDir, "app", "src", "main", "assets", "capacitor.plugins.json");

const excludedProjects = new Set(excluded.map((p) => p.project));
const excludedPkgs = new Set(excluded.map((p) => p.pkg));

// 1. Prune capacitor.settings.gradle
if (fs.existsSync(settingsFile)) {
  const lines = fs.readFileSync(settingsFile, "utf8").split(/\r?\n/);
  const filtered = lines.filter((line) => {
    for (const proj of excludedProjects) {
      if (line.includes(`'${proj}'`) || line.includes(`"${proj}"`)) {
        return false;
      }
    }
    return true;
  });
  fs.writeFileSync(settingsFile, filtered.join("\n"), "utf8");
  console.log(`[prune-capacitor-plugins] Updated capacitor.settings.gradle for role "${ROLE}".`);
}

// 2. Prune app/capacitor.build.gradle
if (fs.existsSync(buildFile)) {
  const lines = fs.readFileSync(buildFile, "utf8").split(/\r?\n/);
  const filtered = lines.filter((line) => {
    for (const proj of excludedProjects) {
      if (line.includes(`'${proj}'`) || line.includes(`"${proj}"`)) {
        return false;
      }
    }
    return true;
  });
  fs.writeFileSync(buildFile, filtered.join("\n"), "utf8");
  console.log(`[prune-capacitor-plugins] Updated app/capacitor.build.gradle for role "${ROLE}".`);
}

// 3. Prune app/src/main/assets/capacitor.plugins.json
if (fs.existsSync(pluginsJsonFile)) {
  const raw = fs.readFileSync(pluginsJsonFile, "utf8");
  const plugins = JSON.parse(raw);
  if (Array.isArray(plugins)) {
    const kept = plugins.filter((item) => !excludedPkgs.has(String(item?.pkg || "")));
    fs.writeFileSync(pluginsJsonFile, JSON.stringify(kept, null, 2) + "\n", "utf8");
    console.log(
      `[prune-capacitor-plugins] Removed ${plugins.length - kept.length} plugin registration(s) from capacitor.plugins.json for role "${ROLE}".`,
    );
  }
}
