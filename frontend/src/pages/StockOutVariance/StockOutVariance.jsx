import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  GitCompareArrows,
  RefreshCw,
  Search,
} from "lucide-react";
import { api, showToast } from "../../lib/api";
import "./stockOutVariance.css";

function getIsoToday() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function getIsoMinusDays(days) {
  const now = new Date();
  now.setDate(now.getDate() - days);
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatRs(val) {
  if (val == null || !Number.isFinite(Number(val))) return "—";
  const num = Number(val);
  const sign = num < 0 ? "-" : "";
  return `${sign}₹${Math.abs(num).toFixed(2)}`;
}

function formatSignedRs(val) {
  if (val == null || !Number.isFinite(Number(val))) return "—";
  const num = Number(val);
  const sign = num > 0 ? "+" : num < 0 ? "-" : "";
  return `${sign}₹${Math.abs(num).toFixed(2)}`;
}

function formatQty(val, unit) {
  if (val == null || !Number.isFinite(Number(val))) return "—";
  const num = Number(val);
  return `${num}${unit ? ` ${unit}` : ""}`;
}

function formatSignedQty(val, unit) {
  if (val == null || !Number.isFinite(Number(val))) return "—";
  const num = Number(val);
  const sign = num > 0 ? "+" : "";
  return `${sign}${num}${unit ? ` ${unit}` : ""}`;
}

const STATUS_LABELS = {
  over: "Over Used",
  under: "Under Used",
  unplanned: "Unplanned",
  unused: "Unused Planned",
  unit_mismatch: "Unit Mismatch",
  ok: "On Target",
  not_cooked: "Not Cooked",
  no_plan: "No Plan",
};

export default function StockOutVariance() {
  const [startDate, setStartDate] = useState(() => getIsoMinusDays(29));
  const [endDate, setEndDate] = useState(() => getIsoToday());
  const [locationId, setLocationId] = useState("");
  const [thresholdPct, setThresholdPct] = useState("15");
  const [statusFilter, setStatusFilter] = useState("attention");
  const [search, setSearch] = useState("");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [expandedKeys, setExpandedKeys] = useState(() => new Set());

  const loadVariance = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const qs = new URLSearchParams({
        mode: "stock-out-variance",
        startDate,
        endDate,
        thresholdPct: String(Number(thresholdPct) > 0 ? Number(thresholdPct) : 15),
      });
      if (locationId) qs.set("locationId", locationId);
      const res = await api(`/inventory?${qs.toString()}`, {
        silent: false,
        loadingMessage: "Calculating cooked vs. planned variance…",
      });
      setData(res || null);
      const firstFlagged = (res?.recipes || []).find((r) => r.needsAttention);
      if (firstFlagged) {
        setExpandedKeys((prev) => (prev.size ? prev : new Set([firstFlagged.recipeKey])));
      }
    } catch (err) {
      const msg = err?.message || "Failed to load variance insights.";
      setError(msg);
      showToast("error", msg);
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate, locationId, thresholdPct]);

  useEffect(() => {
    void loadVariance();
  }, [loadVariance]);

  const toggleExpanded = (key) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const filteredRecipes = useMemo(() => {
    const list = Array.isArray(data?.recipes) ? data.recipes : [];
    const q = search.trim().toLowerCase();
    return list.filter((rec) => {
      if (statusFilter === "attention" && !rec.needsAttention) return false;
      if (
        ["over", "under", "unplanned", "unused", "ok", "not_cooked", "no_plan"].includes(
          statusFilter,
        )
      ) {
        if (statusFilter === "over" && rec.overallStatus !== "over" && !rec.counts?.over) {
          return false;
        } else if (statusFilter === "under" && rec.overallStatus !== "under" && !rec.counts?.under) {
          return false;
        } else if (
          statusFilter === "unplanned" &&
          rec.overallStatus !== "unplanned" &&
          !rec.counts?.unplanned
        ) {
          return false;
        } else if (
          statusFilter === "unused" &&
          rec.overallStatus !== "unused" &&
          !rec.counts?.unused
        ) {
          return false;
        } else if (["ok", "not_cooked", "no_plan"].includes(statusFilter)) {
          if (rec.overallStatus !== statusFilter) return false;
        }
      }
      if (!q) return true;
      if (String(rec.recipeName || "").toLowerCase().includes(q)) return true;
      return (rec.items || []).some((it) => String(it.itemName || "").toLowerCase().includes(q));
    });
  }, [data, statusFilter, search]);

  const summary = data?.summary || {};
  const locations = Array.isArray(data?.locations) ? data.locations : [];

  return (
    <main className="page-container">
      <div className="page-heading">
        <div>
          <h1>Cooked vs. Planned Variance</h1>
          <p className="muted">
            Compare Recipe Master planned stock-out quantities against actual cooked stock-outs to
            spot under-budgeting, ingredient waste, and recipes needing recalibration.
          </p>
        </div>
        <div className="form-actions">
          <button
            type="button"
            className="secondary"
            disabled={loading}
            onClick={() => void loadVariance()}
          >
            <RefreshCw size={15} /> {loading ? "Refreshing…" : "Refresh"}
          </button>
        </div>
      </div>

      <section className="card" style={{ marginBottom: 16 }}>
        <div className="sov-filter-grid">
          <label>
            From Date
            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </label>
          <label>
            To Date
            <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </label>
          <label>
            Location
            <select value={locationId} onChange={(e) => setLocationId(e.target.value)}>
              <option value="">All Locations</option>
              {locations.map((loc) => (
                <option key={loc.id} value={String(loc.id)}>
                  {loc.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Drift Threshold (%)
            <input
              type="number"
              min="1"
              max="200"
              step="1"
              value={thresholdPct}
              onChange={(e) => setThresholdPct(e.target.value)}
            />
          </label>
          <label>
            View
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="attention">Needs Attention</option>
              <option value="all">All Recipes</option>
              <option value="over">Over Used (&gt; +{thresholdPct || 15}%)</option>
              <option value="under">Under Used (&lt; -{thresholdPct || 15}%)</option>
              <option value="unplanned">Unplanned Items</option>
              <option value="unused">Unused Planned Items</option>
              <option value="ok">On Target</option>
              <option value="not_cooked">Planned Only (Not Cooked)</option>
              <option value="no_plan">Cooked Only (No Plan)</option>
            </select>
          </label>
          <label>
            Search Recipe / Item
            <div style={{ position: "relative" }}>
              <Search
                size={14}
                style={{
                  position: "absolute",
                  left: 10,
                  top: "50%",
                  transform: "translateY(-50%)",
                  color: "var(--muted)",
                  pointerEvents: "none",
                }}
              />
              <input
                type="search"
                placeholder="Filter recipes or items…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                style={{ paddingLeft: 30, width: "100%" }}
              />
            </div>
          </label>
        </div>
      </section>

      <div className="sov-kpi-grid">
        <div className="card sov-kpi-card">
          <span className="sov-kpi-label">Recipes Compared</span>
          <span className="sov-kpi-value">{summary.comparedRecipes || 0}</span>
          <span className="sov-kpi-sub">{summary.totalRecipes || 0} total tracked</span>
        </div>
        <div className="card sov-kpi-card">
          <span className="sov-kpi-label">Needs Recalibration</span>
          <span className={`sov-kpi-value ${summary.flaggedRecipes ? "is-over" : "is-ok"}`}>
            {summary.flaggedRecipes || 0}
          </span>
          <span className="sov-kpi-sub">
            {summary.overItems || 0} over · {summary.underItems || 0} under ·{" "}
            {summary.unplannedItems || 0} unplanned
          </span>
        </div>
        <div className="card sov-kpi-card">
          <span className="sov-kpi-label">Avg Cost Variance</span>
          <span
            className={`sov-kpi-value ${
              Number(summary.avgCostVariancePct || 0) > Number(thresholdPct || 15)
                ? "is-over"
                : Number(summary.avgCostVariancePct || 0) < -Number(thresholdPct || 15)
                  ? "is-under"
                  : "is-ok"
            }`}
          >
            {Number(summary.avgCostVariancePct || 0) > 0 ? "+" : ""}
            {Number(summary.avgCostVariancePct || 0).toFixed(1)}%
          </span>
          <span className="sov-kpi-sub">Actual vs. planned cost</span>
        </div>
        <div className="card sov-kpi-card">
          <span className="sov-kpi-label">Est. Over-Usage Cost</span>
          <span className="sov-kpi-value is-over">{formatRs(summary.totalOverCost || 0)}</span>
          <span className="sov-kpi-sub">Across cooked batches in range</span>
        </div>
        <div className="card sov-kpi-card">
          <span className="sov-kpi-label">Est. Under-Usage Cost</span>
          <span className="sov-kpi-value is-under">{formatRs(summary.totalUnderCost || 0)}</span>
          <span className="sov-kpi-sub">Potential over-budgeted amount</span>
        </div>
      </div>

      <section className="card">
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            marginBottom: 12,
            flexWrap: "wrap",
          }}
        >
          <h2 style={{ margin: 0, display: "inline-flex", alignItems: "center", gap: 8 }}>
            <GitCompareArrows size={18} />
            Recipe Variance Breakdown ({filteredRecipes.length})
          </h2>
          {statusFilter === "attention" &&
          !loading &&
          !filteredRecipes.length &&
          (data?.recipes || []).length > 0 ? (
            <button
              type="button"
              className="secondary"
              onClick={() => setStatusFilter("all")}
            >
              Show All Recipes ({data.recipes.length})
            </button>
          ) : null}
        </div>

        {error ? <div className="error-banner">{error}</div> : null}

        {loading && !data ? (
          <p className="muted" style={{ margin: 0 }}>
            Loading variance insights…
          </p>
        ) : !filteredRecipes.length ? (
          <p className="muted" style={{ margin: 0 }}>
            {statusFilter === "attention"
              ? "No recipes crossed the drift threshold in this date range."
              : "No matching planned or cooked recipes found for the selected filters."}
          </p>
        ) : (
          <div className="sov-recipe-list">
            {filteredRecipes.map((rec) => {
              const isOpen = expandedKeys.has(rec.recipeKey);
              return (
                <div className={`sov-recipe-card is-${rec.overallStatus}`} key={rec.recipeKey}>
                  <button
                    type="button"
                    className="sov-recipe-head"
                    aria-expanded={isOpen}
                    onClick={() => toggleExpanded(rec.recipeKey)}
                  >
                    <div className="sov-recipe-title-group">
                      {isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                      <div>
                        <div className="sov-recipe-name">{rec.recipeName}</div>
                        <div className="sov-recipe-meta">
                          <span>
                            {rec.batchCount > 0
                              ? `${rec.batchCount} cooked batch${rec.batchCount === 1 ? "" : "es"}`
                              : "0 cooked batches"}
                          </span>
                          {rec.lastActualDate ? <span>Last cooked: {rec.lastActualDate}</span> : null}
                          <span>{rec.counts?.totalItems || 0} ingredients</span>
                          {rec.counts?.over > 0 ? <span>{rec.counts.over} over</span> : null}
                          {rec.counts?.under > 0 ? <span>{rec.counts.under} under</span> : null}
                          {rec.counts?.unplanned > 0 ? (
                            <span>{rec.counts.unplanned} unplanned</span>
                          ) : null}
                          {rec.counts?.unused > 0 ? <span>{rec.counts.unused} unused</span> : null}
                        </div>
                      </div>
                    </div>

                    <div className="sov-recipe-metrics">
                      {rec.plannedCost != null ? (
                        <div className="sov-metric-pill">
                          <small>Planned</small>
                          <strong>{formatRs(rec.plannedCost)}</strong>
                        </div>
                      ) : null}
                      {rec.avgActualCost != null ? (
                        <div className="sov-metric-pill">
                          <small>Avg Actual</small>
                          <strong>{formatRs(rec.avgActualCost)}</strong>
                        </div>
                      ) : null}
                      {rec.costDelta != null ? (
                        <div className="sov-metric-pill">
                          <small>Delta</small>
                          <strong
                            className={
                              rec.costDelta > 0
                                ? "sov-delta-pos"
                                : rec.costDelta < 0
                                  ? "sov-delta-neg"
                                  : ""
                            }
                          >
                            {formatSignedRs(rec.costDelta)}
                            {rec.costVariancePct != null
                              ? ` (${rec.costVariancePct > 0 ? "+" : ""}${rec.costVariancePct.toFixed(1)}%)`
                              : ""}
                          </strong>
                        </div>
                      ) : null}
                      <span className={`sov-badge is-${rec.overallStatus}`}>
                        {rec.overallStatus === "over" ? <AlertTriangle size={12} /> : null}
                        {STATUS_LABELS[rec.overallStatus] || rec.overallStatus}
                      </span>
                    </div>
                  </button>

                  {isOpen ? (
                    <div className="sov-recipe-body">
                      <div className="table-scroll" style={{ marginTop: 10 }}>
                        <table className="data-table">
                          <thead>
                            <tr>
                              <th>Ingredient</th>
                              <th>Planned</th>
                              <th>Avg Actual</th>
                              <th>Variance</th>
                              <th>Cost Delta</th>
                              <th>Status</th>
                            </tr>
                          </thead>
                          <tbody>
                            {(rec.items || []).map((it) => (
                              <tr key={`${rec.recipeKey}-${it.itemId}`}>
                                <td>
                                  <strong>{it.itemName}</strong>
                                  {it.categoryName ? (
                                    <div className="muted" style={{ fontSize: "0.74rem" }}>
                                      {it.categoryName}
                                    </div>
                                  ) : null}
                                </td>
                                <td>
                                  {it.plannedQty != null
                                    ? formatQty(it.plannedQty, it.plannedUnit)
                                    : "—"}
                                </td>
                                <td>
                                  {it.avgActualQty != null
                                    ? formatQty(it.avgActualQty, it.avgActualUnit)
                                    : "—"}
                                </td>
                                <td
                                  className={
                                    it.status === "over" || it.status === "unplanned"
                                      ? "sov-delta-pos"
                                      : it.status === "under" || it.status === "unused"
                                        ? "sov-delta-neg"
                                        : ""
                                  }
                                >
                                  {it.varianceQty != null
                                    ? formatSignedQty(it.varianceQty, it.varianceUnit)
                                    : it.status === "unplanned"
                                      ? `+${formatQty(it.avgActualQty, it.avgActualUnit)}`
                                      : "—"}
                                  {it.variancePct != null
                                    ? ` (${it.variancePct > 0 ? "+" : ""}${it.variancePct.toFixed(1)}%)`
                                    : ""}
                                </td>
                                <td
                                  className={
                                    Number(it.costDelta || 0) > 0
                                      ? "sov-delta-pos"
                                      : Number(it.costDelta || 0) < 0
                                        ? "sov-delta-neg"
                                        : ""
                                  }
                                >
                                  {formatSignedRs(it.costDelta)}
                                </td>
                                <td>
                                  <span className={`sov-badge is-${it.status}`}>
                                    {STATUS_LABELS[it.status] || it.status}
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </main>
  );
}
