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
import { useGlobalLocationFilter } from "../../hooks/useGlobalLocationFilter";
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
import ProofViewer from "../../components/ProofViewer/ProofViewer";
import { readCachedDashboardFilters, readCachedDashboardPresets } from "../../lib/dashboardFilters";
import ScheduledReportForm from "../../components/ScheduledReportForm/ScheduledReportForm";
import { getDashboardReports } from "../Dashboard/Dashboard";
import "../JobStatus/scheduledReports.css";
import { asArray, buildQuickDrilldownPayload, filterDashboardData, readReportKey } from "./dashboardDetailHelpers";
import { buildChartModel } from "./dashboardChartModel";
import { useDashboardDetailFilters } from "./useDashboardDetailFilters";
import { useDashboardDetailActions } from "./useDashboardDetailActions";
import DashboardDetailFilterBar from "./DashboardDetailFilterBar";
import DashboardDetailChartCard from "./DashboardDetailChartCard";
import DashboardDetailSummaryTable from "./DashboardDetailSummaryTable";
import DashboardDrilldownDrawer from "./DashboardDrilldownDrawer";

export default function DashboardDetail({ navigate, user }) {
  const reportKey = readReportKey();

  const report = getDashboardReports().find((item) => item.key === reportKey);

  const [data, setData] = useState(null);

  const [loading, setLoading] = useState(true);
  const [drilldownDrawer, setDrilldownDrawer] = useState(null);
  const [proofViewer, setProofViewer] = usePersistedModalState("dashboardProofViewer", null);

  const globalLocation = useGlobalLocationFilter();
  const [categories, setCategories] = useState([]);
  const [survivors, setSurvivors] = useState([]);
  const [locations, setLocations] = useState([]);
  const [categoryFilters, setCategoryFilters] = useState(
    () => readCachedDashboardFilters(user?.id, reportKey).categories,
  );
  const [survivorFilters, setSurvivorFilters] = useState(
    () => readCachedDashboardFilters(user?.id, reportKey).survivors,
  );
  const [locationFilters, setLocationFilters] = useState(() =>
    globalLocation.isLocked
      ? [globalLocation.id]
      : readCachedDashboardFilters(user?.id, reportKey).locations,
  );
  const effectiveLocationFilters = useMemo(
    () => (globalLocation.isLocked ? [globalLocation.id] : locationFilters),
    [globalLocation.isLocked, globalLocation.id, locationFilters],
  );
  const effectiveLocationKey = effectiveLocationFilters.join(",");
  const openInReportsRef = useRef(() => {});

  useEffect(() => {
    if (globalLocation.isLocked) {
      setLocationFilters([globalLocation.id]);
    }
  }, [globalLocation.isLocked, globalLocation.id]);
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
      api("/marketing-locations", { silent: true }).catch(() => []),
    ]).then(([catData, survData, locData]) => {
      setCategories(asArray(catData));
      setSurvivors(asArray(survData));
      setLocations(asArray(locData));
    });
  }, []);

  const load = (overrideLocations = null) => {
    if (!report) return;
    const locsToUse = Array.isArray(overrideLocations)
      ? overrideLocations
      : effectiveLocationFilters;
    const selection = locsToUse.length ? { locations: locsToUse } : {};

    setLoading(true);

    api("/dashboard/query", {
      method: "POST",

      body: JSON.stringify({
        reportKey: report.key,
        mode: "summary",
        selection,
      }),

      loadingMessage: "Loading dashboard report…",
    })
      .then(setData)
      .catch(() => {})
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, [reportKey, effectiveLocationKey]);

  const {
    handleApplyPreset,
    handleSavePreset,
    handleDeletePreset,
    handleCategoryFiltersChange,
    handleSurvivorFiltersChange,
    handleLocationFiltersChange,
    handleResetFilters,
  } = useDashboardDetailFilters({
    user,
    report,
    reportKey,
    globalLocation,
    categories,
    survivors,
    locations,
    setLocations,
    categoryFilters,
    setCategoryFilters,
    survivorFilters,
    setSurvivorFilters,
    locationFilters: effectiveLocationFilters,
    setLocationFilters,
    filterPresets,
    setFilterPresets,
    selectedPresetId,
    setSelectedPresetId,
    presetName,
    setPresetName,
    savingPreset,
    setSavingPreset,
    saveFilterTimerRef,
    openInReportsRef,
    data,
  });
  const categoryOptions = useMemo(
    () => categories.map((c) => ({ id: String(c.id), label: c.name })),
    [categories],
  );

  const survivorOptions = useMemo(
    () => survivors.map((s) => ({ id: String(s.id), label: s.full_name })),
    [survivors],
  );

  const locationOptions = useMemo(() => {
    const opts = locations.map((l) => ({ id: String(l.id), label: l.name }));
    if (globalLocation.isLocked && !opts.some((o) => o.id === String(globalLocation.id))) {
      opts.unshift({ id: String(globalLocation.id), label: globalLocation.name });
    }
    return opts;
  }, [locations, globalLocation.isLocked, globalLocation.id, globalLocation.name]);

  const activeFilters = useMemo(
    () => ({
      categories: categoryFilters,
      survivors: survivorFilters,
      locations: effectiveLocationFilters,
    }),
    [categoryFilters, survivorFilters, effectiveLocationFilters],
  );

  const scheduleFilters = useMemo(() => {
    const categoryMap = new Map(categories.map((c) => [String(c.id), c.name]));
    const survivorMap = new Map(survivors.map((s) => [String(s.id), s.full_name]));
    const locationMap = new Map(locationOptions.map((l) => [String(l.id), l.label]));
    return {
      categories: categoryFilters,
      categoryLabels: categoryFilters.map((id) => categoryMap.get(String(id)) || String(id)),
      survivors: survivorFilters,
      survivorLabels: survivorFilters.map((id) => survivorMap.get(String(id)) || String(id)),
      locations: effectiveLocationFilters,
      locationLabels: effectiveLocationFilters.map((id) => locationMap.get(String(id)) || String(id)),
    };
  }, [categoryFilters, survivorFilters, effectiveLocationFilters, categories, survivors, locationOptions]);

  const filteredData = useMemo(
    () => filterDashboardData(data, categoryFilters, survivorFilters, categories, survivors),
    [data, categoryFilters, survivorFilters, categories, survivors],
  );

  const [exportingExcel, setExportingExcel] = useState(false);
  const chartModel = useMemo(() => buildChartModel(filteredData), [filteredData]);

  const handleQuickDrilldown = (row) => {
    const payload = buildQuickDrilldownPayload(report, filteredData, row, activeFilters, globalLocation);
    if (payload) setDrilldownDrawer(payload);
  };

  const handleOpenFullDrilldownPage = (drawerPayload) => {
    if (!drawerPayload || typeof navigate !== "function") return;
    const query = encodeURIComponent(JSON.stringify(drawerPayload.selection || {}));
    setDrilldownDrawer(null);
    navigate(`/dashboard/drilldown/${drawerPayload.reportKey}?selection=${query}`);
  };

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
    locationFilters: effectiveLocationFilters,
    categories,
    survivors,
    locations,
    exportingExcel,
    setExportingExcel,
    navigate,
  });
  openInReportsRef.current = openInReports;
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
    const locMap = new Map(locationOptions.map((l) => [String(l.id), l.label]));
    const locNames = effectiveLocationFilters.map((id) => locMap.get(String(id))).filter(Boolean);
    const parts = [
      `Categories: ${catNames.length ? catNames.join(", ") : "All"}`,
      `Survivors: ${survNames.length ? survNames.join(", ") : "All"}`,
      `Locations: ${locNames.length ? locNames.join(", ") : "All"}`,
    ];
    if (selectedPresetId) {
      const preset = filterPresets.find((pr) => String(pr.id) === String(selectedPresetId));
      if (preset?.name) parts.push(`Preset: ${preset.name}`);
    }
    return parts.join(" · ");
  }, [categories, survivors, locationOptions, categoryFilters, survivorFilters, effectiveLocationFilters, selectedPresetId, filterPresets]);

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
        handleLocationFiltersChange={handleLocationFiltersChange}
        handleResetFilters={handleResetFilters}
        handleSavePreset={handleSavePreset}
        handleSurvivorFiltersChange={handleSurvivorFiltersChange}
        locationFilters={effectiveLocationFilters}
        locationLocked={globalLocation.isLocked}
        locationOptions={locationOptions}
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
              onSelectRow={handleQuickDrilldown}
              report={report}
            />
          ) : (
            <div className="empty-card">No expenses found in this date range.</div>
          )}

          <DashboardDetailSummaryTable
            activeFilters={activeFilters}
            filteredData={filteredData}
            navigate={navigate}
            onSelectRow={handleQuickDrilldown}
            report={report}
          />
        </>
      ) : null}

      <DashboardDrilldownDrawer
        payload={drilldownDrawer}
        onClose={() => setDrilldownDrawer(null)}
        onOpenProof={(proof) => setProofViewer(proof)}
        onOpenFullPage={handleOpenFullDrilldownPage}
      />

      <ProofViewer
        expenseId={proofViewer?.expenseId || null}
        url={proofViewer?.url || ""}
        title={proofViewer?.title || "Expense proof"}
        fileName={proofViewer?.fileName || "expense-proof.pdf"}
        onClose={() => setProofViewer(null)}
      />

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
