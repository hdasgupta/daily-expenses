/**
 * @file backend/src/services/yearlyEmailReportPdfService.js
 * @description Backend business-logic service for Yearly Email Report Pdf Service.
 * @exports buildYearlyEmailReportPdfInProcess, buildYearlyEmailReportPdf
 */

import PDFDocument from "pdfkit";
import { runPdfInWorker } from "./pdfWorkerPool.js";
import {
  dateLabel,
  drawSurvivorChart,
  drawTable,
  drawYearlyBarChart,
  money,
  pivot,
  uiShareDumpRows,
  yearLabel,
} from "./emailReportPdf/yearlyChartHelpers.js";

export function buildYearlyEmailReportPdfInProcess(report) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      margin: 36,
      layout: "landscape",
    });

    const chunks = [];

    doc.on("data", (chunk) => chunks.push(chunk));

    doc.on("end", () => resolve(Buffer.concat(chunks)));

    doc.on("error", reject);

    const left = doc.page.margins.left;

    doc
      .fontSize(20)
      .font("Helvetica-Bold")
      .text("Rehabilitation Center Expense - 2 Year Yearly Report", left, doc.y);

    const firstYearStart = report.yearlySummary?.[0]?.yearStart;
    const lastYearEnd = report.yearlySummary?.[report.yearlySummary.length - 1]?.yearEnd;
    const periodSuffix =
      firstYearStart && lastYearEnd
        ? ` | Period: ${dateLabel(firstYearStart)} to ${dateLabel(lastYearEnd)}`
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
      .text("1. Two-year yearly expense bar chart", left, doc.y);

    doc.moveDown(0.4);

    drawYearlyBarChart(doc, report.yearlySummary);

    doc.moveDown();

    doc.x = left;
    doc.fontSize(14).font("Helvetica-Bold").text("2. Two-year yearly summary table", left, doc.y);

    doc.moveDown(0.4);

    drawTable(
      doc,
      ["year", "total", "expense_count"],
      report.yearlySummary.map((row) => ({
        year: yearLabel(row.yearStart),
        total: money(row.total),
        expense_count: row.expenseCount,
      })),
    );

    doc.addPage();

    doc
      .fontSize(14)
      .font("Helvetica-Bold")
      .text("3. Two-year yearly group-by-survivor summarized pivot bar chart", left, doc.y);

    doc.moveDown(0.4);

    const survivorPivot = pivot(
      report.survivorSummary,
      report.yearlySummary.map((row) => row.yearStart),
    );

    drawSurvivorChart(doc, survivorPivot.rows, survivorPivot.survivors);

    doc.addPage();

    doc
      .fontSize(14)
      .font("Helvetica-Bold")
      .text("4. Two-year yearly group-by-survivor summarized pivot data", left, doc.y);

    doc.moveDown(0.4);

    if (!survivorPivot.rows.length || !survivorPivot.survivors.length) {
      doc
        .fontSize(9)
        .font("Helvetica")
        .fillColor("#555")
        .text("No survivor share data available for the last two years.", left, doc.y);

      doc.fillColor("black");
    } else {
      drawTable(
        doc,
        ["year", ...survivorPivot.survivors],
        survivorPivot.rows.map((row) => ({
          year: yearLabel(row.period),
          ...Object.fromEntries(
            survivorPivot.survivors.map((survivor) => [survivor, money(row[survivor])]),
          ),
        })),
      );
    }

    doc.addPage();

    doc.fontSize(14).font("Helvetica-Bold").text("5. Two-year raw expense data dump", left, doc.y);

    doc.moveDown(0.3);

    doc
      .fontSize(8)
      .font("Helvetica")
      .fillColor("#555")
      .text(
        "Each expense is shown as one understandable record. " +
          "The share column lists every survivor, " +
          "their share amount, and the percentage " +
          "of the expense total. " +
          "Proof links are clickable when a proof " +
          "document was uploaded.",
        left,
        doc.y,
      );

    doc.fillColor("black").moveDown(0.5);

    const rawDumpRows = uiShareDumpRows(report.dump);

    if (!rawDumpRows.length) {
      doc
        .fontSize(9)
        .fillColor("#555")
        .text("No expense records were found for the last two years.", left, doc.y);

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

export function buildYearlyEmailReportPdf(report) {
  return runPdfInWorker("yearly", { report });
}
