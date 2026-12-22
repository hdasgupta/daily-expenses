/**
 * @file backend/src/controllers/reportController.js
 * @description Express request controller for Report Controller.
 * @exports query, drilldown, selections, save, remove, shareableUsers, +8 more
 */

import {
  buildReportPdfData,
  deleteSelection,
  getShareableUsers,
  listSelections,
  runReport,
  runReportDrilldown,
  saveSelection,
  shareSelection,
  unshareSelection,
} from "../services/reportService.js";
import { buildReportPdf } from "../services/reportPdfService.js";
import { buildInteractiveHtmlReport } from "../services/interactiveTableHtmlService.js";
import { sendReportEmail } from "../services/mailService.js";
import {
  removeOneTimeReportEmailJob,
  scheduleOneTimeReportEmail,
} from "../services/oneTimeReportEmailService.js";
import {
  getUserReportPreference,
  saveUserReportPreference,
} from "../services/reportPreferenceService.js";

export async function query(req, res) {
  res.json(await runReport(req.body || {}));
}
export async function drilldown(req, res) {
  res.json(await runReportDrilldown(req.body || {}));
}
export async function selections(req, res) {
  res.json(await listSelections(req.user.id));
}
export async function save(req, res) {
  const name = String(req.body?.name || "").trim();
  if (!name) return res.status(400).json({ error: "Selection name is required" });
  res.status(201).json(await saveSelection(req.user.id, name, req.body?.config || {}));
}
export async function remove(req, res) {
  await deleteSelection(req.user.id, req.params.id);
  res.json({ ok: true });
}

export async function shareableUsers(req, res) {
  res.json(await getShareableUsers(req.user.id, req.params.id));
}

export async function share(req, res) {
  await shareSelection(req.user.id, req.params.id, req.body?.userIds || []);
  res.json({ ok: true });
}

export async function unshareMe(req, res) {
  await unshareSelection(req.user.id, req.params.id);
  res.json({ ok: true });
}

async function buildPdfReport(config) {
  return buildReportPdfData(config);
}

export async function exportPdf(req, res) {
  const config = req.body || {};
  const report = await buildPdfReport(config);
  const pdf = await buildReportPdf(report, report.pdfConfig || config);
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", 'attachment; filename="expense-report.pdf"');
  res.send(pdf);
}

export async function scheduleEmail(req, res) {
  const job = await scheduleOneTimeReportEmail({
    config: req.body?.config || {},
    scheduledFor: req.body?.scheduledFor,
    name: req.body?.name,
    user: req.user,
    managerIds: req.body?.managerIds,
  });

  res.status(201).json(job);
}

export async function removeScheduledEmail(req, res) {
  await removeOneTimeReportEmailJob({
    id: req.params.id,
    userId: req.user.id,
    isAdmin: req.user.role === "admin",
  });

  res.json({ ok: true });
}

export async function emailReport(req, res) {
  const config = req.body || {};
  const report = await buildPdfReport(config);

  if (!report.rows?.length && !report.rawRows?.length) {
    return res.status(400).json({ error: "No report data to email." });
  }

  const pdf = await buildReportPdf(report, report.pdfConfig || config);
  await sendReportEmail(req.user.email, pdf);
  res.json({ ok: true, email: req.user.email });
}

export async function getPreference(req, res) {
  res.json(await getUserReportPreference(req.user.id));
}

export async function savePreference(req, res) {
  res.json(await saveUserReportPreference(req.user.id, req.body?.config ?? req.body ?? {}));
}

export async function exportHtml(req, res) {
  const config = req.body || {};
  const report = await buildPdfReport(config);
  const cols = (Array.isArray(report.columns) ? report.columns : []).map((c) => ({
    key: String(c.key ?? c),
    label: String(c.label ?? c.key ?? c),
    align: /amount|total|cost|qty|quantity|count|price|share|percent/i.test(String(c.key ?? c.label ?? "")) ? "right" : "left",
  }));
  const rawCols = (Array.isArray(report.rawColumns) ? report.rawColumns : []).map((c) => ({
    key: String(c.key ?? c),
    label: String(c.label ?? c.key ?? c),
    align: /amount|total|cost|qty|quantity|count|price|share|percent/i.test(String(c.key ?? c.label ?? "")) ? "right" : "left",
  }));
  const rows = Array.isArray(report.rows) ? report.rows : [];
  const rawRows = Array.isArray(report.rawRows) ? report.rawRows : [];
  const sumKey = cols.find((c) => /total|cost|amount/i.test(c.key))?.key || "";
  const rawSumKey = rawCols.find((c) => /total|cost|amount/i.test(c.key))?.key || "";
  const totalVal = report.total != null
    ? Number(report.total)
    : sumKey
      ? rows.reduce((acc, r) => acc + (Number(String(r[sumKey] ?? "").replace(/[₹,\s]/g, "")) || 0), 0)
      : null;

  const sections = [];
  if (rows.length && cols.length) {
    sections.push({
      id: "summary",
      label: rawRows.length && rawRows !== rows ? "Grouped Summary" : "Report Data",
      columns: cols,
      rows,
      sumKey,
      emptyText: "No report rows found.",
    });
  }
  if (rawRows.length && rawCols.length && rawRows !== rows) {
    sections.push({
      id: "details",
      label: "Expense Details",
      columns: rawCols,
      rows: rawRows,
      filterKey: rawCols.find((c) => /category/i.test(c.key))?.key || "",
      filterLabel: "Categories",
      sumKey: rawSumKey,
      emptyText: "No detailed rows found.",
    });
  }
  if (!sections.length) {
    sections.push({ id: "summary", label: "Report Data", columns: cols, rows, emptyText: "No data matched your filters." });
  }

  const kpis = [
    { label: "Total Rows", value: String(rawRows.length || rows.length) },
    ...(totalVal != null && Number.isFinite(totalVal)
      ? [{ label: "Total Amount", value: `₹${totalVal.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` }]
      : []),
    ...(report.periodLabel ? [{ label: "Period", value: String(report.periodLabel) }] : []),
  ];

  const html = buildInteractiveHtmlReport({
    title: String(config.title || "Expense Report"),
    subtitle: String(report.periodLabel || ""),
    storageKey: "expense-report-theme",
    kpis,
    sections,
  });

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="expense-report.html"');
  res.setHeader("Cache-Control", "no-store");
  res.send(html);
}
