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

const MEALS = [
  "Breakfast",
  "Lunch",
  "Evening Snacks",
  "Dinner",
  "Marketing List",
  "Pinned Low Stock",
  "No Recipes",
];
const REMINDER_LABELS = {
  Breakfast: "Breakfast Stock Out",
  Lunch: "Lunch Stock Out",
  "Evening Snacks": "Evening Snacks Stock Out",
  Dinner: "Dinner Stock Out",
  "Marketing List": "Marketing List (Unpurchased)",
  "Pinned Low Stock": "Pinned Low & Out of Stock",
  "No Recipes": "No Recipes (Next 7 Days)",
};
const DEFAULT_TIMES = {
  Breakfast: "11:00",
  Lunch: "11:00",
  "Evening Snacks": "21:00",
  Dinner: "21:00",
  "Marketing List": "21:00",
  "Pinned Low Stock": "21:00",
  "No Recipes": "21:00",
};

function formatHm12h(hm) {
  const m = /^(\d{2}):(\d{2})$/.exec(String(hm || ""));
  if (!m) return hm || "";
  const h = Number(m[1]);
  const suffix = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${m[2]} ${suffix}`;
}

export default function ReminderTimes() {
  const [locations, setLocations] = useState([]);
  const [savedSchedules, setSavedSchedules] = useState([]);
  const globalLocation = useGlobalLocationFilter();
  const [selectedLocationId, setSelectedLocationId] = useState(() =>
    globalLocation.isLocked ? globalLocation.id : "",
  );
  useEffect(() => {
    if (!globalLocation.isLocked) return;
    setAutoLocationHint("Locked by Settings location filter");
    setSelectedLocationId((prev) => (prev === globalLocation.id ? prev : globalLocation.id));
  }, [globalLocation.isLocked, globalLocation.id]);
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

      const initialLoc =
        gpsBundle?.bestLocation?.id != null
          ? String(gpsBundle.bestLocation.id)
          : locs[0]?.id != null
            ? String(locs[0].id)
            : "";

      if (!userChoseLocationRef.current && initialLoc) {
        setSelectedLocationId(initialLoc);
        applyLocationToForm(initialLoc, schedules);
        if (gpsBundle?.bestLocation) {
          setAutoLocationHint(describeAutoMatchReason(gpsBundle.bestLocation));
        }
      }

      if (!userChoseLocationRef.current) {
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
  }, [applyLocationToForm]);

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
    const groups = new Map();
    for (const s of savedSchedules) {
      if (s.locationId == null) continue;
      const key = String(s.locationId);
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
  }, [savedSchedules, locations, locationIdSet]);

  return (
    <main className="page-container">
      <div className="page-heading">
        <div>
          <h1>Reminder Times</h1>
          <p className="muted">
            Configure location-wise popup reminder times (IST) for Diet Chart stock-outs,
            unpurchased Marketing List items, pinned low/out-of-stock Inventory items, and days with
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

      <section className="card">
        <div className="sors-section-header">
          <Clock size={18} />
          <h2>Configured Location Schedules</h2>
        </div>
        {loading ? (
          <p className="muted">Loading schedules…</p>
        ) : groupedSavedRows.length === 0 ? (
          <p className="muted">
            No custom location schedules saved yet. Defaults apply (Breakfast &amp; Lunch at 11:00
            AM; Evening Snacks, Dinner, Marketing List, Pinned Low Stock &amp; No Recipes at 9:00
            PM).
          </p>
        ) : (
          <div className="table-wrap sors-schedules-wrap">
            <table className="data-table sors-schedules-table">
              <thead>
                <tr>
                  <th>Reminder</th>
                  {groupedSavedRows.map((grp) => (
                    <th key={grp.locKey}>{grp.locName}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {MEALS.map((meal) => (
                  <tr key={meal}>
                    <td className="sors-timing-cell">
                      <strong>{REMINDER_LABELS[meal] || meal}</strong>
                    </td>
                    {groupedSavedRows.map((grp) => {
                      const s = grp.byMeal[meal];
                      if (!s) {
                        return (
                          <td key={grp.locKey} className="sors-schedule-cell muted">
                            <span className="sors-cell-time">
                              {formatHm12h(DEFAULT_TIMES[meal])}
                            </span>
                            <span className="sors-cell-badge is-default">Default</span>
                          </td>
                        );
                      }
                      const isPaused = s.enabled === false;
                      return (
                        <td key={grp.locKey} className="sors-schedule-cell">
                          <span className="sors-cell-time">{formatHm12h(s.reminderTime)}</span>
                          {isPaused ? (
                            <span className="sors-cell-badge is-paused">Paused</span>
                          ) : null}
                        </td>
                      );
                    })}
                  </tr>
                ))}
                <tr>
                  <td className="sors-timing-cell">
                    <strong>Action</strong>
                  </td>
                  {groupedSavedRows.map((grp) => (
                    <td key={grp.locKey} className="sors-schedule-cell">
                      <div className="sors-action-group">
                        <button
                          type="button"
                          className="icon-button sors-icon-btn"
                          title={`Edit ${grp.locName}`}
                          aria-label={`Edit ${grp.locName}`}
                          disabled={saving}
                          onClick={() => handleLocationChange(grp.locKey, true)}
                        >
                          <Pencil size={15} />
                        </button>
                        <button
                          type="button"
                          className="icon-button danger sors-icon-btn"
                          title={`Remove ${grp.locName}`}
                          aria-label={`Remove ${grp.locName}`}
                          disabled={saving}
                          onClick={() => handleRemoveSchedule(grp.locKey, grp.locName)}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Modal
        open={Boolean(confirmRemove)}
        title="Remove Custom Reminder Times"
        onClose={() => !saving && setConfirmRemove(null)}
        footer={
          <>
            <button
              type="button"
              className="secondary"
              disabled={saving}
              onClick={() => setConfirmRemove(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="danger"
              disabled={saving}
              onClick={() => void confirmRemoveSchedule()}
            >
              {saving ? "Removing…" : "Remove"}
            </button>
          </>
        }
      >
        <p style={{ margin: 0 }}>
          Remove custom reminder times for{" "}
          <strong>{confirmRemove?.locName || "this location"}</strong>? Default times (11:00 AM /
          9:00 PM) will apply.
        </p>
      </Modal>
    </main>
  );
}
