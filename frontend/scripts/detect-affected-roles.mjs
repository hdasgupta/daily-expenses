/**
 * @file frontend/scripts/detect-affected-roles.mjs
 * @description Computes the minimal list of Android APK flavors affected by a git diff so CI only builds and releases updates for changed roles.
 */

import { execSync } from "node:child_process";

const ALL_ROLES = ["universal", "admin", "manager", "editor", "guest", "reviewer"];

const ROLE_META = {
  universal: { role: "universal", role_cap: "Universal", vite_role: "", apk_prefix: "daily-expenses" },
  admin: { role: "admin", role_cap: "Admin", vite_role: "admin", apk_prefix: "daily-expenses-admin" },
  manager: { role: "manager", role_cap: "Manager", vite_role: "manager", apk_prefix: "daily-expenses-manager" },
  editor: { role: "editor", role_cap: "Editor", vite_role: "editor", apk_prefix: "daily-expenses-editor" },
  guest: { role: "guest", role_cap: "Guest", vite_role: "guest", apk_prefix: "daily-expenses-guest" },
  reviewer: { role: "reviewer", role_cap: "Reviewer", vite_role: "reviewer", apk_prefix: "daily-expenses-reviewer" },
};

// Map frontend/src/pages/<Folder> -> affected APK roles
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

export function resolveRolesForFiles(files = []) {
  if (!files.length) return ALL_ROLES;
  const affected = new Set();

  for (const rawFile of files) {
    const file = String(rawFile || "").trim().replace(/\\/g, "/");
    if (!file) continue;

    // Non-frontend/workflow changes do not affect APK builds
    if (!file.startsWith("frontend/") && file !== ".github/workflows/android-apk.yml") {
      continue;
    }

    // Per-flavor Android resources: affect only that single role
    const flavorMatch = file.match(/^frontend\/android\/app\/src\/(admin|manager|editor|guest|reviewer)\//);
    if (flavorMatch) {
      affected.add(flavorMatch[1]);
      continue;
    }

    // Page-specific frontend changes: affect only roles that can open that page
    const pageMatch = file.match(/^frontend\/src\/pages\/([^/]+)\//);
    if (pageMatch) {
      const roles = PAGE_ROLE_MAP[pageMatch[1]];
      if (roles) {
        for (const r of roles) affected.add(r);
        continue;
      }
    }

    // Shared ProofViewer / gpayPdfMatcher are unused by guest & reviewer (or guest only)
    if (file.startsWith("frontend/src/components/ProofViewer/") || file === "frontend/src/lib/gpayPdfMatcher.js") {
      for (const r of ["universal", "admin", "manager", "editor"]) affected.add(r);
      continue;
    }

    // Any other frontend or workflow file is treated as shared -> rebuild all 6
    return ALL_ROLES;
  }

  // If only backend/docs files changed, default to empty? Returning ALL_ROLES on manual dispatch is handled by caller.
  return ALL_ROLES.filter((r) => affected.has(r));
}

function getChangedFiles() {
  const envFiles = process.env.CHANGED_FILES;
  if (typeof envFiles === "string" && envFiles.trim()) {
    return envFiles.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  }
  const eventName = process.env.GITHUB_EVENT_NAME || "";
  if (eventName === "workflow_dispatch") {
    return [];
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

if (import.meta.url === `file://${process.argv[1]}`) {
  const files = getChangedFiles();
  const roles = process.env.GITHUB_EVENT_NAME === "workflow_dispatch"
    ? ALL_ROLES
    : resolveRolesForFiles(files);
  const matrix = roles.map((r) => ROLE_META[r]);
  console.log(JSON.stringify({ roles, matrix, changedCount: files.length }));
}
