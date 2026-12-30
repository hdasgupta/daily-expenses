/**
 * @file backend/src/services/auditPackService.js
 * @description Monthly Audit Pack preview, HTML, and PDF assembly service.
 * @exports getAuditPackPreview, generateAuditPackPdf, generateAuditPackHtml
 */

import { buildAuditPackHtml } from "./auditPackHtmlService.js";
import PDFDocument from "pdfkit";
import { isStorageConfigured } from "./storageService.js";
import {
  cleanLocationSlug,
  fetchAuditData,
  formatInr,
  formatMonthLabel,
  normalizeMonth,
  resolveProofLinks,
  round2,
} from "./auditPack/auditPackData.js";
import { renderAuditPackDetailSections } from "./auditPack/auditPackPdfSections.js";

function renderAuditPackPdf(data, proofIndex, proofUrlByExpenseId) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      layout: "portrait",
      margin: 36,
      bufferPages: true,
      info: {
        Title: `Monthly Closing Audit Pack - ${data.monthLabel}`,
        Subject: `${data.locationName} (${data.monthStart} to ${data.monthEnd})`,
      },
    });
    const chunks = [];
    doc.on("data", (c) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const contentWidth = () => doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const bottomLimit = () => doc.page.height - doc.page.margins.bottom - 20;

    const currentPageIndex = () => {
      const range = doc.bufferedPageRange();
      return range.start + range.count - 1;
    };

    const tocEntries = [];

    const registerSection = (id, title, subtitle = "", options = {}) => {
      const { newPage = true, layout = "portrait" } = options;
      if (newPage) {
        doc.addPage({ size: "A4", layout, margin: 36 });
      }
      const destName = `sec_${id}`;
      if (typeof doc.addNamedDestination === "function") {
        doc.addNamedDestination(destName, "Fit");
      }
      const pageIdx = currentPageIndex();
      tocEntries.push({ id, destName, title, subtitle, pageNumber: pageIdx + 1 });

      try {
        if (doc.outline) {
          doc.outline.addItem(title);
        }
      } catch {
        // ignore outline errors in older pdfkit builds
      }

      doc
        .font("Helvetica-Bold")
        .fontSize(13)
        .fillColor("#1769aa")
        .text(title, doc.page.margins.left, doc.y);
      if (subtitle) {
        doc.font("Helvetica").fontSize(8.2).fillColor("#64748b").text(subtitle);
      }
      doc
        .moveTo(doc.page.margins.left, doc.y + 3)
        .lineTo(doc.page.width - doc.page.margins.right, doc.y + 3)
        .strokeColor("#cbd5e1")
        .lineWidth(0.8)
        .stroke();
      doc.y += 10;
      doc.font("Helvetica").fontSize(8.5).fillColor("#1e293b");
    };

    const drawTable = (columns, rows, opts = {}) => {
      const fontSize = opts.fontSize ?? 7.6;
      const headerFontSize = opts.headerFontSize ?? 7.8;
      const padX = opts.padX ?? 4;
      const padY = opts.padY ?? 4;
      const minRowHeight = opts.minRowHeight ?? 17;
      const startX = doc.page.margins.left;
      const availW = contentWidth();
      const totalWeight = columns.reduce((sum, c) => sum + (c.width || 1), 0);
      const colWidths = columns.map((c) => ((c.width || 1) / totalWeight) * availW);

      const drawHeader = () => {
        const y = doc.y;
        const headerH = 20;
        doc.save();
        doc.rect(startX, y, availW, headerH).fill("#1e3a5f");
        doc.restore();
        let x = startX;
        columns.forEach((col, i) => {
          doc
            .font("Helvetica-Bold")
            .fontSize(headerFontSize)
            .fillColor("#ffffff")
            .text(col.label, x + padX, y + 6, {
              width: Math.max(colWidths[i] - padX * 2, 10),
              align: col.align || "left",
              lineBreak: false,
              ellipsis: true,
            });
          x += colWidths[i];
        });
        doc.y = y + headerH;
      };

      if (!rows.length) {
        doc
          .font("Helvetica")
          .fontSize(8.8)
          .fillColor("#64748b")
          .text(opts.emptyText || "No records for this period.");
        return;
      }

      if (doc.y + 42 > bottomLimit()) {
        doc.addPage({ size: "A4", layout: opts.layout || "portrait", margin: 36 });
      }
      drawHeader();

      rows.forEach((row, rowIdx) => {
        // Measure required height
        let rowH = minRowHeight;
        columns.forEach((col, i) => {
          const cell = row[col.key];
          const text =
            cell && typeof cell === "object" && cell.label !== undefined
              ? String(cell.label)
              : String(cell ?? "—");
          doc
            .font(cell && typeof cell === "object" && cell.bold ? "Helvetica-Bold" : "Helvetica")
            .fontSize(fontSize);
          const h = doc.heightOfString(text, {
            width: Math.max(colWidths[i] - padX * 2, 10),
          });
          if (h + padY * 2 > rowH) rowH = Math.ceil(h + padY * 2);
        });
        rowH = Math.min(rowH, bottomLimit() - doc.page.margins.top - 30);

        if (doc.y + rowH > bottomLimit()) {
          doc.addPage({ size: "A4", layout: opts.layout || "portrait", margin: 36 });
          drawHeader();
        }

        const y = doc.y;
        doc.save();
        doc.rect(startX, y, availW, rowH).fill(rowIdx % 2 === 1 ? "#f8fafc" : "#ffffff");
        doc
          .moveTo(startX, y + rowH)
          .lineTo(startX + availW, y + rowH)
          .strokeColor("#e2e8f0")
          .lineWidth(0.5)
          .stroke();
        doc.restore();

        let x = startX;
        columns.forEach((col, i) => {
          const cell = row[col.key];
          const isObj = cell && typeof cell === "object" && !Array.isArray(cell);
          const text = isObj ? String(cell.label ?? "—") : String(cell ?? "—");
          const linkUrl = isObj && cell.link ? String(cell.link) : null;
          const color = linkUrl ? "#1769aa" : isObj && cell.color ? cell.color : "#1e293b";
          const font = (isObj && cell.bold) || linkUrl ? "Helvetica-Bold" : "Helvetica";
          const cellWidth = Math.max(colWidths[i] - padX * 2, 10);

          doc.font(font).fontSize(fontSize).fillColor(color);
          const textOpts = {
            width: cellWidth,
            height: rowH - padY,
            align: col.align || "left",
            ellipsis: true,
          };
          if (linkUrl) {
            textOpts.link = linkUrl;
            textOpts.underline = true;
          }
          doc.text(text, x + padX, y + padY, textOpts);
          x += colWidths[i];
        });

        doc.y = y + rowH;
      });
    };

    // --- PAGE 1: Cover, KPI Summary & Reserved TOC ---
    const tocPageIndex = 0;
    doc
      .font("Helvetica-Bold")
      .fontSize(20)
      .fillColor("#0f172a")
      .text("Monthly Closing / Audit Pack");
    doc
      .font("Helvetica")
      .fontSize(10)
      .fillColor("#475569")
      .text(
        `Period: ${data.monthLabel} (${data.monthStart} to ${data.monthEnd})  |  Location: ${data.locationName}`,
      );
    doc
      .fontSize(8.8)
      .fillColor("#64748b")
      .text(
        `Generated: ${new Date().toISOString().slice(0, 19).replace("T", " ")} UTC  |  Single unified PDF with Table of Contents & clickable proof links (valid for 7 days)`,
      );
    doc.moveDown(0.7);

    // Executive Summary named destination
    if (typeof doc.addNamedDestination === "function") {
      doc.addNamedDestination("sec_summary", "Fit");
    }
    tocEntries.push({
      id: "summary",
      destName: "sec_summary",
      title: "1. Executive Summary & KPIs",
      subtitle: `${data.monthLabel} · ${data.locationName}`,
      pageNumber: 1,
    });

    const s = data.summary;
    const kpis = [
      ["Total Spend", formatInr(s.totalSpend)],
      ["Cash / Online", `${formatInr(s.cashSpend)} / ${formatInr(s.onlineSpend)}`],
      ["Expenses Recorded", String(s.expenseCount)],
      ["Survivors Allocated", String(s.survivorCount)],
      [
        "Proof Links Available",
        `${proofIndex.filter((p) => p.status === "linked").length} / ${s.expenseCount}`,
      ],
      ["Diet Entries / Stock-Out", `${s.dietMealCount} meals / ${s.stockOutItemsCount} items`],
    ];
    const boxY = doc.y;
    const colW = contentWidth() / 3;
    kpis.forEach(([label, val], idx) => {
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      const x = doc.page.margins.left + col * colW;
      const y = boxY + row * 46;
      doc.roundedRect(x + 2, y, colW - 6, 39, 5).fillAndStroke("#f1f5f9", "#cbd5e1");
      doc
        .font("Helvetica")
        .fontSize(7.6)
        .fillColor("#64748b")
        .text(label, x + 9, y + 6, { width: colW - 20 });
      doc
        .font("Helvetica-Bold")
        .fontSize(9.8)
        .fillColor("#0f172a")
        .text(val, x + 9, y + 19, { width: colW - 20 });
    });
    doc.y = boxY + 104;

    // Reserve Table of Contents box on Page 1 (filled with exact page numbers & links at end)
    const tocHeadingY = doc.y;
    doc
      .font("Helvetica-Bold")
      .fontSize(13)
      .fillColor("#1769aa")
      .text("Table of Contents", doc.page.margins.left, tocHeadingY);
    doc
      .moveTo(doc.page.margins.left, doc.y + 3)
      .lineTo(doc.page.width - doc.page.margins.right, doc.y + 3)
      .strokeColor("#cbd5e1")
      .lineWidth(0.8)
      .stroke();
    const tocStartY = doc.y + 12;
    const tocRowH = 26;
    const tocBoxH = 7 * tocRowH + 14;
    doc.y = tocStartY + tocBoxH;

    // Brief guide card below TOC on page 1
    doc.moveDown(0.5);
    const guideY = doc.y;
    const guideW = contentWidth();
    const mealParts = Object.entries(s.mealCounts || {}).map(([m, cnt]) => `${m}: ${cnt}`);
    const guideLines = [
      `This unified Audit Pack replaces the previous separate PDF + multi-sheet Excel ZIP bundle.`,
      `• All expense rows, survivor allocations, diet chart entries, stock-out consumption, and proof links are included below.`,
      `• Click any section title in the Table of Contents above to jump directly to that section.`,
      `• Click "Open Proof" in the Expense Ledger or Proof Index to view/download the original bill PDF (links expire after 7 days).`,
    ];
    if (mealParts.length) guideLines.push(`• Diet meal mix: ${mealParts.join("  |  ")}`);
    if (!data.storageConfigured && s.proofsAttached > 0) {
      guideLines.push(
        `• Note: Object storage is not configured in this environment, so signed proof URLs could not be generated.`,
      );
    }

    doc
      .roundedRect(doc.page.margins.left, guideY, guideW, guideLines.length * 14 + 20, 5)
      .fillAndStroke("#f8fafc", "#e2e8f0");
    doc
      .font("Helvetica-Bold")
      .fontSize(8.8)
      .fillColor("#334155")
      .text("About This Report", doc.page.margins.left + 12, guideY + 9);
    let gy = guideY + 23;
    doc.font("Helvetica").fontSize(8.1).fillColor("#475569");
    for (const line of guideLines) {
      doc.text(line, doc.page.margins.left + 12, gy, { width: guideW - 24 });
      gy += 14;
    }


    renderAuditPackDetailSections({ registerSection, drawTable, data, proofIndex, proofUrlByExpenseId });

    // --- Back-fill Table of Contents on Page 1 with exact page numbers & internal links ---
    const range = doc.bufferedPageRange();
    const totalPages = range.count;

    doc.switchToPage(tocPageIndex);
    const left = doc.page.margins.left;
    const width = contentWidth();
    doc.roundedRect(left, tocStartY - 6, width, tocBoxH, 5).fillAndStroke("#ffffff", "#cbd5e1");

    tocEntries.forEach((entry, idx) => {
      const y = tocStartY + 4 + idx * tocRowH;
      const pageLabel = `Page ${entry.pageNumber}`;

      if (idx > 0) {
        doc
          .moveTo(left + 12, y - 5)
          .lineTo(left + width - 12, y - 5)
          .strokeColor("#f1f5f9")
          .lineWidth(0.6)
          .stroke();
      }

      doc
        .font("Helvetica-Bold")
        .fontSize(9.5)
        .fillColor("#1769aa")
        .text(entry.title, left + 14, y, { width: width - 110, lineBreak: false });

      if (entry.subtitle) {
        doc
          .font("Helvetica")
          .fontSize(7.4)
          .fillColor("#64748b")
          .text(entry.subtitle, left + 14, y + 11, { width: width - 110, lineBreak: false });
      }

      doc
        .font("Helvetica-Bold")
        .fontSize(9)
        .fillColor("#0f172a")
        .text(pageLabel, left + width - 86, y + 4, { width: 72, align: "right", lineBreak: false });

      if (typeof doc.goTo === "function") {
        doc.goTo(left + 8, y - 2, width - 16, tocRowH - 2, entry.destName);
      }
    });

    // --- Add consistent footer page numbers to every page ---
    for (let i = 0; i < totalPages; i += 1) {
      doc.switchToPage(range.start + i);
      const savedBottom = doc.page.margins.bottom;
      doc.page.margins.bottom = 0;
      const footerY = doc.page.height - 24;
      doc
        .font("Helvetica")
        .fontSize(7.5)
        .fillColor("#94a3b8")
        .text(
          `Audit Pack · ${data.monthLabel} · ${data.locationName}`,
          doc.page.margins.left,
          footerY,
          { lineBreak: false },
        );
      doc
        .font("Helvetica")
        .fontSize(7.5)
        .fillColor("#64748b")
        .text(`Page ${i + 1} of ${totalPages}`, doc.page.margins.left, footerY, {
          width: doc.page.width - doc.page.margins.left - doc.page.margins.right,
          align: "right",
          lineBreak: false,
        });
      doc.page.margins.bottom = savedBottom;
    }

    doc.end();
  });
}

