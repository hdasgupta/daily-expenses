/**
 * @file frontend/src/pages/DashboardDetail/useDashboardDetailFilters.js
 * @description Hook managing dashboard filter persistence, saved presets CRUD, and voice-action refresh.
 */

import { useEffect } from "react";
import { api } from "../../lib/api";
import {
  findMatchingPresetId,
  readCachedDashboardFilters,
  readCachedDashboardPresets,
  writeCachedDashboardFilters,
  writeCachedDashboardPresets,
} from "../../lib/dashboardFilters";
import { asArray } from "./dashboardDetailHelpers";

export function useDashboardDetailFilters({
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
}) {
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
      api("/marketing-locations", { silent: true })
        .then((locRes) => {
          if (!cancelled) setLocations(Array.isArray(locRes) ? locRes : []);
        })
        .catch(() => {});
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
    const matchedId = findMatchingPresetId(filterPresets, categoryFilters, survivorFilters, locationFilters);
    setSelectedPresetId(matchedId);
  }, [filterPresets, categoryFilters, survivorFilters, locationFilters]);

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
          locations: locationFilters,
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


  return {
    persistFilters,
    handleApplyPreset,
    handleSavePreset,
    handleDeletePreset,
    handleCategoryFiltersChange,
    handleSurvivorFiltersChange,
    handleResetFilters,
  };
}
