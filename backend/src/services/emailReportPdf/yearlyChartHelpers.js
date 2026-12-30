/**
 * @file backend/src/services/emailReportPdf/yearlyChartHelpers.js
 * @description Formatting, pivot, bar-chart, and table drawing helpers for yearly email report PDFs.
 */

export function money(value) {
  return `₹${Number(value || 0).toFixed(2)}`;
}

export function normalizeIsoDateText(value) {
  if (value == null || value === "") return "";
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return "";
    return value.toISOString().slice(0, 10);
  }
  const text = String(value).trim();
  const match = text.match(/^(\d{4}-\d{2}-\d{2})/);
  if (match) return match[1];
  const parsed = new Date(text);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }
  return text.slice(0, 10);
}

export function dateLabel(value) {
  const iso = normalizeIsoDateText(value);
  const date = new Date(`${iso}T00:00:00Z`);

  if (!iso || Number.isNaN(date.getTime())) {
    return String(value ?? "—");
  }

  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "UTC",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

export function yearLabel(value) {
  const iso = normalizeIsoDateText(value);
  const date = new Date(`${iso}T00:00:00Z`);

  if (!iso || Number.isNaN(date.getTime())) {
    return String(value ?? "—");
  }

  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "UTC",
    year: "numeric",
  }).format(date);
}

export function pivot(rows, periods) {
  const survivors = [...new Set(rows.map((row) => row.survivor || "Unknown"))].sort();

  const map = new Map(
    periods.map((period) => [
      period,
      {
        period,
      },
    ]),
  );

  for (const row of rows) {
    const period = row.yearStart;

    if (!map.has(period)) {
      map.set(period, {
        period,
      });
    }

    map.get(period)[row.survivor || "Unknown"] = Number(row.total || 0);
  }

  return {
    survivors,
    rows: [...map.values()],
  };
}

export function drawYearlyBarChart(doc, data) {
  if (!data.length) {
    doc
      .fontSize(9)
      .fillColor("#555")
      .text("No yearly expense data available.", doc.page.margins.left, doc.y);

    doc.fillColor("black");
    return;
  }

  const width = doc.page.width - doc.page.margins.left - doc.page.margins.right,
    chartHeight = 170,
    startX = doc.page.margins.left + 35,
    baseline = doc.y + chartHeight,
    max = Math.max(...data.map((row) => Number(row.total) || 0), 1),
    barWidth = Math.max(90, Math.min(160, (width - 40) / Math.max(data.length, 1) - 25));

  data.forEach((row, index) => {
    const barHeight = (Number(row.total) / max) * (chartHeight - 35),
      x = startX + index * (barWidth + 25),
      y = baseline - barHeight;

    doc.save().fillColor("#315f9f").rect(x, y, barWidth, barHeight).fill().restore();

    doc
      .fillColor("black")
      .fontSize(9)
      .text(yearLabel(row.yearStart), x - 10, baseline + 6, {
        width: barWidth + 20,
        align: "center",
      });

    doc.fontSize(9).text(money(row.total), x - 10, y - 15, {
      width: barWidth + 20,
      align: "center",
    });
  });

  doc.x = doc.page.margins.left;
  doc.y = baseline + 35;
}

export function drawSurvivorChart(doc, rows, survivors) {
  if (!rows.length || !survivors.length) {
    doc
      .fontSize(9)
      .fillColor("#555")
      .text("No survivor share data available.", doc.page.margins.left, doc.y);

    doc.fillColor("black");
    return;
  }

  const width = doc.page.width - doc.page.margins.left - doc.page.margins.right,
    chartHeight = 175,
    startX = doc.page.margins.left + 45,
    baseline = doc.y + chartHeight,
    max = Math.max(
      ...rows.map((row) =>
        survivors.reduce((sum, survivor) => sum + Number(row[survivor] || 0), 0),
      ),
      1,
    ),
    barWidth = Math.max(65, Math.min(140, (width - 30) / Math.max(rows.length, 1) - 25)),
    palette = [
      "#315f9f",
      "#4f81bd",
      "#70ad47",
      "#ed7d31",
      "#a5a5a5",
      "#8064a2",
      "#ffc000",
      "#5b9bd5",
    ];

  rows.forEach((row, index) => {
    const x = startX + index * (barWidth + 25);

    let y = baseline;

    survivors.forEach((survivor, survivorIndex) => {
      const value = Number(row[survivor] || 0);

      const barHeight = (value / max) * (chartHeight - 45);

      if (barHeight > 0) {
        y -= barHeight;

        doc.save();

        doc
          .fillColor(palette[survivorIndex % palette.length])
          .rect(x, y, barWidth, barHeight)
          .fill();

        doc.restore();
      }
    });

    doc
      .fillColor("black")
      .fontSize(9)
      .text(yearLabel(row.period), x - 10, baseline + 6, {
        width: barWidth + 20,
        align: "center",
      });
  });

  let legendY = baseline + 28;
  let legendX = startX;

  survivors.forEach((survivor, index) => {
    const legendWidth = Math.min(
      120,
      Math.max(
        50,
        doc.widthOfString(survivor, {
          fontSize: 7,
        }) + 18,
      ),
    );

    if (legendX + legendWidth > doc.page.width - doc.page.margins.right) {
      legendX = startX;
      legendY += 13;
    }

    doc.save();

    doc
      .fillColor(palette[index % palette.length])
      .rect(legendX, legendY, 8, 8)
      .fill();

    doc.restore();

    doc
      .fillColor("black")
      .fontSize(7)
      .text(survivor, legendX + 11, legendY - 1, {
        width: legendWidth - 11,
      });

    legendX += legendWidth;
  });

  doc.x = doc.page.margins.left;
  doc.y = legendY + 20;
}

