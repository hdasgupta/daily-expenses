import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  LocateFixed,
  MapPin,
  RefreshCw,
  ThumbsDown,
  ThumbsUp,
  Utensils,
} from "lucide-react";
import { api, showToast } from "../lib/api";
import {
  describeAutoMatchReason,
  fetchLocationsWithGps,
  formatLocationOptionLabel,
  getCurrentGpsPosition,
  isValidCoordinates,
  pickBestLocation,
  recordLocationSelection,
} from "../lib/locationTracker";
import { formatDateKolkata, shiftIsoDate, todayKolkata } from "../utils/dates";
import "./dietChart.css";

const MEALS = ["Breakfast", "Lunch", "Evening Snacks", "Dinner"];

function getSundayToSaturdayBounds(isoDate) {
  const clean = String(isoDate || "").slice(0, 10);
  const match = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const base = match
    ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
    : new Date();
  const dayOfWeek = base.getUTCDay(); // 0 = Sun ... 6 = Sat
  const weekStartDate = new Date(base.getTime() - dayOfWeek * 86400000);
  const weekEndDate = new Date(weekStartDate.getTime() + 6 * 86400000);
  const weekStart = weekStartDate.toISOString().slice(0, 10);
  const weekEnd = weekEndDate.toISOString().slice(0, 10);
  const days = [];
  for (let i = 0; i < 7; i += 1) {
    days.push(new Date(weekStartDate.getTime() + i * 86400000).toISOString().slice(0, 10));
  }
  return { weekStart, weekEnd, days };
}

function formatDayHeader(isoDate) {
  const match = String(isoDate || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return isoDate;
  const [, y, m, d] = match;
  return new Intl.DateTimeFormat("en-IN", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    timeZone: "Asia/Kolkata",
  }).format(new Date(Date.UTC(Number(y), Number(m) - 1, Number(d), 12)));
}

function formatCurrency(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return "—";
  return `₹${num.toFixed(2)}`;
}

