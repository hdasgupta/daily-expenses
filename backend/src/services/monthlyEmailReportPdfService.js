/**
 * @file backend/src/services/monthlyEmailReportPdfService.js
 * @description Backend business-logic service for Monthly Email Report Pdf Service.
 * @exports buildMonthlyEmailReportPdfInProcess, buildMonthlyEmailReportPdf
 */

import PDFDocument from "pdfkit";
import { runPdfInWorker } from "./pdfWorkerPool.js";
import {
  dateLabel,
  drawMonthlyBarChart,
  drawPivotTable,
  drawSurvivorBarChart,
  drawTable,
  money,
  monthLabel,
  pivotSurvivorRows,
  safeMonthLabel,
  uiShareDumpRows,
} from "./emailReportPdf/monthlyChartHelpers.js";

export function buildMonthlyEmailReportPdfInProcess(report) {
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
      .text("Rehabilitation Center Expense - 3 Month Monthly Report", left, doc.y);

    const firstMonthStart = report.monthlySummary?.[0]?.monthStart;
    const lastMonthEnd = report.monthlySummary?.[report.monthlySummary.length - 1]?.monthEnd;
    const periodSuffix =
      firstMonthStart && lastMonthEnd
        ? ` | Period: ${dateLabel(firstMonthStart)} to ${dateLabel(lastMonthEnd)}`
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
      .text("1. Three-month monthly expense bar chart", left, doc.y);

    doc.moveDown(0.4);

    drawMonthlyBarChart(doc, report.monthlySummary);

    doc.moveDown();

    doc.x = left;
    doc
      .fontSize(14)
      .font("Helvetica-Bold")
      .text("2. Three-month monthly summary table", left, doc.y);

    doc.moveDown(0.4);

    drawTable(
      doc,
      ["month", "total", "expense_count"],
      report.monthlySummary.map((row) => ({
        month: monthLabel(row.monthStart, row.monthEnd),
        total: money(row.total),
        expense_count: row.expenseCount,
      })),
    );

    doc.addPage();

    doc
      .fontSize(14)
      .font("Helvetica-Bold")
      .text("3. Three-month monthly group-by-survivor summarized pivot bar chart", left, doc.y);

    doc.moveDown(0.4);

    const monthlyPivot = pivotSurvivorRows(
      report.survivorSummary.map((row) => ({
        ...row,
        period: row.monthStart,
      })),
      "period",
      report.monthlySummary.map((row) => row.monthStart),
    );

    const monthlyLabels = new Map(
      report.monthlySummary.map((row) => [
        row.monthStart,
        monthLabel(row.monthStart, row.monthEnd),
      ]),
    );

    drawSurvivorBarChart(
      doc,
      monthlyPivot.rows,
      monthlyPivot.survivors,
      (period) => monthlyLabels.get(period) || safeMonthLabel(period),
    );

    doc.addPage();

    doc
      .fontSize(14)
      .font("Helvetica-Bold")
      .text("4. Three-month monthly group-by-survivor summarized pivot data", left, doc.y);

    doc.moveDown(0.4);

    if (!monthlyPivot.rows.length || !monthlyPivot.survivors.length) {
      doc
        .fontSize(9)
        .font("Helvetica")
        .fillColor("#555")
        .text("No survivor share data available for the last three months.", left, doc.y);

      doc.fillColor("black");
    } else {
      drawPivotTable(
        doc,
        monthlyPivot.rows.map((row) => ({
          ...row,
          month: monthlyLabels.get(row.period) || safeMonthLabel(row.period),
        })),
        monthlyPivot.survivors,
      );
    }

    doc.addPage();

    doc
      .fontSize(14)
      .font("Helvetica-Bold")
      .text("5. Three-month raw expense data dump", left, doc.y);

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
        .text("No expense records were found for the last three months.", left, doc.y);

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

export function buildMonthlyEmailReportPdf(report) {
  return runPdfInWorker("monthly", { report });
}
