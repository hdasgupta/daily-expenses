/**
 * @file backend/src/services/weeklyRecipeCost/recipeCostBucketing.js
 * @description Aggregates daily recipe cost rows into daily/weekly/monthly/yearly summary buckets.
 */

import { todayIso } from "../../utils/dates.js";
import { countDaysInclusive, getPeriodBounds } from "./recipeCostHelpers.js";

export function buildPeriodCostSummary({ dayMap, cleanPeriod, specialMapping, cleanFrom = "" }) {
  // Group days into daily / weekly / monthly / yearly buckets
  const weekMap = new Map();
  for (const dayObj of dayMap.values()) {
    const { periodKey, periodStart, periodEnd, periodLabel } = getPeriodBounds(
      dayObj.date,
      cleanPeriod,
    );
    if (!weekMap.has(periodKey)) {
      weekMap.set(periodKey, {
        periodKey,
        periodStart,
        periodEnd,
        periodLabel,
        weekStart: periodStart,
        weekEnd: periodEnd,
        weekLabel: periodLabel,
        totalWeekCost: 0,
        breakfastWeekCost: 0,
        lunchWeekCost: 0,
        eveningSnacksWeekCost: 0,
        dinnerWeekCost: 0,
        activeDays: 0,
        pricedDays: 0,
        totalRecipes: 0,
        pricedRecipes: 0,
        days: [],
      });
    }
    const wk = weekMap.get(periodKey);
    const roundedDayCost = Math.round(dayObj.totalCost * 100) / 100;
    wk.totalWeekCost += roundedDayCost;
    wk.breakfastWeekCost += Math.round(dayObj.breakfastCost * 100) / 100;
    wk.lunchWeekCost += Math.round(dayObj.lunchCost * 100) / 100;
    wk.eveningSnacksWeekCost += Math.round(dayObj.eveningSnacksCost * 100) / 100;
    wk.dinnerWeekCost += Math.round(dayObj.dinnerCost * 100) / 100;
    wk.activeDays += 1;
    if (dayObj.pricedRecipes > 0) {
      wk.pricedDays += 1;
    }
    wk.totalRecipes += dayObj.totalRecipes;
    wk.pricedRecipes += dayObj.pricedRecipes;
    wk.days.push({
      ...dayObj,
      totalCost: roundedDayCost,
    });
  }

  const weeks = Array.from(weekMap.values())
    .sort((a, b) => b.weekStart.localeCompare(a.weekStart))
    .map((wk) => {
      const totalWeekCost = Math.round(wk.totalWeekCost * 100) / 100;
      const avgDailyCost =
        wk.pricedDays > 0 ? Math.round((totalWeekCost / wk.pricedDays) * 100) / 100 : 0;
      const avgActiveDayCost =
        wk.activeDays > 0 ? Math.round((totalWeekCost / wk.activeDays) * 100) / 100 : 0;
      const today = todayIso();
      const maxEntryDate = wk.days.reduce((max, d) => (d.date > max ? d.date : max), wk.weekStart);
      const effectiveStart = cleanFrom && cleanFrom > wk.weekStart ? cleanFrom : wk.weekStart;
      const upperBound = maxEntryDate > today ? maxEntryDate : today;
      let effectiveEnd = wk.weekEnd < upperBound ? wk.weekEnd : upperBound;
      if (cleanTo && cleanTo < effectiveEnd) {
        effectiveEnd = cleanTo;
      }
      const weekDayDivisor =
        cleanPeriod === "daily"
          ? 1
          : effectiveEnd >= effectiveStart
            ? countDaysInclusive(effectiveStart, effectiveEnd)
            : Math.max(1, wk.activeDays || 1);

      const avgBreakfastCost = Math.round((wk.breakfastWeekCost / weekDayDivisor) * 100) / 100;
      const avgLunchCost = Math.round((wk.lunchWeekCost / weekDayDivisor) * 100) / 100;
      const avgEveningSnacksCost =
        Math.round((wk.eveningSnacksWeekCost / weekDayDivisor) * 100) / 100;
      const avgDinnerCost = Math.round((wk.dinnerWeekCost / weekDayDivisor) * 100) / 100;
      const mealOrder = new Map([
        ["Breakfast", 0],
        ["Lunch", 1],
        ["Evening Snacks", 2],
        ["Dinner", 3],
      ]);
      const recipeTimingMap = new Map();
      for (const dayObj of wk.days || []) {
        for (const rec of dayObj.recipes || []) {
          const mapKey = `${rec.meal}::${rec.recipeKey || rec.recipeName.toLowerCase()}`;
          if (!recipeTimingMap.has(mapKey)) {
            recipeTimingMap.set(mapKey, {
              meal: rec.meal,
              recipeName: rec.recipeName,
              occurrences: 0,
              pricedOccurrences: 0,
              unitCost: rec.priced ? rec.cost : null,
              totalCost: 0,
              priced: rec.priced,
            });
          }
          const entry = recipeTimingMap.get(mapKey);
          entry.occurrences += 1;
          if (rec.priced) {
            entry.priced = true;
            entry.pricedOccurrences += 1;
            entry.unitCost = rec.cost;
            entry.totalCost += rec.cost;
          }
        }
      }
      const recipeTimings = Array.from(recipeTimingMap.values())
        .map((entry) => {
          const totalCostRounded = Math.round(entry.totalCost * 100) / 100;
          return {
            ...entry,
            totalCost: totalCostRounded,
            avgCost:
              entry.occurrences > 0
                ? Math.round((totalCostRounded / entry.occurrences) * 100) / 100
                : 0,
          };
        })
        .sort((a, b) => {
          const ma = mealOrder.has(a.meal) ? mealOrder.get(a.meal) : 99;
          const mb = mealOrder.has(b.meal) ? mealOrder.get(b.meal) : 99;
          if (ma !== mb) return ma - mb;
          if (b.totalCost !== a.totalCost) return b.totalCost - a.totalCost;
          return a.recipeName.localeCompare(b.recipeName);
        });

      return {
        ...wk,
        totalWeekCost,
        avgDailyCost,
        avgActiveDayCost,
        weekDayDivisor,
        avgBreakfastCost,
        avgLunchCost,
        avgEveningSnacksCost,
        avgDinnerCost,
        recipeTimings,
      };
    });

  const totalCost = Math.round(weeks.reduce((sum, w) => sum + w.totalWeekCost, 0) * 100) / 100;
  const totalPricedDays = weeks.reduce((sum, w) => sum + w.pricedDays, 0);
  const overallAvgDailyCost =
    totalPricedDays > 0 ? Math.round((totalCost / totalPricedDays) * 100) / 100 : 0;
  const latestWeek = weeks.length ? weeks[0] : null;

  return {
    period: cleanPeriod,
    periods: weeks,
    weeks,
    specialMapping,
    summary: {
      totalWeeks: weeks.length,
      totalPricedDays,
      totalCost,
      overallAvgDailyCost,
      latestWeekAvgDailyCost: latestWeek ? latestWeek.avgDailyCost : 0,
      latestWeekLabel: latestWeek ? latestWeek.weekLabel : "",
    },
  };
}
