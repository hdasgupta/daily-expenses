/**
 * @file backend/src/services/weeklyEmailReportPdfService.js
 * @description Backend business-logic service for Weekly Email Report Pdf Service.
 * @exports buildWeeklyEmailReportPdfInProcess, buildWeeklyEmailReportPdf
 */

import PDFDocument from "pdfkit";
import { runPdfInWorker } from "./pdfWorkerPool.js";
import {
  dateLabel,
  drawBarChart,
  drawSurvivorChart,
  drawTable,
  money,
  pivot,
  safeWeekLabel,
  uiShareDumpRows,
  weekLabel,
} from "./emailReportPdf/weeklyChartHelpers.js";

export function buildWeeklyEmailReportPdfInProcess(report) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
        size: "A4",
        margin: 36,
        layout: "landscape",
      }),
      chunks = [];

    doc.on("data", (chunk) => chunks.push(chunk));

    doc.on("end", () => resolve(Buffer.concat(chunks)));

    doc.on("error", reject);

    const left = doc.page.margins.left;

    doc
      .fontSize(20)
      .font("Helvetica-Bold")
      .text("Rehabilitation Center Expense - 4 Week Weekly Report", left, doc.y);

    const firstWeekStart = report.weeklySummary?.[0]?.weekStart;
    const lastWeekEnd = report.weeklySummary?.[report.weeklySummary.length - 1]?.weekEnd;
    const periodSuffix =
      firstWeekStart && lastWeekEnd
        ? ` | Period: ${dateLabel(firstWeekStart)} to ${dateLabel(lastWeekEnd)}`
        : "";

    doc
      .fontSize(9)
      .font("Helvetica")
      .fillColor("#555")
      .text(`Generated: ${report.generatedAt}${periodSuffix}`, left, doc.y);

    doc.fillColor("black").moveDown();

    doc
      .fontSize(14)
      .font("Helvetica-Bold")
      .text("1. Four-week weekly expense bar chart", left, doc.y);

    doc.moveDown(0.4);

    drawBarChart(doc, report.weeklySummary);

    doc.moveDown();

    doc.x = left;
    doc.fontSize(14).font("Helvetica-Bold").text("2. Four-week weekly summary table", left, doc.y);

    doc.moveDown(0.4);

    drawTable(
      doc,
      ["week", "total", "expense_count"],
      report.weeklySummary.map((row) => ({
        week: weekLabel(row.weekStart, row.weekEnd),
        total: money(row.total),
        expense_count: row.expenseCount,
      })),
    );

    doc.addPage();

    doc
      .fontSize(14)
      .font("Helvetica-Bold")
      .text("3. Four-week weekly group-by-survivor summarized pivot bar chart", left, doc.y);

    doc.moveDown(0.4);

    const survivorPivot = pivot(
      report.survivorSummary,
      report.weeklySummary.map((row) => row.weekStart),
    );

    const weeklyLabels = new Map(
      report.weeklySummary.map((row) => [row.weekStart, weekLabel(row.weekStart, row.weekEnd)]),
    );

    drawSurvivorChart(
      doc,
      survivorPivot.rows,
      survivorPivot.survivors,
      (period) => weeklyLabels.get(period) || safeWeekLabel(period),
    );

    doc.addPage();

    doc
      .fontSize(14)
      .font("Helvetica-Bold")
      .text("4. Four-week weekly group-by-survivor summarized pivot data", left, doc.y);

    doc.moveDown(0.4);

    if (!survivorPivot.rows.length || !survivorPivot.survivors.length) {
      doc
        .fontSize(9)
        .font("Helvetica")
        .fillColor("#555")
        .text("No survivor share data available for the last four weeks.", left, doc.y);

      doc.fillColor("black");
    } else {
      drawTable(
        doc,
        ["week", ...survivorPivot.survivors],
        survivorPivot.rows.map((row) => ({
          week: weeklyLabels.get(row.period) || safeWeekLabel(row.period),
          ...Object.fromEntries(
            survivorPivot.survivors.map((survivor) => [survivor, money(row[survivor])]),
          ),
        })),
      );
    }

    doc.addPage();

    doc.fontSize(14).font("Helvetica-Bold").text("5. Four-week raw expense data dump", left, doc.y);

    doc.moveDown(0.3);

    doc
      .fontSize(8)
      .font("Helvetica")
      .fillColor("#555")
      .text(
        "Each expense is shown as one understandable record. " +
          "The share column lists every survivor and their share amount " +
          "with the percentage of the expense total. " +
          "Proof links are clickable when a proof document was uploaded.",
        left,
        doc.y,
      );

    doc.fillColor("black").moveDown(0.5);

    const rawDumpRows = uiShareDumpRows(report.dump);

    if (!rawDumpRows.length) {
      doc
        .fontSize(9)
        .fillColor("#555")
        .text("No expense records were found for the last four weeks.", left, doc.y);

      doc.fillColor("black");
    } else {
      drawTable(
        doc,
        ["date", "category", "item", "share", "comment", "proof"],
        rawDumpRows.map((row) => ({
          date: dateLabel(row.date),
          category: row.category || "—",
          item: row.item || "—",
          share: row.share || "No survivor share recorded",
          comment: row.comment || "—",
          proof: row.proofUrl || null,
        })),
        [65, 100, 115, 195, 225, 69],
      );
    }

    doc.end();
  });
}

export function buildWeeklyEmailReportPdf(report) {
  return runPdfInWorker("weekly", { report });
}
