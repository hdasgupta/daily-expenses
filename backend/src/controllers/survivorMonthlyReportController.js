import { getSurvivorMonthlyReport } from "../services/survivorMonthlyReportService.js";
import { buildSurvivorMonthlyReportPdf } from "../services/survivorMonthlyReportPdfService.js";

export async function getMonthlyReport(req, res) {
  res.set("Cache-Control", "private, no-cache");
  res.json(await getSurvivorMonthlyReport({ month: req.query.month }));
}

export async function exportMonthlyReportPdf(req, res) {
  const month = req.body?.month || req.query?.month || "";
  const report = await getSurvivorMonthlyReport({ month });
  const pdfBuffer = await buildSurvivorMonthlyReportPdf(report);
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="survivor-monthly-report-${report.month}.pdf"`,
  );
  res.send(pdfBuffer);
}
