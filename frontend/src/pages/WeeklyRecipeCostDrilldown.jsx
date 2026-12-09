import React, { useMemo, useRef, useState } from "react";
import { ArrowLeft, CalendarDays, Filter } from "lucide-react";
import { useStickyFilterBanner } from "../hooks/useStickyFilterBanner";
import { formatDateKolkata } from "../utils/dates";

const WEEKLY_RECIPE_COST_DRILLDOWN_KEY = "weekly_recipe_cost_drilldown_v1";

function readDrilldownPayload() {
  try {
    const raw = sessionStorage.getItem(WEEKLY_RECIPE_COST_DRILLDOWN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && parsed.week ? parsed : null;
  } catch {
    return null;
  }
}

export default function WeeklyRecipeCostDrilldown({ navigate }) {
  const [payload] = useState(() => readDrilldownPayload());
  const [activeTab, setActiveTab] = useState("recipes");

  const headerAnchorRef = useRef(null);
  const { stickyHeaderOffset, showFloatingBanner } = useStickyFilterBanner(headerAnchorRef, [
    Boolean(payload),
    activeTab,
  ]);

  const week = payload?.week || null;
  const filters = payload?.filters || {};

  const filterChips = useMemo(() => {
    if (!week) return [];
    const chips = [
      {
        label: "Week",
        value: `${formatDateKolkata(week.weekStart)} – ${formatDateKolkata(week.weekEnd)}`,
      },
      {
        label: "Location",
        value: filters.locationName || "All locations",
      },
      {
        label: "Range",
        value: `${filters.fromDate ? formatDateKolkata(filters.fromDate) : "Any"} – ${filters.toDate ? formatDateKolkata(filters.toDate) : "Any"}`,
      },
    ];
    if (String(filters.search || "").trim()) {
      chips.push({ label: "Search", value: String(filters.search).trim() });
    }
    return chips;
  }, [week, filters]);

  const stickyFilterText = useMemo(() => {
    if (!week) return "";
    return [
      ...filterChips.map((c) => `${c.label}: ${c.value}`),
      `Total: ₹${Number(week.totalWeekCost || 0).toFixed(2)}`,
    ].join(" · ");
  }, [filterChips, week]);

  return (
    <section>
      {showFloatingBanner && stickyFilterText ? (
        <div className="report-sticky-filter-banner" style={{ top: `${stickyHeaderOffset}px` }}>
          <Filter size={15} />
          <span>{stickyFilterText}</span>
        </div>
      ) : null}

      <div className="page-heading">
        <div>
          <button
            className="secondary dashboard-back-button"
            type="button"
            onClick={() => navigate("/weekly-recipe-cost")}
          >
            <ArrowLeft size={17} />
            Back to Weekly Recipe Cost
          </button>

          <h1>Weekly Recipe Cost Drilldown</h1>
          <p>
            {week
              ? `Cost per recipe and diet timing for ${formatDateKolkata(week.weekStart)} – ${formatDateKolkata(week.weekEnd)}.`
              : "Cost per recipe and diet timing breakdown."}
          </p>
        </div>
      </div>

      {week ? (
        <>
          <div className="card" ref={headerAnchorRef} style={{ marginBottom: "14px" }}>
            <div className="card-title" style={{ marginBottom: "10px" }}>
              <strong style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                <Filter size={16} />
                Filters
              </strong>
              <span>
                Week Total: <strong>₹{Number(week.totalWeekCost || 0).toFixed(2)}</strong> ·{" "}
                {week.weekDayDivisor || 7} {(week.weekDayDivisor || 7) === 1 ? "day" : "days"}
              </span>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
              {filterChips.map((chip, idx) => (
                <span className="chip" key={`filter-${idx}`}>
                  <strong>{chip.label}:</strong>&nbsp;{chip.value}
                </span>
              ))}
            </div>
          </div>

          <div className="card">
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: "10px",
                alignItems: "center",
                justifyContent: "space-between",
                marginBottom: "12px",
              }}
            >
              <div className="section-title" style={{ marginBottom: 0 }}>
                <CalendarDays size={17} />
                {activeTab === "recipes" ? "Cost per Recipe & Diet Timing" : "Daily Breakdown"}
              </div>
              <div className="inventory-tab-bar" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "recipes"}
                  className={`inventory-tab-btn${activeTab === "recipes" ? " is-active" : ""}`}
                  onClick={() => setActiveTab("recipes")}
                >
                  Cost per Recipe &amp; Diet Timing
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "daily"}
                  className={`inventory-tab-btn${activeTab === "daily" ? " is-active" : ""}`}
                  onClick={() => setActiveTab("daily")}
                >
                  Daily Breakdown
                </button>
              </div>
            </div>

            {activeTab === "recipes" ? (
              (week.recipeTimings || []).length ? (
                <div className="table-scroll">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Diet Timing</th>
                        <th>Recipe</th>
                        <th className="number-cell">Planned</th>
                        <th className="number-cell">Cost / Meal</th>
                        <th className="number-cell">Week Total</th>
                        <th className="number-cell">Avg / Day</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(week.recipeTimings || []).map((item, idx) => (
                        <tr key={`${item.meal}-${item.recipeName}-${idx}`}>
                          <td>
                            <span className="chip">{item.meal}</span>
                          </td>
                          <td>
                            <strong>{item.recipeName}</strong>
                          </td>
                          <td className="number-cell">{item.occurrences}×</td>
                          <td className="number-cell">
                            {item.priced && item.unitCost != null
                              ? `₹${Number(item.unitCost).toFixed(2)}`
                              : "Unpriced"}
                          </td>
                          <td className="number-cell">
                            <strong>₹{Number(item.totalCost || 0).toFixed(2)}</strong>
                          </td>
                          <td className="number-cell">
                            <strong style={{ color: "var(--primary, #1769aa)" }}>
                              ₹{Number(item.avgCost || 0).toFixed(2)}
                            </strong>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="empty-card">No recipes planned for this week.</div>
              )
            ) : (
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th className="number-cell">Breakfast</th>
                      <th className="number-cell">Lunch</th>
                      <th className="number-cell">Evening Snacks</th>
                      <th className="number-cell">Dinner</th>
                      <th className="number-cell">Priced / Planned</th>
                      <th className="number-cell">Day Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(week.days || []).map((d) => (
                      <tr key={d.date}>
                        <td>{formatDateKolkata(d.date)}</td>
                        <td className="number-cell">
                          <strong style={{ color: "var(--dashboard-series-1, #2563eb)" }}>
                            ₹{Number(d.breakfastCost || 0).toFixed(2)}
                          </strong>
                        </td>
                        <td className="number-cell">
                          <strong style={{ color: "var(--dashboard-series-2, #16a34a)" }}>
                            ₹{Number(d.lunchCost || 0).toFixed(2)}
                          </strong>
                        </td>
                        <td className="number-cell">
                          <strong style={{ color: "var(--dashboard-series-3, #d97706)" }}>
                            ₹{Number(d.eveningSnacksCost || 0).toFixed(2)}
                          </strong>
                        </td>
                        <td className="number-cell">
                          <strong style={{ color: "var(--dashboard-series-4, #9333ea)" }}>
                            ₹{Number(d.dinnerCost || 0).toFixed(2)}
                          </strong>
                        </td>
                        <td className="number-cell">
                          {d.pricedRecipes} / {d.totalRecipes}
                        </td>
                        <td className="number-cell">
                          <strong style={{ color: "var(--primary, #1769aa)" }}>
                            ₹{Number(d.totalCost || 0).toFixed(2)}
                          </strong>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="empty-card">
          No week selected. Go back to Weekly Recipe Cost and click any week row or drilldown button.
        </div>
      )}
    </section>
  );
}
