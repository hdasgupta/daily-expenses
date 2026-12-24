/**
 * @file backend/src/controllers/dashboardController.js
 * @description Express request controller for Dashboard Controller.
 * @exports overview, queryReport, getFilters, saveFilters, getAllFilters, saveAllFilters, +4 more
 */

import { buildInteractiveHtmlReport } from "../services/interactiveTableHtmlService.js";
import { buildDashboardDetailXlsx } from "../services/dashboardExcelService.js";
import { buildDashboard } from "../services/dashboardService.js";
import { runDashboardReport } from "../services/dashboardReportService.js";
import { isStorageConfigured, signedObjectUrl } from "../services/storageService.js";

const PROOF_LINK_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

async function resolveProofUrlMap(rows) {
  const urlCache = new Map();
  if (!isStorageConfigured()) return urlCache;
  const uniqueKeys = [
    ...new Set(
      (rows || []).map((r) => String(r?.proof_key || r?.proofKey || "").trim()).filter(Boolean),
    ),
  ];
  const batchSize = 8;
  for (let i = 0; i < uniqueKeys.length; i += batchSize) {
    const slice = uniqueKeys.slice(i, i + batchSize);
    const pairs = await Promise.all(
      slice.map(async (key) => {
        try {
          const url = await signedObjectUrl(key, { expiresIn: PROOF_LINK_TTL_SECONDS });
          return [key, url || null];
        } catch {
          return [key, null];
        }
      }),
    );
    for (const [key, url] of pairs) urlCache.set(key, url);
  }
  return urlCache;
}
import {
  deleteUserDashboardFilterPreset,
  getAllUserDashboardFilters,
  getUserDashboardFilters,
  listUserDashboardFilterPresets,
  saveUserDashboardFilterPreset,
  saveAllUserDashboardFilters,
  saveUserDashboardFilters,
} from "../services/dashboardFilterService.js";

export async function overview(req, res) {
  res.json(await buildDashboard());
}

export async function queryReport(req, res) {
  const reportKey = String(req.body?.reportKey || "");
  const mode = req.body?.mode === "drilldown" ? "drilldown" : "summary";
  const selection =
    req.body?.selection && typeof req.body.selection === "object" ? req.body.selection : {};
  res.json(await runDashboardReport(reportKey, mode, selection));
}

export async function getFilters(req, res) {
  res.json(await getUserDashboardFilters(req.user.id, req.params.reportKey));
}

export async function saveFilters(req, res) {
  res.json(await saveUserDashboardFilters(req.user.id, req.params.reportKey, req.body || {}));
}

export async function getAllFilters(req, res) {
  res.json(await getAllUserDashboardFilters(req.user.id));
}

export async function saveAllFilters(req, res) {
  res.json(await saveAllUserDashboardFilters(req.user.id, req.body || {}));
}

export async function listFilterPresets(req, res) {
  res.json(await listUserDashboardFilterPresets(req.user.id));
}

export async function saveFilterPreset(req, res) {
  res.json(await saveUserDashboardFilterPreset(req.user.id, req.body || {}));
}

export async function deleteFilterPreset(req, res) {
  res.json(await deleteUserDashboardFilterPreset(req.user.id, req.params.id));
}

export async function exportReportXlsx(req, res) {
  const b = req.body || {};
  const title = String(b.title || "Dashboard Details").trim() || "Dashboard Details";
  const buffer = await buildDashboardDetailXlsx({
    title,
    description: String(b.description || ""),
    reportKey: String(b.reportKey || ""),
    selection: b.selection && typeof b.selection === "object" ? b.selection : {},
    activeFilterSummary: String(b.activeFilterSummary || ""),
    columns: Array.isArray(b.columns) ? b.columns : [],
    rows: Array.isArray(b.rows) ? b.rows : [],
    summaryMode: b.summaryMode === "pivot" || b.summaryMode === "flat" ? b.summaryMode : "",
    summaryGroupKeys: Array.isArray(b.summaryGroupKeys) ? b.summaryGroupKeys : [],
    summaryRowColumnCount: Number.isFinite(Number(b.summaryRowColumnCount))
      ? Number(b.summaryRowColumnCount)
      : null,
    summaryHeaders: Array.isArray(b.summaryHeaders) ? b.summaryHeaders : [],
    summaryRows: Array.isArray(b.summaryRows) ? b.summaryRows : [],
    chartLabels: Array.isArray(b.chartLabels) ? b.chartLabels : [],
    chartMultiLevelLabels: Array.isArray(b.chartMultiLevelLabels) ? b.chartMultiLevelLabels : [],
    chartLevelHeaders: Array.isArray(b.chartLevelHeaders) ? b.chartLevelHeaders : [],
    chartSeries: Array.isArray(b.chartSeries) ? b.chartSeries : [],
    chartStacked: Boolean(b.chartStacked),
    survivorCharts: Array.isArray(b.survivorCharts) ? b.survivorCharts : [],
    chartWidth: Number(b.chartWidth) || 920,
    chartHeight: Number(b.chartHeight) || 400,
  });
  const slug =
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "dashboard-details";
  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader(
    "Content-Type",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  );
  res.setHeader("Content-Disposition", `attachment; filename="${slug}-${stamp}.xlsx"`);
  res.send(Buffer.from(buffer));
}

