/**
 * @file frontend/src/pages/AuditPack/AuditPack.jsx
 * @description React page component for Audit Pack.
 * @exports AuditPack
 */

import { moneyInr as money } from "../../lib/formatters.js";
import { useGlobalLocationFilter } from "../../hooks/useGlobalLocationFilter";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Download, FileText, Filter, LocateFixed, RefreshCw } from "lucide-react";
import { api, fetchApiArrayBuffer, showToast } from "../../lib/api";
import { saveOrOpenBlob } from "../../lib/download";
import {
  describeAutoMatchReason,
  fetchLocationsWithGps,
  formatLocationOptionLabel,
  getCurrentGpsPosition,
  isValidCoordinates,
  recordLocationSelection,
} from "../../lib/locationTracker";
import { formatDateKolkata, todayKolkata } from "../../utils/dates.js";

function formatMonthLabel(ym) {
  if (!/^\d{4}-\d{2}$/.test(String(ym || ""))) return ym || "";
  const [y, m] = ym.split("-").map(Number);
  return new Intl.DateTimeFormat("en-IN", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, 15, 12)));
}

function cleanLocationSlug(name) {
  const s = String(name || "")
    .toLowerCase()
    .trim();
  if (!s || s === "all locations") return "";
  return s
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 24);
}

const AUDIT_FILTERS_KEY = "daily-expenses:audit-pack-filters";

function readSavedAuditFilters() {
  try {
    const raw = JSON.parse(localStorage.getItem(AUDIT_FILTERS_KEY) || "null");
    return raw && typeof raw === "object" ? raw : {};
  } catch {
    return {};
  }
}

