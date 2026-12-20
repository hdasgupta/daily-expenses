import React, { useEffect, useMemo, useRef, useState } from "react";
import { usePersistedModalState } from "../../hooks/usePersistedModalState";
import { useCollapsibleState } from "../../hooks/useCollapsiblePreference";
import { useStickyFilterBanner } from "../../hooks/useStickyFilterBanner";
import {
  ArrowLeft,
  BarChart3,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronRight,
  FileSpreadsheet,
  Filter,
  RefreshCw,
  RotateCcw,
  Save,
  Trash2,
  Search,
  Tags,
  Users,
  X,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api, downloadApiPostBlob, showToast } from "../../lib/api";
import { shareOnWhatsApp } from "../../lib/whatsappShare";
import WhatsAppIcon from "../../components/WhatsAppIcon/WhatsAppIcon";
import Modal from "../../components/Modal/Modal";
import SmartMultiSelect from "../../components/SmartMultiSelect/SmartMultiSelect";
import {
  findMatchingPresetId,
  readCachedDashboardFilters,
  readCachedDashboardPresets,
  writeCachedDashboardFilters,
  writeCachedDashboardPresets,
} from "../../lib/dashboardFilters";
import ScheduledReportForm from "../../components/ScheduledReportForm/ScheduledReportForm";
import { getDashboardReports } from "../Dashboard/Dashboard";
import "../JobStatus/scheduledReports.css";

function money(value) {
  return `₹${Number(value || 0).toFixed(2)}`;
}

