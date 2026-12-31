/**
 * @file frontend/src/pages/Reports/Reports.jsx
 * @description React page component for Reports.
 * @exports Reports
 */

import React, { useEffect, useMemo, useRef, useState } from "react";
import RequiredStar from "../../components/RequiredStar/RequiredStar";
import { usePersistedModalState } from "../../hooks/usePersistedModalState";
import { useCollapsibleState } from "../../hooks/useCollapsiblePreference";
import { useGlobalLocationFilter } from "../../hooks/useGlobalLocationFilter";
import { ALL_ITEMS_PAGE_SIZE, usePaginationEnabled } from "../../hooks/usePaginationPreference";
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
import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  Download,
  ExternalLink,
  Mail,
  CalendarClock,
  ChevronDown,
  ChevronRight,
  Filter,
  FolderOpen,
  Play,
  Plus,
  RotateCcw,
  Save,
  Share2,
  MessageSquareText,
  ShoppingCart,
  Users,
  CheckCircle2,
  UserRoundX,
  Trash2,
  X,
} from "lucide-react";
import { api, downloadApiPostBlob, showToast } from "../../lib/api";
import { saveOrOpenBlob } from "../../lib/download";
import { shareOnWhatsApp } from "../../lib/whatsappShare";
import WhatsAppIcon from "../../components/WhatsAppIcon/WhatsAppIcon";
import Pagination from "../../components/Pagination/Pagination";
import { useSwipePagination } from "../../hooks/useSwipePagination";
import Modal from "../../components/Modal/Modal";
import ProofViewer from "../../components/ProofViewer/ProofViewer";
import ReportDrilldownDrawer from "./ReportDrilldownDrawer";
import { formatDateKolkata, todayKolkata } from "../../utils/dates.js";
import { useHolidayTheme } from "../../hooks/useHolidayTheme";

const GROUP_OPTIONS = [
  ["date", "Date"],
  ["week", "Week"],
  ["month", "Month"],
  ["year", "Year"],
  ["location", "Location"],
  ["category", "Category"],
  ["item", "Item"],
  ["survivor", "Survivor"],
];

const SORT_OPTIONS = [
  ["date", "Date"],
  ["location", "Location"],
  ["category", "Category"],
  ["item", "Item"],
  ["survivor", "Survivor"],
];

const GROUP_SORT_BASE_OPTIONS = [
  ["date", "Date"],
  ["location", "Location"],
  ["survivor", "Survivor"],
  ["category", "Category"],
  ["item", "Item"],
  ["price", "Price"],
];

const FILTER_OPTIONS = [
  ["date", "Date / range / month / year"],
  ["hasProof", "Has proof"],
  ["locations", "Location"],
  ["categories", "Category"],
  ["survivors", "Survivors"],
];

const initialConfig = {
  activeFilters: [],
  dateFilterType: "none",

  filters: {
    date: "",
    dateFrom: "",
    dateTo: "",
    month: "",
    year: "",
    hasProof: "",
    categoryItems: [],
    categories: [],
    locations: [],
    survivors: [],
  },

  sortColumns: [],
  groupBy: [],
  summarise: false,
};

function optionLabel(options, value) {
  return options.find(([key]) => key === value)?.[1] || value;
}

function normalizeLoaded(config = {}) {
  const active = Array.isArray(config.activeFilters)
    ? config.activeFilters
    : [
        ...(config.dateFilterType && config.dateFilterType !== "none" ? ["date"] : []),
        ...(config.filters?.hasProof ? ["hasProof"] : []),
        ...(config.filters?.locations?.length ? ["locations"] : []),
        ...(config.filters?.categories?.length ? ["categories"] : []),
        ...(config.filters?.categoryItems?.length ? ["categoryItems"] : []),
        ...(config.filters?.survivors?.length ? ["survivors"] : []),
      ];

  return {
    ...initialConfig,
    ...config,

    activeFilters: [...new Set(active)],

    filters: {
      ...initialConfig.filters,
      ...(config.filters || {}),
      // Saved selections may have been created by older app versions.
      // Always normalize multi-select values before the UI reads .length/includes.
      categoryItems: Array.isArray(config.filters?.categoryItems)
        ? config.filters.categoryItems
        : [],
      categories: Array.isArray(config.filters?.categories) ? config.filters.categories : [],
      locations: Array.isArray(config.filters?.locations) ? config.filters.locations : [],
      survivors: Array.isArray(config.filters?.survivors) ? config.filters.survivors : [],
    },

    sortColumns: Array.isArray(config.sortColumns) ? config.sortColumns : [],

    groupBy: Array.isArray(config.groupBy) ? config.groupBy : [],
  };
}

function formatCell(value, column) {
  if (value === null || value === undefined || value === "") {
    return "—";
  }

  if (
    column === "total" ||
    column === "total_cost" ||
    column === "expense_amount" ||
    column === "report_amount" ||
    column === "share_price"
  ) {
    return `₹${Number(value).toFixed(2)}`;
  }

  if (column === "expense_date") {
    return formatDateKolkata(value);
  }

  if (column === "quantity") {
    return String(value);
  }

  return String(value);
}

function buildUiShareRows(rows) {
  const map = new Map();
  const numeric = (...values) => {
    for (const value of values) {
      if (value !== null && value !== undefined && value !== "") {
        const parsed = Number(value);
        if (Number.isFinite(parsed)) return parsed;
      }
    }
    return null;
  };

  for (const row of rows || []) {
    const key =
      row.expense_id ??
      row.id ??
      [row.expense_date, row.category, row.item, row.comment].join("\u0001");

    if (!map.has(key)) {
      map.set(key, { ...row, survivorShares: [], _shareNames: new Set() });
    }

    const target = map.get(key);
    let nestedShares = row.survivor_shares;
    if (typeof nestedShares === "string") {
      try {
        nestedShares = JSON.parse(nestedShares);
      } catch {
        nestedShares = [];
      }
    }
    if (Array.isArray(nestedShares) && nestedShares.length) {
      for (const item of nestedShares) {
        const name = item?.name ? String(item.name) : "";
        if (!name || target._shareNames.has(name)) continue;
        target._shareNames.add(name);
        const amount = numeric(item.amount, item.share_amount, item.share_price);
        target.survivorShares.push({ name, amount });
      }
    } else {
      const name = row.survivor && row.survivor !== "—" ? String(row.survivor) : "";
      if (name && !target._shareNames.has(name)) {
        target._shareNames.add(name);
        const amount = numeric(row.report_amount, row.share_price, row.amount);
        target.survivorShares.push({ name, amount });
      }
    }
  }

  return [...map.values()].map((row) => {
    const shares = row.survivorShares;
    const expenseTotal = numeric(row.total_cost, row.expense_total, row.total);
    const knownShareTotal = shares.reduce(
      (sum, item) => sum + (item.amount == null ? 0 : item.amount),
      0,
    );
    const total = expenseTotal != null && expenseTotal > 0 ? expenseTotal : knownShareTotal;

    const share = shares.length
      ? shares
          .map((item) => {
            const amount = item.amount == null ? 0 : item.amount;
            const percentage = total > 0 ? ` (${((amount / total) * 100).toFixed(2)}%)` : "";
            return `${item.name}: ₹${amount.toFixed(2)}${percentage}`;
          })
          .join("\n")
      : "No survivor share recorded";

    const { survivorShares, _shareNames, survivor, ...clean } = row;
    return { ...clean, share };
  });
}

/*
 * Calculate a display total without counting an expense once per survivor.
 * Prefer total_cost once per unique expense; only fall back to share amounts
 * when the expense total is not present in the response.
 */
function calculateDisplayTotal(rows) {
  if (!Array.isArray(rows) || !rows.length) return 0;

  const expenses = new Map();
  let fallbackShares = 0;
  let hasExpenseTotals = false;

  for (const row of rows) {
    const key =
      row.expense_id ??
      row.id ??
      [row.expense_date, row.category, row.item, row.comment].join("\u0001");
    const totalValue = row.total_cost ?? row.expense_total ?? row.total;
    const totalCost =
      totalValue !== null && totalValue !== undefined && totalValue !== ""
        ? Number(totalValue)
        : NaN;

    if (Number.isFinite(totalCost)) {
      hasExpenseTotals = true;
      if (!expenses.has(key)) expenses.set(key, totalCost);
      continue;
    }

    const amountValue = row.report_amount ?? row.share_price ?? row.amount ?? row.expense_amount;
    const amount =
      amountValue !== null && amountValue !== undefined && amountValue !== ""
        ? Number(amountValue)
        : NaN;
    if (Number.isFinite(amount)) fallbackShares += amount;
  }

  return hasExpenseTotals
    ? [...expenses.values()].reduce((sum, value) => sum + value, 0)
    : fallbackShares;
}

