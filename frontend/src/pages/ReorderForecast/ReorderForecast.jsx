import React, { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Filter, LocateFixed, RefreshCw, TrendingDown } from "lucide-react";
import { api, showToast } from "../../lib/api";
import {
  describeAutoMatchReason,
  fetchLocationsWithGps,
  formatLocationOptionLabel,
  getCurrentGpsPosition,
  isValidCoordinates,
  recordLocationSelection,
} from "../../lib/locationTracker";
import { formatDateKolkata } from "../../utils/dates.js";

const URGENCY_LABELS = {
  out: { label: "Out of Stock", color: "var(--danger, #dc2626)" },
  critical: { label: "Critical (≤3d)", color: "var(--danger, #dc2626)" },
  soon: { label: "Reorder Soon (≤7d)", color: "var(--warning, #d97706)" },
  watch: { label: "Watch (≤14d)", color: "#2563eb" },
  healthy: { label: "Healthy (>14d)", color: "var(--success, #16a34a)" },
  no_usage: { label: "No Recent Usage", color: "var(--muted, #64748b)" },
};

const LOOKBACK_OPTIONS = [14, 30, 60, 90];
const REORDER_FILTERS_KEY = "daily-expenses:reorder-forecast-filters";

function readSavedReorderFilters() {
  try {
    const raw = JSON.parse(localStorage.getItem(REORDER_FILTERS_KEY) || "null");
    if (!raw || typeof raw !== "object") return {};
    return raw;
  } catch {
    return {};
  }
}

