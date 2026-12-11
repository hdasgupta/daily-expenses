import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Clock, RotateCcw, Save } from "lucide-react";
import { api, showToast } from "../lib/api";
import { fetchLocationsWithGps, formatLocationOptionLabel } from "../lib/locationTracker";

const MEALS = ["Breakfast", "Lunch", "Evening Snacks", "Dinner"];
const DEFAULT_TIMES = {
  Breakfast: "11:00",
  Lunch: "11:00",
  "Evening Snacks": "21:00",
  Dinner: "21:00",
};

function formatHm12h(hm) {
  const m = /^(\d{2}):(\d{2})$/.exec(String(hm || ""));
  if (!m) return hm || "";
  const h = Number(m[1]);
  const suffix = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${m[2]} ${suffix}`;
}

export default function StockOutReminderSettings() {
  const [locations, setLocations] = useState([]);
  const [savedSchedules, setSavedSchedules] = useState([]);
  const [selectedLocationId, setSelectedLocationId] = useState("");
  const [rowsByMeal, setRowsByMeal] = useState(() =>
    Object.fromEntries(
      MEALS.map((meal) => [meal, { reminderTime: DEFAULT_TIMES[meal], enabled: true }]),
    ),
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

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
        api("/inventory?mode=stock-out-reminder-schedules", { silent: true }),
        fetchLocationsWithGps({ silent: true, fastInitial: true }).catch(() => null),
      ]);
      const locs = Array.isArray(gpsBundle?.locations) && gpsBundle.locations.length
        ? gpsBundle.locations
        : Array.isArray(schedRes?.locations)
          ? schedRes.locations
          : [];
      const schedules = Array.isArray(schedRes?.schedules) ? schedRes.schedules : [];
      setLocations(locs);
      setSavedSchedules(schedules);
      setSelectedLocationId((prev) => {
        const nextLoc = prev || (gpsBundle?.bestLocation?.id ? String(gpsBundle.bestLocation.id) : "");
        applyLocationToForm(nextLoc, schedules);
        return nextLoc;
      });
    } catch (err) {
      showToast(err?.message || "Failed to load reminder schedules", "error");
    } finally {
      setLoading(false);
    }
  }, [applyLocationToForm]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleLocationChange = (val) => {
    setSelectedLocationId(val);
    applyLocationToForm(val, savedSchedules);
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
    setSaving(true);
    try {
      const payload = MEALS.map((meal) => ({
        meal,
        reminderTime: rowsByMeal[meal]?.reminderTime || DEFAULT_TIMES[meal],
        enabled: rowsByMeal[meal]?.enabled !== false,
      }));
      const res = await api("/inventory", {
        method: "POST",
        body: {
          action: "save-stock-out-reminder-schedules",
          locationId: selectedLocationId || null,
          schedules: payload,
        },
        loadingMessage: "Saving reminder times…",
      });
      const updated = Array.isArray(res?.schedules) ? res.schedules : [];
      setSavedSchedules(updated);
      applyLocationToForm(selectedLocationId, updated);
      showToast("Stock-out reminder times saved.", "success");
    } catch (err) {
      showToast(err?.message || "Failed to save reminder times", "error");
    } finally {
      setSaving(false);
    }
  };

  const groupedSavedRows = useMemo(() => {
    const groups = new Map();
    for (const s of savedSchedules) {
      const key = s.locationId == null ? "" : String(s.locationId);
      if (!groups.has(key)) groups.set(key, {});
      groups.get(key)[s.meal] = s;
    }
    const list = [];
    for (const [locKey, byMeal] of groups.entries()) {
      const locName = locKey
        ? locations.find((l) => String(l.id) === locKey)?.name || `Location #${locKey}`
        : "Default (All Locations)";
      list.push({ locKey, locName, byMeal });
    }
    return list;
  }, [savedSchedules, locations]);

  return (
    <main className="page-container">
      <div className="page-heading">
        <div>
          <h1>Stock Out Reminder Times</h1>
          <p className="muted">
            Configure location-wise popup reminder times (IST) for each Food Chart diet timing.
          </p>
        </div>
      </div>

      <form className="card form-stack" onSubmit={handleSave} style={{ marginBottom: 16 }}>
        <label>
          Location
          <select
            value={selectedLocationId}
            onChange={(e) => handleLocationChange(e.target.value)}
            disabled={loading || saving}
          >
            <option value="">Default (All Locations)</option>
            {locations.map((loc) => (
              <option key={loc.id} value={String(loc.id)}>
                {formatLocationOptionLabel(loc)}
              </option>
            ))}
          </select>
        </label>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Diet Timing</th>
                <th>Popup Check Time (IST)</th>
                <th>Enabled</th>
              </tr>
            </thead>
            <tbody>
              {MEALS.map((meal) => {
                const cfg = rowsByMeal[meal] || {
                  reminderTime: DEFAULT_TIMES[meal],
                  enabled: true,
                };
                return (
                  <tr key={meal}>
                    <td>
                      <strong>{meal}</strong>
                    </td>
                    <td>
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <input
                          type="time"
                          required
                          value={cfg.reminderTime}
                          disabled={loading || saving}
                          onChange={(e) =>
                            handleMealChange(meal, { reminderTime: e.target.value })
                          }
                        />
                        <span className="muted" style={{ fontSize: "0.82rem" }}>
                          ({formatHm12h(cfg.reminderTime)})
                        </span>
                      </div>
                    </td>
                    <td>
                      <label
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 6,
                          cursor: "pointer",
                          fontWeight: 500,
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={cfg.enabled !== false}
                          disabled={loading || saving}
                          onChange={(e) =>
                            handleMealChange(meal, { enabled: e.target.checked })
                          }
                        />
                        <span>{cfg.enabled !== false ? "Active" : "Paused"}</span>
                      </label>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
          <button type="submit" className="primary" disabled={loading || saving}>
            <Save size={15} />
            <span>{saving ? "Saving…" : "Save Reminder Times"}</span>
          </button>
          <button
            type="button"
            className="secondary"
            disabled={loading || saving}
            onClick={handleResetDefaults}
          >
            <RotateCcw size={15} />
            <span>Reset to Defaults (11:00 AM / 9:00 PM)</span>
          </button>
        </div>
      </form>

      <section className="card">
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
          <Clock size={18} />
          <h2 style={{ margin: 0 }}>Configured Location Schedules</h2>
        </div>
        {loading ? (
          <p className="muted">Loading schedules…</p>
        ) : groupedSavedRows.length === 0 ? (
          <p className="muted">
            No custom schedules saved yet. Defaults apply (Breakfast &amp; Lunch at 11:00 AM;
            Evening Snacks &amp; Dinner at 9:00 PM).
          </p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Location</th>
                  {MEALS.map((meal) => (
                    <th key={meal}>{meal}</th>
                  ))}
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {groupedSavedRows.map((grp) => (
                  <tr key={grp.locKey || "default"}>
                    <td>
                      <strong>{grp.locName}</strong>
                    </td>
                    {MEALS.map((meal) => {
                      const s = grp.byMeal[meal];
                      if (!s) {
                        return (
                          <td key={meal} className="muted">
                            {formatHm12h(DEFAULT_TIMES[meal])} (default)
                          </td>
                        );
                      }
                      return (
                        <td key={meal}>
                          {formatHm12h(s.reminderTime)}
                          {s.enabled === false ? " (Paused)" : ""}
                        </td>
                      );
                    })}
                    <td>
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => handleLocationChange(grp.locKey)}
                      >
                        Edit
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
