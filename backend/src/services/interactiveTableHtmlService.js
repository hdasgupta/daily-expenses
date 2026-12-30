/**
 * @file backend/src/services/interactiveTableHtmlService.js
 * @description Generates standalone interactive HTML table & bar-chart reports.
 * @exports buildInteractiveHtmlReport
 */

import { INTERACTIVE_TABLE_STYLES } from "./interactiveTableHtml/styles.js";
import { INTERACTIVE_TABLE_SCRIPT_PART_1 } from "./interactiveTableHtml/scriptPart1.js";
import { buildInteractiveTableScriptPart2 } from "./interactiveTableHtml/scriptPart2.js";

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeJsonForScript(obj) {
  return JSON.stringify(obj)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function formatGeneratedTimestampKolkata() {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(new Date());
}

export function buildInteractiveHtmlReport({
  title = "Interactive Report",
  subtitle = "",
  storageKey = "interactive-report-theme",
  kpis = [],
  bars = [],
  sections = [],
} = {}) {
  const generatedAt = formatGeneratedTimestampKolkata();
  const payload = {
    title,
    subtitle,
    generatedAt,
    kpis: Array.isArray(kpis) ? kpis : [],
    bars: Array.isArray(bars) ? bars : [],
    sections: Array.isArray(sections) ? sections : [],
  };

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <style>
${INTERACTIVE_TABLE_STYLES}
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card">
      <div class="top-bar">
        <div>
          <h1>${escapeHtml(title)}</h1>
          <p class="meta">
            ${subtitle ? `${escapeHtml(subtitle)} · ` : ""}Generated ${escapeHtml(generatedAt)}
          </p>
        </div>
        <div class="toolbar">
          <button id="themeBtn" class="btn" type="button">Theme</button>
          <button id="printBtn" class="btn" type="button">Print</button>
        </div>
      </div>
      <div id="tabBar" class="tabs" style="display:none;"></div>
    </div>

    <div id="kpiCard" class="card" style="display:none;"></div>
    <div id="sectionsHost"></div>
  </div>

  <div id="detailBackdrop" class="modal-backdrop" role="dialog" aria-modal="true" aria-label="Row Details">
    <section class="modal">
      <div class="modal-head">
        <div>
          <h2 id="dmTitle">Details</h2>
          <p id="dmSub" class="meta"></p>
        </div>
        <button id="dmCloseBtn" class="icon-btn" type="button" aria-label="Close">×</button>
      </div>
      <div id="dmBody" class="kv-grid"></div>
    </section>
  </div>

  <div id="chartTip" class="chart-tip" role="status" aria-live="polite"></div>
  <script id="report-data" type="application/json">${safeJsonForScript(payload)}</script>
  <script>
${INTERACTIVE_TABLE_SCRIPT_PART_1}
${buildInteractiveTableScriptPart2(safeJsonForScript(storageKey))}
  </script>
</body>
</html>
`;
}
