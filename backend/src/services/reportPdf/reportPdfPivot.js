/**
 * @file backend/src/services/reportPdf/reportPdfPivot.js
 * @description Multi-level pivot matrix calculation and merged-header PDF table rendering.
 */

import {
  PIVOT_LEAVES_PER_PAGE,
  compareSortValues,
  displayValue,
  formatCell,
  money,
  sortRows,
  valueForSort,
} from "./reportPdfHelpers.js";
import {
  drawCell,
  drawSectionTitle,
  drawTable,
  ensureSpace,
  usableWidthFor,
} from "./reportPdfTables.js";

function dimensionCardinality(rows, column) {
  return new Set(rows.map((row) => String(row[column] ?? "—"))).size;
}

function estimatePivotShape(rows, rowGroups, columnGroups) {
  const rowCardinality = rowGroups.reduce(
    (product, column) => product * Math.max(dimensionCardinality(rows, column), 1),
    1,
  );
  const columnCardinality = columnGroups.reduce(
    (product, column) => product * Math.max(dimensionCardinality(rows, column), 1),
    1,
  );

  return {
    rowCardinality,
    columnCardinality,
    widthPressure: columnCardinality * Math.max(columnGroups.length, 1),
  };
}

function getPivotDimensions(rows, groupBy, config = {}) {
  if (groupBy.length <= 1) {
    return { rowGroups: [...groupBy], columnGroups: [] };
  }

  if (groupBy.length === 2) {
    return { rowGroups: [groupBy[0]], columnGroups: [groupBy[1]] };
  }

  if (groupBy.length === 3) {
    return { rowGroups: [groupBy[0]], columnGroups: [groupBy[1], groupBy[2]] };
  }

  const candidates = [];
  const sortColumns = Array.isArray(config.sortColumns) ? config.sortColumns : [];

  for (let rowCount = 1; rowCount < groupBy.length; rowCount += 1) {
    const rowIndexes = [];

    function enumerate(start, picked) {
      if (picked.length === rowCount) {
        rowIndexes.push([...picked]);
        return;
      }

      for (let index = start; index < groupBy.length; index += 1) {
        picked.push(index);
        enumerate(index + 1, picked);
        picked.pop();
      }
    }

    enumerate(0, []);

    for (const indexes of rowIndexes) {
      const selected = new Set(indexes);
      const rowGroups = groupBy.filter((_, index) => selected.has(index));
      const columnGroups = groupBy.filter((_, index) => !selected.has(index));
      const shape = estimatePivotShape(rows, rowGroups, columnGroups);

      if (shape.columnCardinality > 64) continue;

      const explicitRowSorts = sortColumns.filter((sort) => rowGroups.includes(sort.column)).length;
      const explicitColumnSorts = sortColumns.filter((sort) =>
        columnGroups.includes(sort.column),
      ).length;
      const squarePenalty = Math.abs(
        Math.log2(Math.max(shape.rowCardinality, 1)) -
          Math.log2(Math.max(shape.columnCardinality, 1)),
      );

      const score =
        Math.abs(rowGroups.length - groupBy.length / 2) * 1.5 +
        shape.widthPressure / 9 +
        squarePenalty +
        Math.max(shape.rowCardinality - 250, 0) / 50 -
        explicitRowSorts * 0.8 +
        explicitColumnSorts * 0.25;

      candidates.push({ rowGroups, columnGroups, score, ...shape });
    }
  }

  candidates.sort((a, b) => {
    if (a.score !== b.score) return a.score - b.score;
    if (a.columnCardinality !== b.columnCardinality) {
      return a.columnCardinality - b.columnCardinality;
    }
    return a.rowGroups.length - b.rowGroups.length;
  });

  return candidates[0]
    ? { rowGroups: candidates[0].rowGroups, columnGroups: candidates[0].columnGroups }
    : {
        rowGroups: groupBy.slice(0, Math.ceil(groupBy.length / 2)),
        columnGroups: groupBy.slice(Math.ceil(groupBy.length / 2)),
      };
}

function pivotRowKey(row, rowGroups) {
  return rowGroups.map((column) => String(row[column] ?? "—")).join("\u0001");
}

function pivotColumnKey(row, columnGroups) {
  return columnGroups.map((column) => String(row[column] ?? "—")).join("\u0001");
}

