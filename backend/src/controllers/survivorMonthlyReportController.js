/**
 * @file backend/src/controllers/survivorMonthlyReportController.js
 * @description Express request controller for Survivor Monthly Report Controller.
 * @exports getMonthlyReport, exportMonthlyReportPdf
 */

import { getSurvivorMonthlyReport } from "../services/survivorMonthlyReportService.js";
import { buildSurvivorMonthlyReportPdf } from "../services/survivorMonthlyReportPdfService.js";

export async function getMonthlyReport(req, res) {
  res.set("Cache-Control", "private, no-cache");
  res.json(
    await getSurvivorMonthlyReport({
      month: req.query.month,
      locationId: req.query.locationId,
    }),
  );
}

export async function exportMonthlyReportPdf(req, res) {
  const month = req.body?.month || req.query?.month || "";
  const locationId = req.body?.locationId ?? req.query?.locationId ?? "";
  const report = await getSurvivorMonthlyReport({ month, locationId });
  const pdfBuffer = await buildSurvivorMonthlyReportPdf(report);
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="survivor-monthly-report-${report.month}.pdf"`,
  );
  res.send(pdfBuffer);
}
