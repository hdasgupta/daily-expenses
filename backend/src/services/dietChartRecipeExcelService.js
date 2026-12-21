/**
 * @file backend/src/services/dietChartRecipeExcelService.js
 * @description Builds a formatted Excel workbook listing diet chart recipes across a date period with dates as rows (merged vertically when a meal timing has multiple recipes) and diet timings as columns, omitting blank spacer rows, empty dates, and empty meal columns.
 * @exports MEAL_TIMINGS, enumerateDateRange, buildDietChartRecipeExcel
 */

export const MEAL_TIMINGS = ["Breakfast", "Lunch", "Evening Snacks", "Dinner"];

const HEADER_FILL = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1769AA" } };
const TITLE_FILL = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0E4F84" } };
const SUBTITLE_FILL = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE3F0FB" } };
const BAND_FILL_BASE = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFFFF" } };
const BAND_FILL_ALT = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEBF4FD" } };
const DATE_FILL_BASE = { type: "pattern", pattern: "solid", fgColor: { argb: "FFDCEBFA" } };
const DATE_FILL_ALT = { type: "pattern", pattern: "solid", fgColor: { argb: "FFC5E0F7" } };
const HOLIDAY_ROW_FILL = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFF0F0" } };
const HOLIDAY_DATE_FILL = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFADBD8" } };
const HOLIDAY_DATE_TEXT = { argb: "FF9B1C1C" };
const HOLIDAY_ROW_TEXT = { argb: "FF7F1D1D" };
const NORMAL_TEXT = { argb: "FF19344D" };
const FOOTER_FILL = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE3F0FB" } };

const THIN_LINE = { style: "thin", color: { argb: "FFD6E4EF" } };
const GROUP_BORDER = { style: "medium", color: { argb: "FF8FB2CF" } };

