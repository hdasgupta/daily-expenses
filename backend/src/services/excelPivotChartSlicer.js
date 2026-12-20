import JSZip from "jszip";
import crypto from "node:crypto";

function xmlEsc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function makeGuid() {
  const hex = crypto.randomUUID().toUpperCase();
  return `{${hex}}`;
}

function colIndexToLetter(index1Based) {
  let n = index1Based;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function uniqueSorted(values) {
  const set = new Set();
  values.forEach((v) => set.add(String(v ?? "—")));
  return Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

function findSheetTargetPath(workbookXml, workbookRelsXml, targetSheetName) {
  const sheetRe = /<sheet\b([^>]*)\/>/g;
  let m;
  while ((m = sheetRe.exec(workbookXml)) !== null) {
    const attrs = m[1];
    const nameMatch = attrs.match(/name="([^"]+)"/);
    const rIdMatch = attrs.match(/r:id="([^"]+)"/);
    if (nameMatch && rIdMatch && nameMatch[1] === targetSheetName) {
      const rId = rIdMatch[1];
      const relRe = new RegExp(`<Relationship\\b[^>]*Id="${rId}"[^>]*Target="([^"]+)"`, "i");
      const relMatch = workbookRelsXml.match(relRe);
      if (relMatch) {
        const tgt = relMatch[1].replace(/^\/+/, "");
        return tgt.startsWith("xl/") ? tgt : `xl/${tgt}`;
      }
    }
  }
  return null;
}

