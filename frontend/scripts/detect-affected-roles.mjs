/**
 * @file frontend/scripts/detect-affected-roles.mjs
 * @description Computes the minimal list of Android APK flavors affected by a git diff (or manual workflow_dispatch input).
 */

import { execSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const ALL_ROLES = ["universal", "admin", "manager", "editor", "guest", "reviewer"];

const ROLE_META = {
  universal: { role: "universal", role_cap: "Universal", vite_role: "", apk_prefix: "daily-expenses" },
  admin: { role: "admin", role_cap: "Admin", vite_role: "admin", apk_prefix: "daily-expenses-admin" },
  manager: { role: "manager", role_cap: "Manager", vite_role: "manager", apk_prefix: "daily-expenses-manager" },
  editor: { role: "editor", role_cap: "Editor", vite_role: "editor", apk_prefix: "daily-expenses-editor" },
  guest: { role: "guest", role_cap: "Guest", vite_role: "guest", apk_prefix: "daily-expenses-guest" },
  reviewer: { role: "reviewer", role_cap: "Reviewer", vite_role: "reviewer", apk_prefix: "daily-expenses-reviewer" },
};

const PAGE_ROLE_MAP = {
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
  OrderFrequency: ["universal", "admin", "manager", "reviewer"],
  RecipeFrequency: ["universal", "admin", "manager", "reviewer"],
  PeriodicalDietCost: ["universal", "admin", "manager", "reviewer"],
  MarketingVsRecipe: ["universal", "admin", "manager", "reviewer"],
  StockOutVariance: ["universal", "admin", "manager", "reviewer"],
  Inventory: ["universal", "admin", "manager"],
  DietChart: ["universal", "admin", "manager"],
  RecipeMaster: ["universal", "admin", "manager"],
  RecipeList: ["universal", "admin", "manager"],
  AddItem: ["universal", "admin", "manager"],
  AddUnit: ["universal", "admin", "manager"],
  AddSurvivor: ["universal", "admin", "manager"],
  MarketingLocations: ["universal", "admin", "manager"],
  JobStatus: ["universal", "admin", "manager"],
  Roles: ["universal", "admin"],
  PageAccess: ["universal", "admin"],
  BulkUpload: ["universal", "admin"],
  BulkUploadCategoriesItems: ["universal", "admin"],
  BulkUploadExpenses: ["universal", "admin"],
  Holidays: ["universal", "admin"],
  IngredientMappings: ["universal", "admin"],
  SimilarItems: ["universal", "admin"],
  StockOutReminderTimes: ["universal", "admin"],
  DatabaseBackup: ["universal", "admin"],
  AddUser: ["universal", "admin"],
  Faq: ALL_ROLES,
  Login: ALL_ROLES,
};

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

    // Per-flavor Android resources: affect only that single role
    const flavorMatch = file.match(/^frontend\/android\/app\/src\/(admin|manager|editor|guest|reviewer)\//);
    if (flavorMatch) {
      affected.add(flavorMatch[1]);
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

    // ProofViewer / gpayPdfMatcher are excluded from guest & reviewer
    if (file.startsWith("frontend/src/components/ProofViewer/") || file === "frontend/src/lib/gpayPdfMatcher.js") {
      for (const r of ["universal", "admin", "manager", "editor"]) affected.add(r);
      continue;
    }

    // Any other frontend or workflow file is shared across all 6 apps
    return {
      roles: ALL_ROLES,
      reason: `Shared file changed: ${file}`,
      matchedFiles,
    };
  }

  const roles = ALL_ROLES.filter((r) => affected.has(r));
  return {
    roles,
    reason: roles.length
      ? `Targeted changes in ${matchedFiles.length} file(s)`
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