export async function getAuditPackPreview({ month = "", locationId = "" } = {}) {
  const data = await fetchAuditData({ month, locationId });
  return {
    month: data.month,
    monthLabel: data.monthLabel,
    monthStart: data.monthStart,
    monthEnd: data.monthEnd,
    locationId: data.locationId,
    locationName: data.locationName,
    storageConfigured: data.storageConfigured,
    summary: data.summary,
    categoryBreakdown: data.categoryBreakdown,
    survivorBreakdown: data.survivorBreakdown,
    stockOutSummary: data.stockOutSummary.slice(0, 20),
  };
}

export async function generateAuditPackPdf({ month = "", locationId = "" } = {}) {
  const data = await fetchAuditData({ month, locationId });
  const { proofIndex, proofUrlByExpenseId, linkedProofs, linkErrors } = await resolveProofLinks(
    data.expenses,
    data.storageConfigured,
  );

  const buffer = await renderAuditPackPdf(data, proofIndex, proofUrlByExpenseId);
  const safeLoc = cleanLocationSlug(data.locationName);
  const filename = `audit-pack-${data.month}${safeLoc ? `-${safeLoc}` : ""}.pdf`;

  return {
    filename,
    buffer,
    stats: {
      ...data.summary,
      linkedProofs,
      linkErrors,
    },
  };
}

export async function generateAuditPackHtml({ month = "", locationId = "" } = {}) {
  const data = await fetchAuditData({ month, locationId });
  const { proofIndex, proofUrlByExpenseId, linkedProofs, linkErrors } = await resolveProofLinks(
    data.expenses,
    data.storageConfigured,
  );
  const html = buildAuditPackHtml(data, proofIndex, proofUrlByExpenseId);
  const safeLoc = cleanLocationSlug(data.locationName);
  const filename = `audit-pack-${data.month}${safeLoc ? `-${safeLoc}` : ""}.html`;
  return {
    filename,
    html,
    stats: {
      ...data.summary,
      linkedProofs,
      linkErrors,
    },
  };
}
