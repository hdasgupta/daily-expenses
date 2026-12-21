/**
 * @file backend/src/services/survivorMonthlyReportPdfService.js
 * @description Backend business-logic service for Survivor Monthly Report Pdf Service.
 * @exports buildSurvivorMonthlyReportPdfInProcess, buildSurvivorMonthlyReportPdf
 */

import PDFDocument from "pdfkit";
import { runPdfInWorker } from "./pdfWorkerPool.js";

function money(val) {
  return `₹${Number(val || 0).toFixed(2)}`;
}

function generatedAtIndia() {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(new Date());
}

export async function buildSurvivorMonthlyReportPdfInProcess(report) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      margin: 34,
      bufferPages: true,
    });
    const chunks = [];
    doc.on("data", (c) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const margin = 34;
    const width = doc.page.width - margin * 2;
    const bottomLimit = doc.page.height - margin - 24;

    doc
      .fillColor("#0f172a")
      .font("Helvetica-Bold")
      .fontSize(16)
      .text("Per-Survivor Monthly Cost & Meal Report", margin, margin);
    doc
      .fillColor("#475569")
      .font("Helvetica")
      .fontSize(9.5)
      .text(
        `Month: ${report.monthLabel} (${report.monthStart} to ${report.monthEnd})   |   Location: ${report.locationName || "All locations"}   |   Generated: ${generatedAtIndia()} IST`,
        margin,
        margin + 22,
      );

    doc
      .moveTo(margin, margin + 39)
      .lineTo(margin + width, margin + 39)
      .lineWidth(0.8)
      .strokeColor("#cbd5e1")
      .stroke();

    let y = margin + 48;

    // KPI Summary Row
    const kpis = [
      { label: "Total Monthly Spend", value: money(report.totalSpend) },
      { label: "Active Survivors", value: String(report.survivorCount) },
      { label: "Planned Meal Days", value: String(report.meals?.plannedDays || 0) },
      { label: "Planned Recipes", value: String(report.meals?.totalEntries || 0) },
    ];
    const kpiW = (width - 18) / 4;
    kpis.forEach((k, idx) => {
      const kx = margin + idx * (kpiW + 6);
      doc.rect(kx, y, kpiW, 42).fillAndStroke("#f8fafc", "#cbd5e1");
      doc
        .fillColor("#64748b")
        .font("Helvetica")
        .fontSize(8)
        .text(k.label, kx + 8, y + 7, { width: kpiW - 16 });
      doc
        .fillColor("#0f172a")
        .font("Helvetica-Bold")
        .fontSize(11)
        .text(k.value, kx + 8, y + 20, { width: kpiW - 16 });
    });
    y += 56;

    // Section 1: Per-Survivor Cost Breakdown
    doc
      .fillColor("#0f172a")
      .font("Helvetica-Bold")
      .fontSize(12)
      .text("1. Per-Survivor Cost Breakdown", margin, y);
    y += 18;

    const cols = [
      { label: "Survivor", width: 125 },
      { label: "Total Share", width: 82 },
      { label: "Share %", width: 52 },
      { label: "Top Category", width: 98 },
      { label: "Category Breakdown", width: width - 357 },
    ];

    const drawHeader = () => {
      doc.rect(margin, y, width, 20).fill("#1e3a8a");
      let cx = margin;
      doc.fillColor("#ffffff").font("Helvetica-Bold").fontSize(8.5);
      for (const c of cols) {
        doc.text(c.label, cx + 5, y + 6, { width: c.width - 10 });
        cx += c.width;
      }
      y += 20;
    };

    drawHeader();

    for (let i = 0; i < (report.survivors || []).length; i += 1) {
      const s = report.survivors[i];
      const catText = (s.categories || [])
        .map((c) => `${c.categoryName}: ${money(c.amount)}`)
        .join(" | ");
      const values = [
        s.survivorName,
        money(s.totalAmount),
        `${s.sharePct}%`,
        s.topCategory,
        catText || "—",
      ];

      let rowH = 22;
      doc.font("Helvetica").fontSize(8);
      for (let c = 0; c < cols.length; c += 1) {
        const h = doc.heightOfString(values[c], { width: cols[c].width - 10 });
        if (h + 10 > rowH) rowH = h + 10;
      }

      if (y + rowH > bottomLimit) {
        doc.addPage();
        y = margin;
        drawHeader();
      }

      if (i % 2 === 1) {
        doc.rect(margin, y, width, rowH).fill("#f8fafc");
      }

      let cx = margin;
      for (let c = 0; c < cols.length; c += 1) {
        doc.rect(cx, y, cols[c].width, rowH).lineWidth(0.5).strokeColor("#cbd5e1").stroke();
        doc
          .fillColor("#0f172a")
          .font(c === 0 || c === 1 ? "Helvetica-Bold" : "Helvetica")
          .fontSize(8)
          .text(values[c], cx + 5, y + 5, { width: cols[c].width - 10 });
        cx += cols[c].width;
      }
      y += rowH;
    }

    y += 18;
    if (y + 110 > bottomLimit) {
      doc.addPage();
      y = margin;
    }

    // Section 2: Monthly Meal Summary
    doc
      .fillColor("#0f172a")
      .font("Helvetica-Bold")
      .fontSize(12)
      .text("2. Monthly Diet Chart Meal Summary", margin, y);
    y += 16;

    const mealEntries = Object.entries(report.meals?.byMeal || {});
    doc
      .fillColor("#334155")
      .font("Helvetica")
      .fontSize(9)
      .text(mealEntries.map(([m, cnt]) => `${m}: ${cnt} recipes`).join("   |   "), margin, y, {
        width,
      });
    y += 18;

    if ((report.meals?.topRecipes || []).length) {
      doc
        .fillColor("#0f172a")
        .font("Helvetica-Bold")
        .fontSize(9.5)
        .text("Most Planned Recipes:", margin, y);
      y += 14;
      doc.fillColor("#334155").font("Helvetica").fontSize(8.5);
      for (const r of report.meals.topRecipes) {
        if (y + 14 > bottomLimit) {
          doc.addPage();
          y = margin;
        }
        doc.text(`• ${r.name} (${r.count}x)`, margin + 6, y, { width: width - 12 });
        y += 13;
      }
    }

    const range = doc.bufferedPageRange();
    for (let i = 0; i < range.count; i += 1) {
      doc.switchToPage(i);
      doc
        .fillColor("#64748b")
        .font("Helvetica")
        .fontSize(8)
        .text(
          `West Bengal Forum For Mental Health · Daily Expenses · Page ${i + 1} of ${range.count}`,
          margin,
          doc.page.height - margin - 12,
          { width, align: "center" },
        );
    }

    doc.end();
  });
}

export async function buildSurvivorMonthlyReportPdf(report) {
  return runPdfInWorker("survivor-monthly", { report });
}
