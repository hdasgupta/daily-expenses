import React, { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshCw, X } from "lucide-react";
import { api } from "../../lib/api";
import { fetchLocationsWithGps } from "../../lib/locationTracker";
import { todayKolkata } from "../../utils/dates.js";
import "../DietChart/dietChart.css";
import "./sevenDayStockCoverage.css";

function fmtQty(q) {
  return q && Number.isFinite(Number(q.value))
    ? `${Number(q.value)}${q.unit ? ` ${q.unit}` : ""}`
    : "0";
}

function fmtShortDate(iso) {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return iso;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12));
  return new Intl.DateTimeFormat("en-IN", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    timeZone: "UTC",
  }).format(dt);
}

function fmtLongDate(iso) {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return iso || "";
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12));
  return new Intl.DateTimeFormat("en-IN", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(dt);
}

export default function SevenDayStockCoverage() {
  const [startDate, setStartDate] = useState(todayKolkata());
  const [locations, setLocations] = useState([]);
  const [locationId, setLocationId] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [data, setData] = useState(null);
  const [activeTab, setActiveTab] = useState("all");
  const [cellModal, setCellModal] = useState(null);

  useEffect(() => {
    let active = true;
    fetchLocationsWithGps()
      .then((bundle) => {
        if (!active) return;
        const list = Array.isArray(bundle?.locations) ? bundle.locations : [];
        setLocations(list);
      })
      .catch(() => {
        // Non-fatal: coverage still loads for all locations
      });
    return () => {
      active = false;
    };
  }, []);

  const selectedLocationName = useMemo(() => {
    if (!locationId) return "All Locations";
    return locations.find((loc) => String(loc.id) === String(locationId))?.name || "All Locations";
  }, [locations, locationId]);

  const loadCoverage = useCallback(async (targetDate, targetLoc) => {
    setLoading(true);
    setError("");
    try {
      const qs = new URLSearchParams({
        mode: "diet-chart-stock-coverage",
        startDate: targetDate || todayKolkata(),
        days: "7",
      });
      if (targetLoc) qs.set("locationId", String(targetLoc));
      const res = await api(`/inventory?${qs.toString()}`, { silent: true });
      setData(res || null);
    } catch (err) {
      setError(err?.message || "Failed to load 7-day stock coverage.");
      setData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCoverage(startDate, locationId);
  }, [startDate, locationId, loadCoverage]);

  const allItems = Array.isArray(data?.items) ? data.items : [];
  const tabCounts = useMemo(() => ({
    all: allItems.length,
    shortfall: allItems.filter(
      (it) => it.overallStatus === "shortfall" || it.overallStatus === "mismatch",
    ).length,
    covered: allItems.filter((it) => it.overallStatus === "covered").length,
    in_stock: allItems.filter((it) => it.overallStatus === "in_stock").length,
  }), [allItems]);

  const rows = useMemo(() => {
    if (activeTab === "shortfall") {
      return allItems.filter(
        (it) => it.overallStatus === "shortfall" || it.overallStatus === "mismatch",
      );
    }
    if (activeTab === "covered") {
      return allItems.filter((it) => it.overallStatus === "covered");
    }
    if (activeTab === "in_stock") {
      return allItems.filter((it) => it.overallStatus === "in_stock");
    }
    return allItems;
  }, [allItems, activeTab]);

  const dayCols = Array.isArray(data?.days) ? data.days : [];

  const filterTabs = [
    { id: "all", label: "All", count: tabCounts.all, cls: "" },
    { id: "shortfall", label: "Shortfall", count: tabCounts.shortfall, cls: " cov-tab-shortfall" },
    { id: "covered", label: "w/ Purchase", count: tabCounts.covered, cls: " cov-tab-covered" },
    { id: "in_stock", label: "In Stock", count: tabCounts.in_stock, cls: " cov-tab-in-stock" },
  ];

  return (
    <div className="diet-page">
      <section className="card" style={{ padding: "14px 16px" }}>
        <div
          style={{
            display: "flex",
            alignItems: "flex-start",
            justifyContent: "space-between",
            gap: "12px",
            flexWrap: "wrap",
          }}
        >
          <div>
            <h1 style={{ margin: 0, fontSize: "1.2rem" }}>
              7-Day Stock + To Purchase vs. Planned Stock-Out
            </h1>
            <p className="diet-muted" style={{ margin: "4px 0 0", fontSize: "0.84rem" }}>
              Cumulative day-by-day balance · Opening + To Purchase − Planned = Closing · Allows down to −2% of last bought
            </p>
          </div>
          {data?.summary ? (
            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", fontSize: "0.78rem" }}>
              <span
                className="cov-pill-shortfall"
                style={{ padding: "3px 10px", borderRadius: "999px", fontWeight: 600 }}
              >
                Shortfall: {data.summary.shortfallItems}
              </span>
              <span
                className="cov-pill-covered"
                style={{ padding: "3px 10px", borderRadius: "999px", fontWeight: 600 }}
              >
                w/ Purchase: {data.summary.coveredItems}
              </span>
              <span
                className="cov-pill-in-stock"
                style={{ padding: "3px 10px", borderRadius: "999px", fontWeight: 600 }}
              >
                In Stock: {data.summary.inStockItems}
              </span>
            </div>
          ) : null}
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "flex-end",
            gap: "10px",
            flexWrap: "wrap",
            marginTop: "14px",
          }}
        >
          <label style={{ display: "grid", gap: "4px", fontSize: "0.8rem" }}>
            <span className="diet-muted">Start Date</span>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value || todayKolkata())}
            />
          </label>
          <label style={{ display: "grid", gap: "4px", fontSize: "0.8rem", minWidth: "160px" }}>
            <span className="diet-muted">Location</span>
            <select
              value={locationId}
              onChange={(e) => setLocationId(e.target.value)}
            >
              <option value="">All Locations</option>
              {locations.map((loc) => (
                <option key={loc.id} value={String(loc.id)}>
                  {loc.name}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="cov-refresh-btn"
            onClick={() => void loadCoverage(startDate, locationId)}
            disabled={loading}
          >
            <RefreshCw size={15} className={loading ? "cov-refresh-icon-spin" : undefined} />
            {loading ? "Refreshing…" : "Refresh"}
          </button>
          {data?.startDate && data?.endDate ? (
            <span className="diet-muted" style={{ fontSize: "0.78rem", alignSelf: "center" }}>
              Window: {data.startDate} to {data.endDate}
            </span>
          ) : null}
        </div>

        <div className="cov-tabs" role="tablist" aria-label="Filter items by stock status">
          {filterTabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                className={`cov-tab${tab.cls}${isActive ? " is-active" : ""}`}
                onClick={() => setActiveTab(tab.id)}
              >
                <span>{tab.label}</span>
                <span className="cov-tab-count">{tab.count}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="card" style={{ marginTop: "12px", padding: "12px" }}>
        {error ? <div className="diet-error" style={{ marginBottom: "10px" }}>{error}</div> : null}

        {loading ? (
          <p className="diet-muted" style={{ margin: 0, fontSize: "0.88rem" }}>
            Calculating 7-day cumulative stock coverage…
          </p>
        ) : !rows.length ? (
          <p className="diet-muted" style={{ margin: 0, fontSize: "0.88rem" }}>
            {activeTab === "shortfall"
              ? "No shortfalls found for the selected 7-day window."
              : activeTab === "covered"
                ? "No items covered by pending purchases for the selected 7-day window."
                : activeTab === "in_stock"
                  ? "No items fully covered by current stock for the selected 7-day window."
                  : "No planned recipe stock-outs or pending purchases found for the selected 7-day window."}
          </p>
        ) : (
          <div style={{ overflowX: "auto", width: "100%" }}>
            <table
              className="data-table"
              style={{ width: "100%", fontSize: "0.8rem", minWidth: "760px" }}
            >
              <thead>
                <tr>
                  <th className="cov-sticky-col">Item</th>
                  <th>Opening</th>
                  {dayCols.map((d) => (
                    <th key={d} style={{ whiteSpace: "nowrap", textAlign: "center" }}>
                      {fmtShortDate(d)}
                    </th>
                  ))}
                  <th>7d Buy</th>
                  <th>7d Plan</th>
                  <th>Final Bal</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((it) => {
                  const statusTextClass =
                    it.overallStatus === "shortfall"
                      ? "cov-text-shortfall"
                      : it.overallStatus === "covered"
                        ? "cov-text-covered"
                        : it.overallStatus === "in_stock"
                          ? "cov-text-in-stock"
                          : "";
                  return (
                    <tr key={it.key}>
                      <td className="cov-sticky-col" style={{ minWidth: "130px" }}>
                        <strong className={statusTextClass || undefined}>
                          {it.itemName}
                        </strong>
                        {it.hasMismatch ? (
                          <div className="diet-muted" style={{ fontSize: "0.7rem" }}>
                            Unit mismatch
                          </div>
                        ) : it.firstShortfallDate ? (
                          <div className="cov-text-shortfall" style={{ fontSize: "0.7rem" }}>
                            Short from {fmtShortDate(it.firstShortfallDate)}
                          </div>
                        ) : null}
                      </td>
                      <td style={{ whiteSpace: "nowrap" }}>
                        <div>{fmtQty(it.initialStock)}</div>
                        {Number(it.priorPending?.value) > 0 ? (
                          <div
                            className="cov-text-buy"
                            style={{ fontSize: "0.68rem" }}
                            title="Pending marketing list items from the prior 7 days carried forward"
                          >
                            +{fmtQty(it.priorPending)} carried
                          </div>
                        ) : null}
                      </td>
                      {(it.daily || []).map((cell) => {
                        const cellBgClass =
                          cell.status === "shortfall"
                            ? "cov-cell-shortfall"
                            : cell.status === "covered"
                              ? "cov-cell-covered"
                              : cell.status === "in_stock"
                                ? "cov-cell-in-stock"
                                : "";
                        const cellFgClass =
                          cell.status === "shortfall"
                            ? "cov-text-shortfall"
                            : cell.status === "covered"
                              ? "cov-text-covered"
                              : cell.status === "in_stock"
                                ? "cov-text-in-stock"
                                : "";
                        const tip = cell.hasActivity
                          ? `${fmtShortDate(cell.date)}: Open ${fmtQty(cell.opening)} + Buy ${fmtQty(cell.toPurchase)} − Plan ${fmtQty(cell.planned)} = ${fmtQty(cell.closing)}${cell.recipes?.length ? ` (${cell.recipes.join(", ")})` : ""}`
                          : `${fmtShortDate(cell.date)}: Balance ${fmtQty(cell.closing)}`;
                        return (
                          <td
                            key={cell.date}
                            title={`${tip}${cell.withinTolerance ? " (within −2% tolerance)" : ""} — Click to view recipe breakdown`}
                            className={cellBgClass || undefined}
                            role="button"
                            tabIndex={0}
                            onClick={() =>
                              setCellModal({
                                itemName: it.itemName,
                                hasMismatch: it.hasMismatch,
                                cell,
                              })
                            }
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                setCellModal({
                                  itemName: it.itemName,
                                  hasMismatch: it.hasMismatch,
                                  cell,
                                });
                              }
                            }}
                            style={{
                              textAlign: "center",
                              whiteSpace: "nowrap",
                              padding: "4px 6px",
                              cursor: "pointer",
                            }}
                          >
                            <div className={cellFgClass || undefined} style={{ fontWeight: 700 }}>
                              {it.hasMismatch ? "Check" : fmtQty(cell.closing)}
                            </div>
                            {cell.hasActivity && !it.hasMismatch ? (
                              <div style={{ fontSize: "0.68rem", lineHeight: 1.2 }}>
                                {Number(cell.toPurchase?.value) > 0 ? (
                                  <span className="cov-text-buy" style={{ marginRight: "3px" }}>
                                    +{fmtQty(cell.toPurchase)}
                                  </span>
                                ) : null}
                                {Number(cell.planned?.value) > 0 ? (
                                  <span className="diet-muted">
                                    −{fmtQty(cell.planned)}
                                  </span>
                                ) : null}
                              </div>
                            ) : null}
                          </td>
                        );
                      })}
                      <td className="cov-text-buy" style={{ whiteSpace: "nowrap" }}>
                        {Number(it.totalToPurchase?.value) > 0
                          ? `+${fmtQty(it.totalToPurchase)}`
                          : "—"}
                      </td>
                      <td style={{ whiteSpace: "nowrap" }}>
                        {Number(it.totalPlanned?.value) > 0
                          ? `−${fmtQty(it.totalPlanned)}`
                          : "—"}
                      </td>
                      <td
                        className={statusTextClass || undefined}
                        style={{ whiteSpace: "nowrap", fontWeight: 700 }}
                      >
                        {it.hasMismatch ? "Check" : fmtQty(it.finalBalance)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {cellModal ? (() => {
        const { itemName, hasMismatch, cell } = cellModal;
        const details = Array.isArray(cell?.recipeDetails) ? cell.recipeDetails : [];
        const dateLabel = fmtLongDate(cell?.date);
        return (
          <div
            className="diet-modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label={`${itemName} recipe breakdown for ${dateLabel}`}
            onClick={() => setCellModal(null)}
          >
            <div
              className="diet-modal"
              style={{ maxWidth: "560px", width: "94vw" }}
              onClick={(e) => e.stopPropagation()}
            >
              <header>
                <div>
                  <h3 style={{ margin: 0 }}>{itemName}</h3>
                  <div className="diet-muted" style={{ fontSize: "0.82rem", marginTop: "2px" }}>
                    {dateLabel} · {selectedLocationName}
                  </div>
                </div>
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Close"
                  onClick={() => setCellModal(null)}
                >
                  <X size={18} />
                </button>
              </header>
              <div style={{ display: "grid", gap: "10px" }}>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(105px, 1fr))",
                    gap: "6px",
                    fontSize: "0.8rem",
                  }}
                >
                  <div style={{ padding: "6px 8px", borderRadius: "8px", border: "1px solid var(--line)" }}>
                    <div className="diet-muted" style={{ fontSize: "0.7rem" }}>Opening</div>
                    <strong>{fmtQty(cell.opening)}</strong>
                  </div>
                  <div style={{ padding: "6px 8px", borderRadius: "8px", border: "1px solid var(--line)" }}>
                    <div className="diet-muted" style={{ fontSize: "0.7rem" }}>To Purchase</div>
                    <strong className="cov-text-buy">
                      {Number(cell.toPurchase?.value) > 0 ? `+${fmtQty(cell.toPurchase)}` : "—"}
                    </strong>
                  </div>
                  <div style={{ padding: "6px 8px", borderRadius: "8px", border: "1px solid var(--line)" }}>
                    <div className="diet-muted" style={{ fontSize: "0.7rem" }}>Planned Out</div>
                    <strong>
                      {Number(cell.planned?.value) > 0 ? `−${fmtQty(cell.planned)}` : "—"}
                    </strong>
                  </div>
                  <div style={{ padding: "6px 8px", borderRadius: "8px", border: "1px solid var(--line)" }}>
                    <div className="diet-muted" style={{ fontSize: "0.7rem" }}>Closing</div>
                    <strong
                      className={
                        cell.status === "shortfall"
                          ? "cov-text-shortfall"
                          : cell.status === "covered"
                            ? "cov-text-covered"
                            : cell.status === "in_stock"
                              ? "cov-text-in-stock"
                              : undefined
                      }
                    >
                      {hasMismatch ? "Unit mismatch" : fmtQty(cell.closing)}
                    </strong>
                  </div>
                </div>

                {details.length === 0 ? (
                  <p className="diet-muted" style={{ margin: 0, fontSize: "0.86rem" }}>
                    No recipes have planned stock-out for <strong>{itemName}</strong> on {dateLabel}.
                  </p>
                ) : (
                  <div style={{ overflowX: "auto" }}>
                    <table
                      className="data-table"
                      style={{ width: "100%", minWidth: 0, fontSize: "0.84rem" }}
                    >
                      <thead>
                        <tr>
                          <th>Meal</th>
                          <th>Recipe</th>
                          <th style={{ textAlign: "right" }}>Planned Stock-Out</th>
                        </tr>
                      </thead>
                      <tbody>
                        {details.map((rd, idx) => (
                          <tr key={`${rd.meal}-${rd.recipeName}-${idx}`}>
                            <td style={{ whiteSpace: "nowrap" }}>{rd.meal}</td>
                            <td>{rd.recipeName}</td>
                            <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                              <strong>{fmtQty(rd.planned)}</strong>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr>
                          <th colSpan={2} style={{ textAlign: "left" }}>
                            Total Planned Stock-Out
                          </th>
                          <th style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                            {fmtQty(cell.planned)}
                          </th>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })() : null}
    </div>
  );
}
