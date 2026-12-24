/**
 * @file backend/src/services/excelNativeChart.js
 * @description Injects native OOXML multi-level stacked bar charts into ExcelJS workbooks using lazy JSZip.
 * @exports injectNativeBarCharts, injectNativeBarChart
 */

function xmlEsc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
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

const CHART_PALETTE = [
  "2563EB",
  "16A34A",
  "F59E0B",
  "DC2626",
  "7C3AED",
  "0891B2",
  "EA580C",
  "DB2777",
  "65A30D",
  "4F46E5",
];

function buildBarChartXml({
  title = "Summary Bar Chart",
  dataSheetName = "Chart Data",
  catColsCount = 1,
  headerRow = 1,
  dataStartRow = 2,
  dataEndRow = 2,
  seriesList = [],
  stacked = false,
}) {
  const safeSheet = `'${String(dataSheetName).replace(/'/g, "''")}'`;
  const lastCatLetter = colIndexToLetter(Math.max(1, catColsCount));
  const catRef =
    catColsCount > 1
      ? `${safeSheet}!$A$${dataStartRow}:$${lastCatLetter}$${dataEndRow}`
      : `${safeSheet}!$A$${dataStartRow}:$A$${dataEndRow}`;
  const catTag = catColsCount > 1 ? "multiLvlStrRef" : "strRef";
  const grouping = stacked ? "stacked" : "clustered";
  const overlap = stacked ? '<c:overlap val="100"/>' : '<c:overlap val="-15"/>';

  const seriesXml = seriesList
    .map((s, idx) => {
      const colLetter = colIndexToLetter(catColsCount + idx + 1);
      const txRef = `${safeSheet}!$${colLetter}$${headerRow}`;
      const valRef = `${safeSheet}!$${colLetter}$${dataStartRow}:$${colLetter}$${dataEndRow}`;
      const rawHex = String(s?.color || "")
        .replace("#", "")
        .trim()
        .toUpperCase();
      const hex = /^[0-9A-F]{6}$/.test(rawHex) ? rawHex : CHART_PALETTE[idx % CHART_PALETTE.length];
      return `<c:ser>
        <c:idx val="${idx}"/>
        <c:order val="${idx}"/>
        <c:tx>
          <c:strRef>
            <c:f>${xmlEsc(txRef)}</c:f>
          </c:strRef>
        </c:tx>
        <c:spPr>
          <a:solidFill>
            <a:srgbClr val="${xmlEsc(hex)}"/>
          </a:solidFill>
          <a:ln>
            <a:noFill/>
          </a:ln>
        </c:spPr>
        <c:invertIfNegative val="0"/>
        <c:cat>
          <c:${catTag}>
            <c:f>${xmlEsc(catRef)}</c:f>
          </c:${catTag}>
        </c:cat>
        <c:val>
          <c:numRef>
            <c:f>${xmlEsc(valRef)}</c:f>
            <c:numCache>
              <c:formatCode>₹#,##0.00</c:formatCode>
            </c:numCache>
          </c:numRef>
        </c:val>
      </c:ser>`;
    })
    .join("\n");

  const legendXml =
    seriesList.length > 1
      ? `<c:legend>
      <c:legendPos val="b"/>
      <c:overlay val="0"/>
    </c:legend>`
      : "";

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"
              xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
              xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <c:roundedCorners val="0"/>
  <c:chart>
    <c:title>
      <c:tx>
        <c:rich>
          <a:bodyPr/>
          <a:lstStyle/>
          <a:p>
            <a:pPr>
              <a:defRPr sz="1100" b="1">
                <a:solidFill><a:srgbClr val="0F172A"/></a:solidFill>
              </a:defRPr>
            </a:pPr>
            <a:r>
              <a:rPr lang="en-IN" sz="1100" b="1"/>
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
        <c:gapWidth val="180"/>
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
        ${catColsCount > 1 ? '<c:noMultiLvlLbl val="0"/>' : ""}
      </c:catAx>
      <c:valAx>
        <c:axId val="1002"/>
        <c:scaling><c:orientation val="minMax"/></c:scaling>
        <c:delete val="0"/>
        <c:axPos val="l"/>
        <c:majorGridlines>
          <c:spPr>
            <a:ln w="6350">
              <a:solidFill><a:srgbClr val="E2E8F0"/></a:solidFill>
            </a:ln>
          </c:spPr>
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

function buildDrawingXml(anchors) {
  const anchorXml = anchors
    .map((a, idx) => {
      const rId = `rId${idx + 1}`;
      const shapeId = idx + 2;
      const safeName = xmlEsc(a.name || `Chart ${idx + 1}`);
      return `  <xdr:twoCellAnchor>
    <xdr:from>
      <xdr:col>${a.fromCol}</xdr:col>
      <xdr:colOff>0</xdr:colOff>
      <xdr:row>${a.fromRow}</xdr:row>
      <xdr:rowOff>0</xdr:rowOff>
    </xdr:from>
    <xdr:to>
      <xdr:col>${a.toCol}</xdr:col>
      <xdr:colOff>0</xdr:colOff>
      <xdr:row>${a.toRow}</xdr:row>
      <xdr:rowOff>0</xdr:rowOff>
    </xdr:to>
    <xdr:graphicFrame macro="">
      <xdr:nvGraphicFramePr>
        <xdr:cNvPr id="${shapeId}" name="${safeName}"/>
        <xdr:cNvGraphicFramePr/>
      </xdr:nvGraphicFramePr>
      <xdr:xfrm>
        <a:off x="0" y="0"/>
        <a:ext cx="0" cy="0"/>
      </xdr:xfrm>
      <a:graphic>
        <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart">
          <c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"
                   xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
                   r:id="${rId}"/>
        </a:graphicData>
      </a:graphic>
    </xdr:graphicFrame>
    <xdr:clientData/>
  </xdr:twoCellAnchor>`;
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing"
          xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
${anchorXml}
</xdr:wsDr>`;
}

export async function injectNativeBarCharts(xlsxBuffer, chartSpecs = []) {
  const validCharts = (Array.isArray(chartSpecs) ? chartSpecs : []).filter(
    (c) =>
      Array.isArray(c?.seriesList) && c.seriesList.length > 0 && c.dataEndRow >= c.dataStartRow,
  );
  if (!validCharts.length) {
    return xlsxBuffer;
  }

  const { default: JSZip } = await import("jszip");
  const zip = await JSZip.loadAsync(xlsxBuffer);
  const relEntries = [];
  const ctOverrides = [];
  const anchors = [];

  validCharts.forEach((spec, idx) => {
    const chartNum = idx + 1;
    const chartPath = `xl/charts/chart${chartNum}.xml`;
    zip.file(
      chartPath,
      buildBarChartXml({
        title: spec.title || `Chart ${chartNum}`,
        dataSheetName: spec.dataSheetName || "Chart Data",
        catColsCount: spec.catColsCount || 1,
        headerRow: spec.headerRow || 1,
        dataStartRow: spec.dataStartRow || 2,
        dataEndRow: spec.dataEndRow || 2,
        seriesList: spec.seriesList || [],
        stacked: Boolean(spec.stacked),
      }),
    );

    relEntries.push(
      `  <Relationship Id="rId${chartNum}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="../charts/chart${chartNum}.xml"/>`,
    );
    ctOverrides.push(
      `<Override PartName="/${chartPath}" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>`,
    );
    anchors.push({
      name: spec.title || `Chart ${chartNum}`,
      fromCol: spec.anchorFromCol ?? 0,
      toCol: spec.anchorToCol ?? 9,
      fromRow: spec.anchorFromRow ?? 3,
      toRow: spec.anchorToRow ?? 21,
    });
  });

  zip.file("xl/drawings/drawing1.xml", buildDrawingXml(anchors));
  zip.file(
    "xl/drawings/_rels/drawing1.xml.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${relEntries.join("\n")}
</Relationships>`,
  );

  const sheet1Path = "xl/worksheets/sheet1.xml";
  const sheet1Xml = await zip.file(sheet1Path).async("string");
  if (!sheet1Xml.includes("rIdChartDrawing1")) {
    zip.file(
      sheet1Path,
      sheet1Xml.replace("</worksheet>", '<drawing r:id="rIdChartDrawing1"/></worksheet>'),
    );
  }

  const sheet1RelsPath = "xl/worksheets/_rels/sheet1.xml.rels";
  const drawingRelTag = `<Relationship Id="rIdChartDrawing1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/>`;
  if (zip.file(sheet1RelsPath)) {
    const relsXml = await zip.file(sheet1RelsPath).async("string");
    if (!relsXml.includes("rIdChartDrawing1")) {
      zip.file(
        sheet1RelsPath,
        relsXml.replace("</Relationships>", `${drawingRelTag}</Relationships>`),
      );
    }
  } else {
    zip.file(
      sheet1RelsPath,
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${drawingRelTag}
</Relationships>`,
    );
  }

  const ctPath = "[Content_Types].xml";
  let ctXml = await zip.file(ctPath).async("string");
  const drawingOverride = `<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`;
  if (!ctXml.includes("/xl/drawings/drawing1.xml")) {
    ctXml = ctXml.replace("</Types>", `${drawingOverride}</Types>`);
  }
  ctOverrides.forEach((ov, idx) => {
    const partName = `/xl/charts/chart${idx + 1}.xml`;
    if (!ctXml.includes(partName)) {
      ctXml = ctXml.replace("</Types>", `${ov}</Types>`);
    }
  });
  zip.file(ctPath, ctXml);

  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

export async function injectNativeBarChart(xlsxBuffer, options = {}) {
  return injectNativeBarCharts(xlsxBuffer, [options]);
}
