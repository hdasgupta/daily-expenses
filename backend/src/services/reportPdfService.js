/**
 * @file backend/src/services/reportPdfService.js
 * @description Backend business-logic service for Report Pdf Service.
 * @exports buildReportPdfInProcess, buildReportPdf
 */

import PDFDocument from "pdfkit";
import { env } from "../config/env.js";
import { runPdfInWorker } from "./pdfWorkerPool.js";
import {
  buildUiShareRows,
  formatDate,
  getRawDumpColumns,
  mergeRowsForRawDump,
  money,
  sortRows,
} from "./reportPdf/reportPdfHelpers.js";
import {
  defaultColumnWidthsFor,
  drawGroupedRaw,
  drawReportFilters,
  drawSectionTitle,
  drawTable,
  ensureSpace,
  usableWidthFor,
} from "./reportPdf/reportPdfTables.js";
import { drawPivotSummary } from "./reportPdf/reportPdfPivot.js";
import { drawGroupedBarChart } from "./reportPdf/reportPdfCharts.js";

function drawRawDump(doc, rows, config, addPageBefore = true) {
  if (addPageBefore) doc.addPage();

  drawSectionTitle(
    doc,
    "Raw dump — filtered expense data",
    `${summarizeFilter(config)} Each expense is kept as one row. The Share column describes survivor name, share amount and percentage of the expense total. Proof files are available through clickable links where a proof exists.`,
  );

  const sourceRows = sortRows(rows || [], config, false);
  if (!sourceRows.length) {
    doc.fontSize(10).font("Helvetica").text("No records match the selected filters.");
    return;
  }

  const dumpRows = mergeRowsForRawDump(sourceRows);
  drawTable(doc, getRawDumpColumns(dumpRows), dumpRows, null, {
    rowHeight: 30,
    fontSize: 5.8,
  });
}

function drawSummaryTotal(doc, report) {
  drawSectionTitle(doc, "Summary total", "The report is summarised without a group-by dimension.");

  drawTable(doc, ["total"], [{ total: report.total }], null, {
    rowHeight: 32,
  });
}

export function buildReportPdfInProcess(report, config = {}) {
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

    doc
      .fontSize(15)
      .font("Helvetica-Bold")
      .fillColor("#1f2937")
      .text(env.organizationName || "West Bengal Forum for Mental Health", {
        align: "center",
      });

    doc
      .fontSize(20)
      .font("Helvetica-Bold")
      .fillColor("#000000")
      .text("Rehabilitation Center Expense Report", {
        align: "center",
      });

    doc
      .fontSize(9)
      .fillColor("#555555")
      .font("Helvetica")
      .text(
        `Generated: ${new Intl.DateTimeFormat("en-IN", {
          timeZone: "Asia/Kolkata",
          dateStyle: "medium",
          timeStyle: "medium",
        }).format(new Date())}`,
      );

    doc.fillColor("#000000").moveDown();
    drawReportFilters(doc, config);

    const groupBy = Array.isArray(config.groupBy) ? config.groupBy : [];
    const summarise = Boolean(config.summarise);
    const sourceRows = report.rawRows || report.rows || [];

    if (summarise && groupBy.length) {
      drawGroupedBarChart(doc, report, config);
      doc.moveDown(0.5);
      drawPivotSummary(doc, report, config);
      doc.moveDown(0.8);
      drawGroupedRaw(
        doc,
        sourceRows,
        groupBy,
        config,
        "Each table below corresponds directly to a group represented in the pivot summary table above.",
      );
    } else if (!summarise && groupBy.length) {
      drawGroupedRaw(
        doc,
        sourceRows,
        groupBy,
        config,
        "Each table below contains the filtered raw records belonging to the group identified above.",
      );
    }

    drawRawDump(doc, sourceRows, config, groupBy.length > 0);

    doc.end();
  });
}

export function buildReportPdf(report, config = {}) {
  return runPdfInWorker("report", { report, config });
}
