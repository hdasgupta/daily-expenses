/**
 * @file frontend/scripts/detect-affected-roles.mjs
 * @description Computes the minimal list of Android APK flavors affected by a git diff
 *              (including role-wise dependency changes in role-dependencies.json / package.json)
 *              or manual workflow_dispatch input.
 */

import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const ALL_ROLES = ["universal", "lite", "admin", "manager", "editor", "guest", "reviewer"];
const ALWAYS_BUILD_ROLES = ["universal", "lite"];

const ROLE_META = {
  universal: { role: "universal", role_cap: "Universal", vite_role: "", apk_prefix: "daily-expenses" },
  lite: { role: "lite", role_cap: "Lite", vite_role: "lite", apk_prefix: "daily-expenses-lite" },
  admin: { role: "admin", role_cap: "Admin", vite_role: "admin", apk_prefix: "daily-expenses-admin" },
  manager: { role: "manager", role_cap: "Manager", vite_role: "manager", apk_prefix: "daily-expenses-manager" },
  editor: { role: "editor", role_cap: "Editor", vite_role: "editor", apk_prefix: "daily-expenses-editor" },
  guest: { role: "guest", role_cap: "Guest", vite_role: "guest", apk_prefix: "daily-expenses-guest" },
  reviewer: { role: "reviewer", role_cap: "Reviewer", vite_role: "reviewer", apk_prefix: "daily-expenses-reviewer" },
};

const PAGE_ROLE_MAP = {
  RequestRecipe: ["universal", "guest"],
  RecipeRequest: ["universal", "guest"],
  MarketingList: ["universal", "admin", "manager", "editor"],
  Expense: ["universal", "admin", "manager", "editor"],
  Reports: ["universal", "admin", "manager", "editor", "reviewer"],
  Dashboard: ["universal", "admin", "manager", "editor", "reviewer"],
  DashboardDetail: ["universal", "admin", "manager", "editor", "reviewer"],
  DashboardDrilldown: ["universal", "admin", "manager", "editor", "reviewer"],
  ReportDrilldown: ["universal", "admin", "manager", "editor", "reviewer"],
  AuditPack: ["universal", "admin", "manager", "reviewer"],
  SurvivorMonthlyReport: ["universal", "admin", "manager", "reviewer"],
  PriceTrend: ["universal", "admin", "manager", "reviewer"],
  OrderUsage: ["universal", "admin", "manager", "reviewer"],
  IngredientUsage: ["universal", "admin", "manager", "reviewer"],
  DietCost: ["universal", "admin", "manager", "reviewer"],
  PeriodicalDietCost: ["universal", "admin", "manager", "reviewer"],
  PeriodicalDietCostDrilldown: ["universal", "admin", "manager", "reviewer"],
  DietAndStock: ["universal", "admin", "manager", "reviewer"],
  PlannedVsActual: ["universal", "admin", "manager", "reviewer"],
  StockCoverage: ["universal", "admin", "manager", "reviewer"],
  SevenDayStockCoverage: ["universal", "admin", "manager", "reviewer"],
  Inventory: ["universal", "admin", "manager"],
  DailyDiet: ["universal", "admin", "manager"],
  DietChart: ["universal", "admin", "manager"],
  RecipeMaster: ["universal", "admin", "manager"],
  CategoriesItems: ["universal", "admin", "manager"],
  Units: ["universal", "admin", "manager"],
  Survivors: ["universal", "admin", "manager"],
  MarketingLocations: ["universal", "admin", "manager"],
  Activities: ["universal", "admin", "manager"],
  JobStatus: ["universal", "admin", "manager"],
  ApprovalQueue: ["universal", "admin", "manager"],
  Roles: ["universal", "admin"],
  PageAccess: ["universal", "admin"],
  MinimalPages: ["universal", "admin"],
  BulkUpload: ["universal", "admin"],
  Holidays: ["universal", "admin"],
  IngredientMappings: ["universal", "admin"],
  SimilarItems: ["universal", "admin"],
  ReminderTimes: ["universal", "admin"],
  BackupAndRestore: ["universal", "admin"],
  Users: ["universal", "admin"],
  Faq: ALL_ROLES,
  Login: ALL_ROLES,
};