function prettyValue(value, column) {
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

function rowLabel(row, groupBy) {
  return groupBy.map((column) => prettyValue(row[column], column)).join(" · ");
}

function PivotChartTick({ x, y, payload, viewBox, chartData, groupBy }) {
  const index = payload?.index ?? 0;
  const current = chartData?.[index];
  const periodColumn = groupBy?.[0];
  const survivorColumn = groupBy?.[1];

  if (!current || !periodColumn || !survivorColumn) {
    return null;
  }

  const periodKey = stableValueKey(current[periodColumn]);
  const previous = chartData[index - 1];
  const showPeriod = !previous || stableValueKey(previous[periodColumn]) !== periodKey;

  let periodCenterX = x;
  let periodStartX = x;
  let periodEndX = x;
  let periodGroupSize = 1;

  if (showPeriod && chartData.length) {
    const firstIndex = index;
    let lastIndex = index;

    while (
      lastIndex + 1 < chartData.length &&
      stableValueKey(chartData[lastIndex + 1]?.[periodColumn]) === periodKey
    ) {
      lastIndex += 1;
    }

    /*
     * Recharts exposes the half-band offset on the tick payload. Using it
     * is important here: the SVG viewBox is not guaranteed to be present on
     * a custom tick, and using viewBox.width caused the merged period label
     * to fall back to the first survivor position on deployed builds.
     *
     * A category tick is centered inside its band, so two payload offsets
     * equal one complete category step. This lets the merged period span
     * use the same coordinates as the actual survivor ticks.
     */
    const payloadOffset = Number(payload?.offset);
    const viewBoxStep =
      viewBox?.width && chartData.length ? Number(viewBox.width) / chartData.length : 0;
    const tickStep =
      Number.isFinite(payloadOffset) && payloadOffset > 0
        ? payloadOffset * 2
        : viewBoxStep > 0
          ? viewBoxStep
          : 0;

    periodGroupSize = lastIndex - firstIndex + 1;

    if (tickStep > 0) {
      periodStartX = x - tickStep / 2;
      periodEndX = x + (periodGroupSize - 0.5) * tickStep;
      periodCenterX = (periodStartX + periodEndX) / 2;
    }
  }

  return (
    <g transform={`translate(${x},${y})`}>
      <text x={0} y={0} textAnchor="middle" className="dashboard-pivot-chart-survivor-label">
        {prettyValue(current[survivorColumn], survivorColumn)}
      </text>

      {showPeriod ? (
        <>
          {index > 0 ? (
            <line
              x1={periodStartX - x}
              y1={-8}
              x2={periodStartX - x}
              y2={48}
              className="dashboard-pivot-chart-period-boundary"
            />
          ) : null}
          <text
            x={periodCenterX - x}
            y={42}
            textAnchor="middle"
            className="dashboard-pivot-chart-period-label"
          >
            {prettyValue(current[periodColumn], periodColumn)}
          </text>
        </>
      ) : null}
    </g>
  );
}

function buildMergedCells(rows, columns) {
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

function stableValueKey(value) {
  return value == null || value === "" ? "__null__" : String(value);
}

function compareGroupValues(a, b, column) {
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

function isDateGroup(column) {
  return ["date", "week", "month", "year"].includes(column);
}

function buildPivotSummary(rows, groupBy) {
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

function asArray(value) {
  if (Array.isArray(value)) return value;
  if (Array.isArray(value?.rows)) return value.rows;
  if (Array.isArray(value?.data)) return value.data;
  if (Array.isArray(value?.items)) return value.items;
  return [];
}

function filterDashboardData(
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

function readReportKey() {
  const parts = window.location.pathname.split("/").filter(Boolean);

  return parts[2] || "daily";
}

export default function DashboardDetail({ navigate, user }) {
  const reportKey = readReportKey();

  const report = getDashboardReports().find((item) => item.key === reportKey);

  const [data, setData] = useState(null);

  const [loading, setLoading] = useState(true);

  const [categories, setCategories] = useState([]);
  const [survivors, setSurvivors] = useState([]);
  const [categoryFilters, setCategoryFilters] = useState(
    () => readCachedDashboardFilters(user?.id, reportKey).categories,
  );
  const [survivorFilters, setSurvivorFilters] = useState(
    () => readCachedDashboardFilters(user?.id, reportKey).survivors,
  );
  const [filterPresets, setFilterPresets] = useState(() => readCachedDashboardPresets(user?.id));
  const [selectedPresetId, setSelectedPresetId] = useState("");
  const [presetName, setPresetName] = useState("");
  const [filtersCollapsed, setFiltersCollapsed] = useCollapsibleState("dashboard-detail", false);
  const filterCardRef = useRef(null);
  const { stickyHeaderOffset, showFloatingBanner } = useStickyFilterBanner(filterCardRef, [
    filtersCollapsed,
  ]);
  const [savingPreset, setSavingPreset] = useState(false);

  const [scheduleOpen, setScheduleOpen] = usePersistedModalState("scheduleOpen", false);

  const [scheduleBusy, setScheduleBusy] = useState(false);

  const saveFilterTimerRef = useRef(null);

  const canSchedule = user?.permissions?.includes("job-status");
  const canOpenReports = !Array.isArray(user?.permissions) || user.permissions.includes("report");

  useEffect(() => {
    Promise.all([
      api("/meta/categories", { silent: true }).catch(() => []),
      api("/meta/survivors", { silent: true }).catch(() => []),
    ]).then(([catData, survData]) => {
      setCategories(asArray(catData));
      setSurvivors(asArray(survData));
    });
  }, []);

  const load = () => {
    if (!report) return;

    setLoading(true);

    api("/dashboard/query", {
      method: "POST",

      body: JSON.stringify({
        reportKey: report.key,
        mode: "summary",
      }),

      loadingMessage: "Loading dashboard report…",
    })
      .then(setData)
      .catch(() => {})
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    let cancelled = false;
    const cached = readCachedDashboardFilters(user?.id, reportKey);
    setCategoryFilters(cached.categories);
    setSurvivorFilters(cached.survivors);
    load();

    const cachedPresets = readCachedDashboardPresets(user?.id);
    if (cachedPresets.length) {
      setFilterPresets(cachedPresets);
    }

    api("/dashboard/filter-presets", { silent: true })
      .then((list) => {
        if (!cancelled && Array.isArray(list)) {
          setFilterPresets(list);
          writeCachedDashboardPresets(user?.id, list);
        }
      })
      .catch(() => {});

    if (report) {
      api(`/dashboard/filters/${encodeURIComponent(report.key)}`, { silent: true })
        .then((saved) => {
          if (cancelled || !saved) return;
          const nextCategories = Array.isArray(saved.categories)
            ? saved.categories.map(String).filter(Boolean)
            : [];
          const nextSurvivors = Array.isArray(saved.survivors)
            ? saved.survivors.map(String).filter(Boolean)
            : [];
          setCategoryFilters(nextCategories);
          setSurvivorFilters(nextSurvivors);
          writeCachedDashboardFilters(user?.id, report.key, {
            categories: nextCategories,
            survivors: nextSurvivors,
          });
        })
        .catch(() => {});
    }

    return () => {
      cancelled = true;
    };
  }, [reportKey, user?.id]);

  useEffect(() => {
    const matchedId = findMatchingPresetId(filterPresets, categoryFilters, survivorFilters);
    setSelectedPresetId(matchedId);
  }, [filterPresets, categoryFilters, survivorFilters]);

  useEffect(() => {
    return () => {
      if (saveFilterTimerRef.current) {
        clearTimeout(saveFilterTimerRef.current);
      }
    };
  }, []);

  const persistFilters = (nextCategories, nextSurvivors) => {
    if (!report) return;
    const targetReportKey = report.key;
    const payload = {
      categories: Array.isArray(nextCategories) ? nextCategories.map(String).filter(Boolean) : [],
      survivors: Array.isArray(nextSurvivors) ? nextSurvivors.map(String).filter(Boolean) : [],
    };
    writeCachedDashboardFilters(user?.id, targetReportKey, payload);
    if (saveFilterTimerRef.current) {
      clearTimeout(saveFilterTimerRef.current);
    }
    saveFilterTimerRef.current = setTimeout(() => {
      api(`/dashboard/filters/${encodeURIComponent(targetReportKey)}`, {
        method: "PUT",
        body: JSON.stringify(payload),
        silent: true,
      }).catch(() => {});
    }, 250);
  };

  const handleApplyPreset = (presetId) => {
    setSelectedPresetId(presetId);
    const chosen = filterPresets.find((p) => String(p.id) === String(presetId));
    if (!chosen) return;
    const nextCategories = Array.isArray(chosen.categories) ? chosen.categories.map(String) : [];
    const nextSurvivors = Array.isArray(chosen.survivors) ? chosen.survivors.map(String) : [];
    setCategoryFilters(nextCategories);
    setSurvivorFilters(nextSurvivors);
    setPresetName(chosen.name || "");
    persistFilters(nextCategories, nextSurvivors);
  };

  const handleSavePreset = async (event) => {
    event.preventDefault();
    const cleanName = String(presetName || "").trim();
    if (!cleanName || savingPreset) return;
    setSavingPreset(true);
    try {
      const saved = await api("/dashboard/filter-presets", {
        method: "POST",
        body: JSON.stringify({
          name: cleanName,
          categories: categoryFilters,
          survivors: survivorFilters,
        }),
        toast: { type: "success", message: `Saved filter "${cleanName}".` },
      });
      if (saved && saved.id) {
        setFilterPresets((prev) => {
          const filtered = prev.filter(
            (p) => String(p.id) !== String(saved.id) && p.name !== saved.name,
          );
          const next = [...filtered, saved].sort((a, b) => a.name.localeCompare(b.name));
          writeCachedDashboardPresets(user?.id, next);
          return next;
        });
        setSelectedPresetId(String(saved.id));
      }
    } finally {
      setSavingPreset(false);
    }
  };

  const handleDeletePreset = async () => {
    if (!selectedPresetId) return;
    const target = filterPresets.find((p) => String(p.id) === String(selectedPresetId));
    await api(`/dashboard/filter-presets/${encodeURIComponent(selectedPresetId)}`, {
      method: "DELETE",
      toast: { type: "success", message: `Removed filter "${target?.name || "preset"}".` },
    });
    setFilterPresets((prev) => {
      const next = prev.filter((p) => String(p.id) !== String(selectedPresetId));
      writeCachedDashboardPresets(user?.id, next);
      return next;
    });
    setSelectedPresetId("");
  };

  const handleCategoryFiltersChange = (nextCategories) => {
    setCategoryFilters(nextCategories);
    persistFilters(nextCategories, survivorFilters);
  };

  const handleSurvivorFiltersChange = (nextSurvivors) => {
    setSurvivorFilters(nextSurvivors);
    persistFilters(categoryFilters, nextSurvivors);
  };

  const handleResetFilters = () => {
    setCategoryFilters([]);
    setSurvivorFilters([]);
    persistFilters([], []);
  };

  useEffect(() => {
    const onVoice = (event) => {
      const detail = event?.detail;
      if (!detail) return;
      if (detail.type === "dashboard-apply-filters") {
        if (!detail.reportKey || detail.reportKey === reportKey) {
          const nextCats = Array.isArray(detail.categories) ? detail.categories.map(String) : [];
          const nextSurvs = Array.isArray(detail.survivors) ? detail.survivors.map(String) : [];
          setCategoryFilters(nextCats);
          setSurvivorFilters(nextSurvs);
        }
      } else if (detail.type === "dashboard-reset-filters") {
        setCategoryFilters([]);
        setSurvivorFilters([]);
        persistFilters([], []);
      } else if (detail.type === "dashboard-show-report") {
        openInReports();
      }
    };
    window.addEventListener("app:voice-action", onVoice);
    return () => window.removeEventListener("app:voice-action", onVoice);
  }, [reportKey, data, categoryFilters, survivorFilters]);

  const categoryOptions = useMemo(
    () => categories.map((c) => ({ id: String(c.id), label: c.name })),
    [categories],
  );

  const survivorOptions = useMemo(
    () => survivors.map((s) => ({ id: String(s.id), label: s.full_name })),
    [survivors],
  );

  const activeFilters = useMemo(
    () => ({
      categories: categoryFilters,
      survivors: survivorFilters,
    }),
    [categoryFilters, survivorFilters],
  );

  const scheduleFilters = useMemo(() => {
    const categoryMap = new Map(categories.map((c) => [String(c.id), c.name]));
    const survivorMap = new Map(survivors.map((s) => [String(s.id), s.full_name]));
    return {
      categories: categoryFilters,
      categoryLabels: categoryFilters.map((id) => categoryMap.get(String(id)) || String(id)),
      survivors: survivorFilters,
      survivorLabels: survivorFilters.map((id) => survivorMap.get(String(id)) || String(id)),
    };
  }, [categoryFilters, survivorFilters, categories, survivors]);

  const filteredData = useMemo(
    () => filterDashboardData(data, categoryFilters, survivorFilters, categories, survivors),
    [data, categoryFilters, survivorFilters, categories, survivors],
  );

  const [exportingExcel, setExportingExcel] = useState(false);
  const chartModel = useMemo(() => buildChartModel(filteredData), [filteredData]);

  function renderBarChartPngBase64() {
    const dataPoints = Array.isArray(chartModel?.data) ? chartModel.data : [];
    if (!dataPoints.length) return { base64: "", width: 920, height: 420 };

    const PALETTE = [
      "#2563eb", "#16a34a", "#f59e0b", "#dc2626", "#7c3aed",
      "#0891b2", "#ea580c", "#db2777", "#65a30d", "#4f46e5",
    ];
    const isStacked = Boolean(chartModel?.stackedCategory) && Array.isArray(chartModel?.categories) && chartModel.categories.length > 0;
    const isMulti = Boolean(chartModel?.multiSeries) && Array.isArray(chartModel?.series) && chartModel.series.length > 0;
    const seriesList = isStacked
      ? chartModel.categories.map((c, i) => ({
          dataKey: c.key,
          name: String(c.label || c.key),
          color: c.color || PALETTE[i % PALETTE.length],
        }))
      : isMulti
        ? chartModel.series.map((s, i) => ({
            dataKey: s.dataKey,
            name: String(s.name || s.label || s.dataKey),
            color: s.color || PALETTE[i % PALETTE.length],
          }))
        : [
            {
              dataKey: "chartValue",
              name: report?.label || "Total",
              color: "#2563eb",
            },
          ];

    const labels = dataPoints.map((pt) =>
      String(pt.chartLabel || pt.label || pt.period || pt[chartModel?.periodColumn] || ""),
    );
    const barTotals = dataPoints.map((pt) => {
      if (isStacked) {
        return seriesList.reduce((acc, s) => acc + Math.max(0, Number(pt[s.dataKey] || 0)), 0);
      }
      return Math.max(
        0,
        ...seriesList.map((s) => Number(pt[s.dataKey] ?? pt.chartValue ?? pt.total ?? pt.amount ?? 0)),
      );
    });
    const maxVal = Math.max(1, ...barTotals) * 1.16;

    const scale = 2;
    const minW = Math.max(920, dataPoints.length * (isMulti && !isStacked ? Math.max(58, seriesList.length * 22) : 64) + 140);
    const width = Math.min(2200, minW);
    const legendRows = seriesList.length > 1 ? Math.ceil(seriesList.length / 5) : 0;
    const padTop = 58 + legendRows * 22;
    const padRight = 32;
    const padBottom = labels.some((l) => l.length > 10) || dataPoints.length > 8 ? 105 : 64;
    const padLeft = 86;
    const height = 400 + legendRows * 22 + (padBottom > 70 ? 35 : 0);

    const canvas = document.createElement("canvas");
    canvas.width = width * scale;
    canvas.height = height * scale;
    const ctx = canvas.getContext("2d");
    ctx.scale(scale, scale);

    // Background
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);

    // Title
    ctx.fillStyle = "#0f172a";
    ctx.font = "bold 16px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(String(report?.label || "Summary Bar Chart"), 24, 28);
    if (chartModel?.description) {
      ctx.fillStyle = "#475569";
      ctx.font = "11px system-ui, -apple-system, sans-serif";
      ctx.fillText(String(chartModel.description), 24, 46);
    }

    // Legend
    if (seriesList.length > 1) {
      ctx.font = "11px system-ui, -apple-system, sans-serif";
      let lx = 24;
      let ly = 66;
      const colW = Math.max(140, (width - 48) / Math.min(5, seriesList.length));
      seriesList.forEach((s, idx) => {
        if (idx > 0 && idx % 5 === 0) {
          lx = 24;
          ly += 20;
        }
        ctx.fillStyle = s.color;
        ctx.fillRect(lx, ly - 9, 12, 12);
        ctx.fillStyle = "#1e293b";
        ctx.textAlign = "left";
        const lbl = s.name.length > 22 ? s.name.slice(0, 21) + "…" : s.name;
        ctx.fillText(lbl, lx + 17, ly + 1);
        lx += colW;
      });
    }

    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    // Gridlines + Y ticks
    const ticks = 5;
    ctx.font = "11px system-ui, -apple-system, sans-serif";
    for (let i = 0; i <= ticks; i += 1) {
      const frac = i / ticks;
      const y = padTop + plotH - frac * plotH;
      ctx.strokeStyle = i === 0 ? "#94a3b8" : "#e2e8f0";
      ctx.lineWidth = i === 0 ? 1.2 : 1;
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(width - padRight, y);
      ctx.stroke();

      const tickVal = Math.round(maxVal * frac);
      ctx.fillStyle = "#475569";
      ctx.textAlign = "right";
      ctx.fillText(`₹${tickVal.toLocaleString("en-IN")}`, padLeft - 8, y + 4);
    }

    // Bars
    const slotW = plotW / dataPoints.length;
    const groupW = Math.max(14, slotW * 0.72);
    dataPoints.forEach((pt, idx) => {
      const slotCenter = padLeft + slotW * idx + slotW / 2;
      if (isStacked) {
        let curY = padTop + plotH;
        const barW = Math.min(54, groupW);
        seriesList.forEach((s) => {
          const val = Math.max(0, Number(pt[s.dataKey] || 0));
          if (val <= 0) return;
          const bh = (val / maxVal) * plotH;
          curY -= bh;
          ctx.fillStyle = s.color;
          ctx.fillRect(slotCenter - barW / 2, curY, barW, bh);
        });
        const total = barTotals[idx];
        if (total > 0 && dataPoints.length <= 24) {
          ctx.fillStyle = "#0f172a";
          ctx.font = "bold 10px system-ui, -apple-system, sans-serif";
          ctx.textAlign = "center";
          ctx.fillText(`₹${Math.round(total).toLocaleString("en-IN")}`, slotCenter, Math.max(padTop + 10, curY - 5));
        }
      } else {
        const barW = Math.min(44, Math.max(8, (groupW - (seriesList.length - 1) * 3) / seriesList.length));
        const totalGroupW = barW * seriesList.length + (seriesList.length - 1) * 3;
        const startX = slotCenter - totalGroupW / 2;
        seriesList.forEach((s, sIdx) => {
          const val = Math.max(0, Number(pt[s.dataKey] ?? pt.chartValue ?? pt.total ?? pt.amount ?? 0));
          const bh = (val / maxVal) * plotH;
          const bx = startX + sIdx * (barW + 3);
          const by = padTop + plotH - bh;
          ctx.fillStyle = s.color;
          ctx.fillRect(bx, by, barW, bh);
          if (val > 0 && dataPoints.length <= 16 && seriesList.length <= 2) {
            ctx.fillStyle = "#0f172a";
            ctx.font = "bold 10px system-ui, -apple-system, sans-serif";
            ctx.textAlign = "center";
            ctx.fillText(`₹${Math.round(val).toLocaleString("en-IN")}`, bx + barW / 2, Math.max(padTop + 10, by - 5));
          }
        });
      }

      // X-axis label
      const lbl = labels[idx].length > 18 ? labels[idx].slice(0, 17) + "…" : labels[idx];
      ctx.save();
      ctx.fillStyle = "#334155";
      ctx.font = "10.5px system-ui, -apple-system, sans-serif";
      if (padBottom > 70) {
        ctx.translate(slotCenter, padTop + plotH + 10);
        ctx.rotate(-Math.PI / 5);
        ctx.textAlign = "right";
        ctx.fillText(lbl, 0, 4);
      } else {
        ctx.textAlign = "center";
        ctx.fillText(lbl, slotCenter, padTop + plotH + 20);
      }
      ctx.restore();
    });

    return { base64: canvas.toDataURL("image/png"), width, height };
  }

  async function handleDownloadExcel() {
    if (exportingExcel) return;
    const rows = Array.isArray(filteredData?.rows) ? filteredData.rows : [];
    const columns = Array.isArray(filteredData?.columns) ? filteredData.columns : [];
    if (!rows.length && !(chartData && chartData.length)) {
      showToast("No dashboard data available to export", "error");
      return;
    }
    setExportingExcel(true);
    try {
      const isStacked = Boolean(chartModel?.stackedCategory);
      const chartLabels = (chartData || []).map((pt) => {
        const rawLabel =
          pt.chartLabel ||
          pt.label ||
          pt.period ||
          (chartModel?.periodColumn ? pt[chartModel.periodColumn] : "") ||
          "";
        return String(rawLabel || "—");
      });
      const seriesDefs =
        Array.isArray(chartModel?.series) && chartModel.series.length > 0
          ? chartModel.series
          : [{ dataKey: "chartValue", label: report?.label || "Total (₹)", fill: "#2563eb" }];
      const chartSeries = seriesDefs.map((s) => {
        const baseLabel = String(s.name || s.label || s.dataKey || "Value");
        const fullName =
          s.survivor && !baseLabel.includes(String(s.survivor))
            ? `${baseLabel} (${s.survivor})`
            : baseLabel;
        const rawColor = String(s.color || s.fill || "").replace("#", "").trim();
        const safeColor = /^[0-9A-Fa-f]{6}$/.test(rawColor) ? rawColor : "";
        return {
          name: fullName,
          color: safeColor,
          values: (chartData || []).map((pt) => {
            const v = Number(pt?.[s.dataKey] ?? 0);
            return Number.isFinite(v) ? Number(v.toFixed(2)) : 0;
          }),
        };
      });

      const groupByCols = Array.isArray(filteredData?.groupBy) ? filteredData.groupBy : [];
      const pivotSummary = groupByCols.length > 1 ? buildPivotSummary(rows, groupByCols) : null;
      const summaryMode = pivotSummary ? "pivot" : "flat";
      const summaryRowColumns = pivotSummary ? pivotSummary.rowColumns : groupByCols;
      const summaryHeaders = pivotSummary
        ? [
            ...pivotSummary.rowColumns,
            ...pivotSummary.columnValues.map(({ value }) =>
              prettyValue(value, pivotSummary.columnColumn),
            ),
            "Total",
          ]
        : [...groupByCols, "Sum of expenses"];
      const summaryRows = pivotSummary
        ? pivotSummary.rows.map((pivotRow) => [
            ...pivotSummary.rowColumns.map((col) => prettyValue(pivotRow.values[col], col)),
            ...pivotSummary.columnValues.map(({ key }) => {
              const entry = pivotRow.cells[key];
              if (!entry) return null;
              const num = Number(entry.total || 0);
              return Number.isFinite(num) ? Number(num.toFixed(2)) : 0;
            }),
            Number(Number(pivotRow.total || 0).toFixed(2)),
          ])
        : rows.map((r) => [
            ...groupByCols.map((col) => prettyValue(r?.[col], col)),
            Number(Number(r?.total || 0).toFixed(2)),
          ]);

      // Build per-survivor charts when multiple survivors are present
      const hasSurvivorGroup = groupByCols.includes("survivor");
      const hasCategoryGroup = groupByCols.includes("category");
      const periodCol = groupByCols.find((col) => isDateGroup(col)) || groupByCols[0];
      const survivorChartPalette = [
        "2563EB", "16A34A", "F59E0B", "DC2626", "7C3AED",
        "0891B2", "EA580C", "DB2777", "65A30D", "4F46E5",
      ];
      let survivorCharts = [];
      if (hasSurvivorGroup && rows.length > 0 && periodCol && periodCol !== "survivor") {
        const distinctSurvivors = Array.from(
          new Map(rows.map((r) => [stableValueKey(r.survivor), r.survivor])).entries(),
        )
          .map(([key, value]) => ({ key, value, label: prettyValue(value, "survivor") }))
          .sort((a, b) =>
            compareGroupValues({ survivor: a.value }, { survivor: b.value }, "survivor"),
          );

        if (distinctSurvivors.length > 1) {
          const distinctPeriods = Array.from(
            new Map(rows.map((r) => [stableValueKey(r[periodCol]), r[periodCol]])).entries(),
          )
            .map(([key, value]) => ({ key, value, label: prettyValue(value, periodCol) }))
            .sort((a, b) =>
              compareGroupValues({ [periodCol]: a.value }, { [periodCol]: b.value }, periodCol),
            );

          const distinctCategories = hasCategoryGroup
            ? Array.from(
                new Map(rows.map((r) => [stableValueKey(r.category), r.category])).entries(),
              )
                .map(([key, value]) => ({ key, value, label: prettyValue(value, "category") }))
                .sort((a, b) =>
                  compareGroupValues({ category: a.value }, { category: b.value }, "category"),
                )
            : [];

          survivorCharts = distinctSurvivors.map((surv, sIdx) => {
            const survRows = rows.filter((r) => stableValueKey(r.survivor) === surv.key);
            if (hasCategoryGroup && distinctCategories.length > 0) {
              const catTotals = new Map();
              survRows.forEach((r) => {
                const k = `${stableValueKey(r[periodCol])}\u001f${stableValueKey(r.category)}`;
                catTotals.set(k, (catTotals.get(k) || 0) + Number(r.total || 0));
              });
              const activeCats = distinctCategories.filter((cat) =>
                distinctPeriods.some(
                  (per) => (catTotals.get(`${per.key}\u001f${cat.key}`) || 0) > 0,
                ),
              );
              const catsToPlot = activeCats.length > 0 ? activeCats : distinctCategories;
              return {
                title: surv.label,
                labels: distinctPeriods.map((p) => p.label),
                stacked: true,
                series: catsToPlot.map((cat) => {
                  const globalCatIdx = distinctCategories.findIndex((c) => c.key === cat.key);
                  return {
                    name: cat.label,
                    color: survivorChartPalette[Math.max(0, globalCatIdx) % survivorChartPalette.length],
                    values: distinctPeriods.map((per) =>
                      Number((catTotals.get(`${per.key}\u001f${cat.key}`) || 0).toFixed(2)),
                    ),
                  };
                }),
              };
            }

            const periodTotals = new Map();
            survRows.forEach((r) => {
              const k = stableValueKey(r[periodCol]);
              periodTotals.set(k, (periodTotals.get(k) || 0) + Number(r.total || 0));
            });
            return {
              title: surv.label,
              labels: distinctPeriods.map((p) => p.label),
              stacked: false,
              series: [
                {
                  name: "Sum of expenses",
                  color: survivorChartPalette[sIdx % survivorChartPalette.length],
                  values: distinctPeriods.map((per) =>
                    Number((periodTotals.get(per.key) || 0).toFixed(2)),
                  ),
                },
              ],
            };
          });
        }
      }

      const blob = await downloadApiPostBlob("/dashboard/export-xlsx", {
        title: report?.label || "Dashboard Details",
        description: chartModel?.description || report?.help || "",
        reportKey: report?.key || "",
        selection: {
          categories: categoryFilters.length
            ? categories.filter((c) => categoryFilters.includes(String(c.id))).map((c) => c.name)
            : [],
          survivors: survivorFilters.length
            ? survivors.filter((s) => survivorFilters.includes(String(s.id))).map((s) => s.name)
            : [],
        },
        activeFilterSummary: [
          categoryFilters.length
            ? `Categories: ${categories.filter((c) => categoryFilters.includes(String(c.id))).map((c) => c.name).join(", ")}`
            : null,
          survivorFilters.length
            ? `Survivors: ${survivors.filter((s) => survivorFilters.includes(String(s.id))).map((s) => s.name).join(", ")}`
            : null,
        ]
          .filter(Boolean)
          .join(" | "),
        columns,
        rows,
        summaryMode,
        summaryGroupKeys: groupByCols,
        summaryRowColumnCount: summaryRowColumns.length,
        summaryHeaders,
        summaryRows,
        chartLabels,
        chartMultiLevelLabels: (chartData || []).map((pt) => [
          String(pt.chartLabel || pt.label || pt.period || "—"),
        ]),
        chartSeries,
        chartStacked: isStacked,
        survivorCharts,
      });

      const slug =
        String(report?.label || "dashboard-details")
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "")
          .slice(0, 60) || "dashboard-details";
      const fileName = `${slug}-${new Date().toISOString().slice(0, 10)}.xlsx`;
      const downloadUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = downloadUrl;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(downloadUrl);
      showToast(`Downloaded ${fileName}`, "success");
    } catch (err) {
      showToast(err?.message || "Failed to export Excel file", "error");
    } finally {
      setExportingExcel(false);
    }
  }

  const chartData = chartModel.data;

  const handleShareWhatsApp = () => {
    const rows = Array.isArray(filteredData?.rows) ? filteredData.rows : [];
    const totalVal = Number(filteredData?.total || 0);
    if (!rows.length && !(chartData && chartData.length)) {
      void shareOnWhatsApp("", "No dashboard data to share yet.");
      return;
    }

    const lines = [`*${report.label}*`];
    if (filteredData?.rangeLabel) {
      lines.push(`Period: ${filteredData.rangeLabel}`);
    }
    if (scheduleFilters.categoryLabels?.length) {
      lines.push(`Categories: ${scheduleFilters.categoryLabels.join(", ")}`);
    }
    if (scheduleFilters.survivorLabels?.length) {
      lines.push(`Survivors: ${scheduleFilters.survivorLabels.join(", ")}`);
    }

    const seriesList = Array.isArray(chartModel?.series) ? chartModel.series : [];
    const isMultiSeries = Boolean(chartModel?.multiSeries) && seriesList.length > 0;
    const periodPoints = (Array.isArray(chartData) ? chartData : []).map((pt) => {
      const val = isMultiSeries
        ? seriesList.reduce((acc, s) => acc + Number(pt[s.dataKey] || 0), 0)
        : Number(pt.chartValue ?? pt.total ?? pt.amount ?? 0);
      return {
        label: String(pt.chartLabel || pt.label || pt.period || "Period"),
        total: Math.round(val * 100) / 100,
      };
    });
    const nonZeroPoints = periodPoints.filter((p) => p.total > 0);
    const avgVal = periodPoints.length ? totalVal / periodPoints.length : 0;
    const peakPoint = nonZeroPoints.reduce(
      (best, cur) => (cur.total > (best?.total || 0) ? cur : best),
      null,
    );

    lines.push("", `*Total Expenses:* ${money(totalVal)}`);
    if (periodPoints.length > 1) {
      lines.push(`*Average / Period:* ${money(avgVal)}`);
    }
    if (peakPoint) {
      lines.push(`*Highest:* ${peakPoint.label} (${money(peakPoint.total)})`);
    }

    // Group breakdown if multi-series (e.g. survivor and/or category breakdown)
    if (isMultiSeries && totalVal > 0) {
      const hasBoth = Boolean(seriesList[0]?.category && seriesList[0]?.survivor);
      if (hasBoth) {
        const byCat = new Map();
        const bySurv = new Map();
        for (const s of seriesList) {
          const sum = (chartData || []).reduce((acc, pt) => acc + Number(pt[s.dataKey] || 0), 0);
          if (sum <= 0) continue;
          byCat.set(s.label, (byCat.get(s.label) || 0) + sum);
          bySurv.set(s.survivor, (bySurv.get(s.survivor) || 0) + sum);
        }
        const catRows = [...byCat.entries()]
          .map(([label, sum]) => ({ label, sum }))
          .sort((a, b) => b.sum - a.sum);
        const survRows = [...bySurv.entries()]
          .map(([label, sum]) => ({ label, sum }))
          .sort((a, b) => b.sum - a.sum);
        if (catRows.length) {
          lines.push("", "*By Category:*");
          catRows.slice(0, 12).forEach((c) => {
            const pct = Math.round((c.sum / totalVal) * 100);
            lines.push(`• ${c.label}: ${money(c.sum)} (${pct}%)`);
          });
        }
        if (survRows.length) {
          lines.push("", "*By Survivor:*");
          survRows.slice(0, 15).forEach((s) => {
            const pct = Math.round((s.sum / totalVal) * 100);
            lines.push(`• ${s.label}: ${money(s.sum)} (${pct}%)`);
          });
        }
      } else {
        const seriesTotals = seriesList
          .map((s) => {
            const sum = (chartData || []).reduce((acc, pt) => acc + Number(pt[s.dataKey] || 0), 0);
            return { label: s.label || s.dataKey, sum };
          })
          .filter((s) => s.sum > 0)
          .sort((a, b) => b.sum - a.sum);

        if (seriesTotals.length) {
          lines.push("", "*Breakdown:*");
          seriesTotals.slice(0, 15).forEach((s) => {
            const pct = Math.round((s.sum / totalVal) * 100);
            lines.push(`• ${s.label}: ${money(s.sum)} (${pct}%)`);
          });
        }
      }
    }

    if (periodPoints.length) {
      lines.push("", "*Period Summary:*");
      periodPoints.slice(0, 31).forEach((p) => {
        lines.push(`• ${p.label}: ${money(p.total)}`);
      });
    }

    void shareOnWhatsApp(lines.join("\n"));
  };

  const openInReports = () => {
    const groupBy =
      Array.isArray(data?.groupBy) && data.groupBy.length
        ? data.groupBy
        : (() => {
            const parts = String(reportKey || "").split("-");
            const periodMap = { daily: "date", weekly: "week", monthly: "month", yearly: "year" };
            const cols = [periodMap[parts[0]] || "date"];
            if (parts.includes("survivor")) cols.push("survivor");
            if (parts.includes("category")) cols.push("category");
            return cols;
          })();

    const rangeMatch = String(data?.rangeLabel || "").match(
      /^(\d{4}-\d{2}-\d{2})\s+to\s+(\d{4}-\d{2}-\d{2})$/,
    );
    const dateFrom = rangeMatch ? rangeMatch[1] : "";
    const dateTo = rangeMatch ? rangeMatch[2] : "";

    const activeFilterTypes = [];
    if (dateFrom || dateTo) activeFilterTypes.push("date");
    if (categoryFilters.length) activeFilterTypes.push("categories");
    if (survivorFilters.length) activeFilterTypes.push("survivors");

    const sortColumns = groupBy.map((column, index) => ({
      column,
      direction: index === 0 ? "desc" : "asc",
    }));

    const reportConfig = {
      activeFilters: activeFilterTypes,
      dateFilterType: dateFrom || dateTo ? "range" : "none",
      filters: {
        date: "",
        dateFrom,
        dateTo,
        month: "",
        year: "",
        hasProof: "",
        categoryItems: [],
        categories: [...categoryFilters],
        survivors: [...survivorFilters],
      },
      sortColumns,
      groupBy: [...groupBy],
      summarise: true,
    };

    try {
      sessionStorage.setItem(
        "job_status_open_report_config",
        JSON.stringify({ config: reportConfig, autoRun: true }),
      );
    } catch {
      // Ignore storage errors
    }

    navigate("/report");
  };

  const createSchedule = async (payload) => {
    setScheduleBusy(true);

    try {
      await api("/scheduled-reports", {
        method: "POST",

        body: JSON.stringify({
          ...payload,
          filters: payload?.filters ?? scheduleFilters,
        }),

        loadingMessage: "Creating email schedule…",
      });

      setScheduleOpen(false);
    } finally {
      setScheduleBusy(false);
    }
  };

  const stickyFilterSummaryText = useMemo(() => {
    const catMap = new Map(categories.map((c) => [String(c.id), c.name]));
    const survMap = new Map(survivors.map((s) => [String(s.id), s.full_name]));
    const catNames = categoryFilters.map((id) => catMap.get(String(id))).filter(Boolean);
    const survNames = survivorFilters.map((id) => survMap.get(String(id))).filter(Boolean);
    const parts = [
      `Categories: ${catNames.length ? catNames.join(", ") : "All"}`,
      `Survivors: ${survNames.length ? survNames.join(", ") : "All"}`,
    ];
    if (selectedPresetId) {
      const preset = filterPresets.find((pr) => String(pr.id) === String(selectedPresetId));
      if (preset?.name) parts.push(`Preset: ${preset.name}`);
    }
    return parts.join(" · ");
  }, [categories, survivors, categoryFilters, survivorFilters, selectedPresetId, filterPresets]);

  if (!report) {
    return (
      <section>
        <button className="secondary" type="button" onClick={() => navigate("/dashboard")}>
          <ArrowLeft size={17} />
          Back to Dashboard
        </button>

        <div className="empty-card">Dashboard report not found.</div>
      </section>
    );
  }

  return (
    <section>
      {showFloatingBanner ? (
        <div className="report-sticky-filter-banner" style={{ top: `${stickyHeaderOffset}px` }}>
          <Filter size={15} />
          <span>{stickyFilterSummaryText}</span>
        </div>
      ) : null}
      <div className="page-heading">
        <div>
          <button
            className="secondary dashboard-back-button"
            type="button"
            onClick={() => navigate("/dashboard")}
          >
            <ArrowLeft size={17} />
            Back to Dashboard
          </button>

          <h1>{report.label}</h1>

          <p>{report.help}. Click a bar or summary row to open the raw expense data.</p>
        </div>

        <div className="toolbar-actions">
          <button
            className="secondary whatsapp-share-btn"
            type="button"
            onClick={handleShareWhatsApp}
            disabled={loading && !data}
            title="Share smart summary on WhatsApp"
          >
            <WhatsAppIcon size={17} />
            WhatsApp
          </button>

          <button
            className="secondary"
            type="button"
            onClick={() => void handleDownloadExcel()}
            disabled={(loading && !data) || exportingExcel}
            title="Download dashboard details with bar chart and raw data as Excel (.xlsx)"
          >
            <FileSpreadsheet size={17} />
            {exportingExcel ? "Exporting…" : "Excel"}
          </button>

          {canOpenReports ? (
            <button
              className="secondary"
              type="button"
              onClick={openInReports}
              disabled={loading && !data}
              title="Open this dashboard report in the Reports page with current filters, grouping, sorting, and summarise applied"
            >
              <BarChart3 size={17} />
              Show report
            </button>
          ) : null}

          {canSchedule ? (
            <button className="secondary" type="button" onClick={() => setScheduleOpen(true)}>
              <CalendarClock size={17} />
              Schedule email
            </button>
          ) : null}

          {canSchedule ? (
            <button className="secondary" type="button" onClick={() => navigate("/job-status")}>
              <CalendarClock size={17} />
              Jobs
            </button>
          ) : null}

          <button className="secondary" type="button" onClick={load} disabled={loading}>
            <RefreshCw size={17} />
            Refresh
          </button>
        </div>
      </div>

      <div className="card dashboard-detail-filter-bar" ref={filterCardRef}>
        <div className="dashboard-detail-filter-head">
          <div
            className="dashboard-detail-filter-title"
            role="button"
            tabIndex={0}
            aria-expanded={!filtersCollapsed}
            onClick={() => setFiltersCollapsed((v) => !v)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                setFiltersCollapsed((v) => !v);
              }
            }}
            style={{ cursor: "pointer" }}
          >
            <span className="dashboard-detail-filter-icon">
              <Filter size={15} />
            </span>
            <div>
              <strong>Smart Instant Filters</strong>
              <small>
                Filter chart & summary table in real time across multiple categories and survivors
              </small>
            </div>
          </div>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            {categoryFilters.length > 0 || survivorFilters.length > 0 ? (
              <button
                type="button"
                className="secondary dashboard-filter-clear-btn"
                onClick={handleResetFilters}
              >
                <RotateCcw size={14} />
                Reset filters ({categoryFilters.length + survivorFilters.length})
              </button>
            ) : null}
            <button
              type="button"
              className="secondary"
              style={{ padding: "5px 9px" }}
              onClick={() => setFiltersCollapsed((v) => !v)}
              aria-expanded={!filtersCollapsed}
              title={filtersCollapsed ? "Expand filters" : "Collapse filters"}
            >
              {filtersCollapsed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
            </button>
          </div>
        </div>

        {!filtersCollapsed ? (
          <>
            <div className="dashboard-detail-filter-grid">
              <SmartMultiSelect
                label="Categories"
                icon={Tags}
                placeholder="All categories included — click to select…"
                options={categoryOptions}
                selectedIds={categoryFilters}
                onChange={handleCategoryFiltersChange}
              />

              <SmartMultiSelect
                label="Survivors"
                icon={Users}
                placeholder="All survivors included — click to select…"
                options={survivorOptions}
                selectedIds={survivorFilters}
                onChange={handleSurvivorFiltersChange}
              />
            </div>

            <div
              className="dashboard-detail-preset-bar"
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: "10px",
                alignItems: "center",
                marginTop: "12px",
                paddingTop: "12px",
                borderTop: "1px solid var(--line, #d6e4ef)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "6px", flex: "1 1 220px" }}>
                <select
                  value={selectedPresetId}
                  onChange={(e) => handleApplyPreset(e.target.value)}
                  aria-label="Restore saved filter preset"
                  style={{ flex: 1, minWidth: 0 }}
                >
                  <option value="">Restore saved filter…</option>
                  {filterPresets.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.name} ({preset.categories?.length || 0} cat,{" "}
                      {preset.survivors?.length || 0} surv)
                    </option>
                  ))}
                </select>
                {selectedPresetId ? (
                  <button
                    type="button"
                    className="secondary"
                    onClick={handleDeletePreset}
                    title="Delete selected filter preset"
                    aria-label="Delete selected filter preset"
                    style={{ padding: "8px 10px", color: "var(--danger, #dc2626)" }}
                  >
                    <Trash2 size={15} />
                  </button>
                ) : null}
              </div>

              <form
                onSubmit={handleSavePreset}
                style={{ display: "flex", alignItems: "center", gap: "6px", flex: "1 1 260px" }}
              >
                <input
                  type="text"
                  maxLength={150}
                  value={presetName}
                  onChange={(e) => setPresetName(e.target.value)}
                  placeholder="Save filter name (e.g. Food & Medicine)…"
                  aria-label="Filter preset name"
                  style={{ flex: 1, minWidth: 0 }}
                />
                <button
                  type="submit"
                  className="secondary"
                  disabled={
                    savingPreset ||
                    !String(presetName || "").trim() ||
                    (categoryFilters.length === 0 && survivorFilters.length === 0)
                  }
                >
                  <Save size={15} /> {savingPreset ? "Saving…" : "Save filter"}
                </button>
              </form>
            </div>
          </>
        ) : null}
      </div>

      {loading && !filteredData ? (
        <div className="empty-card">Loading dashboard report…</div>
      ) : filteredData ? (
        <>
          <div className="dashboard-detail-summary">
            <div className="summary-card dashboard-summary-card">
              <span>Summarised expenses</span>

              <strong>{money(filteredData.total)}</strong>
            </div>

            <div className="summary-card dashboard-summary-card">
              <span>Summary rows</span>

              <strong>{filteredData.rows?.length || 0}</strong>
            </div>

            <div className="summary-card dashboard-summary-card">
              <span>Date range</span>

              <strong>{filteredData.rangeLabel}</strong>
            </div>
          </div>

          {chartData.length ? (
            <div className="card dashboard-detail-chart">
              <div className="card-title">
                <strong>
                  <BarChart3 size={17} />
                  Summary bar chart
                </strong>

                <span>{chartModel.description}</span>
              </div>

              <div className="dashboard-detail-chart-scroll">
                <div
                  className="dashboard-detail-chart-inner"
                  style={{
                    minWidth: `${chartModel.minWidth}px`,
                  }}
                >
                  {chartModel.stackedCategory ? (
                    <div className="dashboard-chart-legend">
                      {chartModel.categories.map((item) => (
                        <div className="report-chart-legend-group" key={item.label}>
                          <strong>
                            <i style={{ background: item.fill }} />
                            {item.label}
                          </strong>
                          {item.shades.map((shade) => (
                            <span key={`${item.label}-${shade.label}`}>
                              <i style={{ background: shade.fill }} />
                              {shade.label}
                            </span>
                          ))}
                        </div>
                      ))}
                    </div>
                  ) : null}
                  <ResponsiveContainer width="100%" height={380}>
                    <BarChart
                      data={chartData}
                      margin={{
                        top: 8,
                        right: 18,
                        left: 10,
                        bottom: chartModel.multiSeries ? 55 : 90,
                      }}
                    >
                      <CartesianGrid strokeDasharray="3 3" />

                      <XAxis
                        dataKey="chartLabel"
                        angle={chartModel.multiSeries ? 0 : -35}
                        textAnchor={chartModel.multiSeries ? "middle" : "end"}
                        interval={0}
                        height={chartModel.multiSeries ? 72 : 100}
                        tick={
                          chartModel.pivotGrouping
                            ? (props) => (
                                <PivotChartTick
                                  {...props}
                                  chartData={chartData}
                                  groupBy={data.groupBy}
                                />
                              )
                            : {
                                fontSize: 10,
                              }
                        }
                      />

                      <YAxis />

                      <Tooltip
                        wrapperClassName="dashboard-detail-tooltip"
                        wrapperStyle={{ pointerEvents: "auto", zIndex: 1000 }}
                        content={
                          <DashboardChartTooltip
                            onSelectRow={(row) =>
                              openDrilldown(
                                navigate,
                                report.key,
                                filteredData.groupBy,
                                row,
                                activeFilters,
                              )
                            }
                          />
                        }
                      />

                      {!chartModel.stackedCategory && chartModel.multiSeries ? <Legend /> : null}

                      {chartModel.series.map((series) => (
                        <Bar
                          key={series.dataKey}
                          dataKey={series.dataKey}
                          name={
                            chartModel.stackedCategory
                              ? `${series.category} • ${series.survivor}`
                              : series.label
                          }
                          fill={series.fill}
                          stackId={series.stackId}
                          barSize={
                            chartModel.stackedCategory
                              ? 34
                              : chartModel.stackedPeriodCategory
                                ? 56
                                : 100
                          }
                          cursor="pointer"
                          stroke="var(--surface)"
                          strokeWidth={2.5}
                          legendType={chartModel.stackedCategory ? "none" : undefined}
                          onClick={(entry) => {
                            const row =
                              entry?.payload?._groupRows?.[series.dataKey] || entry?.payload;
                            if (row) {
                              openDrilldown(
                                navigate,
                                report.key,
                                filteredData.groupBy,
                                row,
                                activeFilters,
                              );
                            }
                          }}
                        >
                          <LabelList
                            dataKey={series.dataKey}
                            position="inside"
                            fill="#ffffff"
                            fontSize={9}
                            formatter={(value) =>
                              Number(value) > 0 ? `₹${Number(value).toFixed(0)}` : ""
                            }
                          />
                        </Bar>
                      ))}
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          ) : (
            <div className="empty-card">No expenses found in this date range.</div>
          )}

          <div className="card dashboard-summary-table-card">
            <div className="card-title">
              <strong>Summarise report</strong>

              <span>Grouped by {data.groupBy?.join(", ")} · sum of expenses</span>
            </div>

            {filteredData.rows?.length ? (
              <div className="table-scroll">
                {filteredData.groupBy?.length > 1 ? (
                  <PivotSummaryTable
                    data={filteredData}
                    report={report}
                    navigate={navigate}
                    activeFilters={activeFilters}
                  />
                ) : (
                  <table className="data-table dashboard-summary-table">
                    <thead>
                      <tr>
                        {(filteredData.groupBy || []).map((column) => (
                          <th key={column}>{column}</th>
                        ))}

                        <th className="number-cell">Sum of expenses</th>
                      </tr>
                    </thead>

                    <tbody>
                      {buildMergedCells(filteredData.rows, filteredData.groupBy || []).map(
                        ({ row, rowIndex, cells }) => (
                          <tr key={`${rowIndex}-${rowLabel(row, filteredData.groupBy || [])}`}>
                            {(filteredData.groupBy || []).map((column, columnIndex) => {
                              const cell = cells[columnIndex];

                              if (cell.hidden) {
                                return null;
                              }

                              return (
                                <td
                                  key={column}
                                  rowSpan={cell.rowSpan > 1 ? cell.rowSpan : undefined}
                                  className={
                                    cell.rowSpan > 1 ? "dashboard-summary-merged-cell" : undefined
                                  }
                                >
                                  {prettyValue(row[column], column)}
                                </td>
                              );
                            })}

                            <td className="number-cell">
                              <button
                                type="button"
                                className="table-link-button"
                                onClick={() =>
                                  openDrilldown(
                                    navigate,
                                    report.key,
                                    filteredData.groupBy,
                                    row,
                                    activeFilters,
                                  )
                                }
                              >
                                {money(row.total)}
                              </button>
                            </td>
                          </tr>
                        ),
                      )}
                    </tbody>
                  </table>
                )}
              </div>
            ) : (
              <div className="empty-card">No summary rows match the selected filters.</div>
            )}
          </div>
        </>
      ) : null}

      <Modal
        open={scheduleOpen}
        title={`Schedule ${report.label} email`}
        onClose={() => scheduleBusy || setScheduleOpen(false)}
      >
        <ScheduledReportForm
          report={report}
          filters={scheduleFilters}
          recipient={user?.email}
          onSubmit={createSchedule}
          busy={scheduleBusy}
          isAdmin={user?.role === "admin"}
        />
      </Modal>
    </section>
  );
}