export function drawTable(doc, columns, rows, widths = null) {
  const usableWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;

  const columnWidths = widths || columns.map(() => usableWidth / columns.length);

  const usablePageHeight = doc.page.height - doc.page.margins.top - doc.page.margins.bottom;

  const measureRowHeight = (values) => {
    let maxTextHeight = 0;
    columns.forEach((column, columnIndex) => {
      const width = columnWidths[columnIndex];
      const value = values[column];
      const proof = column === "proof" && value;
      const cellText = proof ? "Download Proof" : String(value ?? "—");
      doc.font(proof ? "Helvetica-Bold" : "Helvetica").fontSize(6);
      const h = doc.heightOfString(cellText, {
        width: Math.max(width - 6, 4),
      });
      if (h > maxTextHeight) maxTextHeight = h;
    });
    return Math.min(usablePageHeight, Math.max(28, Math.ceil(maxTextHeight + 12)));
  };

  const drawRow = (values, header = false, index = 0) => {
    const rowHeight = header ? 25 : measureRowHeight(values);

    if (
      doc.y + rowHeight > doc.page.height - doc.page.margins.bottom &&
      doc.y > doc.page.margins.top + 1
    ) {
      doc.addPage();
    }

    const y = doc.y;

    let x = doc.page.margins.left;

    columns.forEach((column, columnIndex) => {
      const width = columnWidths[columnIndex];

      doc.save();

      doc
        .fillColor(header ? "#315f9f" : index % 2 ? "#ffffff" : "#eef4fb")
        .rect(x, y, width, rowHeight)
        .fill();

      doc.restore();

      doc.strokeColor("#b8c7da").rect(x, y, width, rowHeight).stroke();

      const value = values[column];

      const proof = !header && column === "proof" && value;

      const cellText = proof ? "Download Proof" : String(value ?? "—");

      const textOptions = header
        ? {
            width: Math.max(width - 6, 4),
            height: rowHeight - 7,
            ellipsis: true,
          }
        : {
            width: Math.max(width - 6, 4),
            lineBreak: true,
            link: proof ? String(value) : undefined,
            underline: Boolean(proof),
          };

      doc
        .fillColor(header ? "#ffffff" : proof ? "#2563eb" : "#1f2937")
        .fontSize(header ? 7 : 6)
        .font(header ? "Helvetica-Bold" : "Helvetica")
        .text(cellText, x + 3, y + 5, textOptions);

      x += width;
    });

    doc.x = doc.page.margins.left;
    doc.y = y + rowHeight;
  };

  drawRow(
    Object.fromEntries(columns.map((column) => [column, column.replace(/_/g, " ").toUpperCase()])),
    true,
  );

  rows.forEach((row, index) => {
    drawRow(row, false, index);
  });
}

export function uiShareDumpRows(rows) {
  const map = new Map();

  for (const row of rows) {
    const key = row.expenseId ?? `${row.date}|${row.category}|${row.item}|${row.comment}`;

    if (!map.has(key)) {
      map.set(key, {
        ...row,
        shares: [],
      });
    }

    const target = map.get(key);

    if (row.survivor && row.survivor !== "—") {
      target.shares.push({
        name: row.survivor,
        amount: Number(row.price || 0),
      });
    }
  }

  return [...map.values()].map((row) => {
    const total = Number(row.totalCost || row.shares.reduce((sum, share) => sum + share.amount, 0));

    const share = row.shares.length
      ? row.shares
          .map((shareItem) => {
            const percentage = total ? ((shareItem.amount / total) * 100).toFixed(2) : "0.00";

            return `${shareItem.name}: ${money(shareItem.amount)} (${percentage}%)`;
          })
          .join("\n")
      : "No survivor share recorded";

    return {
      ...row,
      share,
    };
  });
}