export default function AuditPack() {
  const savedFilters = useMemo(() => readSavedAuditFilters(), []);
  const [month, setMonth] = useState(() =>
    /^\d{4}-\d{2}$/.test(String(savedFilters.month || ""))
      ? String(savedFilters.month)
      : todayKolkata().slice(0, 7),
  );
  const globalLocation = useGlobalLocationFilter();
  const [locationId, setLocationId] = useState(() =>
    savedFilters.manualLocation ? String(savedFilters.locationId || "") : "",
  );
  const [locationReady, setLocationReady] = useState(false);
  const [locations, setLocations] = useState([]);
  const [currentCoords, setCurrentCoords] = useState(null);
  const [detectingGps, setDetectingGps] = useState(false);
  useEffect(() => {
    if (!globalLocation.isLocked) return;
    userChoseLocationRef.current = true;
    setAutoLocationHint("Locked by Settings location filter");
    setLocationId((prev) => (prev === globalLocation.id ? prev : globalLocation.id));
  }, [globalLocation.isLocked, globalLocation.id]);
  const [autoLocationHint, setAutoLocationHint] = useState("");
  const userChoseLocationRef = useRef(Boolean(savedFilters.manualLocation));

  useEffect(() => {
    try {
      localStorage.setItem(
        AUDIT_FILTERS_KEY,
        JSON.stringify({
          month,
          locationId,
          manualLocation: userChoseLocationRef.current,
        }),
      );
    } catch {
      // ignore storage errors
    }
  }, [month, locationId]);

  const [preview, setPreview] = useState(null);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");

  // Sticky top filter banner state
  const filterCardRef = useRef(null);
  const [showStickyFilters, setShowStickyFilters] = useState(false);
  const [stickyTopOffset, setStickyTopOffset] = useState(64);

  // Automatic GPS location detection on mount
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
        // Fallback to plain list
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
            if (cancelled || !isValidCoordinates(liveCoords) || userChoseLocationRef.current)
              return;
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

  // Track scroll position for sticky top filter banner (anchored below .site-header)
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

  const loadPreview = async (targetMonth = month, targetLoc = locationId) => {
    setLoading(true);
    setError("");
    try {
      const qs = new URLSearchParams({ month: targetMonth });
      if (targetLoc) qs.set("locationId", targetLoc);
      const data = await api(`/reports/audit-pack/preview?${qs.toString()}`, { silent: true });
      setPreview(data || null);
    } catch (err) {
      setError(err?.message || "Failed to load audit pack preview.");
      setPreview(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!locationReady) return;
    void loadPreview(month, locationId);
  }, [month, locationId, locationReady]);

  const selectedLocationName = useMemo(() => {
    if (!locationId) return "All Locations";
    const found = locations.find((l) => String(l.id) === String(locationId));
    return found?.name || preview?.locationName || "Selected Location";
  }, [locationId, locations, preview]);

  const handleDownload = async () => {
    setDownloading(true);
    setError("");
    try {
      const qs = new URLSearchParams({ month });
      if (locationId) qs.set("locationId", locationId);
      const buffer = await fetchApiArrayBuffer(
        `/reports/audit-pack/download-html?${qs.toString()}`,
      );
      const blob = new Blob([buffer], { type: "text/html;charset=utf-8" });
      const safeLoc = cleanLocationSlug(selectedLocationName);
      const fileName = `audit-pack-${month}${safeLoc ? `-${safeLoc}` : ""}.html`;
      const result = await saveOrOpenBlob(blob, fileName);
      showToast(
        "success",
        result?.native
          ? `Interactive Audit Pack HTML ready to open or share for ${preview?.monthLabel || month}.`
          : `Interactive Audit Pack HTML downloaded for ${preview?.monthLabel || month}.`,
      );
    } catch (err) {
      setError(err?.message || "Failed to download audit pack HTML.");
      showToast("error", err?.message || "Failed to download audit pack HTML.");
    } finally {
      setDownloading(false);
    }
  };

  const scrollToFilters = () => {
    filterCardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const s = preview?.summary || {};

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
            {formatMonthLabel(month)} · {selectedLocationName}
          </span>
        </div>
      ) : null}

      <div className="page-heading">
        <div>
          <h1>Monthly Closing / Audit Pack</h1>
          <p>
            Download an offline interactive self-contained HTML report with tabbed sections, live
            search & filters, Expense Details popups, print view, and proof links.
          </p>
        </div>
        <div className="form-actions">
          <button
            type="button"
            className="secondary"
            disabled={loading || downloading}
            onClick={() => void loadPreview(month, locationId)}
          >
            <RefreshCw size={15} /> Refresh
          </button>
          <button
            type="button"
            className="primary"
            disabled={loading || downloading || !preview}
            onClick={() => void handleDownload()}
          >
            <Download size={15} /> {downloading ? "Building HTML…" : "Download HTML"}
          </button>
        </div>
      </div>

      <div ref={filterCardRef} className="card" style={{ display: "grid", gap: "0.75rem" }}>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
            gap: "0.75rem",
            alignItems: "end",
          }}
        >
          <label>
            <span>Closing Month</span>
            <input
              type="month"
              value={month}
              max={todayKolkata().slice(0, 7)}
              onChange={(e) => setMonth(e.target.value)}
            />
          </label>
          <label>
            <span>Location</span>
            <div style={{ display: "flex", gap: "0.45rem", alignItems: "center" }}>
              <select
                style={{ flex: 1 }}
                disabled={globalLocation.isLocked}
                value={globalLocation.isLocked ? globalLocation.id : locationId}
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
                {locations.map((loc) => (
                  <option key={loc.id} value={String(loc.id)}>
                    {formatLocationOptionLabel(loc)}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="secondary"
                disabled={globalLocation.isLocked || detectingGps}
                onClick={() => void handleUseGps()}
                title="Detect nearest location using GPS"
                style={{ flexShrink: 0 }}
              >
                <LocateFixed size={15} />
              </button>
            </div>
          </label>
        </div>
        {autoLocationHint ? (
          <div className="muted" style={{ fontSize: "0.8rem" }}>
            {autoLocationHint}
          </div>
        ) : null}
      </div>

      {error ? <div className="alert error">{error}</div> : null}

      {loading ? (
        <div className="card">
          <p className="muted" style={{ margin: 0 }}>
            Loading monthly closing summary…
          </p>
        </div>
      ) : preview ? (
        <>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
              gap: "0.75rem",
            }}
          >
            <div className="card" style={{ padding: "0.85rem" }}>
              <div className="muted" style={{ fontSize: "0.78rem" }}>
                Total Spend
              </div>
              <div style={{ fontSize: "1.2rem", fontWeight: 700 }}>{money(s.totalSpend)}</div>
            </div>
            <div className="card" style={{ padding: "0.85rem" }}>
              <div className="muted" style={{ fontSize: "0.78rem" }}>
                Cash / Online
              </div>
              <div style={{ fontSize: "0.95rem", fontWeight: 600 }}>
                {money(s.cashSpend)} / {money(s.onlineSpend)}
              </div>
            </div>
            <div className="card" style={{ padding: "0.85rem" }}>
              <div className="muted" style={{ fontSize: "0.78rem" }}>
                Expenses
              </div>
              <div style={{ fontSize: "1.2rem", fontWeight: 700 }}>{s.expenseCount || 0}</div>
            </div>
            <div className="card" style={{ padding: "0.85rem" }}>
              <div className="muted" style={{ fontSize: "0.78rem" }}>
                Indexed Proofs
              </div>
              <div style={{ fontSize: "1.2rem", fontWeight: 700 }}>
                {s.proofsAttached || 0} / {s.expenseCount || 0}
              </div>
            </div>
            <div className="card" style={{ padding: "0.85rem" }}>
              <div className="muted" style={{ fontSize: "0.78rem" }}>
                Survivors
              </div>
              <div style={{ fontSize: "1.2rem", fontWeight: 700 }}>{s.survivorCount || 0}</div>
            </div>
            <div className="card" style={{ padding: "0.85rem" }}>
              <div className="muted" style={{ fontSize: "0.78rem" }}>
                Diet Entries
              </div>
              <div style={{ fontSize: "1.2rem", fontWeight: 700 }}>{s.dietMealCount || 0}</div>
            </div>
          </div>

          <div className="card" style={{ display: "grid", gap: "0.5rem" }}>
            <strong style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
              <FileText size={16} /> Included in Audit Pack HTML
            </strong>
            <div className="muted" style={{ fontSize: "0.86rem" }}>
              Self-contained offline interactive HTML with <strong>tabbed navigation</strong>, live
              search &amp; filters, and clickable Expense Details popups covering:{" "}
              <em>Executive Summary &amp; KPIs</em>, <em>Category Spend Breakdown</em>,{" "}
              <em>Survivor-Wise Breakdown</em>, <em>Full Expense Ledger</em>,{" "}
              <em>Diet Plan Entries</em>, <em>Stock-Out Consumption Summary</em>, and{" "}
              <em>Proof Index</em> with clickable links to {s.proofsAttached || 0} attached proof
              PDF
              {s.proofsAttached === 1 ? "" : "s"}
              {preview.monthStart && preview.monthEnd
                ? ` (${formatDateKolkata(preview.monthStart)} to ${formatDateKolkata(preview.monthEnd)})`
                : ""}
              . Proof links remain valid for 7 days.
            </div>
            {!preview.storageConfigured && (s.proofsAttached || 0) > 0 ? (
              <div
                className="muted"
                style={{ fontSize: "0.82rem", color: "var(--warning, #d97706)" }}
              >
                Object storage is not configured in this environment, so proof links will be shown
                as unavailable in the HTML.
              </div>
            ) : null}
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
              gap: "0.75rem",
            }}
          >
            <div className="card" style={{ display: "grid", gap: "0.5rem" }}>
              <h3 style={{ margin: 0, fontSize: "1rem" }}>Category Breakdown</h3>
              {!preview.categoryBreakdown?.length ? (
                <p className="muted" style={{ margin: 0, fontSize: "0.86rem" }}>
                  No expenses for this month.
                </p>
              ) : (
                <div className="table-scroll">
                  <table className="data-table audit-pack-compact-table">
                    <thead>
                      <tr>
                        <th className="audit-pack-sticky-col">Category</th>
                        <th>Items</th>
                        <th>Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {preview.categoryBreakdown.map((c) => (
                        <tr key={c.category}>
                          <td className="audit-pack-sticky-col">{c.category}</td>
                          <td>{c.count}</td>
                          <td style={{ whiteSpace: "nowrap" }}>
                            <strong>{money(c.total)}</strong>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="card" style={{ display: "grid", gap: "0.5rem" }}>
              <h3 style={{ margin: 0, fontSize: "1rem" }}>Survivor-Wise Breakdown</h3>
              {!preview.survivorBreakdown?.length ? (
                <p className="muted" style={{ margin: 0, fontSize: "0.86rem" }}>
                  No survivor allocations for this month.
                </p>
              ) : (
                <div className="table-scroll">
                  <table className="data-table audit-pack-compact-table">
                    <thead>
                      <tr>
                        <th className="audit-pack-sticky-col">Survivor</th>
                        <th>Expenses</th>
                        <th>Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {preview.survivorBreakdown.map((sv) => (
                        <tr key={sv.survivorId || sv.survivorName}>
                          <td className="audit-pack-sticky-col">{sv.survivorName}</td>
                          <td>{sv.expenseCount}</td>
                          <td style={{ whiteSpace: "nowrap" }}>
                            <strong>{money(sv.totalAmount)}</strong>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {preview.stockOutSummary?.length ? (
            <div className="card" style={{ display: "grid", gap: "0.5rem" }}>
              <h3 style={{ margin: 0, fontSize: "1rem" }}>Top Stock-Out Items (Diet Summary)</h3>
              <div className="table-scroll">
                <table className="data-table audit-pack-compact-table">
                  <thead>
                    <tr>
                      <th className="audit-pack-sticky-col">Item</th>
                      <th>Txns</th>
                      <th>Total Stock-Out</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.stockOutSummary.map((st, idx) => (
                      <tr key={`${st.item}-${st.unit}-${idx}`}>
                        <td className="audit-pack-sticky-col">{st.item}</td>
                        <td>{st.txnCount}</td>
                        <td style={{ whiteSpace: "nowrap" }}>
                          {st.totalQty} {st.unit}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
