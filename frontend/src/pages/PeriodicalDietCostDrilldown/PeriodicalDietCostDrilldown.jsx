/**
 * @file frontend/src/pages/PeriodicalDietCostDrilldown/PeriodicalDietCostDrilldown.jsx
 * @description React page component for Weekly Recipe Cost Drilldown.
 * @exports PeriodicalDietCostDrilldown
 */

import React, { useMemo, useRef, useState } from "react";
import { ArrowLeft, CalendarDays, Filter } from "lucide-react";
import Pagination from "../../components/Pagination/Pagination";
import { usePagination } from "../../hooks/usePagination";
import { useStickyFilterBanner } from "../../hooks/useStickyFilterBanner";
import { useSwipePagination } from "../../hooks/useSwipePagination";
import { formatDateKolkata } from "../../utils/dates";

import {
  MEAL_ORDER,
  WEEKLY_RECIPE_COST_DRILLDOWN_KEY,
  readDrilldownPayload,
  readDrilldownUiState,
} from "./drilldownHelpers";
import DrilldownTabsCard from "./DrilldownTabsCard";

export default function PeriodicalDietCostDrilldown({ navigate, user }) {
  const [payload] = useState(() => readDrilldownPayload(user?.id));
  const [initialUi] = useState(() => readDrilldownUiState(user?.id));
  const [activeTab, setActiveTab] = useState(initialUi.activeTab);

  const recipesPagination = usePagination(
    "weekly-recipe-cost-drilldown-recipes-v2",
    "occurrences",
    "desc",
  );
  const dailyPagination = usePagination("weekly-recipe-cost-drilldown-daily", "date", "asc");
  const [recipesPage, setRecipesPage] = useState(initialUi.recipesPage);
  const [dailyPage, setDailyPage] = useState(initialUi.dailyPage);

  React.useEffect(() => {
    try {
      localStorage.setItem(
        `weekly_recipe_cost_drilldown_ui_v1:${user?.id || "anon"}`,
        JSON.stringify({ activeTab, recipesPage, dailyPage }),
      );
      sessionStorage.setItem("weekly_recipe_cost_drilldown_tab_v1", activeTab);
      sessionStorage.setItem("weekly_recipe_cost_drilldown_recipes_page_v1", String(recipesPage));
      sessionStorage.setItem("weekly_recipe_cost_drilldown_daily_page_v1", String(dailyPage));
    } catch {
      // ignore storage errors
    }
  }, [user?.id, activeTab, recipesPage, dailyPage]);

  const headerAnchorRef = useRef(null);
  const { stickyHeaderOffset, showFloatingBanner } = useStickyFilterBanner(headerAnchorRef, [
    Boolean(payload),
    activeTab,
  ]);

  const period = ["daily", "weekly", "monthly", "yearly"].includes(payload?.period)
    ? payload.period
    : "weekly";
  const periodTitleMap = {
    daily: "Daily Diet Cost",
    weekly: "Weekly Diet Cost",
    monthly: "Monthly Diet Cost",
    yearly: "Yearly Diet Cost",
  };
  const periodLabelMap = {
    daily: "Date",
    weekly: "Week",
    monthly: "Month",
    yearly: "Year",
  };
  const week = payload?.week || null;
  const filters = payload?.filters || {};
  const mealFilter = String(payload?.mealFilter || filters?.meal || "").trim();

  const filteredAndSortedRecipes = useMemo(() => {
    const rawList = Array.isArray(week?.recipeTimings) ? week.recipeTimings : [];
    let list;
    if (mealFilter) {
      list = rawList
        .filter((item) => item.meal === mealFilter)
        .map((item) => ({
          ...item,
          meals: item.meal ? [item.meal] : [],
        }));
    } else {
      const grouped = new Map();
      for (const item of rawList) {
        const key = String(item.recipeName || "")
          .trim()
          .toLowerCase();
        if (!grouped.has(key)) {
          grouped.set(key, {
            recipeName: item.recipeName,
            meals: [],
            occurrences: 0,
            pricedOccurrences: 0,
            unitCost: item.priced ? item.unitCost : null,
            totalCost: 0,
            priced: Boolean(item.priced),
          });
        }
        const entry = grouped.get(key);
        if (item.meal && !entry.meals.includes(item.meal)) {
          entry.meals.push(item.meal);
        }
        entry.occurrences += Number(item.occurrences || 0);
        entry.pricedOccurrences += Number(item.pricedOccurrences || 0);
        entry.totalCost += Number(item.totalCost || 0);
        if (item.priced) {
          entry.priced = true;
          if (item.unitCost != null) entry.unitCost = item.unitCost;
        }
      }
      list = Array.from(grouped.values()).map((entry) => {
        entry.meals.sort((a, b) => {
          const ma = MEAL_ORDER.has(a) ? MEAL_ORDER.get(a) : 99;
          const mb = MEAL_ORDER.has(b) ? MEAL_ORDER.get(b) : 99;
          return ma - mb;
        });
        return {
          ...entry,
          meal: entry.meals[0] || "",
          totalCost: Math.round(entry.totalCost * 100) / 100,
        };
      });
    }
    const search = String(recipesPagination.search || "")
      .trim()
      .toLowerCase();
    const filtered = search
      ? list.filter(
          (item) =>
            (item.meals || []).some((m) => String(m).toLowerCase().includes(search)) ||
            String(item.recipeName || "")
              .toLowerCase()
              .includes(search),
        )
      : list;
    const col = recipesPagination.sortColumn || "occurrences";
    const dir = recipesPagination.sortDirection === "desc" ? -1 : 1;
    return [...filtered].sort((a, b) => {
      if (col === "recipeName") {
        return String(a.recipeName || "").localeCompare(String(b.recipeName || "")) * dir;
      }
      if (col === "occurrences") {
        const diff = (a.occurrences || 0) - (b.occurrences || 0);
        if (diff !== 0) return diff * dir;
        return String(a.recipeName || "").localeCompare(String(b.recipeName || ""));
      }
      if (col === "unitCost") return ((a.unitCost || 0) - (b.unitCost || 0)) * dir;
      if (col === "totalCost") return ((a.totalCost || 0) - (b.totalCost || 0)) * dir;
      if (col === "avgCost") {
        const avgA =
          Number(a.occurrences || 0) > 0 ? Number(a.totalCost || 0) / Number(a.occurrences) : 0;
        const avgB =
          Number(b.occurrences || 0) > 0 ? Number(b.totalCost || 0) / Number(b.occurrences) : 0;
        return (avgA - avgB) * dir;
      }
      const ma = MEAL_ORDER.has(a.meal) ? MEAL_ORDER.get(a.meal) : 99;
      const mb = MEAL_ORDER.has(b.meal) ? MEAL_ORDER.get(b.meal) : 99;
      if (ma !== mb) return (ma - mb) * dir;
      return String(a.recipeName || "").localeCompare(String(b.recipeName || "")) * dir;
    });
  }, [
    week?.recipeTimings,
    mealFilter,
    recipesPagination.search,
    recipesPagination.sortColumn,
    recipesPagination.sortDirection,
  ]);

  const recipesPageCount = Math.max(
    1,
    Math.ceil(filteredAndSortedRecipes.length / Math.max(1, recipesPagination.pageSize || 10)),
  );
  const safeRecipesPage = Math.min(recipesPage, recipesPageCount);
  const visibleRecipes = useMemo(() => {
    const size = Math.max(1, recipesPagination.pageSize || 10);
    const start = (safeRecipesPage - 1) * size;
    return filteredAndSortedRecipes.slice(start, start + size);
  }, [filteredAndSortedRecipes, safeRecipesPage, recipesPagination.pageSize]);

  const filteredAndSortedDays = useMemo(() => {
    const list = Array.isArray(week?.days) ? week.days : [];
    const search = String(dailyPagination.search || "")
      .trim()
      .toLowerCase();
    const filtered = search
      ? list.filter(
          (d) =>
            String(d.date || "")
              .toLowerCase()
              .includes(search) || formatDateKolkata(d.date).toLowerCase().includes(search),
        )
      : list;
    const col = dailyPagination.sortColumn || "date";
    const dir = dailyPagination.sortDirection === "desc" ? -1 : 1;
    return [...filtered].sort((a, b) => {
      if (col === "breakfastCost") return ((a.breakfastCost || 0) - (b.breakfastCost || 0)) * dir;
      if (col === "lunchCost") return ((a.lunchCost || 0) - (b.lunchCost || 0)) * dir;
      if (col === "eveningSnacksCost") {
        return ((a.eveningSnacksCost || 0) - (b.eveningSnacksCost || 0)) * dir;
      }
      if (col === "dinnerCost") return ((a.dinnerCost || 0) - (b.dinnerCost || 0)) * dir;
      if (col === "totalCost") return ((a.totalCost || 0) - (b.totalCost || 0)) * dir;
      return String(a.date || "").localeCompare(String(b.date || "")) * dir;
    });
  }, [
    week?.days,
    dailyPagination.search,
    dailyPagination.sortColumn,
    dailyPagination.sortDirection,
  ]);

  const dailyPageCount = Math.max(
    1,
    Math.ceil(filteredAndSortedDays.length / Math.max(1, dailyPagination.pageSize || 10)),
  );
  const safeDailyPage = Math.min(dailyPage, dailyPageCount);
  const visibleDays = useMemo(() => {
    const size = Math.max(1, dailyPagination.pageSize || 10);
    const start = (safeDailyPage - 1) * size;
    return filteredAndSortedDays.slice(start, start + size);
  }, [filteredAndSortedDays, safeDailyPage, dailyPagination.pageSize]);

  const swipeProps = useSwipePagination({
    page: activeTab === "recipes" ? safeRecipesPage : safeDailyPage,
    total: activeTab === "recipes" ? filteredAndSortedRecipes.length : filteredAndSortedDays.length,
    pageSize: activeTab === "recipes" ? recipesPagination.pageSize : dailyPagination.pageSize,
    setPage: activeTab === "recipes" ? setRecipesPage : setDailyPage,
    disabled: !week,
  });

  const filterChips = useMemo(() => {
    if (!week) return [];
    const formatDrilldownPeriod = () => {
      if (period === "daily") return formatDateKolkata(week.weekStart || week.periodStart);
      if (period === "monthly") {
        const [y, m] = String(week.weekStart || week.periodStart || "")
          .split("-")
          .map(Number);
        if (y && m) {
          return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-IN", {
            month: "short",
            year: "numeric",
            timeZone: "UTC",
          });
        }
        return String(week.periodKey || week.weekLabel || "");
      }
      if (period === "yearly") {
        return String(week.periodKey || String(week.weekStart || "").slice(0, 4));
      }
      return `${formatDateKolkata(week.weekStart)} – ${formatDateKolkata(week.weekEnd)}`;
    };
    const chips = [
      {
        label: periodLabelMap[period] || "Week",
        value: formatDrilldownPeriod(),
      },
      {
        label: "Location",
        value: filters.locationName || "All locations",
      },
    ];
    chips.push({
      label: "Diet Timing",
      value: mealFilter || "All",
    });
    if (String(filters.search || "").trim()) {
      chips.push({ label: "Search", value: String(filters.search).trim() });
    }
    return chips;
  }, [week, filters, mealFilter, period]);

  const stickyFilterText = useMemo(() => {
    if (!week) return "";
    return [
      ...filterChips.map((c) => `${c.label}: ${c.value}`),
      `Total: ₹${Number(week.totalWeekCost || 0).toFixed(2)}`,
    ].join(" · ");
  }, [filterChips, week]);

  const recipesSortOptions = [
    { value: "meal", label: "Diet Timing" },
    { value: "recipeName", label: "Recipe" },
    { value: "occurrences", label: "Planned" },
    { value: "unitCost", label: "Cost / Meal" },
    { value: "totalCost", label: "Week Total" },
    { value: "avgCost", label: "Avg / Day" },
  ];

  const dailySortOptions = [
    { value: "date", label: "Date" },
    { value: "breakfastCost", label: "Breakfast" },
    { value: "lunchCost", label: "Lunch" },
    { value: "eveningSnacksCost", label: "Evening Snacks" },
    { value: "dinnerCost", label: "Dinner" },
    { value: "totalCost", label: "Day Total" },
  ];

  return (
    <section
      style={swipeProps.style}
      onTouchStart={swipeProps.onTouchStart}
      onTouchEnd={swipeProps.onTouchEnd}
    >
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
            onClick={() => navigate(`/recipe-cost/${period}`)}
          >
            <ArrowLeft size={17} />
            Back to {periodTitleMap[period] || "Weekly Diet Cost"}
          </button>

          <h1>{periodTitleMap[period] || "Weekly Diet Cost"} Drilldown</h1>
          <p>
            {week
              ? `Cost per recipe${mealFilter ? ` (${mealFilter})` : " and diet timing"} for ${formatDateKolkata(week.weekStart)} – ${formatDateKolkata(week.weekEnd)}.`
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

          <DrilldownTabsCard
            activeTab={activeTab}
            setActiveTab={setActiveTab}
            filteredAndSortedRecipes={filteredAndSortedRecipes}
            pagedRecipes={pagedRecipes}
            recipePage={recipePage}
            setRecipePage={setRecipePage}
            recipesPagination={recipesPagination}
            recipeSortOptions={recipeSortOptions}
            filteredAndSortedDays={filteredAndSortedDays}
            pagedDays={pagedDays}
            dailyPage={dailyPage}
            setDailyPage={setDailyPage}
            dailyPagination={dailyPagination}
            dailySortOptions={dailySortOptions}
            formatInr={formatInr}
            recipeSwipeProps={recipeSwipeProps}
            dailySwipeProps={dailySwipeProps}
          />
        </>
      ) : (
        <div className="empty-card">
          No week selected. Go back to Weekly Diet Cost and click any average cost value.
        </div>
      )}
    </section>
  );
}