function reportChartValue(value, column) {
  if (value == null || value === "") return "—";
  if (["date", "week", "month"].includes(column)) {
    const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
    if (!Number.isNaN(date.getTime())) {
      return new Intl.DateTimeFormat("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      }).format(date);
    }
  }
  return String(value);
}

function buildReportChartModel(result, fallbackGroupBy = []) {
  const rows = Array.isArray(result?.rows) ? result.rows : [];
  const inferredColumns = Array.isArray(result?.columns)
    ? result.columns.filter((col) => col !== "total")
    : [];
  const groupBy =
    Array.isArray(result?.groupBy) && result.groupBy.length
      ? result.groupBy
      : Array.isArray(fallbackGroupBy) && fallbackGroupBy.length
        ? fallbackGroupBy
        : inferredColumns;

  if (groupBy.length <= 1) {
    const grouped = new Map();
    rows.forEach((row) => {
      const key = String(groupBy[0] ? (row[groupBy[0]] ?? "—") : "Total");
      const amount = Number(row.total || 0);
      const existing = grouped.get(key);
      grouped.set(
        key,
        existing ? { ...existing, total: Number(existing.total || 0) + amount } : row,
      );
    });
    const chartRows = [...grouped.values()];
    return {
      multiSeries: false,
      stackedCategory: false,
      stackedPeriodCategory: false,
      minWidth: Math.max(720, chartRows.length * 72 + 120),
      data: chartRows.map((row, index) => ({
        ...row,
        chartLabel: groupBy[0] ? reportChartValue(row[groupBy[0]], groupBy[0]) : "Total",
        chartValue: Number(row.total || 0),
        index,
      })),
      series: [{ dataKey: "chartValue", label: "Sum of expenses", fill: "var(--primary)" }],
      description: "Each bar represents one summary-table row.",
    };
  }

  const period = groupBy.find((column) => ["date", "week", "month", "year"].includes(column));
  const category = groupBy.includes("category") ? "category" : null;
  const survivor = groupBy.includes("survivor") ? "survivor" : null;
  const xColumn =
    period || groupBy.find((column) => column !== survivor && column !== category) || groupBy[0];

  if (category && survivor && xColumn !== category && xColumn !== survivor) {
    const categoryValues = [
      ...new Map(rows.map((row) => [String(row[category] ?? "—"), row[category]])).entries(),
    ];
    const survivorValues = [
      ...new Map(rows.map((row) => [String(row[survivor] ?? "—"), row[survivor]])).entries(),
    ];
    const dataMap = new Map();
    const series = [];
    const palette = Array.from({ length: 8 }, (_, i) => `var(--dashboard-series-${i + 1})`);
    const survivorCount = Math.max(survivorValues.length, 1);
    const shadeFor = (categoryIndex, survivorIndex) =>
      `color-mix(in srgb, ${palette[categoryIndex % palette.length]} ${Math.round(35 + ((survivorIndex + 1) / survivorCount) * 65)}%, white)`;

    categoryValues.forEach(([categoryKey, categoryValue], categoryIndex) => {
      survivorValues.forEach(([survivorKey, survivorValue]) => {
        const dataKey = `cat_${categoryIndex}_surv_${survivorKey.replace(/[^a-zA-Z0-9_-]/g, "_")}`;
        series.push({
          dataKey,
          label: reportChartValue(categoryValue, category),
          category: String(categoryValue ?? "—"),
          survivor: reportChartValue(survivorValue, survivor),
          stackId: `category_${categoryIndex}`,
          fill: shadeFor(
            categoryIndex,
            survivorValues.findIndex(([key]) => key === survivorKey),
          ),
          legendType: "none",
        });
      });
    });

    rows.forEach((row) => {
      const xKey = String(row[xColumn] ?? "—");
      if (!dataMap.has(xKey))
        dataMap.set(xKey, { chartLabel: reportChartValue(row[xColumn], xColumn), _groupRows: {} });
      const target = dataMap.get(xKey);
      const ci = categoryValues.findIndex(([key]) => key === String(row[category] ?? "—"));
      const dataKey = `cat_${ci}_surv_${String(row[survivor] ?? "—").replace(/[^a-zA-Z0-9_-]/g, "_")}`;
      target[dataKey] = Number(target[dataKey] || 0) + Number(row.total || 0);
      target._groupRows[dataKey] = row;
    });

    return {
      multiSeries: true,
      stackedCategory: true,
      stackedPeriodCategory: false,
      minWidth: Math.max(720, dataMap.size * Math.max(categoryValues.length, 1) * 74 + 160),
      data: [...dataMap.values()],
      series,
      categories: categoryValues.map(([, value], index) => ({
        label: reportChartValue(value, category),
        fill: palette[index % palette.length],
        shades: survivorValues.map(([, survivorValue], survivorIndex) => ({
          label: reportChartValue(survivorValue, survivor),
          fill: shadeFor(index, survivorIndex),
        })),
      })),
      description: `${xColumn} on the X-axis; categories are the legend and survivors are stacked within each category.`,
    };
  }

  const seriesColumn = groupBy.find((column) => column !== xColumn) || groupBy[1];
  const isPeriodStacked = seriesColumn === "category" || seriesColumn === "survivor";
  const seriesPlural = seriesColumn === "category" ? "categories" : `${seriesColumn}s`;
  const seriesMap = new Map();
  const dataMap = new Map();
  rows.forEach((row) => {
    const seriesKey = String(row[seriesColumn] ?? "—");
    if (!seriesMap.has(seriesKey)) {
      const index = seriesMap.size;
      seriesMap.set(seriesKey, {
        dataKey: `series_${index}`,
        label: reportChartValue(row[seriesColumn], seriesColumn),
        fill: `var(--dashboard-series-${(index % 8) + 1})`,
        stackId: isPeriodStacked ? `${seriesColumn}_stack` : undefined,
      });
    }
    const xKey = String(row[xColumn] ?? "—");
    if (!dataMap.has(xKey))
      dataMap.set(xKey, { chartLabel: reportChartValue(row[xColumn], xColumn), _groupRows: {} });
    const target = dataMap.get(xKey);
    const series = seriesMap.get(seriesKey);
    target[series.dataKey] = Number(target[series.dataKey] || 0) + Number(row.total || 0);
    target._groupRows[series.dataKey] = row;
  });
  return {
    multiSeries: true,
    stackedCategory: false,
    stackedPeriodCategory: isPeriodStacked,
    minWidth: isPeriodStacked
      ? Math.max(720, dataMap.size * 96 + 140)
      : Math.max(720, dataMap.size * Math.max(seriesMap.size, 1) * 60 + 140),
    data: [...dataMap.values()],
    series: [...seriesMap.values()],
    description: isPeriodStacked
      ? `${xColumn} on the X-axis with ${seriesPlural} stacked by ${xColumn}.`
      : `${xColumn} on the X-axis with ${seriesColumn} as the legend.`,
  };
}

function reportPreferenceStorageKey(userId) {
  return `report_page_config:${userId || "anon"}`;
}

function readCachedReportConfig(userId) {
  try {
    const raw = localStorage.getItem(reportPreferenceStorageKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? normalizeLoaded(parsed) : null;
  } catch {
    return null;
  }
}

function writeCachedReportConfig(userId, config) {
  try {
    localStorage.setItem(reportPreferenceStorageKey(userId), JSON.stringify(config));
  } catch {
    // Ignore storage quota errors
  }
}

const JOB_STATUS_REPORT_STORAGE_KEY = "job_status_open_report_config";
const REPORT_DRILLDOWN_PAYLOAD_KEY = "reports_drilldown_payload_v1";
const REPORT_RETURN_STATE_KEY = "reports_return_state_v1";
const REPORT_DRILLDOWN_ACTIVE_KEY = "reports_drilldown_active_v1";

function consumeReportReturnState() {
  try {
    const active = sessionStorage.getItem(REPORT_DRILLDOWN_ACTIVE_KEY);
    if (active !== "1") return null;
    sessionStorage.removeItem(REPORT_DRILLDOWN_ACTIVE_KEY);
    const raw = sessionStorage.getItem(REPORT_RETURN_STATE_KEY);
    sessionStorage.removeItem(REPORT_RETURN_STATE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || !parsed.result) return null;
    return {
      config: normalizeLoaded(parsed.config || {}),
      result: parsed.result,
      showChart: parsed.showChart !== false,
      reportPage: Number(parsed.reportPage) || 1,
      reportPageSize: Number(parsed.reportPageSize) || 20,
      reportSearch: String(parsed.reportSearch || ""),
      scrollY: Number(parsed.scrollY) || 0,
    };
  } catch {
    return null;
  }
}

function consumeJobStatusReportPayload() {
  try {
    const raw = sessionStorage.getItem(JOB_STATUS_REPORT_STORAGE_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(JOB_STATUS_REPORT_STORAGE_KEY);
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    return {
      config: normalizeLoaded(parsed.config || {}),
      autoRun: parsed.autoRun !== false,
    };
  } catch {
    return null;
  }
}

function applyGlobalLocationToReportConfig(cfg, globalLocation) {
  const base = cfg || initialConfig;
  if (!globalLocation?.isLocked || !globalLocation?.id) return base;
  const targetId = String(globalLocation.id);
  const currentActive = Array.isArray(base.activeFilters) ? base.activeFilters : [];
  const currentLocs = Array.isArray(base.filters?.locations)
    ? base.filters.locations.map(String)
    : [];
  const hasActive = currentActive.includes("locations");
  const matchesLoc = currentLocs.length === 1 && currentLocs[0] === targetId;
  if (hasActive && matchesLoc) return base;
  return {
    ...base,
    activeFilters: hasActive ? currentActive : ["locations", ...currentActive],
    filters: {
      ...(base.filters || initialConfig.filters),
      locations: [targetId],
    },
  };
}

export default function Reports({ user, navigate }) {
  const globalLocation = useGlobalLocationFilter();
  const [config, setConfig] = useState(() =>
    applyGlobalLocationToReportConfig(
      readCachedReportConfig(user?.id) || initialConfig,
      globalLocation,
    ),
  );

  useEffect(() => {
    if (!globalLocation.isLocked) return;
    setConfig((current) => applyGlobalLocationToReportConfig(current, globalLocation));
  }, [globalLocation.isLocked, globalLocation.id]);
  const holidayInfo = useHolidayTheme(
    config?.dateFilterType === "date" ? config?.filters?.date : "",
  );
  const preferencesHydratedRef = useRef(false);
  const savePreferenceTimerRef = useRef(null);

  const [result, setResult] = useState(null);
  const [reportPage, setReportPage] = useState(1);
  const paginationEnabled = usePaginationEnabled();
  const [reportPageSize, setReportPageSize] = useState(20);
  const effectiveReportPageSize = paginationEnabled ? reportPageSize : ALL_ITEMS_PAGE_SIZE;
  const [reportSearch, setReportSearch] = useState("");
  const lastRunConfigRef = useRef(null);
  const prevPaginationEnabledRef = useRef(paginationEnabled);
  useEffect(() => {
    if (prevPaginationEnabledRef.current === paginationEnabled) return;
    prevPaginationEnabledRef.current = paginationEnabled;
    if (lastRunConfigRef.current) {
      void runReportWithConfig(lastRunConfigRef.current, {
        page: 1,
        pageSize: paginationEnabled ? reportPageSize : ALL_ITEMS_PAGE_SIZE,
      });
    }
  }, [paginationEnabled]);
  const reportSearchTimerRef = useRef(null);
  const suppressNextReportPageRef = useRef(false);

  const [categories, setCategories] = useState([]);

  const [items, setItems] = useState([]);

  const [survivors, setSurvivors] = useState([]);
  const [locations, setLocations] = useState([]);

  const [filterModal, setFilterModal] = usePersistedModalState("filterModal", false);

  const [filterType, setFilterType] = useState("");

  const [sortModal, setSortModal] = usePersistedModalState("sortModal", false);

  const [groupModal, setGroupModal] = usePersistedModalState("groupModal", false);

  const [sortColumn, setSortColumn] = useState("");

  const [sortDirection, setSortDirection] = useState("asc");

  const [groupColumn, setGroupColumn] = useState("");

  const [saveModal, setSaveModal] = usePersistedModalState("saveModal", false);

  const [loadModal, setLoadModal] = usePersistedModalState("loadModal", false);

  const [selectionName, setSelectionName] = useState("");

  const [selections, setSelections] = useState([]);
  const [selectionPage, setSelectionPage] = useState(1);
  const [selectionsPageSize, setSelectionsPageSize] = useState(5);
  const effectiveSelectionsPageSize = paginationEnabled ? selectionsPageSize : ALL_ITEMS_PAGE_SIZE;
  const [selectionSearch, setSelectionSearch] = useState("");
  const [stickyHeaderOffset, setStickyHeaderOffset] = useState(64);
  const [showFloatingFilters, setShowFloatingFilters] = useState(false);
  const [filtersCollapsed, setFiltersCollapsed] = useCollapsibleState("reports-filters", false);
  const [actionsCollapsed, setActionsCollapsed] = useCollapsibleState("reports-actions", false);
  const filterCardRef = useRef(null);

  useEffect(() => {
    const headerEl = document.querySelector(".site-header");
    const updateOffset = () => {
      const h = headerEl ? Math.round(headerEl.getBoundingClientRect().height || 0) : 64;
      const offset = h > 0 ? h : 64;
      setStickyHeaderOffset(offset);
      if (filterCardRef.current) {
        const rect = filterCardRef.current.getBoundingClientRect();
        setShowFloatingFilters(rect.bottom <= offset + 2);
      }
    };
    updateOffset();
    let ro = null;
    if (headerEl && typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(updateOffset);
      ro.observe(headerEl);
    }
    window.addEventListener("scroll", updateOffset, { passive: true });
    window.addEventListener("resize", updateOffset);
    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener("scroll", updateOffset);
      window.removeEventListener("resize", updateOffset);
    };
  }, []);

  const filteredSelectionsCount = selections.filter((selection) =>
    String(selection.name || "")
      .toLocaleLowerCase()
      .includes(selectionSearch.trim().toLocaleLowerCase()),
  ).length;
  const selectionSwipeProps = useSwipePagination({
    page: selectionPage,
    total: filteredSelectionsCount,
    pageSize: effectiveSelectionsPageSize,
    setPage: setSelectionPage,
    disabled: !loadModal,
  });

  const [shareModal, setShareModal] = usePersistedModalState("shareModal", false);
  const [shareSelectionTarget, setShareSelectionTarget] = usePersistedModalState(
    "shareSelectionTarget",
    null,
  );
  const [shareableManagers, setShareableManagers] = useState([]);
  const [selectedManagerIds, setSelectedManagerIds] = useState([]);

  const [showChart, setShowChart] = useState(true);

  const [proofViewer, setProofViewer] = usePersistedModalState("proofViewer", null);
  const [drilldownDrawer, setDrilldownDrawer] = useState(null);
  const [marketingItemsModalRow, setMarketingItemsModalRow] = useState(null);
  const [commentModalRow, setCommentModalRow] = useState(null);
  const [shareModalRow, setShareModalRow] = useState(null);
  const [scheduleEmailModal, setScheduleEmailModal] = usePersistedModalState(
    "scheduleEmailModal",
    false,
  );
  const [scheduleDate, setScheduleDate] = usePersistedModalState("scheduleDate", "");
  const [scheduleTime, setScheduleTime] = usePersistedModalState("scheduleTime", "");
  const [scheduleName, setScheduleName] = usePersistedModalState("scheduleName", "");
  const [scheduleBusy, setScheduleBusy] = useState(false);
  const [scheduleManagers, setScheduleManagers] = useState([]);
  const [selectedScheduleManagerIds, setSelectedScheduleManagerIds] = usePersistedModalState(
    "selectedScheduleManagerIds",
    [],
  );
  const [scheduleManagersLoading, setScheduleManagersLoading] = useState(false);

  useEffect(() => {
    if (!loadModal || selections.length > 0) return;
    let cancelled = false;
    api("/report-selections", { silent: true })
      .then((res) => {
        if (!cancelled && Array.isArray(res)) setSelections(res);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [loadModal]);

  useEffect(() => {
    if (!shareModal || !shareSelectionTarget?.id) return;
    let cancelled = false;
    api(`/report-selections/${shareSelectionTarget.id}/shareable-users`, { silent: true })
      .then((managers) => {
        if (cancelled || !Array.isArray(managers)) return;
        setShareableManagers(managers);
        setSelectedManagerIds(
          managers.filter((manager) => manager.shared).map((manager) => String(manager.id)),
        );
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [shareModal, shareSelectionTarget?.id]);

  useEffect(() => {
    if (!scheduleEmailModal || user?.role !== "admin" || scheduleManagers.length > 0) return;
    let cancelled = false;
    setScheduleManagersLoading(true);
    api("/users?page=1&pageSize=50&sortColumn=full_name&sortDirection=asc", { silent: true })
      .then(async (firstPage) => {
        const pages = Math.ceil((Number(firstPage?.total) || 0) / 50);
        const rows = [...(firstPage?.rows || [])];
        for (let p = 2; p <= pages; p += 1) {
          const next = await api(
            `/users?page=${p}&pageSize=50&sortColumn=full_name&sortDirection=asc`,
            {
              silent: true,
            },
          );
          rows.push(...(next?.rows || []));
        }
        if (!cancelled) {
          setScheduleManagers(rows.filter((u) => u.role === "manager" && u.email));
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setScheduleManagersLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [scheduleEmailModal, user?.role]);

  const runReportWithConfig = async (targetConfig, paginationOverrides = {}) => {
    const queryConfig = applyGlobalLocationToReportConfig(targetConfig || config, globalLocation);
    const isPaginatedRaw = !queryConfig.groupBy?.length && !queryConfig.summarise;
    const nextPage = paginationOverrides.page ?? 1;
    const nextPageSize = paginationOverrides.pageSize ?? effectiveReportPageSize;
    const nextSearch =
      paginationOverrides.search !== undefined ? paginationOverrides.search : reportSearch;

    lastRunConfigRef.current = queryConfig;
    if (isPaginatedRaw) {
      setReportPage(nextPage);
      if (paginationEnabled && Number(nextPageSize) < ALL_ITEMS_PAGE_SIZE) setReportPageSize(nextPageSize);
      if (paginationOverrides.search !== undefined) {
        setReportSearch(nextSearch);
      }
    }

    const payload = isPaginatedRaw
      ? {
          ...queryConfig,
          page: nextPage,
          pageSize: nextPageSize,
          search: String(nextSearch || "").trim(),
        }
      : queryConfig;

    const isSilent = Boolean(paginationOverrides.silent);
    const data = await api("/reports/query", {
      method: "POST",
      body: JSON.stringify(payload),
      ...(isSilent ? { silent: true } : { loadingMessage: "Running report query…" }),
    });

    const serverTotal = Number(data?.total);
    const fallbackTotal = calculateDisplayTotal(data?.rows);
    const resolvedTotal = data?.paginated
      ? Number.isFinite(serverTotal)
        ? serverTotal
        : fallbackTotal
      : Number.isFinite(serverTotal) && serverTotal !== 0
        ? serverTotal
        : fallbackTotal;

    // The API already returns one row per resolved survivor share. Never merge
    // rows back into the original expense, because that would hide the split
    // amounts and repeat the original total in survivor reports.
    const next = {
      ...data,
      total: resolvedTotal,
    };

    if (data?.paginated) {
      setReportPage(Number(data.page) || nextPage);
      if (paginationEnabled && Number(data.pageSize) < ALL_ITEMS_PAGE_SIZE) setReportPageSize(Number(data.pageSize) || nextPageSize);
    }

    setResult(next);
    if (queryConfig.summarise && queryConfig.groupBy?.length) {
      setShowChart(true);
    }
  };

  const handleDrilldown = (row) => {
    if (!result || result.mode !== "summary" || typeof navigate !== "function") return;
    const activeConfig = lastRunConfigRef.current || config;
    const groupBy = Array.isArray(result.groupBy) ? result.groupBy : activeConfig.groupBy || [];
    const groupValues = Object.fromEntries(groupBy.map((col) => [col, row?.[col]]));
    const groupChips = groupBy.map((col) => ({
      label: optionLabel(GROUP_OPTIONS, col),
      value: formatCell(row?.[col], col),
    }));

    const filterChips = [];
    const f = activeConfig.filters || {};
    if (activeConfig.dateFilterType === "date" && f.date) {
      filterChips.push({ label: "Date", value: formatDateKolkata(f.date) });
    } else if (activeConfig.dateFilterType === "range" && (f.dateFrom || f.dateTo)) {
      filterChips.push({
        label: "Date range",
        value: `${f.dateFrom ? formatDateKolkata(f.dateFrom) : "Any"} → ${f.dateTo ? formatDateKolkata(f.dateTo) : "Any"}`,
      });
    } else if (activeConfig.dateFilterType === "month" && f.month) {
      filterChips.push({ label: "Month", value: f.month });
    } else if (activeConfig.dateFilterType === "year" && f.year) {
      filterChips.push({ label: "Year", value: f.year });
    }
    if (f.hasProof === "true" || f.hasProof === "false") {
      filterChips.push({ label: "Has proof", value: f.hasProof === "true" ? "Yes" : "No" });
    }
    if (Array.isArray(f.categories) && f.categories.length) {
      const names = f.categories.map(
        (id) => categories.find((c) => String(c.id) === String(id))?.name || `Category ${id}`,
      );
      filterChips.push({ label: "Categories", value: names.join(", ") });
    }
    if (Array.isArray(f.categoryItems) && f.categoryItems.length) {
      const labels = f.categoryItems.map((key) => {
        const [catId, kind, itemId] = String(key).split(":");
        const catName =
          categories.find((c) => String(c.id) === String(catId))?.name || `Category ${catId}`;
        if (kind === "item") {
          const itemName =
            items.find((it) => String(it.id) === String(itemId))?.name || `Item ${itemId}`;
          return `${catName} - ${itemName}`;
        }
        return `${catName} - ${kind === "other" ? "Other" : "Total"}`;
      });
      filterChips.push({ label: "Items", value: labels.join(", ") });
    }
    if (Array.isArray(f.locations) && f.locations.length) {
      const names = f.locations.map(
        (id) => locations.find((l) => String(l.id) === String(id))?.name || `Location ${id}`,
      );
      filterChips.push({ label: "Locations", value: names.join(", ") });
    }
    if (Array.isArray(f.survivors) && f.survivors.length) {
      const names = f.survivors.map(
        (id) => survivors.find((s) => String(s.id) === String(id))?.full_name || `Survivor ${id}`,
      );
      filterChips.push({ label: "Survivors", value: names.join(", ") });
    }

    const drawerPayload = {
      config: activeConfig,
      groupBy,
      groupValues,
      groupChips,
      filterChips,
      groupTotal: row?.total ?? 0,
    };
    setDrilldownDrawer(drawerPayload);
  };

  const handleOpenFullDrilldownPage = (drawerPayload) => {
    if (!drawerPayload || typeof navigate !== "function") return;
    try {
      sessionStorage.setItem(REPORT_DRILLDOWN_PAYLOAD_KEY, JSON.stringify(drawerPayload));
      sessionStorage.setItem(
        REPORT_RETURN_STATE_KEY,
        JSON.stringify({
          config: drawerPayload.config || lastRunConfigRef.current || config,
          result,
          showChart,
          reportPage,
          reportPageSize,
          reportSearch,
          scrollY: typeof window !== "undefined" ? window.scrollY || 0 : 0,
        }),
      );
      sessionStorage.setItem(REPORT_DRILLDOWN_ACTIVE_KEY, "1");
    } catch {
      // ignore storage errors
    }
    setDrilldownDrawer(null);
    navigate("/report/drilldown");
  };

  const handleReportPageChange = (nextPage) => {
    if (suppressNextReportPageRef.current) {
      suppressNextReportPageRef.current = false;
      return;
    }
    setReportPage(nextPage);
    void runReportWithConfig(lastRunConfigRef.current || config, {
      page: nextPage,
      pageSize: reportPageSize,
      search: reportSearch,
      silent: true,
    }).catch(() => {});
  };

  const handleReportPageSizeChange = (nextSize) => {
    suppressNextReportPageRef.current = true;
    setReportPageSize(nextSize);
    setReportPage(1);
    void runReportWithConfig(lastRunConfigRef.current || config, {
      page: 1,
      pageSize: nextSize,
      search: reportSearch,
      silent: true,
    }).catch(() => {});
  };

  const handleReportSearchChange = (nextSearch) => {
    suppressNextReportPageRef.current = true;
    setReportSearch(nextSearch);
    setReportPage(1);
    if (reportSearchTimerRef.current) {
      clearTimeout(reportSearchTimerRef.current);
    }
    reportSearchTimerRef.current = setTimeout(() => {
      void runReportWithConfig(lastRunConfigRef.current || config, {
        page: 1,
        pageSize: reportPageSize,
        search: nextSearch,
        silent: true,
      }).catch(() => {});
    }, 350);
  };

  useEffect(() => {
    let cancelled = false;
    preferencesHydratedRef.current = false;

    const jobPayload = consumeJobStatusReportPayload();
    if (jobPayload) {
      const effectiveJobConfig = applyGlobalLocationToReportConfig(jobPayload.config, globalLocation);
      setConfig(effectiveJobConfig);
      writeCachedReportConfig(user?.id, effectiveJobConfig);
      preferencesHydratedRef.current = true;
      if (jobPayload.autoRun) {
        void runReportWithConfig(effectiveJobConfig).catch(() => {});
      }
      return () => {
        cancelled = true;
      };
    }

    const returnedState = consumeReportReturnState();
    if (returnedState) {
      const effectiveReturnedConfig = applyGlobalLocationToReportConfig(returnedState.config, globalLocation);
      setConfig(effectiveReturnedConfig);
      lastRunConfigRef.current = effectiveReturnedConfig;
      writeCachedReportConfig(user?.id, effectiveReturnedConfig);
      setResult(returnedState.result);
      setShowChart(returnedState.showChart);
      setReportPage(returnedState.reportPage);
      setReportPageSize(returnedState.reportPageSize);
      setReportSearch(returnedState.reportSearch);
      preferencesHydratedRef.current = true;
      if (returnedState.scrollY > 0 && typeof window !== "undefined") {
        window.requestAnimationFrame(() => {
          window.scrollTo(0, returnedState.scrollY);
        });
      }
      return () => {
        cancelled = true;
      };
    }

    const cached = readCachedReportConfig(user?.id);
    if (cached) {
      setConfig(applyGlobalLocationToReportConfig(cached, globalLocation));
    }

    api("/reports/preferences", { silent: true })
      .then((saved) => {
        if (cancelled) return;
        if (saved?.config) {
          const normalized = applyGlobalLocationToReportConfig(
            normalizeLoaded(saved.config),
            globalLocation,
          );
          setConfig(normalized);
          writeCachedReportConfig(user?.id, normalized);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) {
          preferencesHydratedRef.current = true;
        }
      });

    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  useEffect(() => {
    if (!preferencesHydratedRef.current) return;
    writeCachedReportConfig(user?.id, config);

    if (savePreferenceTimerRef.current) {
      clearTimeout(savePreferenceTimerRef.current);
    }

    savePreferenceTimerRef.current = setTimeout(() => {
      api("/reports/preferences", {
        method: "PUT",
        body: JSON.stringify({ config }),
        silent: true,
      }).catch(() => {});
    }, 300);

    return () => {
      if (savePreferenceTimerRef.current) {
        clearTimeout(savePreferenceTimerRef.current);
      }
    };
  }, [config, user?.id]);

  useEffect(() => {
    Promise.all([
      api("/meta/categories", {
        loadingMessage: "Loading report categories…",
      }),

      api("/meta/survivors", {
        loadingMessage: "Loading report survivors…",
      }),
      api("/marketing-locations", {
        loadingMessage: "Loading report locations…",
      }).catch(() => []),
    ])
      .then(([cats, surv, locs]) => {
        setCategories(cats);
        setSurvivors(surv);
        setLocations(Array.isArray(locs) ? locs : []);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!categories.length) {
      return;
    }

    Promise.all(
      categories.map((category) =>
        api(`/meta/items/${category.id}`, {
          loadingMessage: "Loading report items…",
        }),
      ),
    )
      .then((lists) =>
        setItems(
          lists.flatMap((list, index) =>
            list.map((item) => ({
              ...item,
              categoryName: categories[index].name,
            })),
          ),
        ),
      )
      .catch(() => {});
  }, [categories]);

  const categoryOptions = useMemo(
    () => categories.map((category) => ({ value: String(category.id), label: category.name })),
    [categories],
  );

  const categoryItemOptions = useMemo(
    () =>
      categories.flatMap((category) => [
        {
          value: `${category.id}:total`,
          label: `${category.name} / Total`,
        },

        {
          value: `${category.id}:other`,
          label: `${category.name} / Other`,
        },

        ...items
          .filter((item) => String(item.category_id) === String(category.id))
          .map((item) => ({
            value: `${category.id}:item:${item.id}`,
            label: `${category.name} / ${item.name}`,
          })),
      ]),
    [categories, items],
  );

  const stickyFilterSummaryText = useMemo(() => {
    const groupText = config.groupBy?.length
      ? `Group by: ${config.groupBy.map((g) => optionLabel(GROUP_OPTIONS, g)).join(", ")}`
      : "Group by: None";
    if (!config.activeFilters.length) {
      return `Filters: None (All expenses) · ${groupText}`;
    }
    const parts = [];
    for (const type of config.activeFilters) {
      if (type === "date") {
        if (config.dateFilterType === "date" && config.filters.date) {
          parts.push(`Date: ${formatDateKolkata(config.filters.date)}`);
        } else if (
          config.dateFilterType === "range" &&
          (config.filters.dateFrom || config.filters.dateTo)
        ) {
          const from = config.filters.dateFrom ? formatDateKolkata(config.filters.dateFrom) : "…";
          const to = config.filters.dateTo ? formatDateKolkata(config.filters.dateTo) : "…";
          parts.push(`Range: ${from} – ${to}`);
        } else if (config.dateFilterType === "month" && config.filters.month) {
          parts.push(`Month: ${config.filters.month}`);
        } else if (config.dateFilterType === "year" && config.filters.year) {
          parts.push(`Year: ${config.filters.year}`);
        } else {
          parts.push("Date: Not set");
        }
      } else if (type === "hasProof") {
        if (config.filters.hasProof === "yes") parts.push("Has proof: Yes");
        else if (config.filters.hasProof === "no") parts.push("Has proof: No");
        else parts.push("Has proof: Any");
      } else if (type === "categories") {
        const catNames = (config.filters.categories || []).map(
          (id) => categoryOptions.find((o) => String(o.value) === String(id))?.label || id,
        );
        const itemNames = (config.filters.categoryItems || []).map(
          (val) => categoryItemOptions.find((o) => String(o.value) === String(val))?.label || val,
        );
        if (catNames.length) parts.push(`Category: ${catNames.join(", ")}`);
        if (itemNames.length) parts.push(`Items: ${itemNames.join(", ")}`);
        if (!catNames.length && !itemNames.length) parts.push("Category: None");
      } else if (type === "locations") {
        const locNames = (config.filters.locations || []).map(
          (id) => locations.find((l) => String(l.id) === String(id))?.name || id,
        );
        parts.push(locNames.length ? `Locations: ${locNames.join(", ")}` : "Locations: None");
      } else if (type === "survivors") {
        const survNames = (config.filters.survivors || []).map(
          (id) => survivors.find((s) => String(s.id) === String(id))?.full_name || id,
        );
        parts.push(survNames.length ? `Survivors: ${survNames.join(", ")}` : "Survivors: None");
      }
    }
    parts.push(groupText);
    return parts.join(" · ");
  }, [config, categoryOptions, categoryItemOptions, locations, survivors]);

  const addFilter = () => {
    if (!filterType || config.activeFilters.includes(filterType)) {
      return;
    }

    setConfig((current) => ({
      ...current,

      activeFilters: [...current.activeFilters, filterType],

      dateFilterType: filterType === "date" ? "date" : current.dateFilterType,

      filters: {
        ...current.filters,

        hasProof: filterType === "hasProof" ? "" : current.filters.hasProof,
      },
    }));

    setFilterModal(false);
    setFilterType("");
  };

  const removeFilter = (type) => {
    if (type === "locations" && globalLocation.isLocked) return;
    setConfig((current) => {
      const next = {
        ...current,

        activeFilters: current.activeFilters.filter((x) => x !== type),
      };

      if (type === "date") {
        next.dateFilterType = "none";
      }

      if (type === "hasProof") {
        next.filters = {
          ...next.filters,
          hasProof: "",
        };
      }

      if (type === "categoryItems") {
        next.filters = {
          ...next.filters,
          categoryItems: [],
        };
      }

      if (type === "categories") {
        next.filters = {
          ...next.filters,
          categories: [],
        };
      }

      if (type === "locations") {
        next.filters = {
          ...next.filters,
          locations: [],
        };
      }

      if (type === "survivors") {
        next.filters = {
          ...next.filters,
          survivors: [],
        };
      }

      return next;
    });
  };

  const setFilter = (key, value) => {
    if (key === "locations" && globalLocation.isLocked) return;
    setConfig((current) => ({
      ...current,

      filters: {
        ...current.filters,
        [key]: value,
      },
    }));
  };

  const toggleUnique = (key, value) =>
    setFilter(
      key,
      config.filters[key].includes(String(value))
        ? config.filters[key].filter((item) => item !== String(value))
        : [...config.filters[key], String(value)],
    );

  const apply = async () => {
    await runReportWithConfig(config);
  };

  useEffect(() => {
    const onVoice = (event) => {
      if (event?.detail?.type === "run-report" && event.detail.config) {
        const normalized = applyGlobalLocationToReportConfig(
          normalizeLoaded(event.detail.config),
          globalLocation,
        );
        setConfig(normalized);
        writeCachedReportConfig(user?.id, normalized);
        void runReportWithConfig(normalized).catch(() => {});
      }
    };
    window.addEventListener("app:voice-action", onVoice);
    return () => window.removeEventListener("app:voice-action", onVoice);
  }, [user?.id]);

  const addSort = () => {
    if (!sortColumn || config.sortColumns.some((item) => item.column === sortColumn)) {
      return;
    }

    setConfig((current) => ({
      ...current,

      sortColumns: [
        ...current.sortColumns,
        {
          column: sortColumn,
          direction: sortDirection,
        },
      ],
    }));

    setSortModal(false);
    setSortColumn("");
    setSortDirection("asc");
  };

  const removeSort = (column) =>
    setConfig((current) => ({
      ...current,

      sortColumns: current.sortColumns.filter((item) => item.column !== column),
    }));

  const toggleSortDirection = (column) =>
    setConfig((current) => ({
      ...current,

      sortColumns: current.sortColumns.map((item) =>
        item.column === column
          ? {
              ...item,
              direction: item.direction === "asc" ? "desc" : "asc",
            }
          : item,
      ),
    }));

  const addGroup = () => {
    if (!groupColumn || config.groupBy.includes(groupColumn)) {
      return;
    }

    setConfig((current) => ({
      ...current,

      groupBy: [...current.groupBy, groupColumn],
    }));

    setGroupModal(false);
    setGroupColumn("");
  };

  const removeGroup = (column) =>
    setConfig((current) => {
      const nextGroup = current.groupBy.filter((item) => item !== column);

      return {
        ...current,

        groupBy: nextGroup,

        sortColumns: current.sortColumns.filter((sort) => sort.column !== column),
      };
    });

  const saveSelection = async (event) => {
    event.preventDefault();

    await api("/report-selections", {
      method: "POST",

      body: JSON.stringify({
        name: selectionName,
        config,
      }),

      loadingMessage: "Saving report selection…",

      toast: {
        type: "success",
        message: "Report selection saved.",
      },
    });

    setSelectionName("");
    setSaveModal(false);
  };

  const loadSelections = async () => {
    setSelections(
      await api("/report-selections", {
        loadingMessage: "Loading saved report selections…",
      }),
    );
    setSelectionPage(1);

    setLoadModal(true);
  };

  const refreshSelections = async () => {
    setSelections(
      await api("/report-selections", {
        loadingMessage: "Refreshing saved selections…",
      }),
    );
    setSelectionPage((page) =>
      Math.min(page, Math.max(1, Math.ceil(selections.length / effectiveSelectionsPageSize))),
    );
  };

  const openShareSelection = async (selection) => {
    const managers = await api(`/report-selections/${selection.id}/shareable-users`, {
      loadingMessage: "Loading managers…",
    });
    setShareSelectionTarget(selection);
    setShareableManagers(managers);
    setSelectedManagerIds(
      managers.filter((manager) => manager.shared).map((manager) => String(manager.id)),
    );
    setShareModal(true);
  };

  const shareCurrentSelection = async (event) => {
    event.preventDefault();
    if (!shareSelectionTarget) return;

    await api(`/report-selections/${shareSelectionTarget.id}/share`, {
      method: "PUT",
      body: JSON.stringify({ userIds: selectedManagerIds }),
      loadingMessage: "Sharing selection…",
      toast: { type: "success", message: "Selection shared." },
    });

    setShareModal(false);
    setShareSelectionTarget(null);
    await refreshSelections();
  };

  const unshareSelectionForMe = async (selection) => {
    await api(`/report-selections/${selection.id}/share/me`, {
      method: "DELETE",
      loadingMessage: "Removing shared selection…",
      toast: { type: "success", message: "Shared selection removed." },
    });
    await refreshSelections();
  };

  const reset = () => {
    setConfig(applyGlobalLocationToReportConfig(initialConfig, globalLocation));
    setResult(null);
    setShowChart(false);
    setReportPage(1);
    setReportSearch("");
    lastRunConfigRef.current = null;
  };

  const shareReportWhatsApp = () => {
    if (!result?.rows?.length) {
      void shareOnWhatsApp("", "Run a report first to share it on WhatsApp.");
      return;
    }
    const isSummary = result.mode === "summary";
    const cols =
      Array.isArray(result.columns) && result.columns.length
        ? result.columns
        : Object.keys(result.rows[0] || {});
    const lines = [isSummary ? "*Summarised Expense Report*" : "*Expense Report*"];
    if (config.groupBy?.length) {
      lines.push(`Grouped by: ${config.groupBy.join(", ")}`);
    }
    lines.push("");

    const maxRows = 60;
    const rowsToPrint = result.rows.slice(0, maxRows);
    rowsToPrint.forEach((row, idx) => {
      const parts = cols
        .filter((col) => col !== "marketing_items")
        .map((col) => {
          if (col === "comment" || col === "share") return String(row[col] ?? "").trim();
          const val = renderCell ? renderCell(row, col) : row[col];
          return String(val ?? "").trim();
        })
        .filter(Boolean);
      lines.push(`${idx + 1}. ${parts.join(" — ")}`);
    });

    const totalAvailableRows = result.paginated
      ? Number(result.totalRows ?? result.rows.length)
      : result.rows.length;
    if (totalAvailableRows > rowsToPrint.length) {
      lines.push(`... and ${totalAvailableRows - rowsToPrint.length} more rows`);
    }

    const totalExpense = Number(result.total ?? result.totalAmount ?? result.grandTotal ?? 0);
    lines.push("", `*Total expenses: ₹${totalExpense.toFixed(2)}*`);

    void shareOnWhatsApp(lines.join("\n"));
  };

  const exportPdf = async () => {
    if (!result?.rows?.length) {
      return;
    }

    try {
      const rawBlob = await downloadApiPostBlob("/reports/export-html", config);
      const blob = String(rawBlob.type || "").startsWith("text/html")
        ? rawBlob
        : new Blob([rawBlob], { type: "text/html;charset=utf-8" });
      await saveOrOpenBlob(blob, "expense-report.html");
      showToast("success", "Interactive HTML report ready.");
    } catch (err) {
      showToast("error", err?.message || "Failed to export HTML report.");
    }
  };

  const openScheduleEmail = () => {
    // Open the dialog first so a date/time formatting issue on a mobile browser
    // cannot make the Schedule email button appear unresponsive.
    setScheduleEmailModal(true);
    setScheduleName("Report HTML email");
    setSelectedScheduleManagerIds([]);

    if (user?.role === "admin") {
      setScheduleManagersLoading(true);
      api("/users?page=1&pageSize=50&sortColumn=full_name&sortDirection=asc")
        .then(async (firstPage) => {
          const pages = Math.ceil((Number(firstPage?.total) || 0) / 50);
          const rest = await Promise.all(
            Array.from({ length: Math.max(0, pages - 1) }, (_, index) =>
              api(`/users?page=${index + 2}&pageSize=50&sortColumn=full_name&sortDirection=asc`, {
                loadingMessage: "Loading managers…",
              }),
            ),
          );
          const rows = [
            ...(Array.isArray(firstPage?.rows) ? firstPage.rows : []),
            ...rest.flatMap((page) => (Array.isArray(page?.rows) ? page.rows : [])),
          ];
          setScheduleManagers(
            rows.filter((manager) => manager.role === "manager" && !manager.is_disabled),
          );
        })
        .catch(() => setScheduleManagers([]))
        .finally(() => setScheduleManagersLoading(false));
    }

    try {
      const now = new Date(Date.now() + 10 * 60 * 1000);
      const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).formatToParts(now);
      const values = Object.fromEntries(
        parts.filter(({ type }) => type !== "literal").map(({ type, value }) => [type, value]),
      );
      setScheduleDate(`${values.year}-${values.month}-${values.day}`);
      setScheduleTime(`${values.hour}:${values.minute}`);
    } catch (error) {
      // Fall back to a valid local date/time; the user can adjust it in the dialog.
      const fallback = new Date(Date.now() + 10 * 60 * 1000);
      const pad = (value) => String(value).padStart(2, "0");
      setScheduleDate(
        `${fallback.getFullYear()}-${pad(fallback.getMonth() + 1)}-${pad(fallback.getDate())}`,
      );
      setScheduleTime(`${pad(fallback.getHours())}:${pad(fallback.getMinutes())}`);
      console.warn(
        "Could not prefill schedule time in Asia/Kolkata; using device local time.",
        error,
      );
    }
  };

  const scheduleEmail = async (event) => {
    event.preventDefault();
    if (!scheduleDate || !scheduleTime) return;

    setScheduleBusy(true);
    try {
      await api("/reports/schedule-email", {
        method: "POST",
        body: JSON.stringify({
          name: scheduleName,
          scheduledFor: `${scheduleDate}T${scheduleTime}`,
          config,
          ...(user?.role === "admin" && selectedScheduleManagerIds.length
            ? { managerIds: selectedScheduleManagerIds }
            : {}),
        }),
        loadingMessage: "Scheduling report HTML email…",
        toast: {
          type: "success",
          message:
            user?.role === "admin" && selectedScheduleManagerIds.length
              ? `Report HTML email scheduled for ${selectedScheduleManagerIds.length} manager(s).`
              : "Report HTML email scheduled.",
        },
      });
      setScheduleEmailModal(false);
    } finally {
      setScheduleBusy(false);
    }
  };

  const emailReport = async () => {
    if (!result?.rows?.length) {
      return;
    }

    await api("/reports/email-pdf", {
      method: "POST",

      body: JSON.stringify(config),

      loadingMessage: "Generating and emailing report HTML…",

      toast: {
        type: "success",
        message: "Report HTML emailed to your account email.",
      },
    });
  };

  const groupSortOptions = [
    ...GROUP_SORT_BASE_OPTIONS,

    ...config.groupBy
      .filter((value) => !GROUP_SORT_BASE_OPTIONS.some(([key]) => key === value))
      .map((value) => [value, optionLabel(GROUP_OPTIONS, value)]),
  ];

  const sortChoices = config.groupBy.length ? groupSortOptions : SORT_OPTIONS;

  const availableFilters = FILTER_OPTIONS.filter(
    ([value]) => !config.activeFilters.includes(value),
  );

  const renderCell = (row, column) => {
    if (column === "marketing_items") {
      const items = Array.isArray(row.marketing_items) ? row.marketing_items : [];
      return (
        <button
          className="icon-button soft"
          type="button"
          style={{ position: "relative" }}
          title={
            items.length > 0
              ? `View related marketing list items (${items.length})`
              : "View related marketing list items"
          }
          aria-label="View related marketing list items"
          onClick={() => setMarketingItemsModalRow(row)}
        >
          <ShoppingCart size={16} />
          {items.length > 0 ? (
            <span
              style={{
                position: "absolute",
                top: "-4px",
                right: "-4px",
                minWidth: "16px",
                height: "16px",
                padding: "0 4px",
                borderRadius: "999px",
                fontSize: "10px",
                fontWeight: 700,
                lineHeight: "16px",
                textAlign: "center",
                background: "var(--primary, #1769aa)",
                color: "#fff",
              }}
            >
              {items.length}
            </span>
          ) : null}
        </button>
      );
    }

    if (column === "proof_url") {
      return row.proof_url ? (
        <button
          className="text-link"
          type="button"
          onClick={() => {
            const expId = row.expense_id || row.id || null;
            setProofViewer({
              expenseId: expId,
              url: row.proof_url,
              title: expId ? `Expense #${expId} Proof` : "Report proof",
              fileName: `expense-proof-${expId || "proof"}.pdf`,
            });
          }}
        >
          Open proof
        </button>
      ) : (
        "—"
      );
    }

    if (column === "comment") {
      const text = String(row.comment ?? "").trim();
      if (!text) return "—";
      return (
        <button
          className="icon-button soft"
          type="button"
          title="View comment"
          aria-label="View comment"
          onClick={() => setCommentModalRow(row)}
        >
          <MessageSquareText size={16} />
        </button>
      );
    }

    if (column === "share") {
      const value = String(row.share ?? "").trim();
      if (!value) return "—";
      const count = value
        .replace(/,\s*(?=[^,\n]+:\s*₹)/g, "\n")
        .split(/\r?\n/)
        .filter((l) => l.trim()).length;
      return (
        <button
          className="icon-button soft"
          type="button"
          style={{ position: "relative" }}
          title={count > 0 ? `View shares (${count})` : "View shares"}
          aria-label="View shares"
          onClick={() => setShareModalRow(row)}
        >
          <Users size={16} />
          {count > 0 ? (
            <span
              style={{
                position: "absolute",
                top: "-4px",
                right: "-4px",
                minWidth: "16px",
                height: "16px",
                padding: "0 4px",
                borderRadius: "999px",
                fontSize: "10px",
                fontWeight: 700,
                lineHeight: "16px",
                textAlign: "center",
                background: "var(--primary, #1769aa)",
                color: "#fff",
              }}
            >
              {count}
            </span>
          ) : null}
        </button>
      );
    }

    return formatCell(row[column], column);
  };

  return (
    <section>
      {showFloatingFilters ? (
        <div className="report-sticky-filter-banner" style={{ top: `${stickyHeaderOffset}px` }}>
          <Filter size={15} />
          <span>{stickyFilterSummaryText}</span>
        </div>
      ) : null}
      <div className="page-heading">
        <div>
          <h1>Reports</h1>

          <p>Add filters one by one, then sort, group and summarise the resulting expense data.</p>
        </div>

        <button className="secondary" type="button" onClick={reset}>
          <RotateCcw size={17} />
          Reset
        </button>
      </div>

      <div ref={filterCardRef}>
        <div className="card report-filter-card">
          <button
            type="button"
            className="collapsible-form-toggle section-title"
            aria-expanded={!filtersCollapsed}
            onClick={() => setFiltersCollapsed((v) => !v)}
            style={filtersCollapsed ? { marginBottom: 0 } : undefined}
          >
            <span className="collapsible-form-toggle-left">
              <Filter size={19} />
              <span>Filters, Sort &amp; Group</span>
            </span>
            <span className="collapsible-form-toggle-left">
              {filtersCollapsed ? (
                <span className="collapsible-form-toggle-hint">
                  {[
                    config.activeFilters.length
                      ? `${config.activeFilters.length} filter${config.activeFilters.length === 1 ? "" : "s"}`
                      : "All expenses",
                    config.sortColumns.length ? `${config.sortColumns.length} sort` : null,
                    config.groupBy.length ? `${config.groupBy.length} group` : null,
                    config.summarise ? "Summarise" : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              ) : null}
              {filtersCollapsed ? <ChevronRight size={17} /> : <ChevronDown size={17} />}
            </span>
          </button>

          {!filtersCollapsed ? (
            <>
              {config.activeFilters.map((type) => (
                <FilterCard
                  holidayInfo={holidayInfo}
                  key={type}
                  type={type}
                  config={config}
                  setConfig={setConfig}
                  setFilter={setFilter}
                  categoryItemOptions={categoryItemOptions}
                  categoryOptions={categoryOptions}
                  locations={locations}
                  locationLocked={globalLocation.isLocked}
                  globalLocation={globalLocation}
                  survivors={survivors}
                  onRemove={() => removeFilter(type)}
                />
              ))}

              <button
                className="secondary"
                type="button"
                onClick={() => setFilterModal(true)}
                disabled={!availableFilters.length}
              >
                <Plus size={17} />
                Add filter
              </button>

              {!config.activeFilters.length ? (
                <div className="muted-inline">
                  No filters selected. The report uses all expenses.
                </div>
              ) : null}
            </>
          ) : null}
        </div>

        {!filtersCollapsed ? (
          <>
            <div className="report-builder">
              {config.groupBy.length === 0 ? (
                <SortArea
                  sortColumns={config.sortColumns}
                  options={SORT_OPTIONS}
                  onAdd={() => setSortModal(true)}
                  onRemove={removeSort}
                  onToggleDirection={toggleSortDirection}
                />
              ) : null}

              <GroupArea
                groupBy={config.groupBy}
                onAdd={() => setGroupModal(true)}
                onRemove={removeGroup}
              />

              {config.groupBy.length ? (
                <SortArea
                  sortColumns={config.sortColumns}
                  options={groupSortOptions}
                  onAdd={() => setSortModal(true)}
                  onRemove={removeSort}
                  onToggleDirection={toggleSortDirection}
                />
              ) : null}
            </div>

            <div className="card report-summarise-card">
              <div className="report-summarise-head">
                <div className="section-title" style={{ marginBottom: 0 }}>
                  <BarChart3 size={19} />
                  Summarise
                </div>
                <label className="switch-row">
                  <input
                    type="checkbox"
                    checked={config.summarise}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setConfig((current) => ({
                        ...current,
                        summarise: checked,
                      }));

                      setShowChart(checked);
                    }}
                  />

                  <span className="switch" />

                  <strong>{config.summarise ? "Enabled" : "Disabled"}</strong>
                </label>
              </div>
              <div className="muted-inline">
                {config.groupBy.length
                  ? "Aggregate expense totals by your selected Group By columns. Grouping does not automatically enable summarise."
                  : "Add at least one Group By column above to aggregate totals and view summary charts."}
              </div>
            </div>
          </>
        ) : null}
      </div>

      <div className="card report-actions-card">
        <button
          type="button"
          className="collapsible-form-toggle section-title"
          aria-expanded={!actionsCollapsed}
          onClick={() => setActionsCollapsed((v) => !v)}
          style={actionsCollapsed ? { marginBottom: 0 } : undefined}
        >
          <span className="collapsible-form-toggle-left">
            <Play size={18} />
            <span>Actions</span>
          </span>
          <span className="collapsible-form-toggle-left">
            {actionsCollapsed ? (
              <span className="collapsible-form-toggle-hint">
                Report · Selections · Export &amp; Email
              </span>
            ) : null}
            {actionsCollapsed ? <ChevronRight size={17} /> : <ChevronDown size={17} />}
          </span>
        </button>

        {!actionsCollapsed ? (
          <div className="report-action-groups">
            <div className="report-action-group">
              <span className="report-action-group-label">Report</span>
              <div className="report-action-group-buttons">
                <button className="primary" type="button" onClick={apply}>
                  <Play size={16} />
                  Run report
                </button>

                <button
                  className="secondary"
                  type="button"
                  onClick={reset}
                  title="Reset all filters, sorting, grouping, summarise, and report results"
                >
                  <RotateCcw size={16} />
                  Reset
                </button>

                {config.summarise && config.groupBy.length > 0 ? (
                  <button
                    className="secondary"
                    type="button"
                    disabled={!result}
                    onClick={() => setShowChart((value) => !value)}
                  >
                    <BarChart3 size={16} />
                    {showChart ? "Hide chart" : "Show chart"}
                  </button>
                ) : null}
              </div>
            </div>

            <div className="report-action-group">
              <span className="report-action-group-label">Selections</span>
              <div className="report-action-group-buttons">
                <button className="secondary" type="button" onClick={() => setSaveModal(true)}>
                  <Save size={16} />
                  Save selection
                </button>

                <button className="secondary" type="button" onClick={loadSelections}>
                  <FolderOpen size={16} />
                  Load selection
                </button>
              </div>
            </div>

            <div className="report-action-group">
              <span className="report-action-group-label">Export & Email</span>
              <div className="report-action-group-buttons">
                <button
                  className="secondary"
                  type="button"
                  disabled={!result?.rows?.length}
                  onClick={exportPdf}
                >
                  <Download size={16} />
                  Export HTML
                </button>

                <button
                  className="secondary"
                  type="button"
                  disabled={!result?.rows?.length}
                  onClick={emailReport}
                >
                  <Mail size={16} />
                  Email me report HTML
                </button>

                <button className="secondary" type="button" onClick={openScheduleEmail}>
                  <CalendarClock size={16} />
                  Schedule email
                </button>

                <button
                  className="secondary whatsapp-share-btn"
                  type="button"
                  disabled={!result?.rows?.length}
                  onClick={shareReportWhatsApp}
                  title="Share this report summary on WhatsApp"
                >
                  <WhatsAppIcon size={16} />
                  Share WhatsApp
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </div>

      {showChart &&
      config.summarise &&
      config.groupBy.length > 0 &&
      result?.mode === "summary" &&
      result?.rows?.length
        ? (() => {
            const chartModel = buildReportChartModel(result, config.groupBy);
            return (
              <div className="card dashboard-detail-chart report-chart">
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
                    style={{ minWidth: `${chartModel.minWidth}px` }}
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
                        data={chartModel.data}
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
                          tick={{ fontSize: 10 }}
                          interval={0}
                          angle={chartModel.multiSeries ? 0 : -35}
                          textAnchor={chartModel.multiSeries ? "middle" : "end"}
                          height={chartModel.multiSeries ? 72 : 100}
                        />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip
                          wrapperStyle={{ pointerEvents: "auto", zIndex: 30 }}
                          content={({ active, payload, label }) => {
                            if (!active || !Array.isArray(payload) || !payload.length) return null;
                            const nonZero = payload.filter((item) => Number(item?.value || 0) > 0);
                            const visibleItems = nonZero.length ? nonZero : payload;
                            return (
                              <div
                                onMouseDown={(e) => e.stopPropagation()}
                                style={{
                                  background: "var(--card)",
                                  color: "var(--text)",
                                  border: "1px solid var(--line)",
                                  borderRadius: "10px",
                                  padding: "10px 12px",
                                  boxShadow: "var(--shadow, 0 8px 24px rgba(0, 0, 0, 0.2))",
                                  minWidth: "200px",
                                  maxWidth: "320px",
                                  maxHeight: "260px",
                                  overflowY: "auto",
                                  fontSize: "12px",
                                }}
                              >
                                <div
                                  style={{
                                    fontWeight: 700,
                                    marginBottom: "6px",
                                    color: "var(--text)",
                                    borderBottom: "1px solid var(--line)",
                                    paddingBottom: "4px",
                                  }}
                                >
                                  {label}
                                </div>
                                <div
                                  style={{ display: "flex", flexDirection: "column", gap: "6px" }}
                                >
                                  {visibleItems.map((item, idx) => {
                                    const s = chartModel.series.find(
                                      (x) => x.dataKey === item?.dataKey,
                                    );
                                    const seriesLabel =
                                      chartModel.stackedCategory && s?.survivor
                                        ? `${s.label} · ${s.survivor}`
                                        : item?.name || s?.label || "Total";
                                    const targetRow = chartModel.multiSeries
                                      ? item?.payload?._groupRows?.[item?.dataKey]
                                      : item?.payload;
                                    const dotColor = s?.fill || item?.color || "var(--primary)";
                                    return (
                                      <div
                                        key={`${item?.dataKey || idx}-${idx}`}
                                        style={{
                                          display: "flex",
                                          alignItems: "center",
                                          justifyContent: "space-between",
                                          gap: "10px",
                                          color: "var(--text)",
                                        }}
                                      >
                                        <span
                                          style={{
                                            display: "inline-flex",
                                            alignItems: "center",
                                            gap: "6px",
                                            minWidth: 0,
                                            flex: 1,
                                            overflowWrap: "anywhere",
                                          }}
                                        >
                                          <span
                                            style={{
                                              width: "8px",
                                              height: "8px",
                                              borderRadius: "50%",
                                              background: dotColor,
                                              flexShrink: 0,
                                            }}
                                          />
                                          <span>{seriesLabel}</span>
                                        </span>
                                        <span
                                          style={{
                                            display: "inline-flex",
                                            alignItems: "center",
                                            gap: "6px",
                                            flexShrink: 0,
                                          }}
                                        >
                                          <strong style={{ color: "var(--text)" }}>
                                            ₹{Number(item?.value || 0).toFixed(2)}
                                          </strong>
                                          {targetRow ? (
                                            <button
                                              type="button"
                                              className="icon-button soft"
                                              style={{ padding: "3px 5px", minHeight: "auto" }}
                                              title="View raw data for this group"
                                              aria-label="View raw data for this group"
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                handleDrilldown(targetRow);
                                              }}
                                            >
                                              <ExternalLink size={13} />
                                            </button>
                                          ) : null}
                                        </span>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          }}
                        />
                        {!chartModel.stackedCategory && chartModel.series.length > 1 ? (
                          <Legend />
                        ) : null}
                        {chartModel.series.map((series) => (
                          <Bar
                            key={series.dataKey}
                            dataKey={series.dataKey}
                            name={series.label}
                            fill={series.fill}
                            stackId={series.stackId}
                            stroke={series.stackId ? "var(--card)" : undefined}
                            strokeWidth={series.stackId ? 1.5 : 0}
                            radius={series.stackId ? [0, 0, 0, 0] : [5, 5, 0, 0]}
                          >
                            <LabelList
                              dataKey={series.dataKey}
                              position={series.stackId ? "inside" : "top"}
                              fill={series.stackId ? "#ffffff" : "var(--text)"}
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
            );
          })()
        : null}

      <ReportContent
        result={result}
        renderCell={renderCell}
        reportPage={reportPage}
        reportPageSize={effectiveReportPageSize}
        reportSearch={reportSearch}
        onReportPageChange={handleReportPageChange}
        onReportPageSizeChange={handleReportPageSizeChange}
        onReportSearchChange={handleReportSearchChange}
        onDrilldown={handleDrilldown}
      />

      <Modal
        open={filterModal}
        title="Add filter"
        onClose={() => setFilterModal(false)}
        footer={
          <>
            <button className="secondary" type="button" onClick={() => setFilterModal(false)}>
              Cancel
            </button>

            <button className="primary" type="button" onClick={addFilter}>
              <Plus size={17} />
              Add
            </button>
          </>
        }
      >
        <label>
          Filter
          <select value={filterType} onChange={(e) => setFilterType(e.target.value)}>
            <option value="">Select filter</option>

            {availableFilters.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </Modal>

      <Modal
        open={sortModal}
        title="Add sort column"
        onClose={() => setSortModal(false)}
        footer={
          <>
            <button className="secondary" type="button" onClick={() => setSortModal(false)}>
              Cancel
            </button>

            <button className="primary" type="button" onClick={addSort}>
              <Plus size={17} />
              Add
            </button>
          </>
        }
      >
        <div className="form-stack">
          <label>
            Column
            <select value={sortColumn} onChange={(e) => setSortColumn(e.target.value)}>
              <option value="">Select column</option>

              {sortChoices
                .filter(([value]) => !config.sortColumns.some((sort) => sort.column === value))
                .map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
            </select>
          </label>

          <label>
            Order
            <select value={sortDirection} onChange={(e) => setSortDirection(e.target.value)}>
              <option value="asc">Ascending</option>

              <option value="desc">Descending</option>
            </select>
          </label>
        </div>
      </Modal>

      <Modal
        open={groupModal}
        title="Add group by column"
        onClose={() => setGroupModal(false)}
        footer={
          <>
            <button className="secondary" type="button" onClick={() => setGroupModal(false)}>
              Cancel
            </button>

            <button className="primary" type="button" onClick={addGroup}>
              <Plus size={17} />
              Add
            </button>
          </>
        }
      >
        <label>
          Column
          <select value={groupColumn} onChange={(e) => setGroupColumn(e.target.value)}>
            <option value="">Select column</option>

            {GROUP_OPTIONS.filter(([value]) => !config.groupBy.includes(value)).map(
              ([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ),
            )}
          </select>
        </label>
      </Modal>

      <Modal
        open={saveModal}
        title="Save report selection"
        onClose={() => setSaveModal(false)}
        footer={
          <>
            <button className="secondary" type="button" onClick={() => setSaveModal(false)}>
              Cancel
            </button>

            <button className="primary" type="submit" form="save-report-form">
              <Save size={17} />
              Save
            </button>
          </>
        }
      >
        <form id="save-report-form" className="form-stack" onSubmit={saveSelection}>
          <label>
            <span>
              Selection name <RequiredStar />
            </span>
            <input
              required
              autoFocus
              value={selectionName}
              onChange={(e) => setSelectionName(e.target.value)}
            />
          </label>
        </form>
      </Modal>

      <Modal open={loadModal} title="Load report selection" onClose={() => setLoadModal(false)}>
        <div
          style={selectionSwipeProps.style}
          onTouchStart={selectionSwipeProps.onTouchStart}
          onTouchEnd={selectionSwipeProps.onTouchEnd}
        >
          {selections.length > 0 ? (
            <Pagination
              page={selectionPage}
              total={
                selections.filter((selection) =>
                  String(selection.name || "")
                    .toLocaleLowerCase()
                    .includes(selectionSearch.trim().toLocaleLowerCase()),
                ).length
              }
              pageSize={effectiveSelectionsPageSize}
              setPage={setSelectionPage}
              setPageSize={setSelectionsPageSize}
              search={selectionSearch}
              setSearch={(value) => {
                setSelectionSearch(value);
                setSelectionPage(1);
              }}
              sortColumn={null}
              sortDirection="asc"
              setSort={() => {}}
              sortOptions={[]}
            />
          ) : null}

          <div className="selection-list" ref={selectionSwipeProps.rowsRef}>
            {selections
              .filter((selection) =>
                String(selection.name || "")
                  .toLocaleLowerCase()
                  .includes(selectionSearch.trim().toLocaleLowerCase()),
              )
              .slice((selectionPage - 1) * effectiveSelectionsPageSize, selectionPage * effectiveSelectionsPageSize)
              .map((selection) => (
                <div className="selection-row" key={selection.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setConfig(applyGlobalLocationToReportConfig(normalizeLoaded(selection.config), globalLocation));

                      setShowChart(false);
                      setLoadModal(false);
                    }}
                  >
                    <span>{selection.name}</span>
                    {!selection.is_owner ? (
                      <span
                        className="selection-shared-mark"
                        title={`Shared by ${selection.owner_name || "another manager"}`}
                      >
                        <CheckCircle2 size={15} />
                      </span>
                    ) : null}
                  </button>

                  <div className="selection-actions">
                    {selection.is_owner ? (
                      <button
                        type="button"
                        className="icon-button"
                        title="Share selection with managers"
                        onClick={() => openShareSelection(selection)}
                      >
                        <Share2 size={16} />
                      </button>
                    ) : null}

                    {selection.is_owner ? (
                      <button
                        type="button"
                        className="icon-button danger-soft"
                        title="Delete selection"
                        onClick={async () => {
                          await api(`/report-selections/${selection.id}`, {
                            method: "DELETE",
                            loadingMessage: "Deleting saved selection…",
                          });
                          await refreshSelections();
                        }}
                      >
                        <Trash2 size={16} />
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="icon-button danger-soft"
                        title="Remove shared selection"
                        onClick={() => unshareSelectionForMe(selection)}
                      >
                        <UserRoundX size={16} />
                      </button>
                    )}
                  </div>
                </div>
              ))}

            {!selections.filter((selection) =>
              String(selection.name || "")
                .toLocaleLowerCase()
                .includes(selectionSearch.trim().toLocaleLowerCase()),
            ).length ? (
              <div className="empty-card">
                {selections.length
                  ? "No saved selections match your search."
                  : "No saved selections."}
              </div>
            ) : null}
          </div>
          {selections.length > 0 ? (
            <Pagination
              page={selectionPage}
              total={
                selections.filter((selection) =>
                  String(selection.name || "")
                    .toLocaleLowerCase()
                    .includes(selectionSearch.trim().toLocaleLowerCase()),
                ).length
              }
              pageSize={effectiveSelectionsPageSize}
              setPage={setSelectionPage}
              setPageSize={setSelectionsPageSize}
              search={selectionSearch}
              setSearch={(value) => {
                setSelectionSearch(value);
                setSelectionPage(1);
              }}
              sortColumn={null}
              sortDirection="asc"
              setSort={() => {}}
              sortOptions={[]}
            />
          ) : null}
        </div>
      </Modal>

      <Modal
        open={shareModal}
        title={`Share selection${shareSelectionTarget ? ` — ${shareSelectionTarget.name}` : ""}`}
        onClose={() => {
          setShareModal(false);
          setShareSelectionTarget(null);
        }}
      >
        <form className="form-stack" onSubmit={shareCurrentSelection}>
          <div className="selection-share-list">
            {shareableManagers.map((manager) => (
              <label
                className={`selection-share-row${manager.shared ? " is-shared" : ""}`}
                key={manager.id}
              >
                <input
                  type="checkbox"
                  checked={selectedManagerIds.includes(String(manager.id))}
                  disabled={manager.shared}
                  onChange={(event) => {
                    const id = String(manager.id);
                    setSelectedManagerIds((current) =>
                      event.target.checked
                        ? [...new Set([...current, id])]
                        : current.filter((value) => value !== id),
                    );
                  }}
                />
                <span>
                  <b>{manager.full_name}</b>
                  {manager.email ? <small>{manager.email}</small> : null}
                </span>
                {manager.shared ? <CheckCircle2 size={15} title="Already shared" /> : null}
              </label>
            ))}
            {!shareableManagers.length ? (
              <div className="empty-card">No other managers available to share with.</div>
            ) : null}
          </div>
          <div className="modal-actions">
            <button type="button" className="button secondary" onClick={() => setShareModal(false)}>
              Cancel
            </button>
            <button type="submit" className="button primary">
              Share
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(marketingItemsModalRow)}
        title="Related Marketing List Items"
        onClose={() => setMarketingItemsModalRow(null)}
        footer={
          <button type="button" className="primary" onClick={() => setMarketingItemsModalRow(null)}>
            Close
          </button>
        }
      >
        {marketingItemsModalRow
          ? (() => {
              const items = Array.isArray(marketingItemsModalRow.marketing_items)
                ? marketingItemsModalRow.marketing_items
                : [];
              const expenseLabel =
                marketingItemsModalRow.item ||
                marketingItemsModalRow.category ||
                `Expense #${marketingItemsModalRow.expense_id || marketingItemsModalRow.id || ""}`;
              return (
                <div style={{ display: "grid", gap: "12px" }}>
                  <div
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      gap: "6px 12px",
                      fontSize: "0.85rem",
                      padding: "10px 12px",
                      borderRadius: "10px",
                      background: "rgba(23, 105, 170, 0.08)",
                      border: "1px solid var(--border, rgba(127,127,127,0.18))",
                    }}
                  >
                    <strong>{expenseLabel}</strong>
                    {marketingItemsModalRow.expense_date ? (
                      <span style={{ opacity: 0.8 }}>{marketingItemsModalRow.expense_date}</span>
                    ) : null}
                    {marketingItemsModalRow.expense_amount != null ? (
                      <strong style={{ marginLeft: "auto" }}>
                        ₹{Number(marketingItemsModalRow.expense_amount).toFixed(2)}
                      </strong>
                    ) : null}
                  </div>

                  {items.length === 0 ? (
                    <div
                      style={{
                        padding: "20px 14px",
                        textAlign: "center",
                        fontSize: "0.9rem",
                        opacity: 0.75,
                        border: "1px dashed var(--border, rgba(127,127,127,0.3))",
                        borderRadius: "10px",
                      }}
                    >
                      No marketing list items are linked to this expense.
                    </div>
                  ) : (
                    <div style={{ display: "grid", gap: "8px" }}>
                      {items.map((it, idx) => {
                        const qty =
                          it.quantity != null && it.quantity !== ""
                            ? `${Number(it.quantity)}${it.unitName ? ` ${it.unitName}` : ""}`
                            : "";
                        const purchasedQty =
                          it.purchasedQuantity != null && it.purchasedQuantity !== ""
                            ? `${Number(it.purchasedQuantity)}${it.purchasedUnitName ? ` ${it.purchasedUnitName}` : ""}`
                            : "";
                        return (
                          <div
                            key={it.id || `${it.itemName}-${idx}`}
                            style={{
                              padding: "10px 12px",
                              borderRadius: "10px",
                              border: "1px solid var(--border, rgba(127,127,127,0.2))",
                              display: "grid",
                              gap: "4px",
                            }}
                          >
                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "space-between",
                                gap: "8px",
                              }}
                            >
                              <strong style={{ fontSize: "0.94rem" }}>
                                {it.itemName || "Unnamed item"}
                              </strong>
                              {it.status ? (
                                <span
                                  style={{
                                    fontSize: "0.72rem",
                                    fontWeight: 700,
                                    textTransform: "capitalize",
                                    padding: "2px 8px",
                                    borderRadius: "999px",
                                    background:
                                      it.status === "purchased"
                                        ? "rgba(22, 163, 74, 0.14)"
                                        : "rgba(245, 158, 11, 0.16)",
                                    color: it.status === "purchased" ? "#15803d" : "#b45309",
                                    whiteSpace: "nowrap",
                                  }}
                                >
                                  {it.status}
                                </span>
                              ) : null}
                            </div>
                            <div
                              style={{
                                display: "flex",
                                flexWrap: "wrap",
                                gap: "4px 12px",
                                fontSize: "0.82rem",
                                opacity: 0.85,
                              }}
                            >
                              {it.categoryName ? <span>{it.categoryName}</span> : null}
                              {qty ? <span>Planned: {qty}</span> : null}
                              {purchasedQty ? <span>Purchased: {purchasedQty}</span> : null}
                              {it.approximateCost != null && it.approximateCost !== "" ? (
                                <span>Est: ₹{Number(it.approximateCost).toFixed(2)}</span>
                              ) : null}
                              {items.length === 1 &&
                              it.expensePrice != null &&
                              it.expensePrice !== "" ? (
                                <span>Actual: ₹{Number(it.expensePrice).toFixed(2)}</span>
                              ) : null}
                              {it.purchaseDate ? <span>Date: {it.purchaseDate}</span> : null}
                              {it.locationName ? <span>{it.locationName}</span> : null}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })()
          : null}
      </Modal>

      <Modal
        open={Boolean(commentModalRow)}
        title="Comment"
        onClose={() => setCommentModalRow(null)}
        footer={
          <button type="button" className="primary" onClick={() => setCommentModalRow(null)}>
            Close
          </button>
        }
      >
        {commentModalRow ? (
          <div style={{ display: "grid", gap: "10px" }}>
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: "6px 12px",
                fontSize: "0.84rem",
                opacity: 0.8,
              }}
            >
              <strong>
                {commentModalRow.item ||
                  commentModalRow.category ||
                  `Expense #${commentModalRow.expense_id || commentModalRow.id || ""}`}
              </strong>
              {commentModalRow.expense_date ? <span>{commentModalRow.expense_date}</span> : null}
            </div>
            <div
              style={{
                padding: "12px 14px",
                borderRadius: "10px",
                background: "rgba(23, 105, 170, 0.08)",
                border: "1px solid var(--border, rgba(127,127,127,0.2))",
                whiteSpace: "pre-wrap",
                lineHeight: 1.55,
                fontSize: "0.93rem",
                overflowWrap: "anywhere",
              }}
            >
              {String(commentModalRow.comment || "").trim()}
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(shareModalRow)}
        title="Expense Shares"
        onClose={() => setShareModalRow(null)}
        footer={
          <button type="button" className="primary" onClick={() => setShareModalRow(null)}>
            Close
          </button>
        }
      >
        {shareModalRow
          ? (() => {
              const raw = String(shareModalRow.share ?? "").trim();
              const lines = raw
                ? raw
                    .replace(/,\s*(?=[^,\n]+:\s*₹)/g, "\n")
                    .split(/\r?\n/)
                    .map((l) => l.trim())
                    .filter(Boolean)
                : [];
              const rowTotalCost = Number(
                shareModalRow.total_cost ?? shareModalRow.expense_amount ?? 0,
              );
              const entries = lines.map((line) => {
                const m = line.match(/^(.+?):\s*₹?\s*([\d.,]+)(?:\s*\(([\d.,]+)\s*%\))?\s*$/);
                if (m) {
                  const amount = Number(m[2].replace(/,/g, ""));
                  const pct =
                    m[3] != null && m[3] !== ""
                      ? Number(m[3].replace(/,/g, ""))
                      : Number.isFinite(amount) && rowTotalCost > 0
                        ? (amount / rowTotalCost) * 100
                        : null;
                  return { name: m[1].trim(), amount, pct };
                }
                return { name: line, amount: null, pct: null };
              });
              const total = entries.reduce(
                (sum, e) => sum + (Number.isFinite(e.amount) ? e.amount : 0),
                0,
              );
              const totalPct = entries.reduce(
                (sum, e) => sum + (Number.isFinite(e.pct) ? e.pct : 0),
                0,
              );
              const allAmt = entries.every((e) => Number.isFinite(e.amount));
              const allPct = entries.every((e) => Number.isFinite(e.pct));
              return (
                <div style={{ display: "grid", gap: "12px" }}>
                  <div
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      gap: "6px 12px",
                      fontSize: "0.84rem",
                      opacity: 0.85,
                    }}
                  >
                    <strong>
                      {shareModalRow.item ||
                        shareModalRow.category ||
                        `Expense #${shareModalRow.expense_id || shareModalRow.id || ""}`}
                    </strong>
                    {shareModalRow.expense_date ? <span>{shareModalRow.expense_date}</span> : null}
                  </div>
                  <div className="table-scroll">
                    <table className="data-table" style={{ width: "100%" }}>
                      <thead>
                        <tr>
                          <th>Survivor</th>
                          <th className="number-cell">Amount</th>
                          <th className="number-cell">%</th>
                        </tr>
                      </thead>
                      <tbody>
                        {entries.map((e, idx) => (
                          <tr key={`${e.name}-${idx}`}>
                            <td>{e.name}</td>
                            <td className="number-cell">
                              {Number.isFinite(e.amount) ? `₹${e.amount.toFixed(2)}` : "—"}
                            </td>
                            <td className="number-cell">
                              {Number.isFinite(e.pct) ? `${e.pct.toFixed(2)}%` : "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      {entries.length > 1 && allAmt ? (
                        <tfoot>
                          <tr>
                            <th>Total</th>
                            <th className="number-cell">₹{total.toFixed(2)}</th>
                            <th className="number-cell">
                              {allPct ? `${totalPct.toFixed(2)}%` : "—"}
                            </th>
                          </tr>
                        </tfoot>
                      ) : null}
                    </table>
                  </div>
                </div>
              );
            })()
          : null}
      </Modal>

      <ReportDrilldownDrawer
        payload={drilldownDrawer}
        onClose={() => setDrilldownDrawer(null)}
        onOpenProof={(proof) => setProofViewer(proof)}
        onOpenFullPage={handleOpenFullDrilldownPage}
      />
      <ProofViewer
        expenseId={proofViewer?.expenseId || null}
        url={proofViewer?.url || ""}
        title={proofViewer?.title || "Report proof"}
        fileName={proofViewer?.fileName || "expense-proof.pdf"}
        onClose={() => setProofViewer(null)}
      />

      <Modal
        open={scheduleEmailModal}
        title="Schedule report HTML email"
        onClose={() => scheduleBusy || setScheduleEmailModal(false)}
        footer={
          <>
            <button
              className="secondary"
              type="button"
              onClick={() => setScheduleEmailModal(false)}
              disabled={scheduleBusy}
            >
              Cancel
            </button>
            <button
              className="primary"
              type="submit"
              form="schedule-report-email-form"
              disabled={scheduleBusy}
            >
              {scheduleBusy ? "Scheduling…" : "Schedule email"}
            </button>
          </>
        }
      >
        <form id="schedule-report-email-form" onSubmit={scheduleEmail}>
          <div className="notice">
            The current report filters, grouping, sorting and summary settings will be saved as a
            snapshot and emailed once at the selected time.
          </div>

          <label>
            Schedule name
            <input
              value={scheduleName}
              maxLength={150}
              onChange={(event) => setScheduleName(event.target.value)}
              placeholder="Report HTML email"
            />
          </label>

          {user?.role === "admin" ? (
            <div className="multi-picker">
              <strong>Send to managers (optional)</strong>
              <span className="field-note">
                Select one or more active managers. If none are selected, the email is scheduled for
                your account.
              </span>
              <div className="multi-options">
                {scheduleManagersLoading ? (
                  <span className="muted-inline">Loading managers…</span>
                ) : scheduleManagers.length ? (
                  scheduleManagers.map((manager) => {
                    const managerId = String(manager.id);
                    return (
                      <label key={managerId} className="check-option">
                        <input
                          type="checkbox"
                          checked={selectedScheduleManagerIds.includes(managerId)}
                          onChange={() =>
                            setSelectedScheduleManagerIds((current) =>
                              current.includes(managerId)
                                ? current.filter((id) => id !== managerId)
                                : [...current, managerId],
                            )
                          }
                        />
                        <span>
                          {manager.full_name} ({manager.email})
                        </span>
                      </label>
                    );
                  })
                ) : (
                  <span className="muted-inline">No active managers available.</span>
                )}
              </div>
            </div>
          ) : null}

          <div className="two-col">
            <label>
              <span>
                Date <RequiredStar />
              </span>
              <input
                type="date"
                value={scheduleDate}
                onChange={(event) => setScheduleDate(event.target.value)}
                required
              />
            </label>

            <label>
              <span>
                Time <RequiredStar />
              </span>
              <input
                type="time"
                value={scheduleTime}
                onChange={(event) => setScheduleTime(event.target.value)}
                required
              />
            </label>
          </div>

          <span className="field-note">
            India Standard Time (Asia/Kolkata).{" "}
            {user?.role === "admin" && selectedScheduleManagerIds.length
              ? `The email will be sent to ${selectedScheduleManagerIds.length} selected manager(s).`
              : "The email will be sent to your account email."}
          </span>
        </form>
      </Modal>
    </section>
  );
}

function FilterCard({
  holidayInfo = null,
  type,
  config,
  setConfig,
  setFilter,
  categoryItemOptions,
  categoryOptions,
  locations = [],
  locationLocked = false,
  globalLocation = null,
  survivors,
  onRemove,
}) {
  const dateType = config.dateFilterType;
  const isRemoveDisabled = type === "locations" && Boolean(locationLocked);
  const locationPickerOptions = locations.map((loc) => ({
    value: loc.id,
    label: loc.name,
  }));
  if (
    isRemoveDisabled &&
    globalLocation?.id &&
    !locationPickerOptions.some((opt) => String(opt.value) === String(globalLocation.id))
  ) {
    locationPickerOptions.unshift({
      value: globalLocation.id,
      label: globalLocation.name || `Location #${globalLocation.id}`,
    });
  }

  return (
    <div className="filter-card">
      <div className="filter-card-head">
        <div>
          <strong>{FILTER_OPTIONS.find(([key]) => key === type)?.[1] || type}</strong>

          <span>
            {isRemoveDisabled ? "Locked by Settings location filter" : "Active filter"}
          </span>
        </div>

        <button
          className="icon-button danger-soft"
          type="button"
          disabled={isRemoveDisabled}
          title={isRemoveDisabled ? "Locked by Settings location filter" : "Remove filter"}
          style={isRemoveDisabled ? { opacity: 0.45, cursor: "not-allowed" } : undefined}
          onClick={isRemoveDisabled ? undefined : onRemove}
        >
          <Trash2 size={16} />
        </button>
      </div>

      {type === "date" ? (
        <div className="form-stack">
          <label>
            Date filter
            <select
              value={dateType}
              onChange={(e) =>
                setConfig((current) => ({
                  ...current,
                  dateFilterType: e.target.value,
                }))
              }
            >
              <option value="date">Specific date</option>

              <option value="range">Date range</option>

              <option value="month">Month</option>

              <option value="year">Year</option>
            </select>
          </label>

          {dateType === "date" ? (
            <label>
              Date
              <input
                type="date"
                max={todayKolkata()}
                value={config.filters.date}
                onChange={(e) => setFilter("date", e.target.value)}
              />
              {holidayInfo?.isHolidayTheme ? (
                <span
                  className="holiday-date-pill"
                  style={{ marginTop: "0.25rem", width: "fit-content" }}
                >
                  {holidayInfo?.label}
                </span>
              ) : null}
            </label>
          ) : null}

          {dateType === "range" ? (
            <div className="two-col">
              <label>
                From
                <input
                  type="date"
                  value={config.filters.dateFrom}
                  onChange={(e) => setFilter("dateFrom", e.target.value)}
                />
              </label>

              <label>
                To
                <input
                  type="date"
                  value={config.filters.dateTo}
                  onChange={(e) => setFilter("dateTo", e.target.value)}
                />
              </label>
            </div>
          ) : null}

          {dateType === "month" ? (
            <label>
              Month
              <input
                type="month"
                value={config.filters.month}
                onChange={(e) => setFilter("month", e.target.value)}
              />
            </label>
          ) : null}

          {dateType === "year" ? (
            <label>
              Year
              <input
                type="number"
                min="2000"
                max={Number(todayKolkata().slice(0, 4))}
                value={config.filters.year}
                onChange={(e) => setFilter("year", e.target.value)}
              />
            </label>
          ) : null}
        </div>
      ) : null}

      {type === "hasProof" ? (
        <label>
          Proof status
          <select
            value={config.filters.hasProof}
            onChange={(e) => setFilter("hasProof", e.target.value)}
          >
            <option value="">Any</option>
            <option value="true">Has proof</option>
            <option value="false">No proof</option>
          </select>
        </label>
      ) : null}

      {type === "categories" ? (
        <MultiPicker
          label="Category"
          useSlider
          options={categoryOptions}
          selected={Array.isArray(config.filters.categories) ? config.filters.categories : []}
          onToggle={(value) =>
            setConfig((current) => {
              const selected = Array.isArray(current.filters.categories)
                ? current.filters.categories
                : [];

              const categoryId = String(value);

              return {
                ...current,
                filters: {
                  ...current.filters,
                  categories: selected.includes(categoryId)
                    ? selected.filter((item) => item !== categoryId)
                    : [...selected, categoryId],
                },
              };
            })
          }
        />
      ) : null}

      {type === "categoryItems" ? (
        <MultiPicker
          label="Category / item (legacy saved filter)"
          useSlider
          options={categoryItemOptions}
          selected={Array.isArray(config.filters.categoryItems) ? config.filters.categoryItems : []}
          onToggle={(value) =>
            setFilter(
              "categoryItems",
              (Array.isArray(config.filters.categoryItems)
                ? config.filters.categoryItems
                : []
              ).includes(String(value))
                ? config.filters.categoryItems.filter((item) => item !== String(value))
                : [
                    ...(Array.isArray(config.filters.categoryItems)
                      ? config.filters.categoryItems
                      : []),
                    String(value),
                  ],
            )
          }
        />
      ) : null}

      {type === "locations" ? (
        <MultiPicker
          label="Location"
          disabled={isRemoveDisabled}
          options={locationPickerOptions}
          selected={Array.isArray(config.filters.locations) ? config.filters.locations : []}
          onToggle={(value) => {
            if (isRemoveDisabled) return;
            setFilter(
              "locations",
              (Array.isArray(config.filters.locations) ? config.filters.locations : []).includes(
                String(value),
              )
                ? (Array.isArray(config.filters.locations) ? config.filters.locations : []).filter(
                    (item) => item !== String(value),
                  )
                : [
                    ...(Array.isArray(config.filters.locations) ? config.filters.locations : []),
                    String(value),
                  ],
            );
          }}
        />
      ) : null}

      {type === "survivors" ? (
        <MultiPicker
          label="Survivors"
          options={survivors.map((s) => ({
            value: s.id,
            label: s.full_name,
          }))}
          selected={config.filters.survivors}
          onToggle={(value) =>
            setFilter(
              "survivors",
              config.filters.survivors.includes(String(value))
                ? config.filters.survivors.filter((item) => item !== String(value))
                : [...config.filters.survivors, String(value)],
            )
          }
        />
      ) : null}
    </div>
  );
}

function SortArea({ sortColumns, options, onAdd, onRemove, onToggleDirection }) {
  return (
    <div className="builder-area">
      <div className="selected-row">
        {sortColumns.map((sort) => (
          <span className="chip" key={sort.column}>
            {optionLabel(options, sort.column)}

            <button
              type="button"
              title="Toggle order"
              onClick={() => onToggleDirection(sort.column)}
            >
              {sort.direction === "asc" ? <ArrowUp size={13} /> : <ArrowDown size={13} />}
            </button>

            <button type="button" title="Remove" onClick={() => onRemove(sort.column)}>
              <X size={13} />
            </button>
          </span>
        ))}

        {!sortColumns.length ? (
          <span className="muted-inline">No sort columns selected.</span>
        ) : null}
      </div>

      <button className="secondary" type="button" onClick={onAdd}>
        <Plus size={17} />
        Add sort columns
      </button>
    </div>
  );
}

function GroupArea({ groupBy, onAdd, onRemove }) {
  return (
    <div className="builder-area">
      <div className="selected-row">
        {groupBy.map((column) => (
          <span className="chip" key={column}>
            {optionLabel(GROUP_OPTIONS, column)}

            <button type="button" title="Remove" onClick={() => onRemove(column)}>
              <X size={13} />
            </button>
          </span>
        ))}

        {!groupBy.length ? (
          <span className="muted-inline">No group-by columns selected.</span>
        ) : null}
      </div>

      <button className="secondary" type="button" onClick={onAdd}>
        <Plus size={17} />
        Add group by columns
      </button>
    </div>
  );
}

function MultiPicker({
  label,
  options = [],
  selected = [],
  onToggle,
  useSlider = false,
  disabled = false,
}) {
  const safeOptions = Array.isArray(options) ? options : [];
  const safeSelected = Array.isArray(selected) ? selected : [];

  return (
    <div className="multi-picker">
      <strong>{label}</strong>

      <div className="multi-options">
        {safeOptions.length ? (
          safeOptions.map((option) => {
            const isChecked = safeSelected.includes(String(option.value));
            return (
              <label
                key={String(option.value)}
                className={`check-option${useSlider ? " switch-option" : ""}`}
                style={disabled ? { opacity: 0.72, cursor: "not-allowed" } : undefined}
              >
                <input
                  type="checkbox"
                  role={useSlider ? "switch" : undefined}
                  aria-checked={useSlider ? isChecked : undefined}
                  checked={isChecked}
                  disabled={disabled}
                  onChange={() => {
                    if (!disabled) onToggle(option.value);
                  }}
                />
                {useSlider ? <span className="switch multi-switch" aria-hidden="true" /> : null}
                <span>{option.label}</span>
              </label>
            );
          })
        ) : (
          <span className="muted-inline">No options available.</span>
        )}
      </div>
    </div>
  );
}

function ReportContent({
  result,
  renderCell,
  reportPage,
  reportPageSize,
  reportSearch,
  onReportPageChange,
  onReportPageSizeChange,
  onReportSearchChange,
  onDrilldown,
}) {
  const reportSwipeProps = useSwipePagination({
    page: Number(result?.page || reportPage || 1),
    total: Number(result?.totalRows || 0),
    pageSize: Number(result?.pageSize || reportPageSize || 20),
    setPage: onReportPageChange,
    disabled: !result?.paginated,
    dataKey: result,
  });

  if (!result) {
    return (
      <div className="empty-card">
        <BarChart3 size={30} />

        <span>Run the report to populate the content area.</span>
      </div>
    );
  }

  if (result.mode === "grouped-raw") {
    return <GroupedRawContent result={result} renderCell={renderCell} />;
  }

  return (
    <div
      className="report-content"
      style={reportSwipeProps.style}
      onTouchStart={reportSwipeProps.onTouchStart}
      onTouchEnd={reportSwipeProps.onTouchEnd}
    >
      <div className="summary-card">
        <div>
          <span>Result type</span>

          <strong>{result.mode}</strong>
        </div>

        <div>
          <span>Rows</span>

          <strong>
            {result.paginated ? Number(result.totalRows ?? result.rows.length) : result.rows.length}
          </strong>
        </div>

        <div>
          <span>Total expense</span>

          <strong>₹{Number(result.total || 0).toFixed(2)}</strong>
        </div>
      </div>

      {result.paginated ? (
        <Pagination
          page={Number(result.page || reportPage || 1)}
          total={Number(result.totalRows || 0)}
          pageSize={Number(result.pageSize || reportPageSize || 20)}
          setPage={onReportPageChange}
          setPageSize={onReportPageSizeChange}
          search={reportSearch}
          setSearch={onReportSearchChange}
        />
      ) : null}

      <div className="report-grid" ref={reportSwipeProps.rowsRef}>
        {result.rows.map((row, index) => (
          <article className="report-row" key={`${index}-${row.id || index}`}>
            {result.columns.map((column) => (
              <div key={column}>
                <small>{column.replaceAll("_", " ")}</small>

                <strong>{renderCell(row, column)}</strong>
              </div>
            ))}
            {result.mode === "summary" && onDrilldown ? (
              <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start" }}>
                <small>Raw data</small>
                <button
                  type="button"
                  className="icon-button soft"
                  style={{ marginTop: "4px" }}
                  title="View raw data for this group"
                  aria-label="View raw data for this group"
                  onClick={() => onDrilldown(row)}
                >
                  <ExternalLink size={15} />
                </button>
              </div>
            ) : null}
          </article>
        ))}

        {!result.rows.length ? (
          <div className="empty-card">No records match the selected filters.</div>
        ) : null}
      </div>

      {result.paginated ? (
        <Pagination
          page={Number(result.page || reportPage || 1)}
          total={Number(result.totalRows || 0)}
          pageSize={Number(result.pageSize || reportPageSize || 20)}
          setPage={onReportPageChange}
          setPageSize={onReportPageSizeChange}
          search={reportSearch}
          setSearch={onReportSearchChange}
        />
      ) : null}
    </div>
  );
}

function GroupedRawContent({ result, renderCell }) {
  const [collapsedGroups, setCollapsedGroups] = useState({});
  useEffect(() => {
    setCollapsedGroups({});
  }, [result]);

  const grouped = useMemo(() => {
    if (Array.isArray(result.groups)) return result.groups;

    const map = new Map();

    for (const row of result.rows) {
      const key = result.groupBy.map((column) => String(row[column] ?? "—")).join("\u0001");

      if (!map.has(key)) {
        map.set(key, {
          values: result.groupBy.reduce(
            (acc, column) => ({
              ...acc,
              [column]: row[column],
            }),
            {},
          ),

          rows: [],
        });
      }

      map.get(key).rows.push(row);
    }

    return [...map.values()];
  }, [result]);

  return (
    <div className="report-content">
      <div className="summary-card">
        <div>
          <span>Result type</span>

          <strong>Grouped raw data</strong>
        </div>

        <div>
          <span>Groups</span>

          <strong>{grouped.length}</strong>
        </div>

        <div>
          <span>Total</span>

          <strong>₹{Number(result.total || 0).toFixed(2)}</strong>
        </div>
      </div>

      <div className="grouped-raw-stack">
        {grouped.map((group, index) => {
          const isCollapsed = Boolean(collapsedGroups[index]);
          return (
            <section className="grouped-raw" key={index}>
              <button
                type="button"
                className="group-header group-header-toggle"
                aria-expanded={!isCollapsed}
                onClick={() => setCollapsedGroups((prev) => ({ ...prev, [index]: !prev[index] }))}
                style={isCollapsed ? { marginBottom: 0 } : undefined}
              >
                <span
                  style={{ display: "inline-flex", alignItems: "center", color: "var(--muted)" }}
                  aria-hidden="true"
                >
                  {isCollapsed ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
                </span>
                {result.groupBy.map((column) => (
                  <span className="chip" key={column}>
                    {column}: {formatCell(group.values[column], column)}
                  </span>
                ))}
                <span
                  style={{
                    marginLeft: "auto",
                    fontSize: "12px",
                    color: "var(--muted)",
                    fontWeight: 600,
                  }}
                >
                  {group.rows.length} {group.rows.length === 1 ? "item" : "items"}
                </span>
              </button>

              {!isCollapsed &&
                group.rows.map((row, rowIndex) => (
                  <article className="report-row" key={`${row.id}-${rowIndex}`}>
                    {result.columns
                      .filter((column) => !result.groupBy.includes(column))
                      .map((column) => (
                        <div key={column}>
                          <small>{column.replaceAll("_", " ")}</small>

                          <strong>{renderCell(row, column)}</strong>
                        </div>
                      ))}
                  </article>
                ))}
            </section>
          );
        })}

        {!grouped.length ? (
          <div className="empty-card">No records match the selected filters.</div>
        ) : null}
      </div>
    </div>
  );
}
