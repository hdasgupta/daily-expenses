import React, { useEffect, useMemo, useState } from "react";
import { AlertTriangle, RefreshCw, TrendingDown } from "lucide-react";
import { api } from "../../lib/api";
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

export default function ReorderForecast() {
  const [lookbackDays, setLookbackDays] = useState(30);
  const [locationId, setLocationId] = useState("");
  const [urgencyFilter, setUrgencyFilter] = useState("all");
  const [locations, setLocations] = useState([]);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    api("/marketing-locations", { silent: true })
      .then((res) => setLocations(Array.isArray(res) ? res : res?.locations || []))
      .catch(() => setLocations([]));
  }, []);

  const loadForecast = async (days = lookbackDays, loc = locationId) => {
    setLoading(true);
    setError("");
    try {
      const qs = new URLSearchParams({ lookbackDays: String(days) });
      if (loc) qs.set("locationId", loc);
      const res = await api(`/inventory/reorder-forecast?${qs.toString()}`, {
        loadingMessage: "Loading reorder forecast…",
      });
      setData(res || null);
    } catch (err) {
      setError(err?.message || "Failed to load reorder forecast.");
      setData(null);
    } finally {
      setLoading(false);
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

  const s = data?.summary || {};

  return (
    <section className="page">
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

      <div className="card" style={{ display: "grid", gap: "0.75rem" }}>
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

          <label style={{ minWidth: "200px" }}>
            <span>Location</span>
            <select value={locationId} onChange={(e) => setLocationId(e.target.value)}>
              <option value="">All Locations</option>
              {locations.map((loc) => (
                <option key={loc.id} value={String(loc.id)}>
                  {loc.name}
                </option>
              ))}
            </select>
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
