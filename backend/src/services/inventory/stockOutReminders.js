/**
 * @file backend/src/services/inventory/stockOutReminders.js
 * @description Stock-out, marketing, pinned low-stock, and no-recipe reminder schedules and evaluation.
 */

import { q } from "../../db/index.js";
import { todayIso } from "../../utils/dates.js";
import { ensureInventorySchema } from "./inventoryUnitsAndSchema.js";

const MARKETING_REMINDER_KEY = "Marketing List";
const PINNED_LOW_STOCK_REMINDER_KEY = "Pinned Low Stock";
const NO_RECIPE_REMINDER_KEY = "No Recipes";
const DEFAULT_REMINDER_MEAL_TIMES = {
  Breakfast: "11:00",
  Lunch: "11:00",
  "Evening Snacks": "21:00",
  Dinner: "21:00",
  [MARKETING_REMINDER_KEY]: "21:00",
  [PINNED_LOW_STOCK_REMINDER_KEY]: "21:00",
  [NO_RECIPE_REMINDER_KEY]: "21:00",
};
const REMINDER_MEAL_ORDER = ["Breakfast", "Lunch", "Evening Snacks", "Dinner"];
const REMINDER_SCHEDULE_KEYS = [
  ...REMINDER_MEAL_ORDER,
  MARKETING_REMINDER_KEY,
  PINNED_LOW_STOCK_REMINDER_KEY,
  NO_RECIPE_REMINDER_KEY,
];

