/**
 * @file frontend/src/pages/RecipeFrequency/RecipeFrequency.jsx
 * @description React page component for Recipe Frequency.
 * @exports RecipeFrequency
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
  STACK_COLORS,
  formatAmount,
  readCachedPrefs,
  writeCachedPrefs,
} from "./recipeFrequencyHelpers";
import RecipeFrequencyResults from "./RecipeFrequencyResults";
import { ChevronDown, ChevronRight, Filter, LocateFixed, RefreshCw, RotateCcw, Utensils } from "lucide-react";
import { api } from "../../lib/api";
import {
  describeAutoMatchReason,
  fetchLocationsWithGps,
  formatLocationOptionLabel,
  getCurrentGpsPosition,
  isValidCoordinates,
  pickBestLocation,
} from "../../lib/locationTracker";

export default function RecipeFrequency({ user }) {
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
  const [filtersCollapsed, setFiltersCollapsed] = useCollapsibleState("recipe-frequency", false);
  const filterCardRef = useRef(null);
  const { stickyHeaderOffset, showFloatingBanner } = useStickyFilterBanner(filterCardRef, [
    filtersCollapsed,
  ]);
  const [error, setError] = useState("");
  const prefsHydratedRef = useRef(false);
  const userChoseLocationRef = useRef(Boolean(initialCached?.locationId));
  const pendingRestoredItemIdRef = useRef(initialCached?.itemId || "");
  const saveTimerRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    prefsHydratedRef.current = false;
    Promise.all([
      fetchLocationsWithGps({ silent: true, fastInitial: true }).catch(() => ({ locations: [] })),
      api("/meta/categories", { silent: true }).catch(() => []),
      api("/meta/units", { silent: true }).catch(() => []),
      api("/recipe-frequency/preferences", { silent: true }).catch(() => ({ preferences: null })),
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
          const best =
            locBundle?.bestLocation || pickBestLocation(locs, locBundle?.coords)?.bestLocation;
          if (best?.id) {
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
        const best =
          locBundle?.bestLocation || pickBestLocation(locs, locBundle?.coords)?.bestLocation;
        if (best?.id) {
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
            const best = bundle?.bestLocation || pickBestLocation(locs, coords)?.bestLocation;
            if (best?.id) {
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

  useEffect(() => {
    let cancelled = false;
    if (!categoryId) {
      setItems([]);
      setItemId("");
      return undefined;
    }
    const qs = new URLSearchParams({ categoryId: String(categoryId) });
    if (locationId && /^\d+$/.test(String(locationId))) {
      qs.set("locationId", String(locationId));
    }
    api(`/recipe-frequency/items?${qs.toString()}`, { silent: true })
      .then(async (list) => {
        let arr = Array.isArray(list) ? list : [];
        if (!arr.length) {
          const fallback = await api(`/meta/items/${categoryId}`, { silent: true }).catch(() => []);
          arr = Array.isArray(fallback) ? fallback : [];
        }
        if (cancelled) return;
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
      .catch(async () => {
        const fallback = await api(`/meta/items/${categoryId}`, { silent: true }).catch(() => []);
        if (cancelled) return;
        const arr = Array.isArray(fallback) ? fallback : [];
        setItems(arr);
        if (!arr.some((it) => String(it.id) === String(itemId))) {
          setItemId("");
          setUnitId("");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [categoryId, locationId]);

  useEffect(() => {
    let cancelled = false;
    if (!itemId || unitId) return undefined;
    const qs = new URLSearchParams({ itemId: String(itemId) });
    if (locationId && /^\d+$/.test(String(locationId))) {
      qs.set("locationId", String(locationId));
    }
    if (categoryId) qs.set("categoryId", String(categoryId));
    api(`/price-trend/smart-unit?${qs.toString()}`, { silent: true })
      .then((res) => {
        if (cancelled) return;
        if (res?.unitId) {
          setUnitId(String(res.unitId));
        } else if (units.length) {
          setUnitId(String(units[0].id));
        }
      })
      .catch(() => {
        if (!cancelled && units.length) {
          setUnitId(String(units[0].id));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [itemId, categoryId, locationId, unitId, units]);

  useEffect(() => {
    if (!prefsHydratedRef.current) return undefined;
    const payload = { locationId, categoryId, itemId, unitId };
    writeCachedPrefs(user?.id, payload);
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      api("/recipe-frequency/preferences", {
        method: "PUT",
        body: JSON.stringify(payload),
        silent: true,
      }).catch(() => {});
    }, 300);
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [user?.id, locationId, categoryId, itemId, unitId]);

  const fetchRecipeFrequency = async () => {
    if (!categoryId || !itemId || !unitId) {
      setData(null);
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
      const res = await api(`/recipe-frequency?${qs.toString()}`, {
        silent: initialLoadedRef.current,
      });
      initialLoadedRef.current = true;
      setData(res);
    } catch (err) {
      setError(err.message || "Failed to load recipe frequency.");
      setData(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchRecipeFrequency();
  }, [locationId, categoryId, itemId, unitId]);

  const handleUseGps = async () => {
    setDetectingGps(true);
    try {
      const coords = await getCurrentGpsPosition({ timeout: 8000 });
      if (!isValidCoordinates(coords)) return;
      setCurrentCoords(coords);
      const bundle = await fetchLocationsWithGps({ coords, silent: true });
      const locs = Array.isArray(bundle?.locations) ? bundle.locations : [];
      if (locs.length) setLocations(locs);
      const best = bundle?.bestLocation || pickBestLocation(locs, coords)?.bestLocation;
      if (best?.id) {
        userChoseLocationRef.current = true;
        setLocationId(String(best.id));
        setAutoLocationHint(describeAutoMatchReason(best));
      }
    } finally {
      setDetectingGps(false);
    }
  };

  const handleReset = () => {
    userChoseLocationRef.current = false;
    setAutoLocationHint("");
    setLocationId("");
    setCategoryId("");
    setItemId("");
    setUnitId("");
    setData(null);
    setError("");
  };

  const recipes = useMemo(() => (Array.isArray(data?.recipes) ? data.recipes : []), [data]);
  const chartData = useMemo(() => {
    const weeks = Array.isArray(data?.weeks) ? data.weeks : [];
    return weeks.map((w) => {
      const row = { ...w };
      recipes.forEach((r, idx) => {
        row[`r_${idx}`] = Number(r.weeklyQuantities?.[w.weekStart] || 0);
      });
      return row;
    });
  }, [data, recipes]);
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
    <div className="page-stack">
      {showFloatingBanner ? (
        <div className="report-sticky-filter-banner" style={{ top: `${stickyHeaderOffset}px` }}>
          <Filter size={15} />
          <span>{stickyFilterSummaryText}</span>
        </div>
      ) : null}
      <div className="page-heading">
        <div>
          <h1 style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Utensils size={22} /> Ingredient Usage
          </h1>
          <p className="muted">
            Select an ingredient item to see recipes using it and weekly quantity over the last 4
            weeks (Sunday to Saturday).
          </p>
        </div>
        <div className="form-actions">
          <button
            type="button"
            className="secondary"
            disabled={loading || !categoryId || !itemId || !unitId}
            onClick={() => void fetchRecipeFrequency()}
            title="Refresh ingredient usage"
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
          Select a category, item, and unit to view recipe frequency and 4-week usage.
        </div>
      ) : loading && !data ? (
        <div className="empty-card">Calculating 4-week recipe usage…</div>
      ) : data ? (
        <RecipeFrequencyResults
          data={data}
          summary={summary}
          chartData={chartData}
          recipeKeys={recipeKeys}
          recipeSummaryRows={recipeSummaryRows}
        />
      ) : null}
    </div>
  );
}