export async function exportReportHtml(req, res) {
  const b = req.body || {};
  const title = String(b.title || "Dashboard Details").trim() || "Dashboard Details";
  const subtitle = [String(b.description || "").trim(), String(b.activeFilterSummary || "").trim()]
    .filter(Boolean)
    .join(" · ");

  const rawCols = Array.isArray(b.columns) ? b.columns : [];
  const cols = rawCols.map((c) => {
    const key = String(c?.key ?? c?.accessor ?? c ?? "");
    const label = String(c?.label ?? c?.header ?? key);
    return {
      key,
      label,
      align: /amount|total|cost|qty|quantity|count|price|share|percent|value|spend/i.test(
        `${key} ${label}`,
      )
        ? "right"
        : "left",
    };
  });
  const rows = Array.isArray(b.rows) ? b.rows : [];
  const summaryHeaders = Array.isArray(b.summaryHeaders) ? b.summaryHeaders : [];
  const summaryRows = Array.isArray(b.summaryRows) ? b.summaryRows : [];

  const sumCols = summaryHeaders.map((h, i) => {
    const label = typeof h === "string" ? h : String(h?.label ?? h?.key ?? `Col ${i + 1}`);
    return {
      key: `c${i}`,
      label,
      align: /amount|total|cost|qty|quantity|count|price|share|percent|value|spend/i.test(label)
        ? "right"
        : "left",
    };
  });
  const mappedSumRows = summaryRows.map((sr) => {
    const obj = {};
    const arr = Array.isArray(sr)
      ? sr
      : sumCols.map((_, idx) => sr?.[summaryHeaders[idx]?.key ?? idx]);
    sumCols.forEach((c, i) => {
      const cell = arr[i];
      obj[c.key] =
        cell && typeof cell === "object" ? (cell.label ?? cell.value ?? "") : (cell ?? "");
    });
    return obj;
  });

  const bars = [];
  const chartLabels = Array.isArray(b.chartLabels) ? b.chartLabels : [];
  const chartSeries = Array.isArray(b.chartSeries) ? b.chartSeries : [];
  if (chartLabels.length && chartSeries.length) {
    chartSeries.slice(0, 2).forEach((ser) => {
      const vals = Array.isArray(ser?.values || ser?.data) ? ser.values || ser.data : [];
      bars.push({
        title: String(ser?.name || ser?.label || "Chart Series"),
        items: chartLabels.slice(0, 12).map((lbl, idx) => ({
          label: String(lbl || ""),
          value: Number(vals[idx] || 0),
          display: Number(vals[idx] || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 }),
        })),
      });
    });
  }

  // Fetch raw dashboard drilldown expenses with resolved proof links
  const reportKey = String(b.reportKey || "").trim();
  const selection = b.selection && typeof b.selection === "object" ? b.selection : {};
  let rawExpenseRows = [];
  let rawExpenseCols = [];
  let linkedProofCount = 0;

  if (reportKey) {
    try {
      const drill = await runDashboardReport(reportKey, "drilldown", selection);
      let dRows = Array.isArray(drill?.rows) ? drill.rows : [];
      const activeCats = Array.isArray(selection?.categories)
        ? new Set(
            selection.categories
              .map((v) =>
                String(v || "")
                  .trim()
                  .toLowerCase(),
              )
              .filter(Boolean),
          )
        : new Set();
      const activeSurvs = Array.isArray(selection?.survivors)
        ? new Set(
            selection.survivors
              .map((v) =>
                String(v || "")
                  .trim()
                  .toLowerCase(),
              )
              .filter(Boolean),
          )
        : new Set();
      if (activeCats.size > 0) {
        dRows = dRows.filter((r) => {
          const catVal = String(r?.category || r?.category_name || "")
            .trim()
            .toLowerCase();
          return !catVal || activeCats.has(catVal);
        });
      }
      if (activeSurvs.size > 0) {
        dRows = dRows.filter((r) => {
          const sVal = String(r?.survivor || r?.survivor_name || "")
            .trim()
            .toLowerCase();
          return !sVal || activeSurvs.has(sVal);
        });
      }
      if (dRows.length > 0) {
        const proofUrlMap = await resolveProofUrlMap(dRows);
        const drillCols =
          Array.isArray(drill?.columns) && drill.columns.length > 0
            ? drill.columns
            : Object.keys(dRows[0] || {});
        const baseRawCols = drillCols
          .map((c) => {
            if (typeof c === "string") {
              return {
                key: c,
                label: c.replace(/_/g, " ").replace(/\b\w/g, (m) => m.toUpperCase()),
              };
            }
            const key = String(c?.key || c?.field || c?.accessor || c?.label || "");
            return { key, label: String(c?.label || c?.header || key) };
          })
          .filter(
            (c) =>
              c.key &&
              c.key !== "proof_key" &&
              c.key !== "proofKey" &&
              c.key !== "has_proof" &&
              c.key !== "proof_url" &&
              c.key !== "marketing_items",
          )
          .map((c) => ({
            ...c,
            align: /amount|total|cost|qty|quantity|count|price|share|percent|value|spend/i.test(
              `${c.key} ${c.label}`,
            )
              ? "right"
              : "left",
          }));

        rawExpenseCols = [
          ...baseRawCols,
          { key: "proof_url", label: "Proof", align: "left" },
          { key: "marketing_items", label: "Marketing", align: "left" },
        ];
        rawExpenseRows = dRows.map((r) => {
          const copy = { ...r };
          const pk = String(r?.proof_key || r?.proofKey || "").trim();
          const existingUrl = String(r?.proof_url || r?.proofUrl || "").trim();
          const signedUrl = pk ? proofUrlMap.get(pk) || "" : "";
          const finalUrl = existingUrl || signedUrl || "";
          if (finalUrl) linkedProofCount += 1;
          copy.proof_url = finalUrl || (pk ? "Unavailable" : "");
          return copy;
        });
      }
    } catch (err) {
      console.error("Failed to fetch raw dashboard expenses for HTML export", err);
    }
  }

  const sections = [];
  if (mappedSumRows.length && sumCols.length) {
    sections.push({
      id: "summary",
      label: "Summary",
      columns: sumCols,
      rows: mappedSumRows,
      emptyText: "No summary rows.",
    });
  }
  sections.push({
    id: "details",
    label: "Detail Rows",
    columns: cols,
    rows,
    filterKey: cols.find((c) => /category|location|survivor|type/i.test(c.key))?.key || "",
    filterLabel: "Filter",
    sumKey: cols.find((c) => /amount|total|cost|spend/i.test(c.key))?.key || "",
    emptyText: "No rows matched your filters.",
  });
  if (rawExpenseRows.length && rawExpenseCols.length) {
    sections.push({
      id: "raw-expenses",
      label: "Raw Expenses",
      columns: rawExpenseCols,
      rows: rawExpenseRows,
      filterKey:
        rawExpenseCols.find((c) => /category|location|survivor|type/i.test(c.key))?.key || "",
      filterLabel: "Filter",
      sumKey: rawExpenseCols.find((c) => /amount|total|cost|spend/i.test(c.key))?.key || "",
      emptyText: "No raw expenses matched your filters.",
    });
  }

  const html = buildInteractiveHtmlReport({
    title,
    subtitle,
    storageKey: "dashboard-report-theme",
    kpis: [
      { label: "Detail Rows", value: String(rows.length) },
      ...(rawExpenseRows.length
        ? [{ label: "Raw Expenses", value: String(rawExpenseRows.length) }]
        : []),
      ...(rawExpenseRows.length
        ? [{ label: "Linked Proofs", value: String(linkedProofCount) }]
        : []),
      ...(mappedSumRows.length
        ? [{ label: "Summary Rows", value: String(mappedSumRows.length) }]
        : []),
    ],
    bars,
    sections,
  });

  const slug =
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "dashboard-details";
  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${slug}-${stamp}.html"`);
  res.setHeader("Cache-Control", "no-store");
  res.send(html);
}