function loadRoleDependencies() {
  try {
    const p = path.resolve(process.cwd(), "frontend/config/role-dependencies.json");
    if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, "utf8"));
  } catch {
    // fallback below
  }
  return null;
}

function resolveRolesForChangedPackages(changedPkgs = []) {
  const cfg = loadRoleDependencies();
  if (!cfg || !changedPkgs.length) return ALL_ROLES;
  const sharedSet = new Set([
    ...(cfg.shared?.npm || []),
    ...(cfg.shared?.capacitorPlugins || []),
  ]);
  const affected = new Set();
  for (const pkg of changedPkgs) {
    if (sharedSet.has(pkg)) return ALL_ROLES;
    let matchedAny = false;
    for (const [role, entry] of Object.entries(cfg.roles || {})) {
      const list = [...(entry.npm || []), ...(entry.capacitorPlugins || [])];
      if (list.includes(pkg)) {
        affected.add(role);
        matchedAny = true;
      }
    }
    if (!matchedAny) return ALL_ROLES;
  }
  return ALL_ROLES.filter((r) => affected.has(r));
}

function getDiffChangedPackages(filePath) {
  const before = String(process.env.GITHUB_BEFORE || "").trim();
  const sha = String(process.env.GITHUB_SHA || "HEAD").trim();
  const zeroSha = "0000000000000000000000000000000000000000";
  const range = before && before !== zeroSha ? `${before}..${sha}` : "HEAD~1..HEAD";
  try {
    const diff = execSync(`git diff -U0 ${range} -- "${filePath}"`, {
      cwd: process.env.GITHUB_WORKSPACE || process.cwd(),
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    const pkgs = new Set();
    for (const line of diff.split(/\r?\n/)) {
      if (!/^[+-]\s*"/.test(line) || line.startsWith("+++") || line.startsWith("---")) continue;
      const m = line.match(/"(@?[a-z0-9._-]+(?:\/[a-z0-9._-]+)?)"\s*:/i);
      if (m && !["dependencies", "devDependencies", "scripts", "shared", "roles", "npm", "capacitorPlugins"].includes(m[1])) {
        pkgs.add(m[1]);
      }
    }
    return [...pkgs];
  } catch {
    return [];
  }
}

function isIgnoredFile(file) {
  return /\.(md|txt)$/i.test(file) || /(^|\/)\.gitignore$/i.test(file);
}

export function resolveRolesForFiles(files = []) {
  if (!files.length) {
    return { roles: ALL_ROLES, reason: "No changed file list available; building all roles." };
  }

  const affected = new Set();
  const matchedFiles = [];

  for (const rawFile of files) {
    const file = String(rawFile || "").trim().replace(/\\/g, "/");
    if (!file || isIgnoredFile(file)) continue;

    if (!file.startsWith("frontend/") && file !== ".github/workflows/android-apk.yml") {
      continue;
    }

    matchedFiles.push(file);

    // Hosted Lite WebView shell module: affects only lite
    if (file.startsWith("frontend/android/lite-shell/")) {
      affected.add("lite");
      continue;
    }

    // Shared offline Room/SQLite sources (excluded from lite)
    if (file.startsWith("frontend/android/app/src/fullDb/")) {
      for (const r of ["universal", "admin", "manager", "editor", "guest", "reviewer"]) affected.add(r);
      continue;
    }

    // Per-flavor Android resources & Kotlin plugins: affect only that single role
    const flavorMatch = file.match(/^frontend\/android\/app\/src\/(universal|lite|admin|manager|editor|guest|reviewer)\//);
    if (flavorMatch) {
      affected.add(flavorMatch[1]);
      continue;
    }

    // Role-wise dependency files: map changed packages to affected roles
    if (file === "frontend/package.json" || file === "frontend/package-lock.json" || file === "frontend/config/role-dependencies.json") {
      const changedPkgs = getDiffChangedPackages(file);
      const depRoles = resolveRolesForChangedPackages(changedPkgs);
      for (const r of depRoles) affected.add(r);
      continue;
    }

    // RoleLogoBadge is only rendered in the 5 role-specific apps (universal has no badge)
    if (file.startsWith("frontend/src/components/RoleLogoBadge/")) {
      for (const r of ["admin", "manager", "editor", "guest", "reviewer"]) affected.add(r);
      continue;
    }

    // Page-specific frontend changes
    const pageMatch = file.match(/^frontend\/src\/pages\/([^/]+)\//);
    if (pageMatch) {
      const roles = PAGE_ROLE_MAP[pageMatch[1]];
      if (roles) {
        for (const r of roles) affected.add(r);
        continue;
      }
    }

    // ProofViewer / gpayPdfMatcher / proofScanner are excluded from guest & reviewer
    if (
      file.startsWith("frontend/src/components/ProofViewer/") ||
      file === "frontend/src/lib/gpayPdfMatcher.js" ||
      file === "frontend/src/lib/proofScanner.js"
    ) {
      for (const r of ["universal", "admin", "manager", "editor"]) affected.add(r);
      continue;
    }

    // BiometricGate is used by admin & manager (+ universal)
    if (file === "frontend/src/lib/biometricGate.js") {
      for (const r of ["universal", "admin", "manager"]) affected.add(r);
      continue;
    }

    // Any other frontend or workflow file is shared across all 6 apps
    return {
      roles: ALL_ROLES,
      reason: `Shared file changed: ${file}`,
      matchedFiles,
    };
  }

  if (matchedFiles.length > 0) {
    for (const r of ALWAYS_BUILD_ROLES) affected.add(r);
  }

  const roles = ALL_ROLES.filter((r) => affected.has(r));
  return {
    roles,
    reason: roles.length
      ? `Targeted changes in ${matchedFiles.length} file(s) (always includes universal & lite)`
      : "No APK-impacting files changed",
    matchedFiles,
  };
}

function parseManualRolesInput(rawInput) {
  const clean = String(rawInput || "").trim().toLowerCase();
  if (!clean || clean === "all") return ALL_ROLES;
  const requested = clean
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter((s) => ALL_ROLES.includes(s));
  return requested.length ? ALL_ROLES.filter((r) => requested.includes(r)) : ALL_ROLES;
}

function getChangedFiles() {
  const envFiles = process.env.CHANGED_FILES;
  if (typeof envFiles === "string" && envFiles.trim()) {
    return envFiles.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  }
  const before = String(process.env.GITHUB_BEFORE || "").trim();
  const sha = String(process.env.GITHUB_SHA || "HEAD").trim();
  const zeroSha = "0000000000000000000000000000000000000000";
  const range = before && before !== zeroSha ? `${before}..${sha}` : "HEAD~1..HEAD";
  try {
    const out = execSync(`git diff --name-only ${range}`, {
      cwd: process.env.GITHUB_WORKSPACE || process.cwd(),
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    return out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  } catch {
    return [];
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  let result;
  if (process.env.GITHUB_EVENT_NAME === "workflow_dispatch") {
    const roles = parseManualRolesInput(process.env.TARGET_ROLES);
    result = {
      roles,
      reason: `Manual workflow_dispatch (roles=${process.env.TARGET_ROLES || "all"})`,
      matchedFiles: [],
    };
  } else {
    const files = getChangedFiles();
    result = resolveRolesForFiles(files);
  }
  const matrix = result.roles.map((r) => ROLE_META[r]);
  console.log(
    JSON.stringify({
      roles: result.roles,
      matrix,
      reason: result.reason,
      matchedFiles: (result.matchedFiles || []).slice(0, 20),
    }),
  );
}
