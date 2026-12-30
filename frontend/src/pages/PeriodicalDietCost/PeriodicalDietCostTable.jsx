/**
 * @file frontend/src/pages/PeriodicalDietCost/PeriodicalDietCostTable.jsx
 * @description Paginated period breakdown table for Periodical Diet Cost.
 */

import React from "react";
import { CalendarDays } from "lucide-react";
import Pagination from "../../components/Pagination/Pagination";
import { formatPeriodDisplay } from "./periodicalDietCostHelpers";

export default function PeriodicalDietCostTable({
  activePeriod,
  cfg,
  filteredAndSortedWeeks,
  loading,
  openWeekDrilldown,
  pagination,
  safePage,
  setPage,
  swipeProps,
  visibleWeeks,
}) {
  return (
      <div className="card">
        <div className="section-title">
          <CalendarDays size={17} />
          {cfg.tableTitle}
        </div>
        <Pagination
          page={safePage}
          setPage={setPage}
          total={filteredAndSortedWeeks.length}
          {...pagination}
          sortOptions={[
            { value: "weekStart", label: "Week" },
            { value: "avgDailyCost", label: "Avg Daily Cost" },
            { value: "avgBreakfastCost", label: "Avg Breakfast" },
            { value: "avgLunchCost", label: "Avg Lunch" },
            { value: "avgEveningSnacksCost", label: "Avg Evening Snacks" },
            { value: "avgDinnerCost", label: "Avg Dinner" },
            { value: "totalWeekCost", label: "Total Week Cost" },
            { value: "pricedDays", label: "Priced Days" },
          ]}
        />
        {visibleWeeks.length ? (
          <div
            className="table-scroll"
            style={{ overflowX: "auto", WebkitOverflowScrolling: "touch" }}
          >
            <table className="data-table weekly-recipe-cost-table">
              <thead>
                <tr>
                  <th>{cfg.periodColLabel}</th>
                  <th>Priced / Planned Days</th>
                  <th>Priced / Planned Recipes</th>
                  <th>Avg Breakfast</th>
                  <th>Avg Lunch</th>
                  <th>Avg Evening Snacks</th>
                  <th>Avg Dinner</th>
                  <th>{cfg.totalColLabel}</th>
                  <th>{cfg.avgColLabel}</th>
                </tr>
              </thead>
              <tbody ref={swipeProps.rowsRef}>
                {visibleWeeks.map((wk) => (
                  <tr key={wk.weekStart}>
                    <td>
                      <strong>{formatPeriodDisplay(wk, activePeriod)}</strong>
                    </td>
                    <td>
                      {wk.pricedDays} / {wk.activeDays}
                    </td>
                    <td>
                      {wk.pricedRecipes} / {wk.totalRecipes}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="table-link-button"
                        style={{ color: "var(--dashboard-series-1, #2563eb)", cursor: "pointer" }}
                        title="Drill down into Breakfast recipe costs"
                        onClick={() => openWeekDrilldown(wk, "Breakfast")}
                      >
                        ₹{Number(wk.avgBreakfastCost || 0).toFixed(2)}
                      </button>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="table-link-button"
                        style={{ color: "var(--dashboard-series-2, #16a34a)", cursor: "pointer" }}
                        title="Drill down into Lunch recipe costs"
                        onClick={() => openWeekDrilldown(wk, "Lunch")}
                      >
                        ₹{Number(wk.avgLunchCost || 0).toFixed(2)}
                      </button>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="table-link-button"
                        style={{ color: "var(--dashboard-series-3, #d97706)", cursor: "pointer" }}
                        title="Drill down into Evening Snacks recipe costs"
                        onClick={() => openWeekDrilldown(wk, "Evening Snacks")}
                      >
                        ₹{Number(wk.avgEveningSnacksCost || 0).toFixed(2)}
                      </button>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="table-link-button"
                        style={{ color: "var(--dashboard-series-4, #9333ea)", cursor: "pointer" }}
                        title="Drill down into Dinner recipe costs"
                        onClick={() => openWeekDrilldown(wk, "Dinner")}
                      >
                        ₹{Number(wk.avgDinnerCost || 0).toFixed(2)}
                      </button>
                    </td>
                    <td>
                      <strong style={{ color: "var(--dashboard-series-5, #0891b2)" }}>
                        ₹{Number(wk.totalWeekCost || 0).toFixed(2)}
                      </strong>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="table-link-button"
                        style={{ color: "var(--primary, #1769aa)", cursor: "pointer" }}
                        title="Drill down into all diet timing recipe costs"
                        onClick={() => openWeekDrilldown(wk, "")}
                      >
                        ₹{Number(wk.avgDailyCost || 0).toFixed(2)}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-card">
            {loading
              ? "Loading weekly recipe costs…"
              : "No Diet Chart data for the selected range."}
          </div>
        )}
        <Pagination
          page={safePage}
          setPage={setPage}
          total={filteredAndSortedWeeks.length}
          {...pagination}
          sortOptions={[
            { value: "weekStart", label: "Week" },
            { value: "avgDailyCost", label: "Avg Daily Cost" },
            { value: "avgBreakfastCost", label: "Avg Breakfast" },
            { value: "avgLunchCost", label: "Avg Lunch" },
            { value: "avgEveningSnacksCost", label: "Avg Evening Snacks" },
            { value: "avgDinnerCost", label: "Avg Dinner" },
            { value: "totalWeekCost", label: "Total Week Cost" },
            { value: "pricedDays", label: "Priced Days" },
          ]}
        />
      </div>
  );
}
