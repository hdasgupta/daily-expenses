/**
 * @file frontend/scripts/prune-role-bundle.mjs
 * @description Safely removes unused heavy vendor chunks, worker assets, and unallowed lazy page chunks
 *              from dist/ for role-specific Android APK builds using frontend/config/role-dependencies.json.
 */

import fs from "node:fs";
import path from "node:path";

const ROLE = String(process.env.VITE_APP_ROLE || "universal")
  .trim()
  .toLowerCase() || "universal";

const roleDepsPath = path.resolve(process.cwd(), "config", "role-dependencies.json");
const roleDeps = fs.existsSync(roleDepsPath) ? JSON.parse(fs.readFileSync(roleDepsPath, "utf8")) : null;
const allowedNpm = new Set([
  ...(roleDeps?.shared?.npm || []),
  ...(roleDeps?.roles?.[ROLE]?.npm || []),
]);

const ROLE_PAGE_PRUNE_PATTERNS = {
  guest: [
    /^(Activities|ApprovalQueue|AuditPack|BackupAndRestore|BulkUpload|CategoriesItems|DailyDiet|Dashboard|DashboardDetail|DashboardDrilldown|DietAndStock|DietChart|DietCost|Expense|Holidays|IngredientMappings|IngredientUsage|Inventory|JobStatus|MarketingList|MarketingLocations|MinimalPages|OrderUsage|PageAccess|PeriodicalDietCost|PeriodicalDietCostDrilldown|PlannedVsActual|PriceTrend|RecipeMaster|ReminderTimes|ReportDrilldown|Reports|Roles|SevenDayStockCoverage|SimilarItems|StockCoverage|SurvivorMonthlyReport|Survivors|Units|Users)-.*\.(js|css|map)$/i,
  ],
  reviewer: [
    /^(Activities|ApprovalQueue|BackupAndRestore|BulkUpload|CategoriesItems|DailyDiet|DietChart|Expense|Holidays|IngredientMappings|Inventory|JobStatus|MarketingList|MarketingLocations|MinimalPages|PageAccess|RecipeMaster|ReminderTimes|RequestRecipe|Roles|SimilarItems|Survivors|Units|Users)-.*\.(js|css|map)$/i,
  ],
  editor: [
    /^(ApprovalQueue|AuditPack|BackupAndRestore|BulkUpload|Holidays|IngredientMappings|MinimalPages|PageAccess|ReminderTimes|RequestRecipe|Roles|SimilarItems|Users)-.*\.(js|css|map)$/i,
  ],
};

const patterns = [...(ROLE_PAGE_PRUNE_PATTERNS[ROLE] || [])];
if (roleDeps && !allowedNpm.has("pdfjs-dist")) {
  patterns.push(/^pdf\.worker/i, /^vendor-pdf/i);
}
if (roleDeps && !allowedNpm.has("recharts")) {
  patterns.push(/^vendor-recharts-/i);
}

if (!patterns.length) {
  console.log(`[prune-role-bundle] Role "${ROLE}" keeps all vendor libraries and pages.`);
  process.exit(0);
}

const distDir = path.resolve(process.cwd(), "dist");
const assetsDir = path.join(distDir, "assets");
if (!fs.existsSync(assetsDir)) {
  console.log("[prune-role-bundle] dist/assets not found; nothing to prune.");
  process.exit(0);
}

const indexHtmlPath = path.join(distDir, "index.html");
const indexHtml = fs.existsSync(indexHtmlPath) ? fs.readFileSync(indexHtmlPath, "utf8") : "";

const entryFiles = fs
  .readdirSync(assetsDir, { withFileTypes: true })
  .filter((e) => e.isFile() && /^index-.*\.js$/i.test(e.name))
  .map((e) => path.join(assetsDir, e.name));

const entrySource = entryFiles.map((f) => fs.readFileSync(f, "utf8")).join("\n");

let removedCount = 0;
let removedBytes = 0;
const removedNames = [];

for (const entry of fs.readdirSync(assetsDir, { withFileTypes: true })) {
  if (!entry.isFile()) continue;
  if (!patterns.some((re) => re.test(entry.name))) continue;

  const isStaticImportInEntry =
    entrySource.includes(`./${entry.name}`) || entrySource.includes(`/assets/${entry.name}`);
  const isScriptInHtml = new RegExp(`<script[^>]+${entry.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i").test(indexHtml);

  if (isStaticImportInEntry || isScriptInHtml) {
    console.log(`[prune-role-bundle] Keeping ${entry.name} (referenced by entry bundle).`);
    continue;
  }

  const fullPath = path.join(assetsDir, entry.name);
  const size = fs.statSync(fullPath).size;
  fs.unlinkSync(fullPath);
  removedCount += 1;
  removedBytes += size;
  removedNames.push(entry.name);
  console.log(`[prune-role-bundle] Removed ${entry.name} (${(size / 1024).toFixed(1)} KB)`);
}

if (removedNames.length > 0 && indexHtml) {
  let updatedHtml = indexHtml;
  for (const name of removedNames) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    updatedHtml = updatedHtml.replace(new RegExp(`\\s*<link[^>]+${escaped}[^>]*>`, "gi"), "");
  }
  if (updatedHtml !== indexHtml) {
    fs.writeFileSync(indexHtmlPath, updatedHtml, "utf8");
    console.log("[prune-role-bundle] Cleaned modulepreload references from dist/index.html.");
  }
}

console.log(
  `[prune-role-bundle] Role "${ROLE}": removed ${removedCount} unused library/page asset(s), saved ${(removedBytes / (1024 * 1024)).toFixed(2)} MB.`,
);
