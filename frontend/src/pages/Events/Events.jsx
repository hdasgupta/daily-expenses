/**
 * @file frontend/src/pages/Events/Events.jsx
 * @description Admin-only Events page scanning marketing_list_items, expenses, inventory_transactions, and food_chart_entries directly.
 * Defaults to today's date and nearest location based on GPS.
 * @exports default Events
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useGlobalLocationFilter } from "../../hooks/useGlobalLocationFilter";
import Pagination from "../../components/Pagination/Pagination";
import { usePagination } from "../../hooks/usePagination";
import { RefreshCw, Activity, MapPin, ChevronLeft, ChevronRight, Filter } from "lucide-react";
import { api } from "../../lib/api";
import { formatLongDateWithWeekday, shiftIsoDate, todayKolkata } from "../../utils/dates";
import {
  fetchLocationsWithGps,
  getCurrentGpsPosition,
  isValidCoordinates,
} from "../../lib/locationTracker";

const TABLE_PAGE_NAMES = {
  marketing_list_items: "Marketing List",
  expenses: "Add Expenses",
  inventory_transactions: "Inventory",
  food_chart_entries: "Diet Chart",
};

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
      fractionalSecondDigits: 3,
      hour12: true,
    });
  } catch {
    return String(value);
  }
}

export default function Events({ user } = {}) {
  const [events, setEvents] = useState([]);
  const [users, setUsers] = useState([]);
  const [locations, setLocations] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [gpsReady, setGpsReady] = useState(false);

  const [userId, setUserId] = useState("");
  const [date, setDate] = useState(() => todayKolkata());
  const globalLocation = useGlobalLocationFilter();
  const [locationId, setLocationId] = useState(() =>
    globalLocation.isLocked ? globalLocation.id : "",
  );
  useEffect(() => {
    if (!globalLocation.isLocked) return;
    userPickedLocRef.current = true;
    setLocationId((prev) => (prev === globalLocation.id ? prev : globalLocation.id));
  }, [globalLocation.isLocked, globalLocation.id]);
  const [pageFilter, setPageFilter] = useState("");
  const [action, setAction] = useState("");
  const [page, setPage] = useState(1);
  const pagination = usePagination("events", "event_at", "desc");
  const userPickedLocRef = useRef(false);
  const userPickedUserRef = useRef(false);
  const filterCardRef = useRef(null);
  const [showStickyFilters, setShowStickyFilters] = useState(false);
  const [stickyTopOffset, setStickyTopOffset] = useState(64);



  // Detect nearest location based on GPS on mount
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const coords = await getCurrentGpsPosition({ timeout: 5000 }).catch(() => null);
        const bundle = await fetchLocationsWithGps({
          coords: isValidCoordinates(coords) ? coords : null,
          silent: true,
          fastInitial: true,
        });
        if (cancelled) return;
        const locList = Array.isArray(bundle?.locations) ? bundle.locations : [];
        if (locList.length) setLocations(locList);
        if (!userPickedLocRef.current && bundle?.bestLocation?.id) {
          setLocationId(String(bundle.bestLocation.id));
        }
      } catch {
        // Fallback silently; user can still pick location manually
      } finally {
        if (!cancelled) setGpsReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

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
      if (Array.isArray(res?.locations) && res.locations.length && !locations.length) {
        setLocations(res.locations);
      }
    } catch (err) {
      setError(err?.message || "Failed to load activities.");
    } finally {
      setLoading(false);
    }
  }, [userId, date, locationId, action, locations.length]);

  useEffect(() => {
    setPage(1);
  }, [userId, date, locationId, pageFilter, action, pagination.search, pagination.pageSize]);

  useEffect(() => {
    if (!gpsReady) return;
    void loadEvents();
  }, [gpsReady, loadEvents]);

  const filteredEvents = useMemo(() => {
    const q = String(pagination.search || "").trim().toLowerCase();
    const byPage = pageFilter
      ? events.filter((ev) => ev.table_name === pageFilter)
      : events;
    const list = !q
      ? byPage
      : byPage.filter((ev) => {
          const pageName = TABLE_PAGE_NAMES[ev.table_name] || ev.table_name || "";
          return [
            ev.username,
            ev.location_name,
            ev.action,
            pageName,
            ev.record_id,
            ev.summary,
            ev.event_date,
          ]
            .filter(Boolean)
            .some((v) => String(v).toLowerCase().includes(q));
        });

    const sortCol = pagination.sortColumn || "event_at";
    const dir = pagination.sortDirection === "asc" ? 1 : -1;
    return [...list].sort((a, b) => {
      if (sortCol === "event_at") {
        const ta = new Date(a.event_at || a.created_at || a.updated_at || 0).getTime();
        const tb = new Date(b.event_at || b.created_at || b.updated_at || 0).getTime();
        return (ta - tb) * dir;
      }
      const va = String(
        sortCol === "page" ? TABLE_PAGE_NAMES[a.table_name] || a.table_name || "" : a[sortCol] || "",
      ).toLowerCase();
      const vb = String(
        sortCol === "page" ? TABLE_PAGE_NAMES[b.table_name] || b.table_name || "" : b[sortCol] || "",
      ).toLowerCase();
      return va.localeCompare(vb) * dir;
    });
  }, [events, pageFilter, pagination.search, pagination.sortColumn, pagination.sortDirection]);

  const totalEvents = filteredEvents.length;
  const effectivePageSize = Math.max(1, Number(pagination.pageSize) || 10);
  const pageCount = Math.max(1, Math.ceil(totalEvents / effectivePageSize));
  const safePage = Math.min(Math.max(1, page), pageCount);
  const visibleEvents = useMemo(() => {
    const start = (safePage - 1) * effectivePageSize;
    return filteredEvents.slice(start, start + effectivePageSize);
  }, [filteredEvents, safePage, effectivePageSize]);

  useEffect(() => {
    const headerEl = document.querySelector(".site-header");
    const updateSticky = () => {
      const h = headerEl ? Math.round(headerEl.getBoundingClientRect().height || 0) : 64;
      const topOffset = h > 0 ? h : 64;
      setStickyTopOffset(topOffset);
      const cardEl = filterCardRef.current;
      if (!cardEl) {
        setShowStickyFilters(false);
        return;
      }
      const rect = cardEl.getBoundingClientRect();
      setShowStickyFilters(rect.bottom <= topOffset + 8);
    };
    updateSticky();
    window.addEventListener("scroll", updateSticky, { passive: true });
    window.addEventListener("resize", updateSticky, { passive: true });
    return () => {
      window.removeEventListener("scroll", updateSticky);
      window.removeEventListener("resize", updateSticky);
    };
  }, []);

  const stickyFilterSummaryText = useMemo(() => {
    const parts = [];
    parts.push(date ? formatLongDateWithWeekday(date) : "All dates");
    if (userId) {
      const foundUser = users.find((u) => String(u.id) === String(userId));
      parts.push(foundUser?.name || `User #${userId}`);
    } else {
      parts.push("All users");
    }
    if (locationId) {
      const foundLoc = locations.find((l) => String(l.id) === String(locationId));
      parts.push(foundLoc?.name || `Location #${locationId}`);
    } else {
      parts.push("All locations");
    }
    if (pageFilter) {
      parts.push(TABLE_PAGE_NAMES[pageFilter] || pageFilter);
    }
    if (action) {
      const actionLabels = { ADD: "Added", MODIFY: "Modified", DELETE: "Deleted" };
      parts.push(actionLabels[action] || action);
    }
    return parts.join(" · ");
  }, [date, userId, users, locationId, locations, pageFilter, action]);

  const scrollToFilters = useCallback(() => {
    filterCardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  return (
    <div className="page-stack">
      {showStickyFilters ? (
        <div
          className="report-sticky-filter-banner"
          style={{ top: `${stickyTopOffset}px`, cursor: "pointer" }}
          role="button"
          tabIndex={0}
          onClick={scrollToFilters}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              scrollToFilters();
            }
          }}
          title="Tap to jump back to filters"
        >
          <Filter size={15} />
          <span
            style={{
              whiteSpace: "normal",
              overflow: "visible",
              textOverflow: "clip",
              wordBreak: "break-word",
              lineHeight: 1.35,
            }}
          >
            {stickyFilterSummaryText}
          </span>
        </div>
      ) : null}
      <div
        className="page-header"
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <div>
          <h1 style={{ display: "inline-flex", alignItems: "center", gap: 8, margin: 0 }}>
            <Activity size={20} /> Activities
          </h1>
          <p className="muted" style={{ margin: "4px 0 0" }}>
            Live scan of Marketing List, Expenses, Inventory, and Diet Chart tables (latest on top).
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

      <div
        ref={filterCardRef}
        className="card"
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
          gap: 12,
        }}
      >
        <label className="field-stack">
          <span>User</span>
          <select
            value={userId}
            onChange={(e) => {
              userPickedUserRef.current = true;
              setUserId(e.target.value);
            }}
          >
            <option value="">All users</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.role ? `${u.name} (${u.role})` : u.name}
              </option>
            ))}
          </select>
        </label>

        <div className="field-stack">
          <label className="field-stack" style={{ margin: 0 }}>
            <span>Date</span>
            <input
              type="date"
              value={date}
              max={todayKolkata()}
              onChange={(e) => {
                const val = e.target.value;
                const maxDate = todayKolkata();
                setDate(val && val > maxDate ? maxDate : val);
              }}
            />
          </label>
          {date ? (
            <span className="date-long-preview">{formatLongDateWithWeekday(date)}</span>
          ) : null}
          <div className="date-nav-row">
            <button
              type="button"
              className="secondary date-nav-btn"
              onClick={() => setDate((current) => shiftIsoDate(current || todayKolkata(), -1))}
              title="Go to previous date"
            >
              <ChevronLeft size={14} />
              <span>Previous date</span>
            </button>
            <button
              type="button"
              className="secondary date-nav-btn"
              disabled={date === todayKolkata()}
              onClick={() => setDate(todayKolkata())}
              title="Reset date to today"
            >
              <span>Today</span>
            </button>
            <button
              type="button"
              className="secondary date-nav-btn"
              disabled={!date || date >= todayKolkata()}
              onClick={() =>
                setDate((current) => {
                  const maxDate = todayKolkata();
                  const next = shiftIsoDate(current || maxDate, 1);
                  return next > maxDate ? maxDate : next;
                })
              }
              title={!date || date >= todayKolkata() ? "Future dates are disabled" : "Go to next date"}
            >
              <span>Next date</span>
              <ChevronRight size={14} />
            </button>
          </div>
        </div>

        <label className="field-stack">
          <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
            <MapPin size={13} /> Location
          </span>
          <select
            disabled={globalLocation.isLocked}
            value={globalLocation.isLocked ? globalLocation.id : locationId}
            onChange={(e) => {
              if (globalLocation.isLocked) return;
              userPickedLocRef.current = true;
              setLocationId(e.target.value);
            }}
          >
            <option value="">All locations</option>
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </label>

        <label className="field-stack">
          <span>Page</span>
          <select value={pageFilter} onChange={(e) => setPageFilter(e.target.value)}>
            <option value="">All pages</option>
            {Object.entries(TABLE_PAGE_NAMES).map(([tableKey, label]) => (
              <option key={tableKey} value={tableKey}>
                {label}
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

      {error ? <div className="card error-text">{error}</div> : null}

      <div className="card">
        {loading && !events.length ? (
          <p className="muted" style={{ margin: 0 }}>Loading activities…</p>
        ) : !events.length ? (
          <p className="muted" style={{ margin: 0 }}>
            No activities found for the selected filters.
          </p>
        ) : (
          <div className="table-wrap">
          <table
            className="data-table activities-sticky-table"
            style={{ width: "100%", minWidth: 920, borderCollapse: "separate", borderSpacing: 0 }}
          >
            <thead>
              <tr>
                <th
                  className="activities-sticky-col"
                  style={{
                    textAlign: "left",
                    whiteSpace: "nowrap",
                    position: "sticky",
                    left: 0,
                    zIndex: 4,
                    width: 112,
                    minWidth: 100,
                    maxWidth: 120,
                    background: "var(--soft-strong, var(--card, #ffffff))",
                    borderRight: "1px solid var(--line)",
                    boxShadow: "2px 0 6px -2px rgba(15, 23, 42, 0.14)",
                  }}
                >
                  Timestamp
                </th>
                <th style={{ textAlign: "left", whiteSpace: "nowrap" }}>Date</th>
                <th style={{ textAlign: "left", whiteSpace: "nowrap" }}>User</th>
                <th style={{ textAlign: "left", whiteSpace: "nowrap" }}>Location</th>
                <th style={{ textAlign: "left", whiteSpace: "nowrap" }}>Action</th>
                <th style={{ textAlign: "left", whiteSpace: "nowrap" }}>Page</th>
                <th style={{ textAlign: "left", whiteSpace: "nowrap" }}>Record</th>
                <th style={{ textAlign: "left", minWidth: 360, width: "38%" }}>Summary</th>
              </tr>
            </thead>
            <tbody>
              {visibleEvents.map((ev) => {
                const badgeStyle = ACTION_BADGE_STYLE[ev.action] || {};
                return (
                  <tr key={ev.id}>
                    <td
                      className="activities-sticky-col"
                      style={{
                        position: "sticky",
                        left: 0,
                        zIndex: 2,
                        width: 112,
                        minWidth: 100,
                        maxWidth: 120,
                        whiteSpace: "normal",
                        wordBreak: "break-word",
                        fontSize: "0.82rem",
                        lineHeight: 1.3,
                        background: "var(--card, #ffffff)",
                        borderRight: "1px solid var(--line)",
                        boxShadow: "2px 0 6px -2px rgba(15, 23, 42, 0.12)",
                      }}
                    >
                      {formatDateTime(ev.event_at || ev.created_at || ev.updated_at)}
                    </td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      {String(ev.event_date || "").slice(0, 10) || "—"}
                    </td>
                    <td>{ev.username || (ev.user_id ? `User #${ev.user_id}` : "—")}</td>
                    <td>
                      {ev.location_name || (ev.location_id ? `Location #${ev.location_id}` : "—")}
                    </td>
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
                    <td>{TABLE_PAGE_NAMES[ev.table_name] || ev.table_name}</td>
                    <td>{ev.record_id ? `#${ev.record_id}` : "—"}</td>
                    <td style={{ minWidth: 360, width: "38%", whiteSpace: "normal", lineHeight: 1.4 }}>
                      {ev.summary}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
        )}
      </div>

      <Pagination
        page={safePage}
        total={totalEvents}
        pageSize={effectivePageSize}
        setPage={setPage}
        setPageSize={pagination.setPageSize}
        search={pagination.search}
        setSearch={pagination.setSearch}
        sortColumn={pagination.sortColumn || "event_at"}
        sortDirection={pagination.sortDirection || "desc"}
        setSort={pagination.setSort}
        sortOptions={[
          { value: "event_at", label: "Timestamp" },
          { value: "event_date", label: "Date" },
          { value: "username", label: "User" },
          { value: "action", label: "Action" },
          { value: "page", label: "Page" },
        ]}
        resetKey={`${userId}|${date}|${locationId}|${pageFilter}|${action}`}
      />
    </div>
  );
}
