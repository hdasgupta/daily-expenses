/**
 * @file frontend/src/pages/Events/Events.jsx
 * @description Admin-only Events audit log page showing row ADD / MODIFY / DELETE events per user, per date, per location in descending order (latest on top).
 * @exports default Events
 */

import React, { useCallback, useEffect, useState } from "react";
import { RefreshCw, Activity } from "lucide-react";
import { api } from "../../lib/api";

const ACTION_BADGE_STYLE = {
  ADD: { background: "rgba(34, 197, 94, 0.16)", color: "#4ade80", border: "1px solid rgba(34, 197, 94, 0.35)" },
  MODIFY: { background: "rgba(250, 204, 21, 0.16)", color: "#facc15", border: "1px solid rgba(250, 204, 21, 0.35)" },
  DELETE: { background: "rgba(248, 113, 113, 0.16)", color: "#f87171", border: "1px solid rgba(248, 113, 113, 0.35)" },
};

function formatDateTime(value) {
  if (!value) return "—";
  try {
    return new Date(value).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: true,
    });
  } catch {
    return String(value);
  }
}

export default function Events() {
  const [events, setEvents] = useState([]);
  const [users, setUsers] = useState([]);
  const [locations, setLocations] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const [userId, setUserId] = useState("");
  const [date, setDate] = useState("");
  const [locationId, setLocationId] = useState("");
  const [action, setAction] = useState("");

  const loadEvents = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (userId) params.set("userId", userId);
      if (date) params.set("date", date);
      if (locationId) params.set("locationId", locationId);
      if (action) params.set("action", action);
      params.set("limit", "300");

      const res = await api(`/admin/events?${params.toString()}`);
      setEvents(Array.isArray(res?.events) ? res.events : []);
      if (Array.isArray(res?.users)) setUsers(res.users);
      if (Array.isArray(res?.locations)) setLocations(res.locations);
    } catch (err) {
      setError(err?.message || "Failed to load events.");
    } finally {
      setLoading(false);
    }
  }, [userId, date, locationId, action]);

  useEffect(() => {
    void loadEvents();
  }, [loadEvents]);

  return (
    <div className="page-stack">
      <div className="page-header" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <div>
          <h1 style={{ display: "inline-flex", alignItems: "center", gap: 8, margin: 0 }}>
            <Activity size={20} /> Events
          </h1>
          <p className="muted" style={{ margin: "4px 0 0" }}>
            Row additions, modifications, and deletions per user, per date, and per location (latest on top).
          </p>
        </div>
        <button
          type="button"
          className="secondary"
          disabled={loading}
          onClick={() => void loadEvents()}
          style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
        >
          <RefreshCw size={15} className={loading ? "spin" : ""} />
          {loading ? "Loading…" : "Refresh"}
        </button>
      </div>

      <div className="card" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 12 }}>
        <label className="field-stack">
          <span>User</span>
          <select value={userId} onChange={(e) => setUserId(e.target.value)}>
            <option value="">All users</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        </label>

        <label className="field-stack">
          <span>Date</span>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>

        <label className="field-stack">
          <span>Location</span>
          <select value={locationId} onChange={(e) => setLocationId(e.target.value)}>
            <option value="">All locations</option>
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </label>

        <label className="field-stack">
          <span>Action</span>
          <select value={action} onChange={(e) => setAction(e.target.value)}>
            <option value="">All actions</option>
            <option value="ADD">Added</option>
            <option value="MODIFY">Modified</option>
            <option value="DELETE">Deleted</option>
          </select>
        </label>
      </div>

      {error ? (
        <div className="card error-text">{error}</div>
      ) : null}

      <div className="card" style={{ overflowX: "auto" }}>
        {loading && !events.length ? (
          <p className="muted" style={{ margin: 0 }}>Loading events…</p>
        ) : !events.length ? (
          <p className="muted" style={{ margin: 0 }}>No events found for the selected filters.</p>
        ) : (
          <table className="data-table" style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th style={{ textAlign: "left" }}>Timestamp (IST)</th>
                <th style={{ textAlign: "left" }}>Date</th>
                <th style={{ textAlign: "left" }}>User</th>
                <th style={{ textAlign: "left" }}>Location</th>
                <th style={{ textAlign: "left" }}>Action</th>
                <th style={{ textAlign: "left" }}>Table</th>
                <th style={{ textAlign: "left" }}>Record</th>
                <th style={{ textAlign: "left" }}>Summary</th>
              </tr>
            </thead>
            <tbody>
              {events.map((ev) => {
                const badgeStyle = ACTION_BADGE_STYLE[ev.action] || {};
                return (
                  <tr key={ev.id}>
                    <td style={{ whiteSpace: "nowrap" }}>{formatDateTime(ev.created_at)}</td>
                    <td style={{ whiteSpace: "nowrap" }}>{String(ev.event_date || "").slice(0, 10) || "—"}</td>
                    <td>{ev.username || (ev.user_id ? `User #${ev.user_id}` : "—")}</td>
                    <td>{ev.location_name || (ev.location_id ? `Location #${ev.location_id}` : "—")}</td>
                    <td>
                      <span
                        style={{
                          ...badgeStyle,
                          display: "inline-block",
                          padding: "2px 8px",
                          borderRadius: 999,
                          fontSize: 12,
                          fontWeight: 600,
                        }}
                      >
                        {ev.action}
                      </span>
                    </td>
                    <td>{ev.table_name}</td>
                    <td>{ev.record_id ? `#${ev.record_id}` : "—"}</td>
                    <td>{ev.summary || `${ev.method} ${ev.path}`}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
