/**
 * @file frontend/src/pages/OrderFrequency/OrderFrequency.jsx
 * @description React page component for Order Frequency.
 * @exports OrderFrequency
 */

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useGlobalLocationFilter } from "../../hooks/useGlobalLocationFilter";
import { useCollapsibleState } from "../../hooks/useCollapsiblePreference";
import { useStickyFilterBanner } from "../../hooks/useStickyFilterBanner";
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  BarChart3,
  ChevronDown,
  ChevronRight,
  Filter,
  LocateFixed,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import { api } from "../../lib/api";
import {
  describeAutoMatchReason,
  fetchLocationsWithGps,
  formatLocationOptionLabel,
  getCurrentGpsPosition,
  isValidCoordinates,
  pickBestLocation,
} from "../../lib/locationTracker";

import { formatAmount, readCachedPrefs, writeCachedPrefs } from "./orderFrequencyHelpers";
import OrderFrequencyResults from "./OrderFrequencyResults";

export default function OrderFrequency({ user }) {
  const initialCached = useMemo(() => readCachedPrefs(user?.id), [user?.id]);

  const [locations, setLocations] = useState([]);
  const [categories, setCategories] = useState([]);
  const [items, setItems] = useState([]);
  const [units, setUnits] = useState([]);

  const globalLocation = useGlobalLocationFilter();
  const [locationId, setLocationId] = useState(() =>
    globalLocation.isLocked ? globalLocation.id : initialCached?.locationId || "",
  );
  useEffect(() => {
    if (!globalLocation.isLocked) return;
    userChoseLocationRef.current = true;
    setAutoLocationHint("Locked by Settings location filter");
    setLocationId((prev) => (prev === globalLocation.id ? prev : globalLocation.id));
  }, [globalLocation.isLocked, globalLocation.id]);
  const [categoryId, setCategoryId] = useState(() => initialCached?.categoryId || "");
  const [itemId, setItemId] = useState(() => initialCached?.itemId || "");
  const [unitId, setUnitId] = useState(() => initialCached?.unitId || "");

  const [currentCoords, setCurrentCoords] = useState(null);
  const [autoLocationHint, setAutoLocationHint] = useState("");
  const [detectingGps, setDetectingGps] = useState(false);

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const initialLoadedRef = useRef(false);
  const [filtersCollapsed, setFiltersCollapsed] = useCollapsibleState("order-frequency", false);
  const filterCardRef = useRef(null);
  const { stickyHeaderOffset, showFloatingBanner } = useStickyFilterBanner(filterCardRef, [
    filtersCollapsed,
  ]);
  const [error, setError] = useState("");

  const prefsHydratedRef = useRef(false);
  const userChoseLocationRef = useRef(Boolean(initialCached?.locationId));
  const pendingRestoredItemIdRef = useRef(initialCached?.itemId || "");
  const saveTimerRef = useRef(null);

  // Initial metadata + saved user preferences + nearest GPS location
  useEffect(() => {
    let cancelled = false;
    prefsHydratedRef.current = false;

    Promise.all([
      fetchLocationsWithGps({ silent: true, fastInitial: true }).catch(() => ({ locations: [] })),
      api("/meta/categories", { silent: true }).catch(() => []),
      api("/meta/units", { silent: true }).catch(() => []),
      api("/order-frequency/preferences", { silent: true }).catch(() => ({ preferences: null })),
    ]).then(([locBundle, cats, unitList, prefRes]) => {
      if (cancelled) return;
      const locs = Array.isArray(locBundle?.locations) ? locBundle.locations : [];
      setLocations(locs);
      setCategories(Array.isArray(cats) ? cats : []);
      setUnits(Array.isArray(unitList) ? unitList : []);
      if (isValidCoordinates(locBundle?.coords)) {
        setCurrentCoords(locBundle.coords);
      }

      const saved = prefRes?.preferences || readCachedPrefs(user?.id);
      if (saved && (saved.locationId || saved.categoryId || saved.itemId || saved.unitId)) {
        if (saved.locationId) {
          userChoseLocationRef.current = true;
          setLocationId(saved.locationId);
        } else if (locs.length) {
          const best = pickBestLocation(locs);
          if (best) {
            setLocationId(String(best.id));
            setAutoLocationHint(describeAutoMatchReason(best));
          }
        }
        if (saved.categoryId) {
          pendingRestoredItemIdRef.current = saved.itemId || "";
          setCategoryId(saved.categoryId);
        }
        if (saved.unitId) {
          setUnitId(saved.unitId);
        }
      } else if (locs.length && !userChoseLocationRef.current) {
        const best = pickBestLocation(locs);
        if (best) {
          setLocationId(String(best.id));
          setAutoLocationHint(describeAutoMatchReason(best));
        }
      }

      prefsHydratedRef.current = true;
    });

    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  // Background GPS refinement when no saved/user-selected location
  useEffect(() => {
    let cancelled = false;
    if (userChoseLocationRef.current) return undefined;

    getCurrentGpsPosition({ timeout: 5000 }).then((coords) => {
      if (cancelled || !isValidCoordinates(coords) || userChoseLocationRef.current) return;
      setCurrentCoords(coords);
      fetchLocationsWithGps({ coords, silent: true })
        .then((bundle) => {
          if (cancelled || userChoseLocationRef.current) return;
          const locs = Array.isArray(bundle?.locations) ? bundle.locations : [];
          if (locs.length) {
            setLocations(locs);
            const best = pickBestLocation(locs);
            if (best) {
              setLocationId(String(best.id));
              setAutoLocationHint(describeAutoMatchReason(best));
            }
          }
        })
        .catch(() => {});
    });

    return () => {
      cancelled = true;
    };
  }, []);

  // Load items when category changes
  useEffect(() => {
    let cancelled = false;
    if (!categoryId) {
      setItems([]);
      setItemId("");
      return undefined;
    }

    const qs = new URLSearchParams({ categoryId: String(categoryId) });
    if (locationId) qs.set("locationId", String(locationId));

    api(`/order-frequency/items?${qs.toString()}`, { silent: true })
      .then((list) => {
        if (cancelled) return;
        const arr = Array.isArray(list) ? list : [];
        setItems(arr);

        const pendingId = pendingRestoredItemIdRef.current;
        pendingRestoredItemIdRef.current = "";
        if (pendingId && arr.some((it) => String(it.id) === String(pendingId))) {
          setItemId(String(pendingId));
        } else if (!arr.some((it) => String(it.id) === String(itemId))) {
          setItemId("");
          setUnitId("");
        }
      })
      .catch(() => {
        if (!cancelled) setItems([]);
      });

    return () => {
      cancelled = true;
    };
  }, [categoryId, locationId]);

  // Auto-select smart unit when item changes (if no unit is already chosen)
  useEffect(() => {
    let cancelled = false;
    if (!itemId) return undefined;

    if (unitId) return undefined;

    const qs = new URLSearchParams({ itemId: String(itemId) });
    if (locationId) qs.set("locationId", String(locationId));
    if (categoryId) qs.set("categoryId", String(categoryId));

    api(`/price-trend/smart-unit?${qs.toString()}`, { silent: true })
      .then((res) => {
        if (cancelled || !res?.unitId) return;
        setUnitId(String(res.unitId));
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [itemId, categoryId, locationId]);

  // Persist preferences per user
  useEffect(() => {
    if (!prefsHydratedRef.current) return undefined;
    const payload = { locationId, categoryId, itemId, unitId };
    writeCachedPrefs(user?.id, payload);
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      api("/order-frequency/preferences", {
        method: "PUT",
        body: JSON.stringify(payload),
        silent: true,
        silentToast: true,
      }).catch(() => {});
    }, 350);
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [locationId, categoryId, itemId, unitId, user?.id]);

  // Fetch order usage whenever category, item, unit, or location changes
  const fetchFrequency = async () => {
    if (!categoryId || !itemId || !unitId) {
      setData(null);
      setError("");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const qs = new URLSearchParams({
        categoryId: String(categoryId),
        itemId: String(itemId),
        unitId: String(unitId),
      });
      if (locationId) qs.set("locationId", String(locationId));
      const res = await api(`/order-frequency?${qs.toString()}`, {
        silent: initialLoadedRef.current,
      });
      initialLoadedRef.current = true;
      setData(res);
    } catch (e) {
      setError(e.message || "Unable to load order usage.");
      setData(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchFrequency();
  }, [locationId, categoryId, itemId, unitId]);

  const handleUseGps = async () => {
    setDetectingGps(true);
    try {
      const coords = await getCurrentGpsPosition({ timeout: 6000 });
      if (isValidCoordinates(coords)) {
        setCurrentCoords(coords);
        const bundle = await fetchLocationsWithGps({ coords, silent: true });
        const locs = Array.isArray(bundle?.locations) ? bundle.locations : [];
        if (locs.length) {
          setLocations(locs);
          const best = pickBestLocation(locs);
          if (best) {
            userChoseLocationRef.current = false;
            setLocationId(String(best.id));
            setAutoLocationHint(describeAutoMatchReason(best));
          }
        }
      }
    } finally {
      setDetectingGps(false);
    }
  };

  const handleReset = () => {
    userChoseLocationRef.current = false;
    pendingRestoredItemIdRef.current = "";
    const best = pickBestLocation(locations);
    setLocationId(best ? String(best.id) : "");
    setAutoLocationHint(best ? describeAutoMatchReason(best) : "");
    setCategoryId("");
    setItems([]);
    setItemId("");
    setUnitId("");
    setData(null);
    setError("");
  };

  const chartData = useMemo(() => {
    const weeks = Array.isArray(data?.weeks) ? [...data.weeks] : [];
    return weeks.reverse();
  }, [data]);

  const summary = data?.summary || null;

  const stickyFilterSummaryText = useMemo(() => {
    const locName =
      locations.find((l) => String(l.id) === String(locationId))?.name || "All locations";
    const catName = categories.find((c) => String(c.id) === String(categoryId))?.name;
    const itemName = items.find((i) => String(i.id) === String(itemId))?.name;
    const unitName = units.find((u) => String(u.id) === String(unitId))?.name;
    const parts = [`Location: ${locName}`];
    if (catName) parts.push(`Category: ${catName}`);
    if (itemName) parts.push(`Item: ${itemName}`);
    if (unitName) parts.push(`Unit: ${unitName}`);
    return parts.join(" · ");
  }, [locations, locationId, categories, categoryId, items, itemId, units, unitId]);

  return (
    <div className="page-shell">
      {showFloatingBanner ? (
        <div className="report-sticky-filter-banner" style={{ top: `${stickyHeaderOffset}px` }}>
          <Filter size={15} />
          <span>{stickyFilterSummaryText}</span>
        </div>
      ) : null}
      <div className="page-heading">
        <div>
          <h1 style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <BarChart3 size={22} /> Order Usage
          </h1>
          <p className="muted">
            Track weekly purchased quantities per item from your Marketing List history.
          </p>
        </div>
        <div className="action-row">
          <button
            type="button"
            className="secondary"
            disabled={loading || !categoryId || !itemId || !unitId}
            onClick={() => void fetchFrequency()}
            title="Refresh order usage"
          >
            <RefreshCw size={15} className={loading ? "spin" : ""} /> Refresh
          </button>
          <button type="button" className="secondary" onClick={handleReset}>
            <RotateCcw size={15} /> Reset
          </button>
        </div>
      </div>

      <section className="card" ref={filterCardRef}>
        <button
          type="button"
          className="collapsible-form-toggle"
          aria-expanded={!filtersCollapsed}
          onClick={() => setFiltersCollapsed((v) => !v)}
          style={
            !filtersCollapsed
              ? { marginBottom: 10, gridColumn: "1 / -1" }
              : { gridColumn: "1 / -1" }
          }
        >
          <span className="collapsible-form-toggle-left">
            <span>Filters</span>
          </span>
          {filtersCollapsed ? <ChevronRight size={17} /> : <ChevronDown size={17} />}
        </button>
        {!filtersCollapsed ? (
          <div className="form-grid">
            <label>
              Location
              <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                <select
                  disabled={globalLocation.isLocked}
                  value={globalLocation.isLocked ? globalLocation.id : locationId}
                  onChange={(e) => {
                    if (globalLocation.isLocked) return;
                    userChoseLocationRef.current = Boolean(e.target.value);
                    setAutoLocationHint("");
                    setLocationId(e.target.value);
                  }}
                  style={{ flex: 1, minWidth: 0 }}
                >
                  {locations.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {formatLocationOptionLabel(loc)}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="secondary"
                  onClick={handleUseGps}
                  disabled={globalLocation.isLocked || detectingGps}
                  title="Detect nearest location via GPS"
                  style={{ padding: "8px 10px", flexShrink: 0 }}
                >
                  <LocateFixed size={15} />
                </button>
              </div>
              {autoLocationHint && <small className="location-auto-hint">{autoLocationHint}</small>}
            </label>

            <label>
              Category
              <select
                value={categoryId}
                onChange={(e) => {
                  setCategoryId(e.target.value);
                  setItemId("");
                  setUnitId("");
                }}
              >
                <option value="">Select category</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>

            <label>
              Item
              <select
                value={itemId}
                disabled={!categoryId}
                onChange={(e) => {
                  setItemId(e.target.value);
                  setUnitId("");
                }}
              >
                <option value="">Select item</option>
                {items.map((it) => (
                  <option key={it.id} value={it.id}>
                    {it.name}
                  </option>
                ))}
              </select>
            </label>

            <label>
              Unit
              <select value={unitId} onChange={(e) => setUnitId(e.target.value)}>
                <option value="">Select unit</option>
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        ) : null}
      </section>

      {error ? <div className="error-banner">{error}</div> : null}

      {!categoryId || !itemId || !unitId ? (
        <div className="empty-card">
          Select a category, item, and unit to see weekly order usage.
        </div>
      ) : loading && !data ? (
        <div className="empty-card">Calculating weekly order usage…</div>
      ) : data && chartData.length ? (
        <OrderFrequencyResults
          data={data}
          summary={summary}
          chartData={chartData}
          primaryColor={primaryColor}
        />
      ) : (
        <div className="empty-card">
          No purchased marketing list orders found for {data?.itemName || "this item"} in{" "}
          {data?.locationName || "selected location"} with a convertible {data?.unitName || "unit"}.
        </div>
      )}
    </div>
  );
}
