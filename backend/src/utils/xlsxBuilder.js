/**
 * @file backend/src/utils/xlsxBuilder.js
 * @description Backend utility helpers for Xlsx Builder.
 * @exports buildXlsxBuffer
 */

import { buildZipBuffer } from "./zipBuilder.js";

function xmlEscape(val) {
  return (
    String(val ?? "")
      // Strip characters disallowed in XML 1.0
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;")
  );
}

function colLetters(idxZeroBased) {
  let n = idxZeroBased + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function sanitizeSheetName(name, fallbackIndex) {
  const cleaned = String(name || `Sheet${fallbackIndex}`)
    .replace(/[:\\/?*[\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 31);
  return cleaned || `Sheet${fallbackIndex}`;
}

function buildWorksheetXml({ headers = [], rows = [] }) {
  const allColWidths = headers.map((h) => String(h ?? "").length + 4);
  const rowXmlParts = [];

  // Row 1: Styled header row (style index 1 = bold white on theme blue #1769AA)
  if (headers.length > 0) {
    const headerCells = headers.map((h, ci) => {
      const ref = `${colLetters(ci)}1`;
      return `<c r="${ref}" s="1" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(h)}</t></is></c>`;
    });
    rowXmlParts.push(`<row r="1" ht="22" customHeight="1">${headerCells.join("")}</row>`);
  }

  // Data rows
  rows.forEach((row, ri) => {
    const excelRow = ri + (headers.length > 0 ? 2 : 1);
    const cells = [];
    for (let ci = 0; ci < headers.length; ci++) {
      const val = Array.isArray(row) ? row[ci] : undefined;
      const ref = `${colLetters(ci)}${excelRow}`;
      if (val === null || val === undefined || val === "") {
        continue;
      }
      if (typeof val === "number" && Number.isFinite(val)) {
        const sIdx = Number.isInteger(val) ? 0 : 2;
        cells.push(`<c r="${ref}" s="${sIdx}" t="n"><v>${val}</v></c>`);
        allColWidths[ci] = Math.max(allColWidths[ci], String(val).length + 4);
      } else {
        const str = String(val);
        cells.push(
          `<c r="${ref}" s="0" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(str)}</t></is></c>`,
        );
        allColWidths[ci] = Math.max(allColWidths[ci], Math.min(45, str.length + 3));
      }
    }
    rowXmlParts.push(`<row r="${excelRow}">${cells.join("")}</row>`);
  });

  const colsXml = allColWidths
    .map((w, ci) => {
      const width = Math.max(10, Math.min(45, w));
      return `<col min="${ci + 1}" max="${ci + 1}" width="${width}" customWidth="1"/>`;
    })
    .join("");

  const sheetViews =
    headers.length > 0
      ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
      : `<sheetViews><sheetView workbookViewId="0"/></sheetViews>`;

  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    sheetViews +
    `<cols>${colsXml}</cols>` +
    `<sheetData>${rowXmlParts.join("")}</sheetData>` +
    `</worksheet>`
  );
}

const STYLES_XML =
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
  `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
  `<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00"/></numFmts>` +
  `<fonts count="2">` +
  `<font><sz val="11"/><name val="Calibri"/></font>` +
  `<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>` +
  `</fonts>` +
  `<fills count="3">` +
  `<fill><patternFill patternType="none"/></fill>` +
  `<fill><patternFill patternType="gray125"/></fill>` +
  `<fill><patternFill patternType="solid"><fgColor rgb="FF1769AA"/><bgColor indexed="64"/></patternFill></fill>` +
  `</fills>` +
  `<borders count="2">` +
  `<border><left/><right/><top/><bottom/><diagonal/></border>` +
  `<border><left/><right/><top/><bottom style="thin"><color rgb="FF0F4C81"/></bottom><diagonal/></border>` +
  `</borders>` +
  `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
  `<cellXfs count="3">` +
  `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
  `<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>` +
  `<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>` +
  `</cellXfs>` +
  `</styleSheet>`;

/**
 * Generates a valid multi-sheet Excel (.xlsx) Buffer with zero external dependencies.
 * sheets: Array<{ name: string, headers: string[], rows: Array<Array<any>> }>
 */
export function buildXlsxBuffer(sheets = []) {
  const safeSheets = (
    Array.isArray(sheets) && sheets.length ? sheets : [{ name: "Sheet1", headers: [], rows: [] }]
  ).map((s, i) => ({
    name: sanitizeSheetName(s.name, i + 1),
    headers: Array.isArray(s.headers) ? s.headers : [],
    rows: Array.isArray(s.rows) ? s.rows : [],
  }));

  // Deduplicate sheet names
  const used = new Set();
  for (const s of safeSheets) {
    let candidate = s.name;
    let n = 2;
    while (used.has(candidate.toLowerCase())) {
      const suffix = ` (${n++})`;
      candidate = `${s.name.slice(0, 31 - suffix.length)}${suffix}`;
    }
    used.add(candidate.toLowerCase());
    s.name = candidate;
  }

  const contentTypesOverrides = safeSheets
    .map(
      (_, i) =>
        `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    )
    .join("");

  const contentTypesXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
    `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
    contentTypesOverrides +
    `</Types>`;

  const rootRelsXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
    `</Relationships>`;

  const workbookSheetsXml = safeSheets
    .map((s, i) => `<sheet name="${xmlEscape(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
    .join("");

  const workbookXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<sheets>${workbookSheetsXml}</sheets>` +
    `</workbook>`;

  const workbookRelsParts = safeSheets.map(
    (_, i) =>
      `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
  );
  workbookRelsParts.push(
    `<Relationship Id="rId${safeSheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`,
  );
  const workbookRelsXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    workbookRelsParts.join("") +
    `</Relationships>`;

  const entries = [
    { name: "[Content_Types].xml", data: contentTypesXml },
    { name: "_rels/.rels", data: rootRelsXml },
    { name: "xl/workbook.xml", data: workbookXml },
    { name: "xl/_rels/workbook.xml.rels", data: workbookRelsXml },
    { name: "xl/styles.xml", data: STYLES_XML },
    ...safeSheets.map((s, i) => ({
      name: `xl/worksheets/sheet${i + 1}.xml`,
      data: buildWorksheetXml(s),
    })),
  ];

  return buildZipBuffer(entries);
}