export default function MarketingVsRecipe() {
  const [anchorDate, setAnchorDate] = useState(() => todayKolkata());
  const [locations, setLocations] = useState([]);
  const [locationId, setLocationId] = useState("");
  const [autoLocationHint, setAutoLocationHint] = useState("");
  const [currentCoords, setCurrentCoords] = useState(null);
  const [gpsDetecting, setGpsDetecting] = useState(false);
  const userChoseLocationRef = useRef(false);

  const [dietEntries, setDietEntries] = useState([]);
  const [marketingItems, setMarketingItems] = useState([]);
  const [recipeCategories, setRecipeCategories] = useState([]);
  const [loading, setLoading] = useState(false);

  const { weekStart, weekEnd, days } = useMemo(
    () => getSundayToSaturdayBounds(anchorDate),
    [anchorDate],
  );

  // Auto-select location via GPS on mount + background live GPS refinement
  useEffect(() => {
    let active = true;

    (async () => {
      try {
        const locBundle = await fetchLocationsWithGps({ silent: true, fastInitial: true });
        if (!active) return;
        const locList = Array.isArray(locBundle?.locations) ? locBundle.locations : [];
        setLocations(locList);
        if (isValidCoordinates(locBundle?.coords)) {
          setCurrentCoords(locBundle.coords);
        }
        if (!userChoseLocationRef.current && locBundle?.bestLocation) {
          setLocationId((prev) => prev || String(locBundle.bestLocation.id));
          setAutoLocationHint(describeAutoMatchReason(locBundle.bestLocation));
        }

        const liveCoords = await getCurrentGpsPosition({
          timeout: 4500,
          allowCacheFallback: false,
        });
        if (!active || !isValidCoordinates(liveCoords)) return;
        setCurrentCoords(liveCoords);

        const freshBundle = await fetchLocationsWithGps({
          coords: liveCoords,
          silent: true,
        });
        if (!active) return;
        const freshList = Array.isArray(freshBundle?.locations) ? freshBundle.locations : [];
        if (freshList.length) {
          setLocations(freshList);
          if (!userChoseLocationRef.current && freshBundle?.bestLocation) {
            setLocationId(String(freshBundle.bestLocation.id));
            setAutoLocationHint(describeAutoMatchReason(freshBundle.bestLocation));
          }
        }
      } catch {
        // Non-blocking GPS lookup
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  const refreshGpsLocation = async () => {
    setGpsDetecting(true);
    try {
      const coords = await getCurrentGpsPosition({
        timeout: 6000,
        enableHighAccuracy: true,
        allowCacheFallback: false,
      });
      if (!isValidCoordinates(coords)) {
        showToast("Unable to read live GPS coordinates", "error");
        return;
      }
      setCurrentCoords(coords);
      const bundle = await fetchLocationsWithGps({ coords, silent: true });
      const locList = Array.isArray(bundle?.locations) ? bundle.locations : [];
      if (locList.length) {
        setLocations(locList);
        const picked = bundle.bestLocation || pickBestLocation(locList, coords).bestLocation;
        if (picked) {
          userChoseLocationRef.current = false;
          setLocationId(String(picked.id));
          setAutoLocationHint(describeAutoMatchReason(picked));
        }
      }
    } catch {
      showToast("GPS refresh failed", "error");
    } finally {
      setGpsDetecting(false);
    }
  };

  const handleLocationChange = (nextVal) => {
    userChoseLocationRef.current = true;
    setLocationId(nextVal);
    if (!nextVal) {
      setAutoLocationHint("Showing all locations");
      return;
    }
    const loc = locations.find((l) => String(l.id) === String(nextVal));
    setAutoLocationHint(loc ? `Selected ${loc.name}` : "");
    void recordLocationSelection(nextVal, {
      coords: currentCoords,
      source: "marketing_vs_recipe",
    });
  };

  const loadComparisonData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        startDate: weekStart,
        endDate: weekEnd,
      });
      if (locationId) {
        qs.set("locationId", String(locationId));
        qs.set("strictLocation", "true");
      }

      const [chartRows, mktRows, recipeCatRows] = await Promise.all([
        api(`/food-chart?${qs.toString()}`, { silent: true }),
        api("/marketing-list", { silent: true }),
        api("/inventory/recipe-categories", { silent: true }),
      ]);

      setDietEntries(Array.isArray(chartRows) ? chartRows : []);
      setMarketingItems(Array.isArray(mktRows) ? mktRows : []);
      setRecipeCategories(Array.isArray(recipeCatRows) ? recipeCatRows : []);
    } catch (error) {
      showToast(error?.message || "Failed to load weekly comparison", "error");
    } finally {
      setLoading(false);
    }
  }, [weekStart, weekEnd, locationId]);

  useEffect(() => {
    void loadComparisonData();
  }, [loadComparisonData]);

  // Group diet chart entries by date -> meal
  const dietByDate = useMemo(() => {
    const map = {};
    for (const day of days) {
      map[day] = { Breakfast: [], Lunch: [], "Evening Snacks": [], Dinner: [] };
    }
    for (const entry of dietEntries) {
      const d = String(entry?.date || "").slice(0, 10);
      const m = MEALS.includes(entry?.meal) ? entry.meal : "Dinner";
      if (!map[d]) {
        map[d] = { Breakfast: [], Lunch: [], "Evening Snacks": [], Dinner: [] };
      }
      map[d][m].push(entry);
    }
    return map;
  }, [days, dietEntries]);

  const recipeCategoryIds = useMemo(() => {
    const ids = new Set();
    for (const cat of recipeCategories) {
      if (cat?.is_recipe_category) {
        ids.add(String(cat.id));
      }
    }
    return ids;
  }, [recipeCategories]);

  const recipeCategoryNames = useMemo(
    () =>
      recipeCategories
        .filter((cat) => cat?.is_recipe_category && cat?.name)
        .map((cat) => cat.name),
    [recipeCategories],
  );

  // Filter marketing items by selected week range, selected location, and Inventory Recipe Categories
  const filteredMarketingItems = useMemo(() => {
    return marketingItems
      .filter((item) => {
        const pDate = String(item?.purchase_date || "").slice(0, 10);
        if (!pDate || pDate < weekStart || pDate > weekEnd) return false;
        if (locationId && String(item?.location_id || "") !== String(locationId)) {
          return false;
        }
        if (!recipeCategoryIds.has(String(item?.category_id || ""))) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        const da = String(a?.purchase_date || "").slice(0, 10);
        const db = String(b?.purchase_date || "").slice(0, 10);
        if (da !== db) return da.localeCompare(db);
        return String(a?.item_name || a?.other_item || "").localeCompare(
          String(b?.item_name || b?.other_item || ""),
        );
      });
  }, [marketingItems, weekStart, weekEnd, locationId, recipeCategoryIds]);

  const marketingSummary = useMemo(() => {
    let totalApprox = 0;
    let purchasedCount = 0;
    let pendingCount = 0;
    for (const item of filteredMarketingItems) {
      const approx = Number(item?.approximate_cost);
      if (Number.isFinite(approx)) totalApprox += approx;
      if (String(item?.status || "").toLowerCase() === "purchased") {
        purchasedCount += 1;
      } else {
        pendingCount += 1;
      }
    }
    return {
      total: filteredMarketingItems.length,
      purchasedCount,
      pendingCount,
      totalApprox,
    };
  }, [filteredMarketingItems]);

  const selectedLocationName =
    locations.find((loc) => String(loc.id) === String(locationId))?.name || "All locations";

  return (
    <div className="diet-page mvr-page">
      <div className="card mvr-filter-card">
        <div className="mvr-header-row">
          <div>
            <h1 className="page-title" style={{ marginBottom: 4 }}>
              Marketing vs Recipe
            </h1>
            <p className="muted" style={{ margin: 0, fontSize: "0.9rem" }}>
              Read-only weekly comparison of planned Diet Chart recipes and Marketing List items
            </p>
          </div>
          <button
            type="button"
            className="secondary"
            onClick={() => void loadComparisonData()}
            disabled={loading}
            title="Refresh data"
          >
            <RefreshCw size={16} className={loading ? "spin" : ""} />
            <span>Refresh</span>
          </button>
        </div>

        <div className="mvr-controls-grid">
          <div className="mvr-control-group">
            <label htmlFor="mvr-location-select">
              <MapPin size={14} /> Location (Auto-selected by GPS)
            </label>
            <div className="mvr-location-row">
              <select
                id="mvr-location-select"
                value={locationId}
                onChange={(e) => handleLocationChange(e.target.value)}
              >
                <option value="">All locations</option>
                {locations.map((loc) => (
                  <option key={loc.id} value={String(loc.id)}>
                    {formatLocationOptionLabel(loc)}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="icon-button"
                onClick={() => void refreshGpsLocation()}
                disabled={gpsDetecting}
                title="Detect location via GPS"
                aria-label="Detect location via GPS"
              >
                <LocateFixed size={16} className={gpsDetecting ? "spin" : ""} />
              </button>
            </div>
            {autoLocationHint ? (
              <span className="mvr-hint muted">{autoLocationHint}</span>
            ) : null}
          </div>

          <div className="mvr-control-group">
            <label htmlFor="mvr-week-date">
              <Calendar size={14} /> Week Range (Sunday – Saturday)
            </label>
            <div className="mvr-week-nav">
              <button
                type="button"
                className="secondary"
                onClick={() => setAnchorDate((prev) => shiftIsoDate(prev, -7))}
                title="Previous week"
              >
                <ChevronLeft size={16} />
                <span>Prev</span>
              </button>
              <input
                id="mvr-week-date"
                type="date"
                value={anchorDate}
                onChange={(e) => {
                  if (e.target.value) setAnchorDate(e.target.value);
                }}
                aria-label="Select date in week"
              />
              <button
                type="button"
                className="secondary"
                onClick={() => setAnchorDate(todayKolkata())}
                title="Jump to current week"
              >
                This Week
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => setAnchorDate((prev) => shiftIsoDate(prev, 7))}
                title="Next week"
              >
                <span>Next</span>
                <ChevronRight size={16} />
              </button>
            </div>
            <span className="mvr-hint muted">
              Week: <strong>{formatDateKolkata(weekStart)}</strong> to{" "}
              <strong>{formatDateKolkata(weekEnd)}</strong> · {selectedLocationName}
            </span>
          </div>
        </div>
      </div>

      <div className="mvr-split-grid">
        {/* 1. Selected Week's Diet Chart (Read-Only) */}
        <section className="card mvr-panel" aria-label="Selected week diet chart">
          <div className="mvr-panel-header">
            <div className="mvr-panel-title">
              <Utensils size={18} />
              <h2>Selected Week&apos;s Diet Chart</h2>
              <span className="mvr-readonly-badge">Read Only</span>
            </div>
            <span className="mvr-count-pill">
              {dietEntries.length} {dietEntries.length === 1 ? "recipe" : "recipes"}
            </span>
          </div>

          {loading ? (
            <p className="muted">Loading diet chart…</p>
          ) : dietEntries.length === 0 ? (
            <p className="muted">
              No diet chart recipes planned for {selectedLocationName} in this week.
            </p>
          ) : (
            <div className="mvr-diet-days">
              {days.map((day) => {
                const dayMeals = dietByDate[day] || {};
                const dayCount = MEALS.reduce(
                  (acc, meal) => acc + (dayMeals[meal]?.length || 0),
                  0,
                );
                return (
                  <div key={day} className="mvr-day-card">
                    <div className="mvr-day-header">
                      <strong>{formatDayHeader(day)}</strong>
                      <span className="muted">
                        {dayCount} {dayCount === 1 ? "item" : "items"}
                      </span>
                    </div>
                    {dayCount === 0 ? (
                      <div className="mvr-empty-day muted">No recipes planned</div>
                    ) : (
                      <div className="mvr-meal-list">
                        {MEALS.map((meal) => {
                          const entries = dayMeals[meal] || [];
                          if (!entries.length) return null;
                          return (
                            <div key={meal} className="mvr-meal-group">
                              <div className="mvr-meal-label">{meal}</div>
                              <ul className="mvr-recipe-ul">
                                {entries.map((entry) => {
                                  const recipe = entry?.recipe || {};
                                  const fb = ["like", "dislike"].includes(recipe?.feedback)
                                    ? recipe.feedback
                                    : "none";
                                  return (
                                    <li key={entry.id} className="mvr-recipe-li">
                                      <div className="mvr-recipe-main">
                                        <strong>{recipe.name || "Untitled Recipe"}</strong>
                                        <span className="muted">
                                          {recipe.category ? `${recipe.category} · ` : ""}
                                          Serves {entry.servings ?? 1}
                                          {Number.isFinite(Number(recipe.approxRecipePrice))
                                            ? ` · ₹${Number(recipe.approxRecipePrice).toFixed(2)}`
                                            : ""}
                                        </span>
                                      </div>
                                      {fb !== "none" ? (
                                        <span
                                          className={`icon-button diet-recipe-feedback-btn is-food-chart-readonly ${
                                            fb === "like" ? "is-like" : "is-dislike"
                                          }`}
                                          title={fb === "like" ? "Liked" : "Disliked"}
                                          aria-label={fb === "like" ? "Liked" : "Disliked"}
                                        >
                                          {fb === "dislike" ? (
                                            <ThumbsDown size={14} strokeWidth={2.4} />
                                          ) : (
                                            <ThumbsUp size={14} strokeWidth={2.4} />
                                          )}
                                        </span>
                                      ) : null}
                                    </li>
                                  );
                                })}
                              </ul>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* 2. Selected Week's Marketing List (Read-Only) */}
        <section className="card mvr-panel" aria-label="Selected week marketing list">
          <div className="mvr-panel-header">
            <div className="mvr-panel-title">
              <ClipboardList size={18} />
              <h2>Selected Week&apos;s Marketing List</h2>
              <span className="mvr-readonly-badge">Read Only</span>
            </div>
            <span className="mvr-count-pill">
              {marketingSummary.total} {marketingSummary.total === 1 ? "item" : "items"}
            </span>
          </div>

          <div className="mvr-mkt-summary">
            <span>
              Pending: <strong>{marketingSummary.pendingCount}</strong>
            </span>
            <span>
              Purchased: <strong>{marketingSummary.purchasedCount}</strong>
            </span>
            <span>
              Approx Total: <strong>{formatCurrency(marketingSummary.totalApprox)}</strong>
            </span>
          </div>
          {recipeCategoryNames.length > 0 ? (
            <div className="mvr-hint muted">
              Recipe Categories: {recipeCategoryNames.join(", ")}
            </div>
          ) : !loading ? (
            <div className="mvr-hint muted">
              No recipe categories selected in Inventory.
            </div>
          ) : null}

          {loading ? (
            <p className="muted">Loading marketing list…</p>
          ) : filteredMarketingItems.length === 0 ? (
            <p className="muted">
              No marketing list items for {selectedLocationName} in this week.
            </p>
          ) : (
            <div className="mvr-table-wrap">
              <table className="mvr-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Item</th>
                    <th>Qty</th>
                    <th>Approx</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredMarketingItems.map((item) => {
                    const isPurchased =
                      String(item?.status || "").toLowerCase() === "purchased";
                    const itemName = item?.item_name || item?.other_item || "Item";
                    const qtyText = [item?.quantity, item?.unit_name]
                      .filter((v) => v !== null && v !== undefined && v !== "")
                      .join(" ");
                    return (
                      <tr key={item.id}>
                        <td>{formatDateKolkata(item.purchase_date)}</td>
                        <td>
                          <div className="mvr-mkt-item-cell">
                            <strong>{itemName}</strong>
                            <span className="muted">
                              {[item?.category_name, item?.location_name]
                                .filter(Boolean)
                                .join(" · ")}
                            </span>
                          </div>
                        </td>
                        <td>{qtyText || "—"}</td>
                        <td>{formatCurrency(item?.approximate_cost)}</td>
                        <td>
                          <span
                            className={`mvr-status-pill ${
                              isPurchased ? "is-purchased" : "is-pending"
                            }`}
                          >
                            {isPurchased ? "Purchased" : "Pending"}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