function getPivotMatrix(rows, groupBy, config = {}) {
  const { rowGroups, columnGroups } = getPivotDimensions(rows, groupBy, config);
  const rowMap = new Map();
  const leafMap = new Map();

  for (const row of rows || []) {
    const rowKey = pivotRowKey(row, rowGroups);

    if (!rowMap.has(rowKey)) {
      rowMap.set(rowKey, {
        key: rowKey,
        values: Object.fromEntries(rowGroups.map((column) => [column, row[column]])),
      });
    }

    if (columnGroups.length) {
      const columnKey = pivotColumnKey(row, columnGroups);
      if (!leafMap.has(columnKey)) {
        leafMap.set(columnKey, {
          key: columnKey,
          values: Object.fromEntries(columnGroups.map((column) => [column, row[column]])),
        });
      }
    }
  }

  const rowItems = [...rowMap.values()];
  const leafItems = [...leafMap.values()];
  const totals = new Map();
  const rowTotals = new Map();
  const leafTotals = new Map();

  for (const row of rows || []) {
    const rowKey = pivotRowKey(row, rowGroups);
    const amount = Number(row.total || 0);

    rowTotals.set(rowKey, (rowTotals.get(rowKey) || 0) + amount);

    if (!columnGroups.length) {
      totals.set(rowKey, (totals.get(rowKey) || 0) + amount);
      continue;
    }

    const columnKey = pivotColumnKey(row, columnGroups);
    leafTotals.set(columnKey, (leafTotals.get(columnKey) || 0) + amount);
    const key = `${rowKey}\u0002${columnKey}`;
    totals.set(key, (totals.get(key) || 0) + amount);
  }

  const sortColumns = Array.isArray(config.sortColumns) ? config.sortColumns : [];
  const sortByDimensionValues = (left, right, columns, totalsMap) => {
    for (const sort of sortColumns) {
      const column = sort.column;

      if (column === "price") {
        const comparison = compareSortValues(
          totalsMap.get(left.key) || 0,
          totalsMap.get(right.key) || 0,
        );
        if (comparison !== 0) return comparison * (sort.direction === "desc" ? -1 : 1);
        continue;
      }

      if (!columns.includes(column)) continue;

      const comparison = compareSortValues(left.values[column], right.values[column]);
      if (comparison !== 0) return comparison * (sort.direction === "desc" ? -1 : 1);
    }

    for (const column of columns) {
      const comparison = compareSortValues(left.values[column], right.values[column]);
      if (comparison !== 0) return comparison;
    }

    return 0;
  };

  rowItems.sort((a, b) => sortByDimensionValues(a, b, rowGroups, rowTotals));
  leafItems.sort((a, b) => sortByDimensionValues(a, b, columnGroups, leafTotals));

  return {
    rowGroups,
    columnGroups,
    rowItems,
    leafItems,
    totals,
    rowTotals,
    leafTotals,
  };
}

function drawMergedHeaderCell(doc, x, y, width, height, value, level = 0, options = {}) {
  doc
    .save()
    .fillColor(level % 2 ? "#406fae" : "#315f9f")
    .rect(x, y, width, height)
    .fill()
    .restore();

  doc.strokeColor("#b8c7da").rect(x, y, width, height).stroke();

  doc
    .fillColor("#ffffff")
    .font("Helvetica-Bold")
    .fontSize(options.fontSize || 6.2)
    .text(displayValue(value), x + 3, y + height / 2 - 4, {
      width: width - 6,
      height: Math.max(height - 4, 8),
      align: "center",
      ellipsis: true,
    });
}

function buildHeaderGroups(leaves, level) {
  const groups = [];
  let start = 0;

  while (start < leaves.length) {
    const value = displayValue(leaves[start].values[leaves[start].columns[level]]);
    let end = start + 1;

    while (
      end < leaves.length &&
      displayValue(leaves[end].values[leaves[end].columns[level]]) === value
    ) {
      end += 1;
    }

    groups.push({ start, span: end - start, value });
    start = end;
  }

  return groups;
}

