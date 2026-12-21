/**
 * @file backend/src/services/weeklyDietChartPdfService.js
 * @description Backend business-logic service for Weekly Diet Chart Pdf Service.
 * @exports buildWeeklyDietChartPdfInProcess, buildWeeklyDietChartPdf
 */

import PDFDocument from "pdfkit";
import { runPdfInWorker } from "./pdfWorkerPool.js";

const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MEAL_ORDER = ["Breakfast", "Lunch", "Evening Snacks", "Dinner"];

function formatShortDate(iso) {
  const [y, m, d] = String(iso).split("-").map(Number);
  if (!y || !m || !d) return String(iso || "");
  const dt = new Date(Date.UTC(y, m - 1, d, 12));
  const day = WEEKDAY_SHORT[dt.getUTCDay()];
  const month = new Intl.DateTimeFormat("en-IN", {
    month: "short",
    timeZone: "UTC",
  }).format(dt);
  return `${day}, ${String(d).padStart(2, "0")} ${month}`;
}

function formatServings(val) {
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return "";
  const rounded = Math.round(num * 100) / 100;
  return Number.isInteger(rounded) ? `${rounded} srv` : `${rounded} srv`;
}

function formatGeneratedAtIndia() {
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

export async function buildWeeklyDietChartPdfInProcess({
  weekStart,
  weekEnd,
  weekDates = [],
  locationName = "All locations",
  entries = [],
}) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      layout: "landscape",
      margin: 28,
      bufferPages: true,
    });

    const chunks = [];
    doc.on("data", (c) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const pageWidth = doc.page.width;
    const pageHeight = doc.page.height;
    const margin = 28;
    const contentWidth = pageWidth - margin * 2;
    const bottomLimit = pageHeight - margin - 22;

    // Group entries by date -> meal -> list
    const byDateMeal = new Map();
    const plannedDays = new Set();
    for (const entry of entries) {
      const d = String(entry.date || "").slice(0, 10);
      const m = String(entry.meal || "");
      if (!d || !MEAL_ORDER.includes(m)) continue;
      plannedDays.add(d);
      const key = `${d}__${m}`;
      if (!byDateMeal.has(key)) byDateMeal.set(key, []);
      byDateMeal.get(key).push(entry);
    }

    const drawHeader = () => {
      doc
        .fillColor("#0f172a")
        .font("Helvetica-Bold")
        .fontSize(15)
        .text("Weekly Diet Chart List (Sunday – Saturday)", margin, margin, {
          width: contentWidth * 0.68,
        });

      doc
        .fillColor("#475569")
        .font("Helvetica")
        .fontSize(9)
        .text(
          `Week: ${weekStart} to ${weekEnd}   |   Location: ${locationName}   |   ${entries.length} recipe${entries.length === 1 ? "" : "s"} across ${plannedDays.size} day${plannedDays.size === 1 ? "" : "s"}`,
          margin,
          margin + 20,
          { width: contentWidth * 0.72 },
        );

      doc
        .fillColor("#64748b")
        .font("Helvetica")
        .fontSize(8.5)
        .text(`Generated: ${formatGeneratedAtIndia()} IST`, margin, margin + 4, {
          width: contentWidth,
          align: "right",
        });

      doc
        .moveTo(margin, margin + 37)
        .lineTo(margin + contentWidth, margin + 37)
        .lineWidth(0.8)
        .strokeColor("#cbd5e1")
        .stroke();

      return margin + 45;
    };

    // Column widths: Date (92) + 4 Meals (remaining split equally)
    const dateColWidth = 94;
    const mealColWidth = (contentWidth - dateColWidth) / MEAL_ORDER.length;
    const columns = [
      { key: "date", label: "Day / Date", width: dateColWidth },
      ...MEAL_ORDER.map((m) => ({ key: m, label: m, width: mealColWidth })),
    ];

    const drawTableHeader = (y) => {
      const headerHeight = 22;
      doc.rect(margin, y, contentWidth, headerHeight).fill("#1e3a8a");
      let x = margin;
      doc.fillColor("#ffffff").font("Helvetica-Bold").fontSize(9.5);
      for (const col of columns) {
        doc.text(col.label, x + 6, y + 6, {
          width: col.width - 12,
          align: col.key === "date" ? "left" : "left",
        });
        x += col.width;
      }
      return y + headerHeight;
    };

    let y = drawHeader();
    y = drawTableHeader(y);

    for (let rowIdx = 0; rowIdx < weekDates.length; rowIdx += 1) {
      const isoDate = weekDates[rowIdx];
      const dateLabel = formatShortDate(isoDate);

      // Build formatted text per meal cell
      const cellTexts = [dateLabel];
      for (const meal of MEAL_ORDER) {
        const list = byDateMeal.get(`${isoDate}__${meal}`) || [];
        if (!list.length) {
          cellTexts.push("—");
        } else {
          const lines = list.map((item) => {
            const name = String(item?.recipe?.name || "Recipe").trim();
            const srv = formatServings(item?.servings);
            return srv ? `• ${name} (${srv})` : `• ${name}`;
          });
          cellTexts.push(lines.join("\n"));
        }
      }

      // Compute required row height
      let maxCellHeight = 28;
      doc.font("Helvetica").fontSize(8.2);
      for (let c = 0; c < columns.length; c += 1) {
        doc.font(c === 0 ? "Helvetica-Bold" : "Helvetica").fontSize(c === 0 ? 8.8 : 8.2);
        const h = doc.heightOfString(cellTexts[c], {
          width: columns[c].width - 12,
          lineGap: 1.5,
        });
        if (h + 12 > maxCellHeight) maxCellHeight = h + 12;
      }

      if (y + maxCellHeight > bottomLimit) {
        doc.addPage();
        y = drawHeader();
        y = drawTableHeader(y);
      }

      // Row background
      if (rowIdx % 2 === 1) {
        doc.rect(margin, y, contentWidth, maxCellHeight).fill("#f8fafc");
      }

      // Cell borders and text
      let x = margin;
      for (let c = 0; c < columns.length; c += 1) {
        const col = columns[c];
        doc.rect(x, y, col.width, maxCellHeight).lineWidth(0.5).strokeColor("#cbd5e1").stroke();

        const isEmptyMeal = c > 0 && cellTexts[c] === "—";
        doc
          .fillColor(isEmptyMeal ? "#94a3b8" : c === 0 ? "#0f172a" : "#1e293b")
          .font(c === 0 ? "Helvetica-Bold" : "Helvetica")
          .fontSize(c === 0 ? 8.8 : 8.2)
          .text(cellTexts[c], x + 6, y + 6, {
            width: col.width - 12,
            lineGap: 1.5,
          });
        x += col.width;
      }

      y += maxCellHeight;
    }

    // Page footer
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
          pageHeight - margin - 12,
          { width: contentWidth, align: "center" },
        );
    }

    doc.end();
  });
}

export async function buildWeeklyDietChartPdf(params) {
  return runPdfInWorker("weekly-diet-chart", params);
}
