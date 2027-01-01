/**
 * @file frontend/src/pages/ReminderTimes/ReminderTimes.jsx
 * @description React page component for Reminder Times.
 * @exports ReminderTimes
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useGlobalLocationFilter } from "../../hooks/useGlobalLocationFilter";
import RequiredStar from "../../components/RequiredStar/RequiredStar";
import { usePersistedModalState } from "../../hooks/usePersistedModalState";
import { Bell, Clock, LocateFixed, Pencil, RotateCcw, Save, Trash2 } from "lucide-react";
import Modal from "../../components/Modal/Modal";
import { api, showToast } from "../../lib/api";
import {
  describeAutoMatchReason,
  fetchLocationsWithGps,
  formatLocationOptionLabel,
  getCurrentGpsPosition,
  isValidCoordinates,
  recordLocationSelection,
} from "../../lib/locationTracker";

import { DEFAULT_TIMES, MEALS, REMINDER_LABELS, formatHm12h } from "./reminderTimesHelpers";
import SavedSchedulesSection from "./SavedSchedulesSection";

export default function ReminderTimes() {
  const [locations, setLocations] = useState([]);
  const [savedSchedules, setSavedSchedules] = useState([]);
  const globalLocation = useGlobalLocationFilter();
  const [selectedLocationId, setSelectedLocationId] = useState(() =>
    globalLocation.isLocked ? globalLocation.id : "",
  );
  const [currentCoords, setCurrentCoords] = useState(null);
  const [autoLocationHint, setAutoLocationHint] = useState("");
  const [detectingGps, setDetectingGps] = useState(false);
  const userChoseLocationRef = useRef(false);
  const formSectionRef = useRef(null);

  const [rowsByMeal, setRowsByMeal] = useState(() =>
    Object.fromEntries(
      MEALS.map((meal) => [meal, { reminderTime: DEFAULT_TIMES[meal], enabled: true }]),
    ),
  );
  const [loading, setLoading] = useState(true);
  const initialLoadedRef = useRef(false);
  const [saving, setSaving] = useState(false);
  const [confirmRemove, setConfirmRemove] = usePersistedModalState("confirmRemove", null);

  const applyLocationToForm = useCallback((locId, schedulesList) => {
    const cleanLoc = locId ? String(locId) : "";
    const globalMap = {};
    const locMap = {};
    for (const s of Array.isArray(schedulesList) ? schedulesList : []) {
      if (s.locationId == null) {
        globalMap[s.meal] = s;
      } else if (cleanLoc && String(s.locationId) === cleanLoc) {
        locMap[s.meal] = s;
      }
    }
    const next = {};
    for (const meal of MEALS) {
      const cfg = (cleanLoc ? locMap[meal] : null) || globalMap[meal] || null;
      next[meal] = {
        reminderTime: cfg?.reminderTime || DEFAULT_TIMES[meal],
        enabled: cfg ? cfg.enabled !== false : true,
      };
    }
    setRowsByMeal(next);
  }, []);

  useEffect(() => {
    if (!globalLocation.isLocked) return;
    setAutoLocationHint("Locked by Settings location filter");
    setSelectedLocationId((prev) => (prev === globalLocation.id ? prev : globalLocation.id));
    applyLocationToForm(globalLocation.id, savedSchedules);
  }, [globalLocation.isLocked, globalLocation.id, savedSchedules, applyLocationToForm]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [schedRes, gpsBundle] = await Promise.all([
        api("/inventory?mode=stock-out-reminder-schedules", { silent: initialLoadedRef.current }),
        fetchLocationsWithGps({ silent: true, fastInitial: true }).catch(() => null),
      ]);
      const locs =
        Array.isArray(gpsBundle?.locations) && gpsBundle.locations.length
          ? gpsBundle.locations
          : Array.isArray(schedRes?.locations)
            ? schedRes.locations
            : [];
      const schedules = Array.isArray(schedRes?.schedules) ? schedRes.schedules : [];
      setLocations(locs);
      setSavedSchedules(schedules);
      initialLoadedRef.current = true;
      if (isValidCoordinates(gpsBundle?.coords)) {
        setCurrentCoords(gpsBundle.coords);
      }

      const initialLoc = globalLocation.isLocked
        ? String(globalLocation.id)
        : gpsBundle?.bestLocation?.id != null
          ? String(gpsBundle.bestLocation.id)
          : locs[0]?.id != null
            ? String(locs[0].id)
            : "";

      if (!userChoseLocationRef.current && initialLoc) {
        setSelectedLocationId(initialLoc);
        applyLocationToForm(initialLoc, schedules);
        if (globalLocation.isLocked) {
          setAutoLocationHint("Locked by Settings location filter");
        } else if (gpsBundle?.bestLocation) {
          setAutoLocationHint(describeAutoMatchReason(gpsBundle.bestLocation));
        }
      }

      if (!userChoseLocationRef.current && !globalLocation.isLocked) {
        getCurrentGpsPosition({ timeout: 6000 })
          .then(async (liveCoords) => {
            if (!isValidCoordinates(liveCoords) || userChoseLocationRef.current) return;
            setCurrentCoords(liveCoords);
            const refreshed = await fetchLocationsWithGps({
              coords: liveCoords,
              silent: true,
            }).catch(() => null);
            if (Array.isArray(refreshed?.locations) && refreshed.locations.length) {
              setLocations(refreshed.locations);
              if (!userChoseLocationRef.current && refreshed.bestLocation?.id != null) {
                const bestId = String(refreshed.bestLocation.id);
                setSelectedLocationId(bestId);
                applyLocationToForm(bestId, schedules);
                setAutoLocationHint(describeAutoMatchReason(refreshed.bestLocation));
              }
            }
          })
          .catch(() => {});
      }
    } catch (err) {
      showToast("error", err?.message || "Failed to load reminder schedules");
    } finally {
      setLoading(false);
    }
  }, [applyLocationToForm, globalLocation.isLocked, globalLocation.id]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleUseGps = async () => {
    setDetectingGps(true);
    try {
      const coords = await getCurrentGpsPosition({ timeout: 8000 });
      if (!isValidCoordinates(coords)) {
        showToast("error", "Could not get GPS coordinates.");
        return;
      }
      setCurrentCoords(coords);
      const refreshed = await fetchLocationsWithGps({ coords, silent: true });
      const locs = Array.isArray(refreshed?.locations) ? refreshed.locations : [];
      if (locs.length) setLocations(locs);
      if (refreshed?.bestLocation?.id != null) {
        const bestId = String(refreshed.bestLocation.id);
        userChoseLocationRef.current = false;
        setSelectedLocationId(bestId);
        applyLocationToForm(bestId, savedSchedules);
        setAutoLocationHint(describeAutoMatchReason(refreshed.bestLocation));
        showToast("success", `Nearest location selected: ${refreshed.bestLocation.name}`);
      }
    } catch (err) {
      showToast("error", err?.message || "GPS location detection failed");
    } finally {
      setDetectingGps(false);
    }
  };

  const handleLocationChange = (val, fromEditButton = false) => {
    if (!fromEditButton) {
      userChoseLocationRef.current = Boolean(val);
      setAutoLocationHint("");
    } else if (formSectionRef.current) {
      const expandHeader = formSectionRef.current.querySelector(
        ':scope > [data-section-header="true"][aria-expanded="false"]',
      );
      if (expandHeader) expandHeader.click();
      formSectionRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    setSelectedLocationId(val);
    applyLocationToForm(val, savedSchedules);
    if (val) {
      void recordLocationSelection(val, {
        coords: currentCoords,
        source: "stock_out_reminder_settings",
      });
    }
  };

  const handleMealChange = (meal, patch) => {
    setRowsByMeal((prev) => ({
      ...prev,
      [meal]: {
        ...prev[meal],
        ...patch,
      },
    }));
  };

  const handleResetDefaults = () => {
    setRowsByMeal(
      Object.fromEntries(
        MEALS.map((meal) => [meal, { reminderTime: DEFAULT_TIMES[meal], enabled: true }]),
      ),
    );
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!selectedLocationId) {
      showToast("error", "Please select a location first.");
      return;
    }
    setSaving(true);
    try {
      const payload = MEALS.map((meal) => ({
        meal,
        reminderTime: rowsByMeal[meal]?.reminderTime || DEFAULT_TIMES[meal],
        enabled: rowsByMeal[meal]?.enabled !== false,
      }));
      const res = await api("/inventory", {
        method: "POST",
        body: JSON.stringify({
          action: "save-stock-out-reminder-schedules",
          locationId: selectedLocationId,
          schedules: payload,
        }),
        loadingMessage: "Saving reminder times…",
      });
      const updated = Array.isArray(res?.schedules) ? res.schedules : [];
      setSavedSchedules(updated);
      applyLocationToForm(selectedLocationId, updated);
      showToast("success", "Reminder times saved.");
      window.dispatchEvent(new CustomEvent("app:reminder-schedules-updated"));
    } catch (err) {
      showToast("error", err?.message || "Failed to save reminder times");
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveSchedule = (locKey, locName) => {
    if (!locKey || saving) return;
    setConfirmRemove({ locKey: String(locKey), locName: locName || "this location" });
  };

  const confirmRemoveSchedule = async () => {
    if (!confirmRemove?.locKey || saving) return;
    const { locKey, locName } = confirmRemove;
    setSaving(true);
    try {
      const res = await api("/inventory", {
        method: "POST",
        body: JSON.stringify({
          action: "delete-stock-out-reminder-schedules",
          locationId: locKey,
        }),
        loadingMessage: "Removing reminder schedule…",
      });
      const updated = Array.isArray(res?.schedules) ? res.schedules : [];
      setSavedSchedules(updated);
      if (String(selectedLocationId) === String(locKey)) {
        applyLocationToForm(locKey, updated);
      }
      setConfirmRemove(null);
      showToast("success", `Removed custom reminder times for ${locName}.`);
      window.dispatchEvent(new CustomEvent("app:reminder-schedules-updated"));
    } catch (err) {
      showToast("error", err?.message || "Failed to remove reminder schedule");
    } finally {
      setSaving(false);
    }
  };

  const locationIdSet = useMemo(() => new Set(locations.map((l) => String(l.id))), [locations]);

  const groupedSavedRows = useMemo(() => {
    const lockedId = globalLocation.isLocked ? String(globalLocation.id) : "";
    const groups = new Map();
    for (const s of savedSchedules) {
      if (s.locationId == null) continue;
      const key = String(s.locationId);
      if (lockedId && key !== lockedId) continue;
      if (locationIdSet.size > 0 && !locationIdSet.has(key)) continue;
      if (!groups.has(key)) groups.set(key, {});
      groups.get(key)[s.meal] = s;
    }
    const list = [];
    for (const [locKey, byMeal] of groups.entries()) {
      const locName = locations.find((l) => String(l.id) === locKey)?.name;
      if (!locName) continue;
      list.push({ locKey, locName, byMeal });
    }
    return list;
  }, [savedSchedules, locations, locationIdSet, globalLocation.isLocked, globalLocation.id]);

  return (
    <main className="page-container">
      <div className="page-heading">
        <div>
          <h1>Reminder Times</h1>
          <p className="muted">
            Configure location-wise popup reminder times (IST) for Diet Chart stock-outs,
            unpurchased Marketing List items, Stock Coverage shortfall items, and days with
            no planned Diet Chart recipes (next 7 days).
          </p>
        </div>
      </div>

      <section className="card" ref={formSectionRef} style={{ marginBottom: 16 }}>
        <div className="sors-section-header">
          <Bell size={18} />
          <h2>Configure Reminder Times</h2>
        </div>
        <form className="form-stack" onSubmit={handleSave}>
          <label>
            <span className="sors-loc-label-row">
              <span>
                Location <RequiredStar />
              </span>
              <button
                type="button"
                className="secondary sors-gps-btn"
                disabled={globalLocation.isLocked || detectingGps || !locations.length || saving}
                onClick={() => void handleUseGps()}
              >
                <LocateFixed size={13} /> {detectingGps ? "Detecting…" : "Use Nearest (GPS)"}
              </button>
            </span>
            <select
              required
              value={globalLocation.isLocked ? globalLocation.id : selectedLocationId}
              onChange={(e) => {
                if (globalLocation.isLocked) return;
                handleLocationChange(e.target.value);
              }}
              disabled={globalLocation.isLocked || loading || saving || !locations.length}
            >
              {!locations.length ? (
                <option value="">No locations available</option>
              ) : (
                locations.map((loc) => (
                  <option key={loc.id} value={String(loc.id)}>
                    {formatLocationOptionLabel(loc)}
                  </option>
                ))
              )}
            </select>
            {autoLocationHint ? (
              <small style={{ color: "var(--muted)" }}>{autoLocationHint}</small>
            ) : null}
          </label>

          <div className="sors-meal-list">
            {MEALS.map((meal) => {
              const cfg = rowsByMeal[meal] || {
                reminderTime: DEFAULT_TIMES[meal],
                enabled: true,
              };
              return (
                <div className="sors-meal-row" key={meal}>
                  <div className="sors-meal-top">
                    <strong>
                      {REMINDER_LABELS[meal] || meal} <RequiredStar />
                    </strong>
                    <label className={`sors-switch${cfg.enabled !== false ? " is-on" : ""}`}>
                      <input
                        type="checkbox"
                        role="switch"
                        aria-label={`${meal} reminder active`}
                        checked={cfg.enabled !== false}
                        disabled={loading || saving || !selectedLocationId}
                        onChange={(e) => handleMealChange(meal, { enabled: e.target.checked })}
                      />
                      <span className="sors-switch-track" aria-hidden="true">
                        <span className="sors-switch-thumb" />
                      </span>
                      <span className="sors-switch-text">
                        {cfg.enabled !== false ? "Active" : "Paused"}
                      </span>
                    </label>
                  </div>
                  <div className="sors-meal-time">
                    <input
                      type="time"
                      required
                      aria-label={`${meal} popup check time`}
                      value={cfg.reminderTime}
                      disabled={loading || saving || !selectedLocationId}
                      onChange={(e) => handleMealChange(meal, { reminderTime: e.target.value })}
                    />
                    <span className="muted sors-time-12h">{formatHm12h(cfg.reminderTime)} IST</span>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="sors-actions">
            <button
              type="submit"
              className="primary"
              disabled={loading || saving || !selectedLocationId}
            >
              <Save size={15} />
              <span>{saving ? "Saving…" : "Save Reminder Times"}</span>
            </button>
            <button
              type="button"
              className="secondary"
              disabled={loading || saving || !selectedLocationId}
              onClick={handleResetDefaults}
            >
              <RotateCcw size={15} />
              <span>Reset to Defaults (11:00 AM / 9:00 PM)</span>
            </button>
          </div>
        </form>
      </section>

      <SavedSchedulesSection
        confirmRemove={confirmRemove}
        confirmRemoveSchedule={confirmRemoveSchedule}
        groupedSavedRows={groupedSavedRows}
        handleLocationChange={handleLocationChange}
        handleRemoveSchedule={handleRemoveSchedule}
        loading={loading}
        saving={saving}
        setConfirmRemove={setConfirmRemove}
      />
    </main>
  );
}
