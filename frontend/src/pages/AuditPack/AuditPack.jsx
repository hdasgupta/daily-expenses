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

import {
  AUDIT_FILTERS_KEY,
  cleanLocationSlug,
  formatMonthLabel,
  readSavedAuditFilters,
} from "./auditPackHelpers";
import AuditPackPreview from "./AuditPackPreview";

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
        <AuditPackPreview preview={preview} summary={summary} formatMoney={formatMoney} />
          ) : null}
        </>
      ) : null}
    </section>
  );
}
