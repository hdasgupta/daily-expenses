/**
 * @file frontend/src/pages/DashboardDetail/DashboardDetail.jsx
 * @description React page component for Dashboard Detail.
 * @exports DashboardDetail
 */

import { money } from "../../lib/formatters.js";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { usePersistedModalState } from "../../hooks/usePersistedModalState";
import { useCollapsibleState } from "../../hooks/useCollapsiblePreference";
import { useStickyFilterBanner } from "../../hooks/useStickyFilterBanner";
import {
  ArrowLeft,
  BarChart3,
  CalendarClock,
  FileSpreadsheet,
  Filter,
  RefreshCw,
} from "lucide-react";
import { api, showToast } from "../../lib/api";
import WhatsAppIcon from "../../components/WhatsAppIcon/WhatsAppIcon";
import Modal from "../../components/Modal/Modal";
import { readCachedDashboardFilters, readCachedDashboardPresets } from "../../lib/dashboardFilters";
import ScheduledReportForm from "../../components/ScheduledReportForm/ScheduledReportForm";
import { getDashboardReports } from "../Dashboard/Dashboard";
import "../JobStatus/scheduledReports.css";
import { asArray, filterDashboardData, readReportKey } from "./dashboardDetailHelpers";
import { buildChartModel } from "./dashboardChartModel";
import { useDashboardDetailFilters } from "./useDashboardDetailFilters";
import { useDashboardDetailActions } from "./useDashboardDetailActions";
import DashboardDetailFilterBar from "./DashboardDetailFilterBar";
import DashboardDetailChartCard from "./DashboardDetailChartCard";
import DashboardDetailSummaryTable from "./DashboardDetailSummaryTable";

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


  const {
    handleApplyPreset,
    handleSavePreset,
    handleDeletePreset,
    handleCategoryFiltersChange,
    handleSurvivorFiltersChange,
    handleResetFilters,
  } = useDashboardDetailFilters({
    user,
    report,
    reportKey,
    categories,
    survivors,
    categoryFilters,
    setCategoryFilters,
    survivorFilters,
    setSurvivorFilters,
    filterPresets,
    setFilterPresets,
    selectedPresetId,
    setSelectedPresetId,
    presetName,
    setPresetName,
    setSavingPreset,
    saveFilterTimerRef,
    load,
  });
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
      locations: locationFilters,
    }),
    [categoryFilters, survivorFilters, locationFilters],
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


  const chartData = chartModel.data;

  const {
    handleDownloadExcel,
    handleShareWhatsApp,
    openInReports,
  } = useDashboardDetailActions({
    report,
    reportKey,
    data,
    filteredData,
    chartModel,
    activeFilters,
    scheduleFilters,
    categoryFilters,
    survivorFilters,
    categories,
    survivors,
    exportingExcel,
    setExportingExcel,
    navigate,
  });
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
            {exportingExcel ? "Exporting…" : "HTML"}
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

      <DashboardDetailFilterBar
        categoryFilters={categoryFilters}
        categoryOptions={categoryOptions}
        filterCardRef={filterCardRef}
        filterPresets={filterPresets}
        filtersCollapsed={filtersCollapsed}
        handleApplyPreset={handleApplyPreset}
        handleCategoryFiltersChange={handleCategoryFiltersChange}
        handleDeletePreset={handleDeletePreset}
        handleResetFilters={handleResetFilters}
        handleSavePreset={handleSavePreset}
        handleSurvivorFiltersChange={handleSurvivorFiltersChange}
        presetName={presetName}
        report={report}
        savingPreset={savingPreset}
        selectedPresetId={selectedPresetId}
        setFiltersCollapsed={setFiltersCollapsed}
        setPresetName={setPresetName}
        survivorFilters={survivorFilters}
        survivorOptions={survivorOptions}
      />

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
            <DashboardDetailChartCard
              activeFilters={activeFilters}
              chartData={chartData}
              chartModel={chartModel}
              filteredData={filteredData}
              navigate={navigate}
              report={report}
            />
          ) : (
            <div className="empty-card">No expenses found in this date range.</div>
          )}

          <DashboardDetailSummaryTable
            activeFilters={activeFilters}
            filteredData={filteredData}
            navigate={navigate}
            report={report}
          />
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