function DashboardChartTooltip({ active, payload, label, onSelectRow }) {
  if (!active || !Array.isArray(payload) || !payload.length) return null;

  const items = payload.filter((entry) => Number(entry?.value || 0) > 0);
  if (!items.length) return null;

  const resolveRow = (entry) => entry?.payload?._groupRows?.[entry?.dataKey] || entry?.payload;

  const handleCardClick = () => {
    if (items.length === 1) {
      const row = resolveRow(items[0]);
      if (row) onSelectRow(row);
    }
  };

  return (
    <div
      className={`dashboard-chart-tooltip-card${items.length === 1 ? " is-single" : ""}`}
      onClick={handleCardClick}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div className="dashboard-chart-tooltip-head">
        <strong>{label}</strong>
        <small>Click to drill down</small>
      </div>
      <div className="dashboard-chart-tooltip-list">
        {items.map((entry, idx) => {
          const row = resolveRow(entry);
          return (
            <button
              key={`${entry.dataKey || entry.name || idx}`}
              type="button"
              className="dashboard-chart-tooltip-item"
              onClick={(e) => {
                e.stopPropagation();
                if (row) onSelectRow(row);
              }}
            >
              <span
                className="dashboard-chart-tooltip-dot"
                style={{ background: entry.color || entry.fill || "var(--primary)" }}
              />
              <span className="dashboard-chart-tooltip-name">{entry.name}</span>
              <strong className="dashboard-chart-tooltip-value">{money(entry.value)}</strong>
              <span className="dashboard-chart-tooltip-arrow" aria-hidden="true">
                →
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function PivotSummaryTable({ data, report, navigate, activeFilters }) {
  const pivot = buildPivotSummary(data.rows, data.groupBy);

  if (!pivot) return null;

  const merged = buildMergedCells(
    pivot.rows.map((item) => item.values),
    pivot.rowColumns,
  );

  return (
    <table className="data-table dashboard-summary-table dashboard-pivot-table">
      <thead>
        <tr>
          {pivot.rowColumns.map((column) => (
            <th key={column}>{column}</th>
          ))}

          {pivot.columnValues.map(({ key, value }) => (
            <th key={key} className="number-cell">
              {prettyValue(value, pivot.columnColumn)}
            </th>
          ))}

          <th className="number-cell">Total</th>
        </tr>
      </thead>

      <tbody>
        {pivot.rows.map((pivotRow, rowIndex) => {
          const cells = merged[rowIndex].cells;

          return (
            <tr key={`${rowIndex}-${pivot.rowColumns.map((c) => pivotRow.values[c]).join("-")}`}>
              {pivot.rowColumns.map((column, columnIndex) => {
                const cell = cells[columnIndex];

                if (cell.hidden) {
                  return null;
                }

                return (
                  <td
                    key={column}
                    rowSpan={cell.rowSpan > 1 ? cell.rowSpan : undefined}
                    className={cell.rowSpan > 1 ? "dashboard-summary-merged-cell" : undefined}
                  >
                    {prettyValue(pivotRow.values[column], column)}
                  </td>
                );
              })}

              {pivot.columnValues.map(({ key }) => {
                const entry = pivotRow.cells[key];

                return (
                  <td key={key} className="number-cell">
                    {entry ? (
                      <button
                        type="button"
                        className="table-link-button"
                        onClick={() =>
                          openDrilldown(
                            navigate,
                            report.key,
                            data.groupBy,
                            entry.row,
                            activeFilters,
                          )
                        }
                      >
                        {money(entry.total)}
                      </button>
                    ) : (
                      "—"
                    )}
                  </td>
                );
              })}

              <td className="number-cell">
                <strong>{money(pivotRow.total)}</strong>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function buildChartModel(data) {
  const rows = data?.rows || [];
  const groupBy = data?.groupBy || [];

  if (groupBy.length <= 1) {
    const grouped = new Map();
    rows.forEach((row) => {
      const key = stableValueKey(row[groupBy[0]]);
      const amount = Number(row.total || 0);
      const existing = grouped.get(key);
      grouped.set(
        key,
        existing ? { ...existing, total: Number(existing.total || 0) + amount } : row,
      );
    });
    const chartRows = Array.from(grouped.values());
    return {
      multiSeries: false,
      stackedCategory: false,
      minWidth: Math.max(720, chartRows.length * 72 + 120),
      description: "Each bar represents one summary-table row.",
      data: chartRows.map((row, index) => ({
        ...row,
        chartLabel: rowLabel(row, groupBy),
        chartValue: Number(row.total || 0),
        index,
      })),
      series: [{ dataKey: "chartValue", label: "Sum of expenses", fill: "var(--accent)" }],
    };
  }

  const period = groupBy.find((column) => isDateGroup(column));
  const category = groupBy.includes("category") ? "category" : null;
  const survivor = groupBy.includes("survivor") ? "survivor" : null;
  const xColumn =
    period || groupBy.find((column) => column !== survivor && column !== category) || groupBy[0];

  if (category && survivor) {
    const categoryValues = [
      ...new Map(rows.map((row) => [String(row[category] ?? "—"), row[category]])).entries(),
    ];
    const survivorValues = [
      ...new Map(rows.map((row) => [String(row[survivor] ?? "—"), row[survivor]])).entries(),
    ];
    const palette = Array.from({ length: 8 }, (_, i) => `var(--dashboard-series-${i + 1})`);
    const survivorCount = Math.max(survivorValues.length, 1);
    const shadeFor = (categoryIndex, survivorIndex) =>
      `color-mix(in srgb, ${palette[categoryIndex % palette.length]} ${Math.round(35 + ((survivorIndex + 1) / survivorCount) * 65)}%, white)`;
    const series = [];
    categoryValues.forEach(([categoryKey, categoryValue], categoryIndex) => {
      survivorValues.forEach(([survivorKey, survivorValue]) => {
        series.push({
          dataKey: `cat_${categoryIndex}_surv_${survivorKey.replace(/[^a-zA-Z0-9_-]/g, "_")}`,
          label: prettyValue(categoryValue, category),
          category: String(categoryValue ?? "—"),
          survivor: prettyValue(survivorValue, survivor),
          stackId: `category_${categoryIndex}`,
          fill: shadeFor(
            categoryIndex,
            survivorValues.findIndex(([key]) => key === survivorKey),
          ),
          legendType: "none",
        });
      });
    });
    const chartRows = new Map();
    rows.forEach((row) => {
      const xKey = stableValueKey(row[xColumn]);
      if (!chartRows.has(xKey))
        chartRows.set(xKey, {
          chartLabel: prettyValue(row[xColumn], xColumn),
          [xColumn]: row[xColumn],
          _groupRows: {},
        });
      const target = chartRows.get(xKey);
      const categoryIndex = categoryValues.findIndex(
        ([key]) => key === String(row[category] ?? "—"),
      );
      const dataKey = `cat_${categoryIndex}_surv_${String(row[survivor] ?? "—").replace(/[^a-zA-Z0-9_-]/g, "_")}`;
      target[dataKey] = Number(target[dataKey] || 0) + Number(row.total || 0);
      target._groupRows[dataKey] = row;
    });
    return {
      multiSeries: true,
      stackedCategory: true,
      pivotGrouping: false,
      minWidth: Math.max(720, chartRows.size * Math.max(categoryValues.length, 1) * 74 + 160),
      description: `${xColumn} on the X-axis; categories are the legend and survivors are stacked within each category. Click any segment to drill down.`,
      data: Array.from(chartRows.values()),
      series,
      categories: categoryValues.map(([, value], index) => ({
        label: prettyValue(value, category),
        fill: palette[index % palette.length],
        shades: survivorValues.map(([, survivorValue], survivorIndex) => ({
          label: prettyValue(survivorValue, survivor),
          fill: shadeFor(index, survivorIndex),
        })),
      })),
    };
  }

  const seriesColumn = groupBy.find((column) => column !== xColumn) || groupBy[1];
  const isPeriodStacked = seriesColumn === "category" || seriesColumn === "survivor";
  const seriesPlural = seriesColumn === "category" ? "categories" : `${seriesColumn}s`;
  const seriesMap = new Map();
  const chartRows = new Map();
  rows.forEach((row) => {
    const seriesKey = stableValueKey(row[seriesColumn]);
    if (!seriesMap.has(seriesKey)) {
      const index = seriesMap.size;
      seriesMap.set(seriesKey, {
        dataKey: `series_${index}`,
        label: prettyValue(row[seriesColumn], seriesColumn),
        fill: `var(--dashboard-series-${(index % 8) + 1})`,
        stackId: isPeriodStacked ? `${seriesColumn}_stack` : undefined,
      });
    }
    const xKey = stableValueKey(row[xColumn]);
    if (!chartRows.has(xKey))
      chartRows.set(xKey, {
        chartLabel: prettyValue(row[xColumn], xColumn),
        [xColumn]: row[xColumn],
        _groupRows: {},
      });
    const target = chartRows.get(xKey);
    const series = seriesMap.get(seriesKey);
    target[series.dataKey] = Number(target[series.dataKey] || 0) + Number(row.total || 0);
    target._groupRows[series.dataKey] = row;
  });
  return {
    multiSeries: true,
    stackedCategory: false,
    stackedPeriodCategory: isPeriodStacked,
    pivotGrouping: false,
    minWidth: isPeriodStacked
      ? Math.max(720, chartRows.size * 96 + 140)
      : Math.max(720, chartRows.size * Math.max(seriesMap.size, 1) * 60 + 140),
    description: isPeriodStacked
      ? `${xColumn} on the X-axis with ${seriesPlural} stacked by ${xColumn}. Click any segment to drill down.`
      : `${xColumn} on the X-axis with ${seriesColumn} as the legend. Click any bar to drill down.`,
    data: Array.from(chartRows.values()),
    series: Array.from(seriesMap.values()),
  };
}

function openDrilldown(navigate, reportKey, groupBy, row, activeFilters = {}) {
  const selection = {};

  for (const column of groupBy) {
    selection[column] = row[column];
  }

  if (row.category_id != null) {
    selection.category_id = row.category_id;
  } else if (Array.isArray(activeFilters.categories) && activeFilters.categories.length) {
    selection.categories = activeFilters.categories;
  }

  if (row.survivor_id != null) {
    selection.survivor_id = row.survivor_id;
  } else if (Array.isArray(activeFilters.survivors) && activeFilters.survivors.length) {
    selection.survivors = activeFilters.survivors;
  }

  const query = encodeURIComponent(JSON.stringify(selection));

  navigate(`/dashboard/drilldown/${reportKey}?selection=${query}`);
}
