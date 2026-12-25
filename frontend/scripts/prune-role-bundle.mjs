/**
 * @file frontend/scripts/prune-role-bundle.mjs
 * @description Safely removes unused heavy vendor chunks, worker assets, and unallowed lazy page chunks from dist/ for role-specific Android APK builds.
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

const distDir = path.resolve(process.cwd(), "dist");
const assetsDir = path.join(distDir, "assets");
if (!fs.existsSync(assetsDir)) {
  console.log("[prune-role-bundle] dist/assets not found; nothing to prune.");
  process.exit(0);
}

const indexHtmlPath = path.join(distDir, "index.html");
const indexHtml = fs.existsSync(indexHtmlPath) ? fs.readFileSync(indexHtmlPath, "utf8") : "";

// Gather all static imports from entry chunks (index-*.js) so we never break module loading at startup.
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
  const shouldCandidateRemove = patterns.some((re) => re.test(entry.name));
  if (!shouldCandidateRemove) continue;

  // Never remove a chunk statically imported by the entry bundle or referenced by <script> in index.html.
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

// Strip any <link rel="modulepreload"> or stylesheet links in dist/index.html that point to removed files.
if (removedNames.length > 0 && indexHtml) {
  let updatedHtml = indexHtml;
  for (const name of removedNames) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    updatedHtml = updatedHtml.replace(
      new RegExp(`\\s*<link[^>]+${escaped}[^>]*>`, "gi"),
      "",
    );
  }
  if (updatedHtml !== indexHtml) {
    fs.writeFileSync(indexHtmlPath, updatedHtml, "utf8");
    console.log("[prune-role-bundle] Cleaned modulepreload references from dist/index.html.");
  }
}

console.log(
  `[prune-role-bundle] Role "${ROLE}": removed ${removedCount} unused library/page asset(s), saved ${(removedBytes / (1024 * 1024)).toFixed(2)} MB.`,
);
