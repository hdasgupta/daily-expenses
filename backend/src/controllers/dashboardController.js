/**
 * @file backend/src/controllers/dashboardController.js
 * @description Express request controller for Dashboard Controller.
 * @exports overview, queryReport, getFilters, saveFilters, getAllFilters, saveAllFilters, +4 more
 */

import { buildInteractiveHtmlReport } from "../services/interactiveTableHtmlService.js";
import { buildDashboardDetailXlsx } from "../services/dashboardExcelService.js";
import { buildDashboard } from "../services/dashboardService.js";
import { runDashboardReport } from "../services/dashboardReportService.js";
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
  const slug = title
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
      align: /amount|total|cost|qty|quantity|count|price|share|percent|value|spend/i.test(`${key} ${label}`)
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
    const arr = Array.isArray(sr) ? sr : sumCols.map((_, idx) => sr?.[summaryHeaders[idx]?.key ?? idx]);
    sumCols.forEach((c, i) => {
      const cell = arr[i];
      obj[c.key] = cell && typeof cell === "object" ? (cell.label ?? cell.value ?? "") : (cell ?? "");
    });
    return obj;
  });

  const bars = [];
  const chartLabels = Array.isArray(b.chartLabels) ? b.chartLabels : [];
  const chartSeries = Array.isArray(b.chartSeries) ? b.chartSeries : [];
  if (chartLabels.length && chartSeries.length) {
    chartSeries.slice(0, 2).forEach((ser) => {
      const vals = Array.isArray(ser?.values || ser?.data) ? (ser.values || ser.data) : [];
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

  const html = buildInteractiveHtmlReport({
    title,
    subtitle,
    storageKey: "dashboard-report-theme",
    kpis: [
      { label: "Detail Rows", value: String(rows.length) },
      ...(mappedSumRows.length ? [{ label: "Summary Rows", value: String(mappedSumRows.length) }] : []),
    ],
    bars,
    sections,
  });

  const slug = title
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