function parseIsoUtc(iso) {
  const [y, m, d] = String(iso || "")
    .slice(0, 10)
    .split("-")
    .map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function enumerateDateRange(startDate, endDate) {
  const dates = [];
  const cursor = parseIsoUtc(startDate);
  const end = parseIsoUtc(endDate);
  while (cursor <= end) {
    dates.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}

function formatDisplayDate(iso) {
  const date = parseIsoUtc(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const formatted = new Intl.DateTimeFormat("en-IN", {
    timeZone: "UTC",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
  const weekday = new Intl.DateTimeFormat("en-IN", {
    timeZone: "UTC",
    weekday: "short",
  }).format(date);
  return `${formatted}\n(${weekday})`;
}

function formatPlainDate(iso) {
  const date = parseIsoUtc(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "UTC",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

function extractRecipeName(entry) {
  const raw = entry?.recipe?.name || entry?.recipeName || entry?.name || "";
  return String(raw).trim() || "Recipe";
}

function isSundayIso(iso) {
  const date = parseIsoUtc(iso);
  return !Number.isNaN(date.getTime()) && date.getUTCDay() === 0;
}

export async function buildDietChartRecipeExcel({
  startDate,
  endDate,
  locationName = "All locations",
  entries = [],
  holidays = [],
}) {
  const holidayMap = new Map();
  for (const h of holidays || []) {
    const hDate = String(h?.holidayDate || h?.holiday_date || h?.date || "").slice(0, 10);
    if (hDate) {
      holidayMap.set(hDate, String(h?.name || "Holiday").trim() || "Holiday");
    }
  }
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Daily Expenses";
  workbook.created = new Date();

  const sheet = workbook.addWorksheet("Recipe List", {
    views: [{ state: "frozen", xSplit: 1, ySplit: 3 }],
    pageSetup: {
      orientation: "landscape",
      paperSize: 9,
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.25, footer: 0.25 },
    },
  });

  // Group only dates that actually have scheduled recipes (no blank date rows)
  const grouped = new Map();
  let totalRecipes = 0;
  const mealTotals = {
    Breakfast: 0,
    Lunch: 0,
    "Evening Snacks": 0,
    Dinner: 0,
  };

  for (const entry of entries) {
    const iso = String(entry?.date || "").slice(0, 10);
    const meal = String(entry?.meal || "").trim();
    if (!iso || !MEAL_TIMINGS.includes(meal)) continue;
    if (!grouped.has(iso)) {
      grouped.set(iso, {
        Breakfast: [],
        Lunch: [],
        "Evening Snacks": [],
        Dinner: [],
      });
    }
    const name = extractRecipeName(entry);
    grouped.get(iso)[meal].push(name);
    mealTotals[meal] += 1;
    totalRecipes += 1;
  }

  // Keep only meal timing columns that have at least one recipe (no blank columns)
  const activeTimings = MEAL_TIMINGS.filter((meal) => mealTotals[meal] > 0);
  const columnsToRender = activeTimings.length ? activeTimings : MEAL_TIMINGS;
  const orderedDates = [...grouped.keys()].sort();
  const lastCol = 1 + columnsToRender.length;

  // Title banner (Row 1)
  sheet.mergeCells(1, 1, 1, lastCol);
  const titleCell = sheet.getCell(1, 1);
  titleCell.value = "Diet Chart — Recipe List";
  titleCell.font = { name: "Calibri", size: 15, bold: true, color: { argb: "FFFFFFFF" } };
  titleCell.fill = TITLE_FILL;
  titleCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  sheet.getRow(1).height = 30;

  // Subtitle / metadata (Row 2)
  sheet.mergeCells(2, 1, 2, lastCol);
  const metaCell = sheet.getCell(2, 1);
  metaCell.value = `Period: ${formatPlainDate(startDate)} to ${formatPlainDate(endDate)}   |   Location: ${locationName}   |   Days: ${orderedDates.length}   |   Total Scheduled Recipes: ${totalRecipes}`;
  metaCell.font = { name: "Calibri", size: 10, italic: true, color: { argb: "FF19344D" } };
  metaCell.fill = SUBTITLE_FILL;
  metaCell.alignment = { vertical: "middle", horizontal: "left", indent: 1, wrapText: true };
  sheet.getRow(2).height = 22;

  // Table header directly on Row 3 (no blank spacer row)
  const headerValues = ["Date", ...columnsToRender];
  const headerRow = sheet.getRow(3);
  headerRow.height = 26;
  headerValues.forEach((label, idx) => {
    const cell = headerRow.getCell(idx + 1);
    cell.value = label;
    cell.font = { name: "Calibri", size: 11, bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = HEADER_FILL;
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.border = {
      top: GROUP_BORDER,
      left: THIN_LINE,
      right: THIN_LINE,
      bottom: GROUP_BORDER,
    };
  });

  const colMaxLen = columnsToRender.map((m) => m.length + 4);
  let currentRow = 4;

  if (orderedDates.length === 0) {
    sheet.mergeCells(currentRow, 1, currentRow, lastCol);
    const emptyCell = sheet.getCell(currentRow, 1);
    emptyCell.value = "No recipes scheduled for this period.";
    emptyCell.font = { name: "Calibri", size: 10, italic: true, color: { argb: "FF668198" } };
    emptyCell.fill = BAND_FILL_BASE;
    emptyCell.alignment = { vertical: "middle", horizontal: "center" };
    emptyCell.border = {
      top: GROUP_BORDER,
      bottom: GROUP_BORDER,
      left: GROUP_BORDER,
      right: GROUP_BORDER,
    };
    sheet.getRow(currentRow).height = 28;
    currentRow += 1;
  } else {
    orderedDates.forEach((iso, dateIndex) => {
      const bucket = grouped.get(iso);
      const maxItems = Math.max(1, ...columnsToRender.map((meal) => bucket[meal].length));
      const startRow = currentRow;
      const endRow = currentRow + maxItems - 1;
      const holidayName = holidayMap.get(iso) || "";
      const isSpecialRed = Boolean(holidayName) || isSundayIso(iso);
      const isAlt = dateIndex % 2 === 1;
      const rowFill = isSpecialRed ? HOLIDAY_ROW_FILL : isAlt ? BAND_FILL_ALT : BAND_FILL_BASE;
      const dateFill = isSpecialRed ? HOLIDAY_DATE_FILL : isAlt ? DATE_FILL_ALT : DATE_FILL_BASE;
      const dateTextColor = isSpecialRed ? HOLIDAY_DATE_TEXT : NORMAL_TEXT;
      const rowTextColor = isSpecialRed ? HOLIDAY_ROW_TEXT : NORMAL_TEXT;
      const baseDateLabel = formatDisplayDate(iso);
      const dateLabel = holidayName ? `${baseDateLabel}\n${holidayName}` : baseDateLabel;

      for (let i = 0; i < maxItems; i += 1) {
        const row = sheet.getRow(currentRow);
        const isLastInGroup = i === maxItems - 1;
        const isFirstInGroup = i === 0;

        const dateCell = row.getCell(1);
        if (isFirstInGroup) {
          dateCell.value = dateLabel;
        }
        dateCell.font = { name: "Calibri", size: 10, bold: true, color: dateTextColor };
        dateCell.fill = dateFill;
        dateCell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
        dateCell.border = {
          top: isFirstInGroup ? GROUP_BORDER : THIN_LINE,
          bottom: isLastInGroup ? GROUP_BORDER : THIN_LINE,
          left: GROUP_BORDER,
          right: THIN_LINE,
        };

        let lineEstimate = 1;
        columnsToRender.forEach((meal, mealIdx) => {
          const recipeName = bucket[meal][i] || "";
          if (recipeName.length > colMaxLen[mealIdx]) {
            colMaxLen[mealIdx] = recipeName.length;
          }
          const cell = row.getCell(mealIdx + 2);
          cell.value = recipeName;
          cell.font = { name: "Calibri", size: 10, color: rowTextColor };
          cell.fill = rowFill;
          cell.alignment = { vertical: "middle", horizontal: "left", wrapText: true, indent: 1 };
          cell.border = {
            top: isFirstInGroup ? GROUP_BORDER : THIN_LINE,
            bottom: isLastInGroup ? GROUP_BORDER : THIN_LINE,
            left: THIN_LINE,
            right: mealIdx === columnsToRender.length - 1 ? GROUP_BORDER : THIN_LINE,
          };
          if (recipeName.length > 34) {
            lineEstimate = Math.max(lineEstimate, Math.ceil(recipeName.length / 34));
          }
        });

        const baseHeight = maxItems === 1 ? (holidayName ? 44 : 32) : 22;
        row.height = Math.max(baseHeight, lineEstimate * 16 + 6);
        currentRow += 1;
      }

      if (endRow > startRow) {
        sheet.mergeCells(startRow, 1, endRow, 1);
        const mergedDateCell = sheet.getCell(startRow, 1);
        mergedDateCell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
        mergedDateCell.border = {
          top: GROUP_BORDER,
          bottom: GROUP_BORDER,
          left: GROUP_BORDER,
          right: THIN_LINE,
        };
      }
    });
  }

  // Footer totals row
  const footerRow = sheet.getRow(currentRow);
  footerRow.height = 24;
  const totalLabelCell = footerRow.getCell(1);
  totalLabelCell.value = `Total (${totalRecipes})`;
  totalLabelCell.font = { name: "Calibri", size: 10, bold: true, color: { argb: "FF0E4F84" } };
  totalLabelCell.fill = FOOTER_FILL;
  totalLabelCell.alignment = { vertical: "middle", horizontal: "center" };
  totalLabelCell.border = {
    top: GROUP_BORDER,
    bottom: GROUP_BORDER,
    left: GROUP_BORDER,
    right: THIN_LINE,
  };

  columnsToRender.forEach((meal, mealIdx) => {
    const cell = footerRow.getCell(mealIdx + 2);
    cell.value = mealTotals[meal];
    cell.numFmt = "#,##0";
    cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: "FF0E4F84" } };
    cell.fill = FOOTER_FILL;
    cell.alignment = { vertical: "middle", horizontal: "center" };
    cell.border = {
      top: GROUP_BORDER,
      bottom: GROUP_BORDER,
      left: THIN_LINE,
      right: mealIdx === columnsToRender.length - 1 ? GROUP_BORDER : THIN_LINE,
    };
  });

  // Column widths (strictly A..lastCol, no extra empty columns)
  sheet.getColumn(1).width = 21;
  columnsToRender.forEach((_, idx) => {
    const width = Math.min(44, Math.max(26, Math.round(colMaxLen[idx] * 1.15) + 4));
    sheet.getColumn(idx + 2).width = width;
  });

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}
