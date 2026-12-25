/**
 * @file frontend/scripts/prune-role-bundle.mjs
 * @description Removes unused heavy vendor chunks, worker assets, and unallowed lazy page chunks from dist/ for role-specific Android APK builds.
 */

import fs from "node:fs";
import path from "node:path";

const ROLE = String(process.env.VITE_APP_ROLE || "")
  .trim()
  .toLowerCase();

const ROLE_PRUNE_PATTERNS = {
  // Guest only uses Request Recipe and filtered FAQ (no PDF viewer, no GPay matcher, no charts, no admin/entry pages).
  guest: [
    /^vendor-pdfjs-/i,
    /^pdf\.worker/i,
    /^vendor-recharts-/i,
    /^(AuditPack|Dashboard|DashboardDetail|DashboardDrilldown|DietChart|Expense|Inventory|MarketingList|MarketingVsRecipe|OrderFrequency|PageAccess|PeriodicalDietCost|PriceTrend|RecipeFrequency|RecipeList|RecipeMaster|ReportDrilldown|Reports|StockOutVariance|SurvivorMonthlyReport)-.*\.(js|css|map)$/i,
  ],
  // Reviewer uses Manipulation pages (some use Recharts) and filtered FAQ, but no PDF viewer/GPay matcher or Guest Request Recipe page.
  reviewer: [
    /^vendor-pdfjs-/i,
    /^pdf\.worker/i,
    /^(AuditPack|Expense|Inventory|MarketingList|PageAccess|RecipeRequest)-.*\.(js|css|map)$/i,
  ],
};

const patterns = ROLE_PRUNE_PATTERNS[ROLE];
if (!patterns) {
  console.log(`[prune-role-bundle] Role "${ROLE || "universal"}" keeps all vendor libraries and pages.`);
  process.exit(0);
}

const assetsDir = path.resolve(process.cwd(), "dist", "assets");
if (!fs.existsSync(assetsDir)) {
  console.log("[prune-role-bundle] dist/assets not found; nothing to prune.");
  process.exit(0);
}

let removedCount = 0;
let removedBytes = 0;

for (const entry of fs.readdirSync(assetsDir, { withFileTypes: true })) {
  if (!entry.isFile()) continue;
  const shouldRemove = patterns.some((re) => re.test(entry.name));
  if (!shouldRemove) continue;
  const fullPath = path.join(assetsDir, entry.name);
  const size = fs.statSync(fullPath).size;
  fs.unlinkSync(fullPath);
  removedCount += 1;
  removedBytes += size;
  console.log(`[prune-role-bundle] Removed ${entry.name} (${(size / 1024).toFixed(1)} KB)`);
}

console.log(
  `[prune-role-bundle] Role "${ROLE}": removed ${removedCount} unused library/page asset(s), saved ${(removedBytes / (1024 * 1024)).toFixed(2)} MB.`,
);
