/**
 * @file frontend/scripts/prune-capacitor-plugins.mjs
 * @description Strips unused native Capacitor Android plugin Gradle dependencies for role-specific APKs
 *              after `cap sync android`, driven by frontend/config/role-dependencies.json.
 */

import fs from "node:fs";
import path from "node:path";

const ROLE = String(process.env.VITE_APP_ROLE || "universal")
  .trim()
  .toLowerCase() || "universal";

const ALL_OPTIONAL_PLUGINS = [
  { project: ":capacitor-filesystem", pkg: "@capacitor/filesystem" },
  { project: ":capacitor-share", pkg: "@capacitor/share" },
];

const roleDepsPath = path.resolve(process.cwd(), "config", "role-dependencies.json");
const roleDeps = fs.existsSync(roleDepsPath) ? JSON.parse(fs.readFileSync(roleDepsPath, "utf8")) : null;
const allowedPlugins = new Set([
  ...(roleDeps?.shared?.capacitorPlugins || []),
  ...(roleDeps?.roles?.[ROLE]?.capacitorPlugins || []),
]);

const excluded = roleDeps
  ? ALL_OPTIONAL_PLUGINS.filter((p) => !allowedPlugins.has(p.pkg))
  : ROLE === "guest"
    ? ALL_OPTIONAL_PLUGINS
    : [];

if (!excluded.length) {
  console.log(`[prune-capacitor-plugins] Role "${ROLE}" keeps all native plugins.`);
  process.exit(0);
}

const androidDir = path.resolve(process.cwd(), "android");
const settingsFile = path.join(androidDir, "capacitor.settings.gradle");
const buildFile = path.join(androidDir, "app", "capacitor.build.gradle");
const pluginsJsonFile = path.join(androidDir, "app", "src", "main", "assets", "capacitor.plugins.json");

const excludedProjects = new Set(excluded.map((p) => p.project));
const excludedPkgs = new Set(excluded.map((p) => p.pkg));

if (fs.existsSync(settingsFile)) {
  const lines = fs.readFileSync(settingsFile, "utf8").split(/\r?\n/);
  const filtered = lines.filter((line) => ![...excludedProjects].some((proj) => line.includes(`'${proj}'`) || line.includes(`"${proj}"`)));
  fs.writeFileSync(settingsFile, filtered.join("\n"), "utf8");
  console.log(`[prune-capacitor-plugins] Updated capacitor.settings.gradle for role "${ROLE}".`);
}

if (fs.existsSync(buildFile)) {
  const lines = fs.readFileSync(buildFile, "utf8").split(/\r?\n/);
  const filtered = lines.filter((line) => ![...excludedProjects].some((proj) => line.includes(`'${proj}'`) || line.includes(`"${proj}"`)));
  fs.writeFileSync(buildFile, filtered.join("\n"), "utf8");
  console.log(`[prune-capacitor-plugins] Updated app/capacitor.build.gradle for role "${ROLE}".`);
}

if (fs.existsSync(pluginsJsonFile)) {
  const plugins = JSON.parse(fs.readFileSync(pluginsJsonFile, "utf8"));
  if (Array.isArray(plugins)) {
    const kept = plugins.filter((item) => !excludedPkgs.has(String(item?.pkg || "")));
    fs.writeFileSync(pluginsJsonFile, JSON.stringify(kept, null, 2) + "\n", "utf8");
    console.log(`[prune-capacitor-plugins] Removed ${plugins.length - kept.length} plugin registration(s) for role "${ROLE}".`);
  }
}
