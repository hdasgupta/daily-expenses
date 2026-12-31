/**
 * @file frontend/src/pages/DashboardDetail/useDashboardDetailActions.js
 * @description Excel workbook download, WhatsApp summary sharing, and Open-in-Reports handlers.
 */

import { downloadApiPostBlob, showToast } from "../../lib/api";
import { money } from "../../lib/formatters.js";
import { shareOnWhatsApp } from "../../lib/whatsappShare";
import {
  buildPivotSummary,
  compareGroupValues,
  isDateGroup,
  prettyValue,
  rowLabel,
  stableValueKey,
} from "./dashboardDetailHelpers";

export function useDashboardDetailActions({
  report,
  reportKey,
  data,
  filteredData,
  chartModel,
  activeFilters,
  scheduleFilters,
  categoryFilters,
  survivorFilters,
  locationFilters = [],
  categories,
  survivors,
  locations = [],
  exportingExcel,
  setExportingExcel,
  navigate,
}) {
  async function handleDownloadExcel() {
    if (exportingExcel) return;
    const rows = Array.isArray(filteredData?.rows) ? filteredData.rows : [];
    const columns = Array.isArray(filteredData?.columns) ? filteredData.columns : [];
    if (!rows.length && !(chartData && chartData.length)) {
      showToast("error", "No dashboard data available to export");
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
        const rawColor = String(s.color || s.fill || "")
          .replace("#", "")
          .trim();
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

      // Build ONE single merged chart matching Dashboard Details page:
      // For Survivor vs Category: X-axis has 2 levels (Period -> Category), series = Survivors (stacked inside each Category bar).
      const hasSurvivorGroup = groupByCols.includes("survivor");
      const hasCategoryGroup = groupByCols.includes("category");
      const periodCol = groupByCols.find((col) => isDateGroup(col)) || groupByCols[0];
      const chartPalette = [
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

      let finalChartLabels = chartLabels;
      let finalChartMultiLevelLabels = (chartData || []).map((pt) => [
        String(pt.chartLabel || pt.label || pt.period || "—"),
      ]);
      let finalChartSeries = chartSeries;
      let finalChartStacked = isStacked;
      let finalChartLevelHeaders = ["Label"];

      if (
        hasSurvivorGroup &&
        hasCategoryGroup &&
        rows.length > 0 &&
        periodCol &&
        periodCol !== "survivor" &&
        periodCol !== "category"
      ) {
        const distinctPeriods = Array.from(
          new Map(rows.map((r) => [stableValueKey(r[periodCol]), r[periodCol]])).entries(),
        )
          .map(([key, value]) => ({ key, value, label: prettyValue(value, periodCol) }))
          .sort((a, b) =>
            compareGroupValues({ [periodCol]: a.value }, { [periodCol]: b.value }, periodCol),
          );
        const distinctCategories = Array.from(
          new Map(rows.map((r) => [stableValueKey(r.category), r.category])).entries(),
        )
          .map(([key, value]) => ({ key, value, label: prettyValue(value, "category") }))
          .sort((a, b) =>
            compareGroupValues({ category: a.value }, { category: b.value }, "category"),
          );
        const distinctSurvivors = Array.from(
          new Map(rows.map((r) => [stableValueKey(r.survivor), r.survivor])).entries(),
        )
          .map(([key, value]) => ({ key, value, label: prettyValue(value, "survivor") }))
          .sort((a, b) =>
            compareGroupValues({ survivor: a.value }, { survivor: b.value }, "survivor"),
          );

        const cellTotals = new Map();
        rows.forEach((r) => {
          const k = `${stableValueKey(r[periodCol])}\u001f${stableValueKey(r.category)}\u001f${stableValueKey(r.survivor)}`;
          cellTotals.set(k, (cellTotals.get(k) || 0) + Number(r.total || 0));
        });

        const combos = [];
        distinctPeriods.forEach((per) => {
          distinctCategories.forEach((cat) => {
            const hasAny = distinctSurvivors.some(
              (surv) => (cellTotals.get(`${per.key}\u001f${cat.key}\u001f${surv.key}`) || 0) > 0,
            );
            if (hasAny) {
              combos.push({ per, cat });
            }
          });
        });

        if (combos.length > 0 && distinctSurvivors.length > 0) {
          finalChartLevelHeaders = [periodCol, "category"];
          finalChartLabels = combos.map(({ per, cat }) => `${per.label} - ${cat.label}`);
          finalChartMultiLevelLabels = combos.map(({ per, cat }) => [per.label, cat.label]);
          finalChartSeries = distinctSurvivors.map((surv, sIdx) => ({
            name: surv.label,
            color: chartPalette[sIdx % chartPalette.length],
            values: combos.map(({ per, cat }) =>
              Number(
                (cellTotals.get(`${per.key}\u001f${cat.key}\u001f${surv.key}`) || 0).toFixed(2),
              ),
            ),
          }));
          finalChartStacked = true;
        }
      }

      const blob = await downloadApiPostBlob("/dashboard/export-html", {
        title: report?.label || "Dashboard Details",
        description: chartModel?.description || report?.help || "",
        reportKey: report?.key || "",
        selection: {
          categories: categoryFilters.length
            ? categories.filter((c) => categoryFilters.includes(String(c.id))).map((c) => c.name)
            : [],
          survivors: survivorFilters.length
            ? survivors.filter((s) => survivorFilters.includes(String(s.id))).map((s) => s.full_name || s.name)
            : [],
          locations: locationFilters.length ? [...locationFilters] : [],
        },
        activeFilterSummary: [
          categoryFilters.length
            ? `Categories: ${categories
                .filter((c) => categoryFilters.includes(String(c.id)))
                .map((c) => c.name)
                .join(", ")}`
            : null,
          survivorFilters.length
            ? `Survivors: ${survivors
                .filter((s) => survivorFilters.includes(String(s.id)))
                .map((s) => s.full_name || s.name)
                .join(", ")}`
            : null,
          locationFilters.length
            ? `Locations: ${scheduleFilters?.locationLabels?.join(", ") || locations
                .filter((l) => locationFilters.includes(String(l.id)))
                .map((l) => l.name)
                .join(", ")}`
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
        chartLabels: finalChartLabels,
        chartMultiLevelLabels: finalChartMultiLevelLabels,
        chartLevelHeaders: finalChartLevelHeaders,
        chartSeries: finalChartSeries,
        chartStacked: finalChartStacked,
        survivorCharts: [],
      });

      const slug =
        String(report?.label || "dashboard-details")
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "")
          .slice(0, 60) || "dashboard-details";
      const fileName = `${slug}-${new Date().toISOString().slice(0, 10)}.html`;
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
      showToast("error", err?.message || "Failed to export HTML report");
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
    if (scheduleFilters.locationLabels?.length) {
      lines.push(`Locations: ${scheduleFilters.locationLabels.join(", ")}`);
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
    if (locationFilters.length) activeFilterTypes.push("locations");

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
        locations: [...locationFilters],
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


  return {
    handleDownloadExcel,
    handleShareWhatsApp,
    openInReports,
  };
}
