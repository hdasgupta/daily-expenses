/**
 * @file frontend/src/pages/MarketingVsRecipe/MvrDietPlanSection.jsx
 * @description Weekly Diet Plan matrix section with stock projection status badges.
 */

import React from "react";
import { ChevronRight, Utensils } from "lucide-react";
import { isSundayDate, todayKolkata } from "../../utils/dates";
import { MEALS, formatDayHeader } from "./mvrHelpers";

export default function MvrDietPlanSection({
  days,
  dietByDate,
  dietEntries,
  dietPanelCollapsed,
  dietTableWrapRef,
  handleDietTouchEnd,
  handleDietTouchStart,
  holidayByDate,
  loading,
  selectedLocationName,
  setDietPanelCollapsed,
  setSelectedRecipeModal,
  stockProjectionByEntryId,
}) {
  return (
        <section
          className="card mvr-panel"
          aria-label="Selected week diet chart"
          onTouchStart={handleDietTouchStart}
          onTouchEnd={handleDietTouchEnd}
        >
          <div
            className="mvr-panel-header"
            role="button"
            tabIndex={0}
            aria-expanded={!dietPanelCollapsed}
            style={{ cursor: "pointer" }}
            onClick={() => setDietPanelCollapsed((prev) => !prev)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                setDietPanelCollapsed((prev) => !prev);
              }
            }}
          >
            <div className="mvr-panel-title">
              <ChevronRight
                size={16}
                className={`sec-chevron${!dietPanelCollapsed ? " is-open" : ""}`}
              />
              <Utensils size={18} />
              <h2>Next 7 Days&apos; Diet Chart</h2>
              <span className="mvr-readonly-badge">Read Only</span>
            </div>
            <span className="mvr-count-pill">
              {dietEntries.length} {dietEntries.length === 1 ? "recipe" : "recipes"}
            </span>
          </div>
          <div
            className={`sec-collapse${!dietPanelCollapsed ? " is-open" : ""}`}
            aria-hidden={dietPanelCollapsed}
          >
            <div className="sec-collapse-inner">
              <div className="mvr-stock-legend">
                <span className="mvr-legend-item is-stock-green">All items in stock</span>
                <span className="mvr-legend-item is-stock-amber">Some items low/short</span>
                <span className="mvr-legend-item is-stock-red">All items insufficient</span>
                <span className="mvr-legend-item is-stock-blue">No stock-out data</span>
                <span className="mvr-legend-item is-stock-dark-grey">Stock-out recorded</span>
                <span className="mvr-legend-item is-stock-grey">Past</span>
              </div>

              {loading ? (
                <p className="muted">Loading diet chart…</p>
              ) : dietEntries.length === 0 ? (
                <p className="muted">
                  No diet chart recipes planned for {selectedLocationName} in this week.
                </p>
              ) : (
                <div className="mvr-table-wrap mvr-diet-table-wrap" ref={dietTableWrapRef}>
                  <table className="mvr-table mvr-diet-table">
                    <thead>
                      <tr>
                        <th className="mvr-diet-date-col">Date</th>
                        {MEALS.map((meal) => (
                          <th key={meal}>{meal}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {days.map((day) => {
                        const dayMeals = dietByDate[day] || {};
                        const isPastDay = day < todayKolkata();
                        const dayHoliday = holidayByDate.get(day) || null;
                        const isDaySun = isSundayDate(day);
                        const holidayLabel = dayHoliday
                          ? isDaySun
                            ? `Sunday · ${dayHoliday.name}`
                            : dayHoliday.name
                          : isDaySun
                            ? "Sunday"
                            : "";
                        return (
                          <tr
                            key={day}
                            data-date={day}
                            className={holidayLabel ? "holiday-table-row" : undefined}
                            title={holidayLabel || undefined}
                          >
                            <td className="mvr-diet-date-col" data-date={day}>
                              <div className="mvr-diet-date-wrap">
                                {holidayLabel ? (
                                  <span className="holiday-date-pill mvr-holiday-badge-rotated">
                                    {holidayLabel}
                                  </span>
                                ) : null}
                                <strong>{formatDayHeader(day)}</strong>
                              </div>
                            </td>
                            {MEALS.map((meal) => {
                              const entries = dayMeals[meal] || [];
                              return (
                                <td key={meal} className="mvr-diet-cell">
                                  {entries.length === 0 ? (
                                    <span className="muted">—</span>
                                  ) : (
                                    <div className="mvr-compact-recipes">
                                      {entries.map((entry) => {
                                        if (entry?.isOutsideFood || entry?.recipe?.isOutsideFood) {
                                          return (
                                            <span
                                              key={entry.id}
                                              className="mvr-compact-recipe-chip is-stock-grey"
                                              title="Outside Food"
                                            >
                                              {entry?.recipe?.name || "Outside Food"}
                                              <span className="outside-food-badge">Outside Food</span>
                                            </span>
                                          );
                                        }
                                        const proj = stockProjectionByEntryId[String(entry.id)];
                                        if (proj?.alreadyDeducted || proj?.status === "stock_out") {
                                          return (
                                            <button
                                              key={entry.id}
                                              type="button"
                                              className="mvr-compact-recipe-chip is-stock-dark-grey"
                                              title="Stock-out recorded — click to view stock-out list"
                                              onClick={() =>
                                                setSelectedRecipeModal({
                                                  recipeName:
                                                    entry?.recipe?.name || "Untitled Recipe",
                                                  date: day,
                                                  meal,
                                                  projection: proj,
                                                })
                                              }
                                            >
                                              {entry?.recipe?.name || "Untitled Recipe"}
                                            </button>
                                          );
                                        }
                                        if (isPastDay || proj?.status === "past") {
                                          return (
                                            <span
                                              key={entry.id}
                                              className="mvr-compact-recipe-chip is-stock-grey"
                                              title="Past date"
                                            >
                                              {entry?.recipe?.name || "Untitled Recipe"}
                                            </span>
                                          );
                                        }
                                        const hasStockOutData =
                                          proj &&
                                          proj.status !== "unknown" &&
                                          Array.isArray(proj.items) &&
                                          proj.items.length > 0;
                                        if (!hasStockOutData) {
                                          return (
                                            <span
                                              key={entry.id}
                                              className="mvr-compact-recipe-chip is-stock-blue"
                                              title="No probable stock-out data available"
                                            >
                                              {entry?.recipe?.name || "Untitled Recipe"}
                                            </span>
                                          );
                                        }
                                        const st = proj.status;
                                        const stClass =
                                          st === "green"
                                            ? "is-stock-green"
                                            : st === "amber"
                                              ? "is-stock-amber"
                                              : st === "red"
                                                ? "is-stock-red"
                                                : "is-stock-blue";
                                        let tip = "";
                                        if (proj.alreadyDeducted) {
                                          tip = "Stock out already deducted";
                                        } else if (st === "green") {
                                          tip = `All ${proj.totalCount} probable stock-out items available`;
                                        } else if (st === "amber" || st === "red") {
                                          const missing =
                                            Array.isArray(proj.insufficientItems) &&
                                            proj.insufficientItems.length
                                              ? ` (Low/Out: ${proj.insufficientItems.join(", ")})`
                                              : "";
                                          tip = `${proj.enoughCount} of ${proj.totalCount} probable stock-out items available${missing}`;
                                        }
                                        return (
                                          <button
                                            key={entry.id}
                                            type="button"
                                            className={`mvr-compact-recipe-chip ${stClass}`.trim()}
                                            title={tip || "Click to view probable stock-out items"}
                                            onClick={() =>
                                              setSelectedRecipeModal({
                                                recipeName:
                                                  entry?.recipe?.name || "Untitled Recipe",
                                                date: day,
                                                meal,
                                                projection: proj,
                                              })
                                            }
                                          >
                                            {entry?.recipe?.name || "Untitled Recipe"}
                                          </button>
                                        );
                                      })}
                                    </div>
                                  )}
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </section>
  );
}
