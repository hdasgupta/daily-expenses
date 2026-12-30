/**
 * @file frontend/src/pages/PeriodicalDietCostDrilldown/drilldownHelpers.js
 * @description Session/storage helpers and meal ordering constants for Periodical Diet Cost Drilldown.
 */

export const WEEKLY_RECIPE_COST_DRILLDOWN_KEY = "weekly_recipe_cost_drilldown_v1";

export const MEAL_ORDER = new Map([
  ["Breakfast", 0],
  ["Lunch", 1],
  ["Evening Snacks", 2],
  ["Dinner", 3],
]);

export function readDrilldownPayload(userId) {
  try {
    const raw =
      localStorage.getItem(`${WEEKLY_RECIPE_COST_DRILLDOWN_KEY}:${userId || "anon"}`) ||
      localStorage.getItem(WEEKLY_RECIPE_COST_DRILLDOWN_KEY) ||
      sessionStorage.getItem(WEEKLY_RECIPE_COST_DRILLDOWN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && parsed.week ? parsed : null;
  } catch {
    return null;
  }
}

export function readDrilldownUiState(userId) {
  try {
    const raw = localStorage.getItem(`weekly_recipe_cost_drilldown_ui_v1:${userId || "anon"}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        return {
          activeTab: parsed.activeTab === "daily" ? "daily" : "recipes",
          recipesPage: Number(parsed.recipesPage) || 1,
          dailyPage: Number(parsed.dailyPage) || 1,
        };
      }
    }
    const savedTab = sessionStorage.getItem("weekly_recipe_cost_drilldown_tab_v1");
    return {
      activeTab: savedTab === "daily" ? "daily" : "recipes",
      recipesPage:
        Number(sessionStorage.getItem("weekly_recipe_cost_drilldown_recipes_page_v1")) || 1,
      dailyPage: Number(sessionStorage.getItem("weekly_recipe_cost_drilldown_daily_page_v1")) || 1,
    };
  } catch {
    return { activeTab: "recipes", recipesPage: 1, dailyPage: 1 };
  }
}