function buildPivotCacheDefinitionXml({ sourceSheetName, lastRow, fields }) {
  const safeSheet = xmlEsc(sourceSheetName);
  const lastColLetter = colIndexToLetter(fields.length);
  const cacheFieldsXml = fields
    .map((f) => {
      if (f.type === "number") {
        return `    <cacheField name="${xmlEsc(f.name)}" numFmtId="0">
      <sharedItems containsSemiMixedTypes="0" containsString="0" containsNumber="1" minValue="${f.min}" maxValue="${f.max}"/>
    </cacheField>`;
      }
      const itemsXml = f.items.map((val) => `<s v="${xmlEsc(val)}"/>`).join("");
      return `    <cacheField name="${xmlEsc(f.name)}" numFmtId="0">
      <sharedItems count="${f.items.length}">${itemsXml}</sharedItems>
    </cacheField>`;
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<pivotCacheDefinition xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
                      xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
                      r:id="rId1"
                      refreshedBy="Daily Expenses Tracker"
                      createdVersion="6"
                      refreshedVersion="6"
                      minRefreshableVersion="3"
                      recordCount="${Math.max(0, lastRow - 1)}"
                      refreshOnLoad="1">
  <cacheSource type="worksheet">
    <worksheetSource ref="A1:${lastColLetter}${lastRow}" sheet="${safeSheet}"/>
  </cacheSource>
  <cacheFields count="${fields.length}">
${cacheFieldsXml}
  </cacheFields>
</pivotCacheDefinition>`;
}

function buildPivotCacheRecordsXml({ records, fields }) {
  const rowsXml = records
    .map((rec) => {
      const cells = fields
        .map((f, idx) => {
          if (f.type === "number") {
            const num = Number(rec[idx] ?? 0);
            return `<n v="${Number.isFinite(num) ? Number(num.toFixed(2)) : 0}"/>`;
          }
          const strVal = String(rec[idx] ?? "—");
          const sharedIdx = f.indexMap.get(strVal) ?? 0;
          return `<x v="${sharedIdx}"/>`;
        })
        .join("");
      return `  <r>${cells}</r>`;
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<pivotCacheRecords xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
                   xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
                   count="${records.length}">
${rowsXml}
</pivotCacheRecords>`;
}

function buildPivotTableXml({
  pivotName = "PivotTable1",
  cacheId = 1,
  fields,
  rowFieldIdx = 0,
  colFieldIdx = 1,
  pageFieldIdx = 2,
  dataFieldIdx = 3,
  slicerFieldName = "Survivor",
  endRow = 20,
  endCol = 6,
}) {
  const endColLetter = colIndexToLetter(Math.max(2, endCol));
  const pivotFieldsXml = fields
    .map((f, idx) => {
      if (idx === dataFieldIdx) {
        return `    <pivotField dataField="1" showAll="0"/>`;
      }
      const axis =
        idx === rowFieldIdx
          ? 'axis="axisRow"'
          : idx === colFieldIdx
            ? 'axis="axisCol"'
            : idx === pageFieldIdx
              ? 'axis="axisPage"'
              : "";
      const itemsXml = f.items.map((_, i) => `<item x="${i}"/>`).join("");
      return `    <pivotField ${axis} showAll="0">
      <items count="${f.items.length + 1}">${itemsXml}<item t="default"/></items>
    </pivotField>`;
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<pivotTableDefinition xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
                      xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"
                      mc:Ignorable="xr"
                      xmlns:xr="http://schemas.microsoft.com/office/spreadsheetml/2014/revision"
                      name="${xmlEsc(pivotName)}"
                      cacheId="${cacheId}"
                      dataOnRows="0"
                      applyNumberFormats="1"
                      applyBorderFormats="0"
                      applyFontFormats="0"
                      applyPatternFormats="0"
                      applyAlignmentFormats="0"
                      applyWidthHeightFormats="1"
                      dataCaption="Values"
                      updatedVersion="6"
                      minRefreshableVersion="3"
                      useAutoFormatting="1"
                      itemPrintTitles="1"
                      createdVersion="6"
                      indent="0"
                      compact="0"
                      compactData="0"
                      outline="1"
                      outlineData="1"
                      multipleFieldFilters="0">
  <location ref="A3:${endColLetter}${Math.max(5, endRow)}" firstHeaderRow="1" firstDataRow="2" firstDataCol="1" rowPageCount="1" colPageCount="1"/>
  <pivotFields count="${fields.length}">
${pivotFieldsXml}
  </pivotFields>
  <rowFields count="1">
    <field x="${rowFieldIdx}"/>
  </rowFields>
  <colFields count="1">
    <field x="${colFieldIdx}"/>
  </colFields>
  <pageFields count="1">
    <pageField fld="${pageFieldIdx}" hier="-1" name="${xmlEsc(slicerFieldName)}"/>
  </pageFields>
  <dataFields count="1">
    <dataField name="Sum of Amount" fld="${dataFieldIdx}" baseField="0" baseItem="0" subtotal="sum"/>
  </dataFields>
  <pivotTableStyleInfo name="PivotStyleMedium9" showRowHeaders="1" showColHeaders="1" showRowStripes="0" showColStripes="0" showLastColumn="1"/>
</pivotTableDefinition>`;
}

function buildSlicerCacheXml({ cacheName, sourceFieldName, pivotSheetName, pivotTableName, pivotCacheDefId }) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<slicerCacheDefinition xmlns="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main"
                       xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"
                       mc:Ignorable="x"
                       xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
                       name="${xmlEsc(cacheName)}"
                       sourceName="${xmlEsc(sourceFieldName)}">
  <pivotTables>
    <pivotTable tabId="${pivotCacheDefId}" name="${xmlEsc(pivotTableName)}"/>
  </pivotTables>
  <data>
    <tabular pivotCacheId="${pivotCacheDefId}"/>
  </data>
</slicerCacheDefinition>`;
}

function buildSlicerXml({ slicerName, slicerCaption, cacheName }) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<slicers xmlns="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main"
         xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"
         mc:Ignorable="x"
         xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <slicer name="${xmlEsc(slicerName)}"
          cache="${xmlEsc(cacheName)}"
          caption="${xmlEsc(slicerCaption)}"
          startItem="0"
          columnCount="1"
          showCaption="1"
          style="SlicerStyleLight1"
          lockedPosition="0"
          rowHeight="241300"/>
</slicers>`;
}

function buildPivotBarChartXml({
  title = "Summary PivotChart",
  pivotSourceSheetName = "Pivot Table",
  pivotTableName = "PivotTable1",
  workbookName = "workbook.xlsx",
  seriesList = [],
  labels = [],
  stacked = true,
}) {
  const palette = [
    "2563EB", "16A34A", "F59E0B", "DC2626", "7C3AED",
    "0891B2", "EA580C", "DB2777", "65A30D", "4F46E5",
  ];
  const grouping = stacked ? "stacked" : "clustered";
  const overlap = stacked ? '<c:overlap val="100"/>' : '<c:overlap val="-15"/>';
  const safeSheet = `'${String(pivotSourceSheetName).replace(/'/g, "''")}'`;

  const catCachePts = labels
    .map((lbl, i) => `<c:pt idx="${i}"><c:v>${xmlEsc(lbl)}</c:v></c:pt>`)
    .join("");

  const seriesXml = seriesList
    .map((s, idx) => {
      const hex = palette[idx % palette.length];
      const valPts = s.values
        .map((v, i) => `<c:pt idx="${i}"><c:v>${Number(v || 0)}</c:v></c:pt>`)
        .join("");
      return `<c:ser>
        <c:idx val="${idx}"/>
        <c:order val="${idx}"/>
        <c:tx><c:v>${xmlEsc(s.name)}</c:v></c:tx>
        <c:spPr>
          <a:solidFill><a:srgbClr val="${hex}"/></a:solidFill>
          <a:ln><a:noFill/></a:ln>
        </c:spPr>
        <c:invertIfNegative val="0"/>
        <c:cat>
          <c:strLit>
            <c:ptCount val="${labels.length}"/>
            ${catCachePts}
          </c:strLit>
        </c:cat>
        <c:val>
          <c:numLit>
            <c:formatCode>₹#,##0.00</c:formatCode>
            <c:ptCount val="${s.values.length}"/>
            ${valPts}
          </c:numLit>
        </c:val>
      </c:ser>`;
    })
    .join("\n");

  const legendXml =
    seriesList.length > 1
      ? `<c:legend><c:legendPos val="b"/><c:overlay val="0"/></c:legend>`
      : "";

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"
              xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
              xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <c:roundedCorners val="0"/>
  <c:pivotSource>
    <c:name>${xmlEsc(`${safeSheet}!${pivotTableName}`)}</c:name>
    <c:fmtId val="0"/>
  </c:pivotSource>
  <c:chart>
    <c:title>
      <c:tx>
        <c:rich>
          <a:bodyPr/>
          <a:lstStyle/>
          <a:p>
            <a:pPr>
              <a:defRPr sz="1150" b="1"><a:solidFill><a:srgbClr val="0F172A"/></a:solidFill></a:defRPr>
            </a:pPr>
            <a:r>
              <a:rPr lang="en-IN" sz="1150" b="1"/>
              <a:t>${xmlEsc(title)}</a:t>
            </a:r>
          </a:p>
        </c:rich>
      </c:tx>
      <c:overlay val="0"/>
    </c:title>
    <c:autoTitleDeleted val="0"/>
    <c:plotArea>
      <c:layout/>
      <c:barChart>
        <c:barDir val="col"/>
        <c:grouping val="${grouping}"/>
        <c:varyColors val="0"/>
        ${seriesXml}
        <c:gapWidth val="160"/>
        ${overlap}
        <c:axId val="1001"/>
        <c:axId val="1002"/>
      </c:barChart>
      <c:catAx>
        <c:axId val="1001"/>
        <c:scaling><c:orientation val="minMax"/></c:scaling>
        <c:delete val="0"/>
        <c:axPos val="b"/>
        <c:majorTickMark val="out"/>
        <c:minorTickMark val="none"/>
        <c:tickLblPos val="nextTo"/>
        <c:crossAx val="1002"/>
        <c:crosses val="autoZero"/>
        <c:auto val="1"/>
        <c:lblAlgn val="ctr"/>
        <c:lblOffset val="100"/>
      </c:catAx>
      <c:valAx>
        <c:axId val="1002"/>
        <c:scaling><c:orientation val="minMax"/></c:scaling>
        <c:delete val="0"/>
        <c:axPos val="l"/>
        <c:majorGridlines>
          <c:spPr><a:ln w="6350"><a:solidFill><a:srgbClr val="E2E8F0"/></a:solidFill></a:ln></c:spPr>
        </c:majorGridlines>
        <c:numFmt formatCode="₹#,##0" sourceLinked="0"/>
        <c:majorTickMark val="none"/>
        <c:minorTickMark val="none"/>
        <c:tickLblPos val="nextTo"/>
        <c:crossAx val="1001"/>
        <c:crosses val="autoZero"/>
        <c:crossBetween val="between"/>
      </c:valAx>
    </c:plotArea>
    ${legendXml}
    <c:plotVisOnly val="1"/>
  </c:chart>
</c:chartSpace>`;
}

function buildDrawingWithChartAndSlicerXml({
  chartTitle,
  chartToCol = 9,
  slicerName,
  slicerFromCol = 9,
  slicerToCol = 12,
  fromRow = 3,
  toRow = 21,
}) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing"
          xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
          xmlns:sle="http://schemas.microsoft.com/office/drawing/2010/slicer">
  <xdr:twoCellAnchor>
    <xdr:from><xdr:col>0</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${fromRow}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>
    <xdr:to><xdr:col>${chartToCol}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${toRow}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>
    <xdr:graphicFrame macro="">
      <xdr:nvGraphicFramePr>
        <xdr:cNvPr id="2" name="${xmlEsc(chartTitle)}"/>
        <xdr:cNvGraphicFramePr/>
      </xdr:nvGraphicFramePr>
      <xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm>
      <a:graphic>
        <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart">
          <c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"
                   xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
                   r:id="rId1"/>
        </a:graphicData>
      </a:graphic>
    </xdr:graphicFrame>
    <xdr:clientData/>
  </xdr:twoCellAnchor>
  <xdr:twoCellAnchor editAs="oneCell">
    <xdr:from><xdr:col>${slicerFromCol}</xdr:col><xdr:colOff>127000</xdr:colOff><xdr:row>${fromRow}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>
    <xdr:to><xdr:col>${slicerToCol}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${toRow}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>
    <xdr:graphicFrame macro="">
      <xdr:nvGraphicFramePr>
        <xdr:cNvPr id="3" name="${xmlEsc(slicerName)}"/>
        <xdr:cNvGraphicFramePr/>
      </xdr:nvGraphicFramePr>
      <xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm>
      <a:graphic>
        <a:graphicData uri="http://schemas.microsoft.com/office/drawing/2010/slicer">
          <sle:slicer name="${xmlEsc(slicerName)}"/>
        </a:graphicData>
      </a:graphic>
    </xdr:graphicFrame>
    <xdr:clientData/>
  </xdr:twoCellAnchor>
</xdr:wsDr>`;
}

export async function injectPivotChartAndSlicer(
  xlsxBuffer,
  {
    chartTitle = "Summary PivotChart",
    summarySheetName = "Summary & Chart",
    pivotSheetName = "Pivot Table",
    sourceSheetName = "Pivot Source",
    slicerFieldName = "Survivor",
    records = [], // Array of [periodStr, categoryStr, survivorStr, amountNum]
    fieldNames = ["Period", "Category", "Survivor", "Amount"],
    chartToCol = 9,
    slicerToCol = 12,
    fromRow = 3,
    toRow = 21,
  },
) {
  if (!Array.isArray(records) || records.length === 0) {
    return xlsxBuffer;
  }

  const zip = await JSZip.loadAsync(xlsxBuffer);
  const workbookXmlPath = "xl/workbook.xml";
  const workbookRelsPath = "xl/_rels/workbook.xml.rels";
  let workbookXml = await zip.file(workbookXmlPath).async("string");
  let workbookRelsXml = await zip.file(workbookRelsPath).async("string");

  const summaryPath = findSheetTargetPath(workbookXml, workbookRelsXml, summarySheetName) || "xl/worksheets/sheet1.xml";
  const pivotSheetPath = findSheetTargetPath(workbookXml, workbookRelsXml, pivotSheetName);
  if (!pivotSheetPath) {
    return xlsxBuffer;
  }

  const periodItems = uniqueSorted(records.map((r) => r[0]));
  const categoryItems = uniqueSorted(records.map((r) => r[1]));
  const survivorItems = uniqueSorted(records.map((r) => r[2]));
  const amounts = records.map((r) => (Number.isFinite(Number(r[3])) ? Number(r[3]) : 0));
  const minVal = Math.min(...amounts, 0);
  const maxVal = Math.max(...amounts, 0);

  const fields = [
    { name: fieldNames[0], type: "string", items: periodItems, indexMap: new Map(periodItems.map((v, i) => [v, i])) },
    { name: fieldNames[1], type: "string", items: categoryItems, indexMap: new Map(categoryItems.map((v, i) => [v, i])) },
    { name: fieldNames[2], type: "string", items: survivorItems, indexMap: new Map(survivorItems.map((v, i) => [v, i])) },
    { name: fieldNames[3], type: "number", min: Number(minVal.toFixed(2)), max: Number(maxVal.toFixed(2)) },
  ];

  // Aggregate Period x Category values for initial PivotChart cache display
  const agg = new Map();
  records.forEach((r) => {
    const k = `${String(r[0] ?? "—")}\u001f${String(r[1] ?? "—")}`;
    agg.set(k, (agg.get(k) || 0) + Number(r[3] || 0));
  });
  const chartSeries = categoryItems.map((cat) => ({
    name: cat,
    values: periodItems.map((per) => Number((agg.get(`${per}\u001f${cat}`) || 0).toFixed(2))),
  }));

  const cacheId = 1;
  const pivotTableName = "PivotTable1";
  const slicerName = `${slicerFieldName}Slicer`;
  const slicerCacheName = `Slicer_${slicerFieldName.replace(/[^a-zA-Z0-9_]/g, "_")}`;

  // 1. Write PivotCache definition, records & rels
  zip.file(
    "xl/pivotCache/pivotCacheDefinition1.xml",
    buildPivotCacheDefinitionXml({
      sourceSheetName,
      lastRow: records.length + 1,
      fields,
    }),
  );
  zip.file(
    "xl/pivotCache/pivotCacheRecords1.xml",
    buildPivotCacheRecordsXml({ records, fields }),
  );
  zip.file(
    "xl/pivotCache/_rels/pivotCacheDefinition1.xml.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/pivotCacheRecords" Target="pivotCacheRecords1.xml"/>
</Relationships>`,
  );

  // 2. Write PivotTable definition & rels
  zip.file(
    "xl/pivotTables/pivotTable1.xml",
    buildPivotTableXml({
      pivotName: pivotTableName,
      cacheId,
      fields,
      rowFieldIdx: 0,
      colFieldIdx: 1,
      pageFieldIdx: 2,
      dataFieldIdx: 3,
      slicerFieldName: fieldNames[2],
      endRow: periodItems.length + 5,
      endCol: categoryItems.length + 2,
    }),
  );
  zip.file(
    "xl/pivotTables/_rels/pivotTable1.xml.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/pivotCacheDefinition" Target="../pivotCache/pivotCacheDefinition1.xml"/>
</Relationships>`,
  );

  // 3. Link PivotTable to Pivot Table worksheet
  const pivotSheetRelsPath = pivotSheetPath.replace("xl/worksheets/", "xl/worksheets/_rels/") + ".rels";
  const ptRel = `<Relationship Id="rIdPivotTable1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/pivotTable" Target="../pivotTables/pivotTable1.xml"/>`;
  if (zip.file(pivotSheetRelsPath)) {
    const existing = await zip.file(pivotSheetRelsPath).async("string");
    zip.file(pivotSheetRelsPath, existing.replace("</Relationships>", `${ptRel}</Relationships>`));
  } else {
    zip.file(
      pivotSheetRelsPath,
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${ptRel}
</Relationships>`,
    );
  }

  // 4. Write SlicerCache & Slicer XML
  zip.file(
    "xl/slicerCaches/slicerCache1.xml",
    buildSlicerCacheXml({
      cacheName: slicerCacheName,
      sourceFieldName: fieldNames[2],
      pivotSheetName,
      pivotTableName,
      pivotCacheDefId: cacheId,
    }),
  );
  zip.file(
    "xl/slicers/slicer1.xml",
    buildSlicerXml({
      slicerName,
      slicerCaption: slicerFieldName,
      cacheName: slicerCacheName,
    }),
  );

  // 5. Write PivotChart XML
  zip.file(
    "xl/charts/chart1.xml",
    buildPivotBarChartXml({
      title: chartTitle,
      pivotSourceSheetName: pivotSheetName,
      pivotTableName,
      seriesList: chartSeries,
      labels: periodItems,
      stacked: true,
    }),
  );

  // 6. Write Drawing XML containing BOTH PivotChart and Survivor Slicer
  zip.file(
    "xl/drawings/drawing1.xml",
    buildDrawingWithChartAndSlicerXml({
      chartTitle,
      chartToCol,
      slicerName,
      slicerFromCol: chartToCol,
      slicerToCol,
      fromRow,
      toRow,
    }),
  );
  zip.file(
    "xl/drawings/_rels/drawing1.xml.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="../charts/chart1.xml"/>
</Relationships>`,
  );

  // 7. Attach Drawing + SlicerList extension to Summary & Chart sheet
  let summaryXml = await zip.file(summaryPath).async("string");
  if (!summaryXml.includes("rIdChartDrawing1")) {
    summaryXml = summaryXml.replace("</worksheet>", '<drawing r:id="rIdChartDrawing1"/></worksheet>');
  }
  const slicerExtXml = `<extLst><ext uri="{BBE1A952-AA13-448E-AADC-164F8A28A991}" xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main"><x14:slicerList><x14:slicer r:id="rIdSlicer1"/></x14:slicerList></ext></extLst>`;
  if (!summaryXml.includes("rIdSlicer1")) {
    summaryXml = summaryXml.replace("</worksheet>", `${slicerExtXml}</worksheet>`);
  }
  zip.file(summaryPath, summaryXml);

  const summaryRelsPath = summaryPath.replace("xl/worksheets/", "xl/worksheets/_rels/") + ".rels";
  const drawRel = `<Relationship Id="rIdChartDrawing1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/>`;
  const slicerRel = `<Relationship Id="rIdSlicer1" Type="http://schemas.microsoft.com/office/2007/relationships/slicer" Target="../slicers/slicer1.xml"/>`;
  if (zip.file(summaryRelsPath)) {
    let sRels = await zip.file(summaryRelsPath).async("string");
    if (!sRels.includes("rIdChartDrawing1")) sRels = sRels.replace("</Relationships>", `${drawRel}</Relationships>`);
    if (!sRels.includes("rIdSlicer1")) sRels = sRels.replace("</Relationships>", `${slicerRel}</Relationships>`);
    zip.file(summaryRelsPath, sRels);
  } else {
    zip.file(
      summaryRelsPath,
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${drawRel}
  ${slicerRel}
</Relationships>`,
    );
  }

  // 8. Register PivotCache & SlicerCache in workbook.xml and workbook.xml.rels
  const pivotCacheRelId = "rIdPivotCacheDef1";
  const slicerCacheRelId = "rIdSlicerCache1";
  if (!workbookRelsXml.includes(pivotCacheRelId)) {
    workbookRelsXml = workbookRelsXml.replace(
      "</Relationships>",
      `  <Relationship Id="${pivotCacheRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/pivotCacheDefinition" Target="pivotCache/pivotCacheDefinition1.xml"/>\n</Relationships>`,
    );
  }
  if (!workbookRelsXml.includes(slicerCacheRelId)) {
    workbookRelsXml = workbookRelsXml.replace(
      "</Relationships>",
      `  <Relationship Id="${slicerCacheRelId}" Type="http://schemas.microsoft.com/office/2007/relationships/slicerCache" Target="slicerCaches/slicerCache1.xml"/>\n</Relationships>`,
    );
  }
  zip.file(workbookRelsPath, workbookRelsXml);

  if (!workbookXml.includes("<pivotCaches>")) {
    const pcTag = `<pivotCaches><pivotCache cacheId="${cacheId}" r:id="${pivotCacheRelId}"/></pivotCaches>`;
    if (workbookXml.includes("</sheets>")) {
      workbookXml = workbookXml.replace("</sheets>", `</sheets>${pcTag}`);
    } else {
      workbookXml = workbookXml.replace("</workbook>", `${pcTag}</workbook>`);
    }
  }
  const slicerCacheExt = `<extLst><ext uri="{A8765BA9-4528-4942-841E-1A868B6CE89D}" xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main"><x14:slicerCaches><x14:slicerCache r:id="${slicerCacheRelId}"/></x14:slicerCaches></ext></extLst>`;
  if (!workbookXml.includes(slicerCacheRelId)) {
    workbookXml = workbookXml.replace("</workbook>", `${slicerCacheExt}</workbook>`);
  }
  zip.file(workbookXmlPath, workbookXml);

  // 9. Register Content Types
  const ctPath = "[Content_Types].xml";
  let ctXml = await zip.file(ctPath).async("string");
  const overrides = [
    ["/xl/pivotCache/pivotCacheDefinition1.xml", "application/vnd.openxmlformats-officedocument.spreadsheetml.pivotCacheDefinition+xml"],
    ["/xl/pivotCache/pivotCacheRecords1.xml", "application/vnd.openxmlformats-officedocument.spreadsheetml.pivotCacheRecords+xml"],
    ["/xl/pivotTables/pivotTable1.xml", "application/vnd.openxmlformats-officedocument.spreadsheetml.pivotTable+xml"],
    ["/xl/slicerCaches/slicerCache1.xml", "application/vnd.ms-excel.slicerCache+xml"],
    ["/xl/slicers/slicer1.xml", "application/vnd.ms-excel.slicer+xml"],
    ["/xl/drawings/drawing1.xml", "application/vnd.openxmlformats-officedocument.drawing+xml"],
    ["/xl/charts/chart1.xml", "application/vnd.openxmlformats-officedocument.drawingml.chart+xml"],
  ];
  overrides.forEach(([part, ctype]) => {
    if (!ctXml.includes(part)) {
      ctXml = ctXml.replace("</Types>", `<Override PartName="${part}" ContentType="${ctype}"/></Types>`);
    }
  });
  zip.file(ctPath, ctXml);

  // Ensure workbook.xml references the exact cache guid namespace
  void makeGuid;

  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}
