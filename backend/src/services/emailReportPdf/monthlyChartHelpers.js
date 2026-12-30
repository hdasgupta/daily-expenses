/**
 * @file backend/src/services/emailReportPdf/monthlyChartHelpers.js
 * @description Formatting, pivot, bar-chart, and table drawing helpers for monthly email report PDFs.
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

export function monthLabel(start, end) {
  return `${dateLabel(start)} - ${dateLabel(end)}`;
}

export function safeMonthLabel(start, end = null) {
  const startText = normalizeIsoDateText(start);

  if (!startText) {
    return "Unknown month";
  }

  if (end) {
    return monthLabel(startText, normalizeIsoDateText(end));
  }

  const date = new Date(`${startText}T00:00:00Z`);

  if (Number.isNaN(date.getTime())) {
    return "Unknown month";
  }

  const monthEnd = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0))
    .toISOString()
    .slice(0, 10);

  return monthLabel(startText, monthEnd);
}

export function pivotSurvivorRows(rows, periodKey, periods = []) {
  const survivors = [...new Set(rows.map((row) => row.survivor || "Unknown"))].sort();

  const grouped = new Map(
    periods.map((period) => [
      period,
      {
        [periodKey]: period,
      },
    ]),
  );

  for (const row of rows) {
    const key = row[periodKey];

    if (!grouped.has(key)) {
      grouped.set(key, {
        [periodKey]: key,
      });
    }

    grouped.get(key)[row.survivor || "Unknown"] = Number(row.total || 0);
  }

  return {
    survivors,
    rows: [...grouped.values()],
  };
}

export function drawMonthlyBarChart(doc, data) {
  if (!data.length) {
    doc
      .fontSize(9)
      .fillColor("#555")
      .text("No monthly expense data available.", doc.page.margins.left, doc.y);

    doc.fillColor("black");
    return;
  }

  const width = doc.page.width - doc.page.margins.left - doc.page.margins.right,
    chartHeight = 170,
    startX = doc.page.margins.left + 20,
    baseline = doc.y + chartHeight,
    max = Math.max(...data.map((item) => Number(item.total) || 0), 1),
    barWidth = Math.max(55, Math.min(95, (width - 30) / Math.max(data.length, 1) - 18));

  data.forEach((item, index) => {
    const height = (Number(item.total) / max) * (chartHeight - 30),
      x = startX + index * (barWidth + 18),
      y = baseline - height;

    doc.save().fillColor("#315f9f").rect(x, y, barWidth, height).fill().restore();

    doc
      .fillColor("black")
      .fontSize(7)
      .text(monthLabel(item.monthStart, item.monthEnd), x - 10, baseline + 5, {
        width: barWidth + 20,
        align: "center",
      });

    doc.fontSize(8).text(money(item.total), x - 10, y - 13, {
      width: barWidth + 20,
      align: "center",
    });
  });

  doc.x = doc.page.margins.left;
  doc.y = baseline + 35;
}

export function drawSurvivorBarChart(doc, rows, survivors, labelFormatter) {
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
    startX = doc.page.margins.left + 20,
    baseline = doc.y + chartHeight,
    totals = rows.map((row) =>
      survivors.reduce((sum, survivor) => sum + Number(row[survivor] || 0), 0),
    ),
    max = Math.max(...totals, 1),
    groupWidth = Math.max(35, (width - 20) / Math.max(rows.length, 1) - 12),
    barWidth = Math.max(15, Math.min(55, groupWidth)),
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
    const x = startX + index * (barWidth + 18);

    let y = baseline;

    survivors.forEach((survivor, survivorIndex) => {
      const value = Number(row[survivor] || 0);

      const height = (value / max) * (chartHeight - 45);

      if (height > 0) {
        y -= height;

        doc.save();

        doc
          .fillColor(palette[survivorIndex % palette.length])
          .rect(x, y, barWidth, height)
          .fill();

        doc.restore();
      }
    });

    doc
      .fillColor("black")
      .fontSize(6.5)
      .text(labelFormatter(row.period), x - 10, baseline + 5, {
        width: barWidth + 20,
        align: "center",
      });
  });

  let legendY = baseline + 28;
  let legendX = startX;

  survivors.forEach((survivor, index) => {
    const labelWidth = Math.min(
      110,
      Math.max(
        45,
        doc.widthOfString(survivor, {
          fontSize: 7,
        }) + 16,
      ),
    );

    if (legendX + labelWidth > doc.page.width - doc.page.margins.right) {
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
        width: labelWidth - 11,
      });

    legendX += labelWidth;
  });

  doc.x = doc.page.margins.left;
  doc.y = legendY + 20;
}

export function drawTable(doc, columns, rows, widths = null) {
  const usableWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;

  const columnWidths = widths || columns.map(() => usableWidth / columns.length);

  const headerHeight = 25;
  const rowHeight = 28;

  const usablePageHeight = doc.page.height - doc.page.margins.top - doc.page.margins.bottom;

  const measureRowHeight = (values) => {
    let maxTextHeight = 0;
    columns.forEach((column, columnIndex) => {
      const width = columnWidths[columnIndex];
      const value = values[column];
      const isProofLink = column === "proof" && value;
      const cellText = isProofLink ? "Download Proof" : String(value ?? "—");
      doc.font(isProofLink ? "Helvetica-Bold" : "Helvetica").fontSize(6);
      const h = doc.heightOfString(cellText, {
        width: Math.max(width - 6, 4),
      });
      if (h > maxTextHeight) maxTextHeight = h;
    });
    return Math.min(usablePageHeight, Math.max(rowHeight, Math.ceil(maxTextHeight + 12)));
  };

  const drawRow = (values, header = false, index = 0) => {
    const height = header ? headerHeight : measureRowHeight(values);

    if (
      doc.y + height > doc.page.height - doc.page.margins.bottom &&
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
        .rect(x, y, width, height)
        .fill();

      doc.restore();

      doc.strokeColor("#b8c7da").rect(x, y, width, height).stroke();

      const value = values[column];

      const isProofLink = !header && column === "proof" && value;

      const cellText = isProofLink ? "Download Proof" : String(value ?? "—");

      const textOptions = header
        ? {
            width: Math.max(width - 6, 4),
            height: height - 7,
            ellipsis: true,
          }
        : {
            width: Math.max(width - 6, 4),
            lineBreak: true,
            link: isProofLink ? String(value) : undefined,
            underline: Boolean(isProofLink),
          };

      doc
        .fillColor(header ? "#ffffff" : isProofLink ? "#2563eb" : "#1f2937")
        .fontSize(header ? 7 : 6)
        .font(header ? "Helvetica-Bold" : "Helvetica")
        .text(cellText, x + 3, y + 5, textOptions);

      x += width;
    });

    doc.x = doc.page.margins.left;
    doc.y = y + height;
  };

  drawRow(
    Object.fromEntries(columns.map((column) => [column, column.replace(/_/g, " ").toUpperCase()])),
    true,
  );

  rows.forEach((row, index) => {
    drawRow(row, false, index);
  });
}

export function drawPivotTable(doc, rows, survivors) {
  const columns = ["month", ...survivors];

  const usableWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;

  const firstWidth = 115;

  const survivorWidth = (usableWidth - firstWidth) / Math.max(survivors.length, 1);

  const widths = [firstWidth, ...survivors.map(() => survivorWidth)];

  drawTable(
    doc,
    columns,
    rows.map((row) => {
      const result = {
        month: row.month,
      };

      survivors.forEach((survivor) => {
        result[survivor] = money(row[survivor]);
      });

      return result;
    }),
    widths,
  );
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
    const total = Number(row.totalCost || row.shares.reduce((sum, item) => sum + item.amount, 0));

    const share = row.shares.length
      ? row.shares
          .map((item) => {
            const percentage = total ? ((item.amount / total) * 100).toFixed(2) : "0.00";

            return `${item.name}: ${money(item.amount)} (${percentage}%)`;
          })
          .join("\n")
      : "No survivor share recorded";

    return {
      ...row,
      share,
    };
  });
}