export default function ReorderForecast() {
  const savedFilters = useMemo(() => readSavedReorderFilters(), []);
  const [lookbackDays, setLookbackDays] = useState(() =>
    LOOKBACK_OPTIONS.includes(Number(savedFilters.lookbackDays))
      ? Number(savedFilters.lookbackDays)
      : 30,
  );
  const [locationId, setLocationId] = useState(() =>
    savedFilters.manualLocation ? String(savedFilters.locationId || "") : "",
  );
  const [locationReady, setLocationReady] = useState(false);
  const [urgencyFilter, setUrgencyFilter] = useState(() =>
    ["all", "critical", "soon", "watch", "healthy"].includes(savedFilters.urgencyFilter)
      ? savedFilters.urgencyFilter
      : "all",
  );
  const [locations, setLocations] = useState([]);
  const [currentCoords, setCurrentCoords] = useState(null);
  const [detectingGps, setDetectingGps] = useState(false);
  const [autoLocationHint, setAutoLocationHint] = useState("");
  const userChoseLocationRef = useRef(Boolean(savedFilters.manualLocation));

  // Sticky top filter banner
  const filterCardRef = useRef(null);
  const [showStickyFilters, setShowStickyFilters] = useState(false);
  const [stickyTopOffset, setStickyTopOffset] = useState(64);

  useEffect(() => {
    try {
      localStorage.setItem(
        REORDER_FILTERS_KEY,
        JSON.stringify({
          lookbackDays,
          urgencyFilter,
          locationId,
          manualLocation: userChoseLocationRef.current,
        }),
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [lookbackDays, urgencyFilter, locationId]);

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
      setShowStickyFilters(rect.bottom <= topOffset + 2);
    };
    updateSticky();
    let ro = null;
    if (headerEl && typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(updateSticky);
      ro.observe(headerEl);
    }
    window.addEventListener("scroll", updateSticky, { passive: true });
    window.addEventListener("resize", updateSticky, { passive: true });
    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener("scroll", updateSticky);
      window.removeEventListener("resize", updateSticky);
    };
  }, []);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetchLocationsWithGps({ silent: true, fastInitial: true });
        if (cancelled) return;
        const list = Array.isArray(res?.locations) ? res.locations : [];
        setLocations(list);
        if (isValidCoordinates(res?.coords)) setCurrentCoords(res.coords);
        if (!userChoseLocationRef.current && res?.bestLocation?.id != null) {
          setLocationId(String(res.bestLocation.id));
          const reason = describeAutoMatchReason(res.bestLocation);
          if (reason) setAutoLocationHint(reason);
        }
      } catch {
        try {
          const fallback = await api("/marketing-locations", { silent: true });
          if (!cancelled) {
            setLocations(Array.isArray(fallback) ? fallback : fallback?.locations || []);
          }
        } catch {
          if (!cancelled) setLocations([]);
        }
      } finally {
        if (!cancelled) setLocationReady(true);
      }

      if (!cancelled && !userChoseLocationRef.current) {
        getCurrentGpsPosition({ timeout: 6000 })
          .then(async (liveCoords) => {
            if (cancelled || !isValidCoordinates(liveCoords) || userChoseLocationRef.current) return;
            setCurrentCoords(liveCoords);
            const refreshed = await fetchLocationsWithGps({
              coords: liveCoords,
              silent: true,
            });
            if (cancelled || userChoseLocationRef.current) return;
            if (Array.isArray(refreshed?.locations)) {
              setLocations(refreshed.locations);
            }
            if (refreshed?.bestLocation?.id != null) {
              setLocationId(String(refreshed.bestLocation.id));
              const reason = describeAutoMatchReason(refreshed.bestLocation);
              if (reason) setAutoLocationHint(reason);
            }
          })
          .catch(() => {});
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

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
      if (Array.isArray(refreshed?.locations)) {
        setLocations(refreshed.locations);
      }
      if (refreshed?.bestLocation?.id != null) {
        userChoseLocationRef.current = false;
        setLocationId(String(refreshed.bestLocation.id));
        try {
          localStorage.setItem(
            REORDER_FILTERS_KEY,
            JSON.stringify({
              lookbackDays,
              urgencyFilter,
              locationId: String(refreshed.bestLocation.id),
              manualLocation: false,
            }),
          );
        } catch {
          // ignore
        }
        const reason = describeAutoMatchReason(refreshed.bestLocation);
        setAutoLocationHint(reason || "Selected nearest location via GPS.");
        showToast("success", `Location set to ${refreshed.bestLocation.name}.`);
      } else {
        showToast("warning", "No matching location found for your GPS coordinates.");
      }
    } catch {
      showToast("error", "Unable to detect GPS location. Check location permission.");
    } finally {
      setDetectingGps(false);
    }
  };

  const forecastSeqRef = useRef(0);

  const loadForecast = async (days = lookbackDays, loc = locationId) => {
    const seq = ++forecastSeqRef.current;
    setLoading(true);
    setError("");
    try {
      const qs = new URLSearchParams({ lookbackDays: String(days) });
      if (loc) qs.set("locationId", loc);
      const res = await api(`/inventory/reorder-forecast?${qs.toString()}`, {
        silent: true,
      });
      if (forecastSeqRef.current === seq) {
        setData(res || null);
      }
    } catch (err) {
      if (forecastSeqRef.current === seq) {
        setError(err?.message || "Failed to load reorder forecast.");
        setData(null);
      }
    } finally {
      if (forecastSeqRef.current === seq) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    void loadForecast(lookbackDays, locationId);
  }, [lookbackDays, locationId]);

  const filteredItems = useMemo(() => {
    const list = Array.isArray(data?.items) ? data.items : [];
    if (urgencyFilter === "all") return list;
    if (urgencyFilter === "critical") {
      return list.filter((i) => i.urgency === "out" || i.urgency === "critical");
    }
    return list.filter((i) => i.urgency === urgencyFilter);
  }, [data, urgencyFilter]);

  const selectedLocationName = useMemo(() => {
    if (!locationId) return "All Locations";
    const found = locations.find((l) => String(l.id) === String(locationId));
    return found?.name || "Selected Location";
  }, [locationId, locations]);

  const urgencySummaryLabel =
    urgencyFilter === "all"
      ? "All"
      : urgencyFilter === "critical"
        ? "Out / Critical"
        : urgencyFilter === "soon"
          ? "Soon ≤7d"
          : urgencyFilter === "watch"
            ? "Watch ≤14d"
            : "Healthy";

  const scrollToFilters = () => {
    filterCardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const s = data?.summary || {};

  return (
    <section className="page">
      {showStickyFilters ? (
        <div
          className="report-sticky-filter-banner"
          style={{ top: `${stickyTopOffset}px` }}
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
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {lookbackDays}d · {selectedLocationName} · {urgencySummaryLabel}
          </span>
        </div>
      ) : null}
      <div className="page-heading">
        <div>
          <h1>Smart Reorder Forecasting</h1>
          <p>
            Estimates days of stock remaining from actual daily stock-out consumption rather than
            static reorder levels alone.
          </p>
        </div>
        <div className="form-actions">
          <button
            type="button"
            className="secondary"
            disabled={loading}
            onClick={() => void loadForecast(lookbackDays, locationId)}
          >
            <RefreshCw size={15} /> Refresh
          </button>
        </div>
      </div>

      <div ref={filterCardRef} className="card" style={{ display: "grid", gap: "0.75rem" }}>
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: "0.75rem",
            alignItems: "flex-end",
            justifyContent: "space-between",
          }}
        >
          <div style={{ display: "grid", gap: "0.35rem" }}>
            <span className="muted" style={{ fontSize: "0.8rem" }}>
              Consumption Lookback Window
            </span>
            <div className="form-actions" style={{ margin: 0 }}>
              {LOOKBACK_OPTIONS.map((d) => (
                <button
                  key={d}
                  type="button"
                  className={lookbackDays === d ? "primary" : "secondary"}
                  onClick={() => setLookbackDays(d)}
                >
                  {d} days
                </button>
              ))}
            </div>
          </div>

          <label style={{ minWidth: "220px" }}>
            <span>Location</span>
            <div style={{ display: "flex", gap: "0.45rem", alignItems: "center" }}>
              <select
                style={{ flex: 1 }}
                value={locationId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  userChoseLocationRef.current = true;
                  setAutoLocationHint("");
                  setLocationId(nextId);
                  if (nextId) {
                    void recordLocationSelection(nextId, currentCoords);
                  }
                }}
              >
                <option value="">All Locations</option>
                {locations.map((loc) => (
                  <option key={loc.id} value={String(loc.id)}>
                    {formatLocationOptionLabel(loc)}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="secondary"
                disabled={detectingGps}
                onClick={() => void handleUseGps()}
                title="Detect nearest location using GPS"
                style={{ flexShrink: 0 }}
              >
                <LocateFixed size={15} />
              </button>
            </div>
            {autoLocationHint ? (
              <span className="muted" style={{ fontSize: "0.76rem", marginTop: "0.2rem" }}>
                {autoLocationHint}
              </span>
            ) : null}
          </label>
        </div>

        <div className="form-actions" style={{ margin: 0, flexWrap: "wrap" }}>
          {[
            ["all", `All (${s.totalItems || 0})`],
            ["critical", `Out / Critical (${(s.outOfStock || 0) + (s.critical || 0)})`],
            ["soon", `Soon ≤7d (${s.reorderSoon || 0})`],
            ["watch", `Watch ≤14d (${s.watch || 0})`],
            ["healthy", `Healthy (${s.healthy || 0})`],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={urgencyFilter === key ? "primary" : "secondary"}
              onClick={() => setUrgencyFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {error ? <div className="alert error">{error}</div> : null}

      {loading ? (
        <div className="card">
          <p className="muted" style={{ margin: 0 }}>
            Calculating average daily consumption and runout dates…
          </p>
        </div>
      ) : data ? (
        <>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
              gap: "0.75rem",
            }}
          >
            <div className="card" style={{ padding: "0.85rem" }}>
              <div className="muted" style={{ fontSize: "0.78rem" }}>
                Out / Critical (≤3d)
              </div>
              <div
                style={{
                  fontSize: "1.25rem",
                  fontWeight: 700,
                  color: "var(--danger, #dc2626)",
                }}
              >
                {(s.outOfStock || 0) + (s.critical || 0)}
              </div>
            </div>
            <div className="card" style={{ padding: "0.85rem" }}>
              <div className="muted" style={{ fontSize: "0.78rem" }}>
                Reorder Soon (≤7d)
              </div>
              <div
                style={{
                  fontSize: "1.25rem",
                  fontWeight: 700,
                  color: "var(--warning, #d97706)",
                }}
              >
                {s.reorderSoon || 0}
              </div>
            </div>
            <div className="card" style={{ padding: "0.85rem" }}>
              <div className="muted" style={{ fontSize: "0.78rem" }}>
                Watch (≤14d)
              </div>
              <div style={{ fontSize: "1.25rem", fontWeight: 700, color: "#2563eb" }}>
                {s.watch || 0}
              </div>
            </div>
            <div className="card" style={{ padding: "0.85rem" }}>
              <div className="muted" style={{ fontSize: "0.78rem" }}>
                Healthy (&gt;14d)
              </div>
              <div
                style={{
                  fontSize: "1.25rem",
                  fontWeight: 700,
                  color: "var(--success, #16a34a)",
                }}
              >
                {s.healthy || 0}
              </div>
            </div>
          </div>

          <div className="card" style={{ display: "grid", gap: "0.6rem" }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: "0.5rem",
              }}
            >
              <strong style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
                <TrendingDown size={16} /> Forecasted Days Remaining ({filteredItems.length})
              </strong>
              <span className="muted" style={{ fontSize: "0.8rem" }}>
                Suggested reorder covers 14 days at the {data.lookbackDays}-day average burn rate.
              </span>
            </div>

            {!filteredItems.length ? (
              <p className="muted" style={{ margin: 0, fontSize: "0.86rem" }}>
                No inventory items match this filter.
              </p>
            ) : (
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Item</th>
                      <th>Location</th>
                      <th>On Hand</th>
                      <th>Static Reorder</th>
                      <th>Avg / Day</th>
                      <th>Days Left</th>
                      <th>Runout Date</th>
                      <th>Suggest Order (14d)</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredItems.map((item) => {
                      const meta = URGENCY_LABELS[item.urgency] || URGENCY_LABELS.no_usage;
                      return (
                        <tr key={`${item.locationId || "0"}-${item.itemId}`}>
                          <td>
                            <strong>{item.itemName}</strong>
                            <div className="muted" style={{ fontSize: "0.75rem" }}>
                              {item.categoryName}
                            </div>
                          </td>
                          <td>{item.locationName}</td>
                          <td style={{ whiteSpace: "nowrap" }}>
                            {item.onHand} {item.unitName}
                          </td>
                          <td style={{ whiteSpace: "nowrap" }}>
                            {item.staticReorderLevel > 0 ? (
                              <span>
                                {item.staticReorderLevel} {item.unitName}
                                {item.belowStaticReorder ? (
                                  <AlertTriangle
                                    size={13}
                                    style={{
                                      marginLeft: "4px",
                                      color: "var(--warning, #d97706)",
                                      verticalAlign: "middle",
                                    }}
                                    title="At or below static reorder level"
                                  />
                                ) : null}
                              </span>
                            ) : (
                              "—"
                            )}
                          </td>
                          <td style={{ whiteSpace: "nowrap" }}>
                            {item.avgDailyBurn > 0
                              ? `${item.avgDailyBurn} ${item.unitName}`
                              : "—"}
                          </td>
                          <td style={{ whiteSpace: "nowrap", fontWeight: 700, color: meta.color }}>
                            {item.daysRemaining !== null ? `${item.daysRemaining}d` : "—"}
                          </td>
                          <td style={{ whiteSpace: "nowrap" }}>
                            {item.estimatedRunoutDate
                              ? formatDateKolkata(item.estimatedRunoutDate)
                              : "—"}
                          </td>
                          <td style={{ whiteSpace: "nowrap" }}>
                            {item.suggestedReorderQty > 0 ? (
                              <strong>
                                {item.suggestedReorderQty} {item.unitName}
                              </strong>
                            ) : (
                              "—"
                            )}
                          </td>
                          <td style={{ whiteSpace: "nowrap", fontWeight: 600, color: meta.color }}>
                            {meta.label}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      ) : !error ? (
        <div className="card">
          <p className="muted" style={{ margin: 0 }}>
            No reorder forecast data available yet.
          </p>
        </div>
      ) : null}
    </section>
  );
}