function formatHm12h(hm) {
  const m = /^(\d{2}):(\d{2})$/.exec(String(hm || ""));
  if (!m) return hm || "";
  const h = Number(m[1]);
  const min = m[2];
  const suffix = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${min} ${suffix}`;
}

export async function listStockOutReminderSchedules() {
  await ensureInventorySchema();
  const [locRes, schedRes] = await Promise.all([
    q(`SELECT id, name FROM public.marketing_locations ORDER BY name ASC`),
    q(
      `SELECT id,
              location_id AS "locationId",
              meal,
              reminder_time AS "reminderTime",
              enabled,
              updated_at AS "updatedAt"
         FROM public.stock_out_reminder_schedules
        ORDER BY COALESCE(location_id, 0) ASC, id ASC`,
    ),
  ]);
  return {
    locations: locRes.rows || [],
    schedules: schedRes.rows || [],
    defaults: DEFAULT_REMINDER_MEAL_TIMES,
    meals: REMINDER_SCHEDULE_KEYS,
  };
}

export async function saveStockOutReminderSchedules({ locationId = "", schedules = [] } = {}) {
  await ensureInventorySchema();
  const cleanLoc = /^\d+$/.test(String(locationId || "").trim())
    ? Number(String(locationId).trim())
    : null;
  const list = Array.isArray(schedules) ? schedules : [];

  for (const item of list) {
    const meal = String(item?.meal || "").trim();
    if (!REMINDER_SCHEDULE_KEYS.includes(meal)) {
      const err = new Error(`Invalid meal timing: ${meal}`);
      err.status = 400;
      throw err;
    }
    const reminderTime = String(item?.reminderTime || DEFAULT_REMINDER_MEAL_TIMES[meal]).trim();
    if (!/^([01]\d|2[0-3]):([0-5]\d)$/.test(reminderTime)) {
      const err = new Error(`Invalid time format for ${meal}. Use HH:MM (24-hour).`);
      err.status = 400;
      throw err;
    }
    const enabled = item?.enabled !== false;

    const existing = await q(
      `SELECT id
         FROM public.stock_out_reminder_schedules
        WHERE COALESCE(location_id, 0) = COALESCE($1::bigint, 0)
          AND meal = $2`,
      [cleanLoc, meal],
    );
    if (existing.rows.length > 0) {
      await q(
        `UPDATE public.stock_out_reminder_schedules
            SET reminder_time = $2,
                enabled = $3,
                updated_at = NOW()
          WHERE id = $1`,
        [existing.rows[0].id, reminderTime, enabled],
      );
    } else {
      await q(
        `INSERT INTO public.stock_out_reminder_schedules (location_id, meal, reminder_time, enabled)
         VALUES ($1, $2, $3, $4)`,
        [cleanLoc, meal, reminderTime, enabled],
      );
    }
  }

  return listStockOutReminderSchedules();
}

export async function deleteStockOutReminderSchedules({ locationId = "" } = {}) {
  await ensureInventorySchema();
  const cleanLoc = /^\d+$/.test(String(locationId || "").trim())
    ? Number(String(locationId).trim())
    : null;
  if (cleanLoc == null) {
    const err = new Error("Valid locationId is required.");
    err.status = 400;
    throw err;
  }
  await q(`DELETE FROM public.stock_out_reminder_schedules WHERE location_id = $1::bigint`, [
    cleanLoc,
  ]);
  return listStockOutReminderSchedules();
}

export async function getTodayStockOutReminder({ locationId = "" } = {}) {
  await ensureInventorySchema();
  const cleanLoc = /^\d+$/.test(String(locationId || "").trim()) ? String(locationId).trim() : "";

  const now = new Date();
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);

  const partMap = {};
  for (const p of parts) {
    partMap[p.type] = p.value;
  }
  const todayStr = `${partMap.year}-${partMap.month}-${partMap.day}`;
  const rawHour = Number(partMap.hour);
  const hour = Number.isFinite(rawHour) ? (rawHour === 24 ? 0 : rawHour) : 0;
  const minute = String(partMap.minute || "00").padStart(2, "0");
  const currentHm = `${String(hour).padStart(2, "0")}:${minute}`;

  const schedRes = await q(
    `SELECT location_id AS "locationId",
            meal,
            reminder_time AS "reminderTime",
            enabled
       FROM public.stock_out_reminder_schedules
      WHERE location_id IS NULL
         OR ($1 <> '' AND location_id = NULLIF($1, '')::bigint)`,
    [cleanLoc],
  );

  const globalByMeal = {};
  const locByMeal = {};
  for (const row of schedRes.rows || []) {
    if (row.locationId == null) {
      globalByMeal[row.meal] = row;
    } else {
      locByMeal[row.meal] = row;
    }
  }

  const effectiveByMeal = {};
  const dueMeals = [];
  for (const meal of REMINDER_MEAL_ORDER) {
    const cfg = locByMeal[meal] || globalByMeal[meal] || null;
    const reminderTime = cfg?.reminderTime || DEFAULT_REMINDER_MEAL_TIMES[meal];
    const enabled = cfg ? cfg.enabled !== false : true;
    effectiveByMeal[meal] = {
      meal,
      reminderTime,
      reminderTimeLabel: formatHm12h(reminderTime),
      enabled,
    };
    if (enabled && currentHm >= reminderTime) {
      dueMeals.push(meal);
    }
  }

  const marketingCfg =
    locByMeal[MARKETING_REMINDER_KEY] || globalByMeal[MARKETING_REMINDER_KEY] || null;
  const marketingReminderTime =
    marketingCfg?.reminderTime || DEFAULT_REMINDER_MEAL_TIMES[MARKETING_REMINDER_KEY];
  const marketingEnabled = marketingCfg ? marketingCfg.enabled !== false : true;
  const marketingDue = marketingEnabled && currentHm >= marketingReminderTime;
  effectiveByMeal[MARKETING_REMINDER_KEY] = {
    meal: MARKETING_REMINDER_KEY,
    reminderTime: marketingReminderTime,
    reminderTimeLabel: formatHm12h(marketingReminderTime),
    enabled: marketingEnabled,
  };

  const pinnedCfg =
    locByMeal[PINNED_LOW_STOCK_REMINDER_KEY] || globalByMeal[PINNED_LOW_STOCK_REMINDER_KEY] || null;
  const pinnedReminderTime =
    pinnedCfg?.reminderTime || DEFAULT_REMINDER_MEAL_TIMES[PINNED_LOW_STOCK_REMINDER_KEY];
  const pinnedEnabled = pinnedCfg ? pinnedCfg.enabled !== false : true;
  const pinnedDue = pinnedEnabled && currentHm >= pinnedReminderTime;
  effectiveByMeal[PINNED_LOW_STOCK_REMINDER_KEY] = {
    meal: PINNED_LOW_STOCK_REMINDER_KEY,
    reminderTime: pinnedReminderTime,
    reminderTimeLabel: formatHm12h(pinnedReminderTime),
    enabled: pinnedEnabled,
  };

  const noRecipeCfg =
    locByMeal[NO_RECIPE_REMINDER_KEY] || globalByMeal[NO_RECIPE_REMINDER_KEY] || null;
  const noRecipeReminderTime =
    noRecipeCfg?.reminderTime || DEFAULT_REMINDER_MEAL_TIMES[NO_RECIPE_REMINDER_KEY];
  const noRecipeEnabled = noRecipeCfg ? noRecipeCfg.enabled !== false : true;
  const noRecipeDue = noRecipeEnabled && currentHm >= noRecipeReminderTime;
  effectiveByMeal[NO_RECIPE_REMINDER_KEY] = {
    meal: NO_RECIPE_REMINDER_KEY,
    reminderTime: noRecipeReminderTime,
    reminderTimeLabel: formatHm12h(noRecipeReminderTime),
    enabled: noRecipeEnabled,
  };

  let locationName = "";
  if (cleanLoc) {
    const locNameRes = await q(
      `SELECT name FROM public.marketing_locations WHERE id = $1::bigint LIMIT 1`,
      [cleanLoc],
    );
    locationName = String(locNameRes.rows?.[0]?.name || "").trim();
  }

  if (!dueMeals.length && !marketingDue && !pinnedDue && !noRecipeDue) {
    return {
      due: false,
      today: todayStr,
      hour,
      currentTime: currentHm,
      locationId: cleanLoc || null,
      locationName,
      dueMeals: [],
      missingMeals: [],
      marketingReminder: null,
      pinnedLowStockReminder: null,
      noRecipeReminder: null,
      mealSchedules: effectiveByMeal,
    };
  }

  const [todayYear, todayMonth, todayDay] = todayStr.split("-").map(Number);
  const weekDates = [];
  for (let offset = 0; offset < 7; offset += 1) {
    const dt = new Date(Date.UTC(todayYear, todayMonth - 1, todayDay + offset));
    weekDates.push(dt.toISOString().slice(0, 10));
  }
  const weekEndStr = weekDates[weekDates.length - 1];

  const [chartRes, regRes, mktRes, pinnedRes, weekChartRes] = await Promise.all([
    dueMeals.length
      ? q(
          `SELECT id,
                  meal,
                  recipe_snapshot AS recipe
             FROM (SELECT * FROM public.food_chart_entries WHERE COALESCE(is_deleted, FALSE) = FALSE) food_chart_entries
            WHERE chart_date = $1::date
              AND ($2 = '' OR location_id = NULLIF($2, '')::bigint OR location_id IS NULL)
            ORDER BY id ASC`,
          [todayStr, cleanLoc],
        )
      : Promise.resolve({ rows: [] }),
    dueMeals.length
      ? q(
          `SELECT LOWER(TRIM(COALESCE(t.food_timing, ''))) AS food_timing,
                  LOWER(TRIM(COALESCE(t.recipe_name, ''))) AS recipe_name
             FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) t
            WHERE t.txn_type = 'stock_out'
              AND t.txn_date = $1::date
              AND ($2 = '' OR t.location_id = NULLIF($2, '')::bigint OR t.location_id IS NULL)`,
          [todayStr, cleanLoc],
        )
      : Promise.resolve({ rows: [] }),
    marketingDue
      ? q(
          `SELECT m.id,
                  m.item_name AS "itemName",
                  m.quantity,
                  u.name AS "unitName"
             FROM (SELECT * FROM public.marketing_list_items WHERE COALESCE(is_deleted, FALSE) = FALSE) m
             LEFT JOIN public.units u ON u.id = m.unit_id
            WHERE m.status = 'pending'
              AND m.purchase_date = $1::date
              AND ($2 = '' OR m.location_id = NULLIF($2, '')::bigint OR m.location_id IS NULL)
            ORDER BY m.id ASC`,
          [todayStr, cleanLoc],
        )
      : Promise.resolve({ rows: [] }),
    pinnedDue
      ? q(
          `SELECT b.id,
                  b.item_id AS "itemId",
                  i.name AS "itemName",
                  c.name AS "categoryName",
                  b.quantity_on_hand::float8 AS "quantityOnHand",
                  b.reorder_level::float8 AS "reorderLevel",
                  u.name AS "unitName"
             FROM public.inventory_balances b
             JOIN public.items i ON i.id = b.item_id
             JOIN public.categories c ON c.id = i.category_id
             LEFT JOIN public.units u ON u.id = b.unit_id
            WHERE COALESCE(b.is_pinned, false) = true
              AND COALESCE(c.show_in_inventory, true) = true
              AND COALESCE(i.show_in_inventory, true) = true
              AND ($1 = '' OR b.location_id = NULLIF($1, '')::bigint OR b.location_id IS NULL)
              AND (
                b.quantity_on_hand <= 0
                OR (b.reorder_level > 0 AND b.quantity_on_hand <= b.reorder_level)
              )
            ORDER BY
              CASE WHEN b.quantity_on_hand <= 0 THEN 0 ELSE 1 END ASC,
              LOWER(i.name) ASC,
              b.id ASC`,
          [cleanLoc],
        )
      : Promise.resolve({ rows: [] }),
    noRecipeDue
      ? q(
          `SELECT DISTINCT chart_date::text AS date
             FROM (SELECT * FROM public.food_chart_entries WHERE COALESCE(is_deleted, FALSE) = FALSE) food_chart_entries
            WHERE chart_date BETWEEN $1::date AND $2::date
              AND ($3 = '' OR location_id = NULLIF($3, '')::bigint OR location_id IS NULL)`,
          [todayStr, weekEndStr, cleanLoc],
        )
      : Promise.resolve({ rows: [] }),
  ]);

  const deductedKeys = new Set();
  for (const r of regRes.rows || []) {
    const timing = String(r.food_timing || "")
      .trim()
      .toLowerCase();
    const rec = String(r.recipe_name || "")
      .trim()
      .toLowerCase();
    if (rec) {
      if (timing) {
        deductedKeys.add(`${timing}|${rec}`);
      } else {
        deductedKeys.add(`|${rec}`);
      }
    }
  }

  const entriesByMeal = {};
  for (const meal of dueMeals) {
    entriesByMeal[meal] = [];
  }
  for (const entry of chartRes.rows || []) {
    const m = String(entry.meal || "").trim();
    if (entriesByMeal[m]) {
      entriesByMeal[m].push(entry);
    }
  }

  const missingMeals = [];
  for (const meal of dueMeals) {
    const mealLower = meal.toLowerCase();
    const entries = entriesByMeal[meal] || [];
    const sched = effectiveByMeal[meal];
    if (entries.length > 0) {
      const missingRecipes = [];
      for (const entry of entries) {
        const recName = String(
          entry?.recipe?.name || entry?.recipe?.recipeName || "Untitled Recipe",
        ).trim();
        const recKey = recName.toLowerCase();
        const hasStockOut =
          deductedKeys.has(`${mealLower}|${recKey}`) || deductedKeys.has(`|${recKey}`);
        if (!hasStockOut) {
          missingRecipes.push(recName);
        }
      }
      if (missingRecipes.length > 0) {
        missingMeals.push({
          meal,
          reminderTime: sched.reminderTime,
          reminderTimeLabel: sched.reminderTimeLabel,
          missingRecipes,
          plannedCount: entries.length,
          reason: "missing_stock_out",
        });
      }
    }
  }

  const pendingMarketingItems = (mktRes.rows || [])
    .map((r) => ({
      id: r.id,
      itemName: String(r.itemName || "").trim(),
      quantity: r.quantity != null && r.quantity !== "" ? Number(r.quantity) : null,
      unitName: String(r.unitName || "").trim(),
    }))
    .filter((r) => r.itemName);

  const marketingReminder =
    pendingMarketingItems.length > 0
      ? {
          reminderTime: marketingReminderTime,
          reminderTimeLabel: formatHm12h(marketingReminderTime),
          items: pendingMarketingItems,
        }
      : null;

  const pinnedLowStockItems = (pinnedRes.rows || [])
    .map((r) => {
      const qty = Number(r.quantityOnHand || 0);
      const reorder = Number(r.reorderLevel || 0);
      const status = qty <= 0 ? "out_of_stock" : "low_stock";
      return {
        id: r.id,
        itemId: r.itemId,
        itemName: String(r.itemName || "").trim(),
        categoryName: String(r.categoryName || "").trim(),
        quantityOnHand: Math.round(qty * 1000) / 1000,
        reorderLevel: Math.round(reorder * 1000) / 1000,
        unitName: String(r.unitName || "").trim(),
        status,
      };
    })
    .filter((r) => r.itemName);

  const pinnedLowStockReminder =
    pinnedLowStockItems.length > 0
      ? {
          reminderTime: pinnedReminderTime,
          reminderTimeLabel: formatHm12h(pinnedReminderTime),
          items: pinnedLowStockItems,
        }
      : null;

  const plannedWeekDates = new Set(
    (weekChartRes.rows || [])
      .map((r) => String(r.date || "").slice(0, 10))
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)),
  );
  const missingRecipeDates = noRecipeDue ? weekDates.filter((d) => !plannedWeekDates.has(d)) : [];
  const noRecipeReminder =
    missingRecipeDates.length > 0
      ? {
          reminderTime: noRecipeReminderTime,
          reminderTimeLabel: formatHm12h(noRecipeReminderTime),
          startDate: todayStr,
          endDate: weekEndStr,
          missingDates: missingRecipeDates,
        }
      : null;

  return {
    due:
      missingMeals.length > 0 ||
      Boolean(marketingReminder) ||
      Boolean(pinnedLowStockReminder) ||
      Boolean(noRecipeReminder),
    today: todayStr,
    hour,
    currentTime: currentHm,
    locationId: cleanLoc || null,
    locationName,
    dueMeals,
    missingMeals,
    marketingReminder,
    pinnedLowStockReminder,
    noRecipeReminder,
    mealSchedules: effectiveByMeal,
  };
}

