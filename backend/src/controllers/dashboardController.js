/**
 * @file backend/src/controllers/dashboardController.js
 * @description Express request controller for Dashboard Controller.
 * @exports overview, queryReport, getFilters, saveFilters, getAllFilters, saveAllFilters, +4 more
 */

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