function drawPivotTableChunk(doc, matrix, config, leaves) {
  const { rowGroups, columnGroups, rowItems, totals } = matrix;
  const usableWidth = usableWidthFor(doc);
  const rowWidth = Math.min(190, Math.max(145, usableWidth * 0.27));
  const leafWidth = (usableWidth - rowWidth) / Math.max(leaves.length, 1);
  const headerHeight = 22;
  const headerLevels = Math.max(columnGroups.length, 1);

  ensureSpace(doc, headerLevels * headerHeight + 34);

  const x0 = doc.page.margins.left;
  const headerY = doc.y;
  const rowHeaderWidth = rowWidth / Math.max(rowGroups.length, 1);

  rowGroups.forEach((column, index) => {
    drawMergedHeaderCell(
      doc,
      x0 + index * rowHeaderWidth,
      headerY,
      rowHeaderWidth,
      headerLevels * headerHeight,
      column.replace(/_/g, " ").toUpperCase(),
      0,
      { fontSize: 6 },
    );
  });

  if (columnGroups.length) {
    const preparedLeaves = leaves.map((leaf) => ({ ...leaf, columns: columnGroups }));
    const columnStartX = x0 + rowWidth;

    columnGroups.forEach((column, level) => {
      buildHeaderGroups(preparedLeaves, level).forEach((header) => {
        drawMergedHeaderCell(
          doc,
          columnStartX + header.start * leafWidth,
          headerY + level * headerHeight,
          header.span * leafWidth,
          headerHeight,
          header.value,
          level,
        );
      });
    });
  } else {
    drawMergedHeaderCell(doc, x0 + rowWidth, headerY, leafWidth, headerHeight, "EXPENSE", 0);
  }

  doc.y = headerY + headerLevels * headerHeight;

  rowItems.forEach((pivotRow, rowIndex) => {
    ensureSpace(doc, 29);

    const y = doc.y;
    let x = x0;

    rowGroups.forEach((column, index) => {
      doc
        .save()
        .fillColor(rowIndex % 2 ? "#ffffff" : "#eef4fb")
        .rect(x, y, rowHeaderWidth, 29)
        .fill()
        .restore();

      doc.strokeColor("#b8c7da").rect(x, y, rowHeaderWidth, 29).stroke();
      doc
        .fillColor("#1f2937")
        .font("Helvetica-Bold")
        .fontSize(6.2)
        .text(formatCell(pivotRow.values[column], column), x + 3, y + 9, {
          width: rowHeaderWidth - 6,
          align: "center",
          ellipsis: true,
        });

      x += rowHeaderWidth;
    });

    if (!columnGroups.length) {
      const value = totals.get(pivotRow.key) || 0;
      doc
        .save()
        .fillColor(rowIndex % 2 ? "#ffffff" : "#f8fbff")
        .rect(x, y, leafWidth, 29)
        .fill()
        .restore();
      doc.strokeColor("#b8c7da").rect(x, y, leafWidth, 29).stroke();
      doc
        .fillColor("#1f2937")
        .font("Helvetica")
        .fontSize(6)
        .text(value ? money(value) : "—", x + 3, y + 9, {
          width: leafWidth - 6,
          align: "right",
        });
      x += leafWidth;
    } else {
      for (const leaf of leaves) {
        const value = totals.get(`${pivotRow.key}\u0002${leaf.key}`) || 0;

        doc
          .save()
          .fillColor(rowIndex % 2 ? "#ffffff" : "#f8fbff")
          .rect(x, y, leafWidth, 29)
          .fill()
          .restore();
        doc.strokeColor("#b8c7da").rect(x, y, leafWidth, 29).stroke();
        doc
          .fillColor("#1f2937")
          .font("Helvetica")
          .fontSize(5.8)
          .text(value ? money(value) : "—", x + 2, y + 9, {
            width: leafWidth - 4,
            align: "right",
            ellipsis: true,
          });

        x += leafWidth;
      }
    }

    doc.y = y + 29;
  });
}

export function drawPivotSummary(doc, report, config) {
  // The API summary rows are aggregates and do not necessarily carry the
  // grouping metadata. The export config is the authoritative source.
  const groupBy = Array.isArray(config.groupBy)
    ? config.groupBy
    : Array.isArray(report.groupBy)
      ? report.groupBy
      : [];
  const rows = Array.isArray(report.rows) ? report.rows : [];

  drawSectionTitle(
    doc,
    "Pivot grouped summary table",
    `Group by: ${groupBy.join(" • ")}. The row/column orientation is selected to keep the pivot readable; repeated column-group values are merged in the heading.`,
  );

  if (!rows.length || !groupBy.length) {
    doc.fontSize(10).font("Helvetica").text("No records match the selected filters.");
    return;
  }

  const matrix = getPivotMatrix(sortRows(rows, config, true), groupBy, config);

  if (!matrix.columnGroups.length) {
    const values = matrix.rowItems.map((row) => ({
      group_value: row.values[matrix.rowGroups[0]],
      total: matrix.totals.get(row.key) || 0,
    }));

    drawTable(
      doc,
      [matrix.rowGroups[0], "total"],
      values.map((row) => ({
        [matrix.rowGroups[0]]: formatCell(row.group_value, matrix.rowGroups[0]),
        total: row.total,
      })),
      [usableWidthFor(doc) * 0.72, usableWidthFor(doc) * 0.28],
      { rowHeight: 30 },
    );

    return;
  }

  for (let start = 0; start < matrix.leafItems.length; start += PIVOT_LEAVES_PER_PAGE) {
    const leaves = matrix.leafItems.slice(start, start + PIVOT_LEAVES_PER_PAGE);

    if (start > 0) {
      doc.addPage();
      drawSectionTitle(doc, "Pivot grouped summary table (continued)");
    }

    drawPivotTableChunk(doc, matrix, config, leaves);
  }
}

