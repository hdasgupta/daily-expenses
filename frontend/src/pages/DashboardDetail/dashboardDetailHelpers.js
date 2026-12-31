/**
 * @file frontend/src/pages/DashboardDetail/dashboardDetailHelpers.js
 * @description Value formatting, cell merging, pivot aggregation, client filtering, and drilldown routing helpers.
 */

export function prettyValue(value, column) {
  if (value == null || value === "") {
    return "—";
  }

  if (column === "year") {
    return String(value);
  }

  if (["date", "week", "month"].includes(column)) {
    const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);

    if (Number.isNaN(date.getTime())) {
      return String(value);
    }

    return new Intl.DateTimeFormat("en-IN", {
      ...(column === "date" ? { weekday: "short" } : {}),
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(date);
  }

  return String(value);
}

export function rowLabel(row, groupBy) {
  return groupBy.map((column) => prettyValue(row[column], column)).join(" · ");
}


export function buildMergedCells(rows, columns) {
  return (rows || []).map((row, rowIndex) => {
    const cells = columns.map((column, columnIndex) => {
      const samePrefix =
        rowIndex > 0 &&
        columns.slice(0, columnIndex + 1).every((key) => rows[rowIndex - 1]?.[key] === row[key]);

      if (samePrefix) {
        return {
          hidden: true,
          rowSpan: 0,
        };
      }

      let rowSpan = 1;

      while (rowIndex + rowSpan < rows.length) {
        const candidate = rows[rowIndex + rowSpan];

        if (!columns.slice(0, columnIndex + 1).every((key) => candidate?.[key] === row[key])) {
          break;
        }

        rowSpan += 1;
      }

      return {
        hidden: false,
        rowSpan,
      };
    });

    return {
      row,
      rowIndex,
      cells,
    };
  });
}

export function stableValueKey(value) {
  return value == null || value === "" ? "__null__" : String(value);
}

export function compareGroupValues(a, b, column) {
  const left = a?.[column];
  const right = b?.[column];

  if (left == null && right == null) {
    return 0;
  }

  if (left == null) return 1;
  if (right == null) return -1;

  return String(left).localeCompare(String(right), undefined, {
    numeric: true,
  });
}

export function isDateGroup(column) {
  return ["date", "week", "month", "year"].includes(column);
}

export function buildPivotSummary(rows, groupBy) {
  const groups = groupBy || [];

  if (groups.length <= 1) {
    return null;
  }

  const rowColumns = groups.slice(0, -1);

  const columnColumn = groups[groups.length - 1];

  const columnValues = [];
  const columnKeys = new Map();
  const rowMap = new Map();

  (rows || []).forEach((row) => {
    const columnValue = row[columnColumn];

    const columnKey = stableValueKey(columnValue);

    if (!columnKeys.has(columnKey)) {
      columnKeys.set(columnKey, columnValues.length);

      columnValues.push({
        key: columnKey,
        value: columnValue,
      });
    }

    const rowKey = rowColumns.map((column) => stableValueKey(row[column])).join("\u001f");

    if (!rowMap.has(rowKey)) {
      rowMap.set(rowKey, {
        values: rowColumns.reduce(
          (acc, column) => ({
            ...acc,
            [column]: row[column],
          }),
          {},
        ),
        cells: {},
        total: 0,
      });
    }

    const target = rowMap.get(rowKey);

    const existing = target.cells[columnKey];

    const amount = Number(row.total || 0);

    target.cells[columnKey] = existing
      ? {
          total: existing.total + amount,
          row: existing.row,
        }
      : {
          total: amount,
          row,
        };

    target.total += amount;
  });

  /*
   * Keep the dashboard's primary
   * date/period dimension newest first.
   *
   * Other dimensions remain ascending.
   */
  const pivotRows = Array.from(rowMap.values()).sort((a, b) => {
    for (let index = 0; index < rowColumns.length; index += 1) {
      const column = rowColumns[index];

      const result = compareGroupValues(a.values, b.values, column);

      if (result) {
        return isDateGroup(column) ? -result : result;
      }
    }

    return 0;
  });

  /*
   * Pivot columns are not the primary
   * date dimension in the predefined
   * dashboard reports, so retain the
   * normal ascending ordering.
   */
  columnValues.sort((a, b) =>
    compareGroupValues(
      {
        [columnColumn]: a.value,
      },
      {
        [columnColumn]: b.value,
      },
      columnColumn,
    ),
  );

  return {
    rowColumns,
    columnColumn,
    columnValues,
    rows: pivotRows,
  };
}

export function asArray(value) {
  if (Array.isArray(value)) return value;
  if (Array.isArray(value?.rows)) return value.rows;
  if (Array.isArray(value?.data)) return value.data;
  if (Array.isArray(value?.items)) return value.items;
  return [];
}

export function filterDashboardData(
  data,
  categoryFilters = [],
  survivorFilters = [],
  categories = [],
  survivors = [],
) {
  if (!data) return null;
  const catIds = Array.isArray(categoryFilters) ? categoryFilters.map(String).filter(Boolean) : [];
  const survIds = Array.isArray(survivorFilters) ? survivorFilters.map(String).filter(Boolean) : [];

  if (!catIds.length && !survIds.length) return data;

  const groupBy = Array.isArray(data.groupBy) ? data.groupBy : [];
  const catIdSet = new Set(catIds);
  const survIdSet = new Set(survIds);

  const catNameSet = new Set(
    categories.filter((c) => catIdSet.has(String(c.id))).map((c) => String(c.name)),
  );
  const survNameSet = new Set(
    survivors.filter((s) => survIdSet.has(String(s.id))).map((s) => String(s.full_name)),
  );

  const sourceRows =
    Array.isArray(data.breakdownRows) && data.breakdownRows.length
      ? data.breakdownRows
      : Array.isArray(data.rows)
        ? data.rows
        : [];

  const matching = sourceRows.filter((row) => {
    if (catIds.length) {
      const idMatch = row.category_id != null && catIdSet.has(String(row.category_id));
      const nameMatch = row.category != null && catNameSet.has(String(row.category));
      if (!idMatch && !nameMatch) return false;
    }
    if (survIds.length) {
      const idMatch = row.survivor_id != null && survIdSet.has(String(row.survivor_id));
      const nameMatch = row.survivor != null && survNameSet.has(String(row.survivor));
      if (!idMatch && !nameMatch) return false;
    }
    return true;
  });

  const groupedMap = new Map();
  for (const row of matching) {
    const key = groupBy.map((col) => stableValueKey(row[col])).join("\u001f");
    if (!groupedMap.has(key)) {
      const nextRow = {};
      for (const col of groupBy) {
        nextRow[col] = row[col];
      }
      if (groupBy.includes("category") && row.category_id != null) {
        nextRow.category_id = row.category_id;
      } else if (catIds.length === 1) {
        nextRow.category_id = catIds[0];
      }
      if (groupBy.includes("survivor") && row.survivor_id != null) {
        nextRow.survivor_id = row.survivor_id;
      } else if (survIds.length === 1) {
        nextRow.survivor_id = survIds[0];
      }
      nextRow.total = 0;
      groupedMap.set(key, nextRow);
    }
    const target = groupedMap.get(key);
    target.total = Math.round((target.total + Number(row.total || 0)) * 100) / 100;
  }

  const rows = Array.from(groupedMap.values()).sort((a, b) => {
    for (let index = 0; index < groupBy.length; index += 1) {
      const col = groupBy[index];
      const cmp = compareGroupValues(a, b, col);
      if (cmp) return index === 0 && isDateGroup(col) ? -cmp : cmp;
    }
    return 0;
  });

  const total = Math.round(rows.reduce((sum, r) => sum + Number(r.total || 0), 0) * 100) / 100;

  return {
    ...data,
    rows,
    total,
  };
}

export function readReportKey() {
  const parts = window.location.pathname.split("/").filter(Boolean);

  return parts[2] || "daily";
}


export function buildDrilldownSelection(groupBy, row, activeFilters = {}) {
  const selection = {};

  for (const column of groupBy || []) {
    selection[column] = row?.[column];
  }

  if (row?.category_id != null) {
    selection.category_id = row.category_id;
  } else if (Array.isArray(activeFilters.categories) && activeFilters.categories.length) {
    selection.categories = activeFilters.categories;
  }

  if (row?.survivor_id != null) {
    selection.survivor_id = row.survivor_id;
  } else if (Array.isArray(activeFilters.survivors) && activeFilters.survivors.length) {
    selection.survivors = activeFilters.survivors;
  }

  if (row?.location_id != null) {
    selection.location_id = row.location_id;
  } else if (Array.isArray(activeFilters.locations) && activeFilters.locations.length) {
    selection.locations = activeFilters.locations;
  }

  return selection;
}

export function openDrilldown(navigate, reportKey, groupBy, row, activeFilters = {}) {
  const selection = buildDrilldownSelection(groupBy, row, activeFilters);
  const query = encodeURIComponent(JSON.stringify(selection));
  navigate(`/dashboard/drilldown/${reportKey}?selection=${query}`);
}

export function buildQuickDrilldownPayload(report, filteredData, row, activeFilters, globalLocation) {
  if (!row || !filteredData || !report) return null;
  const groupBy = Array.isArray(filteredData.groupBy) ? filteredData.groupBy : [];
  const selection = buildDrilldownSelection(groupBy, row, activeFilters);
  if (globalLocation?.isLocked) {
    selection.locations = [globalLocation.id];
  }
  const groupChips = groupBy.map((col) => ({
    label: col.charAt(0).toUpperCase() + col.slice(1),
    value: prettyValue(row?.[col], col),
  }));
  return {
    reportKey: report.key,
    title: `${report.label} · Drill-Down`,
    selection,
    groupChips,
    groupTotal: row?.total ?? 0,
  };
}
