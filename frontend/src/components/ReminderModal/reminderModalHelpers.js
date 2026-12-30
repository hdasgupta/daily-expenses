/**
 * @file frontend/src/components/ReminderModal/reminderModalHelpers.js
 * @description Reminder signature, daily read-state persistence, and date/quantity formatters.
 */

export function buildReminderSignature(data) {
  const mealSig = (data?.missingMeals || [])
    .map((m) => `${m.meal}:${m.reason || ""}:${(m.missingRecipes || []).join(",")}`)
    .join("|");
  const mktSig = (data?.marketingReminder?.items || [])
    .map((it) => `${it.id || it.itemName}:${it.quantity ?? ""}:${it.unitName || ""}`)
    .join(",");
  const pinnedSig = (data?.pinnedLowStockReminder?.items || [])
    .map((it) => `${it.id || it.itemName}:${it.status}:${it.quantityOnHand ?? ""}`)
    .join(",");
  const noRecipeSig = (data?.noRecipeReminder?.missingDates || []).join(",");
  return `${mealSig}::${mktSig}::${pinnedSig}::${noRecipeSig}`;
}

export function getDailyReadKey(prefix, user, today) {
  const uid = user?.id != null ? String(user.id) : "anon";
  const day = String(today || "").trim();
  return day ? `${prefix}:${uid}:${day}` : "";
}

export function hasReadSectionToday(prefix, user, today) {
  const key = getDailyReadKey(prefix, user, today);
  if (!key) return false;
  try {
    return window.localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

export function markSectionReadToday(prefix, user, today) {
  const key = getDailyReadKey(prefix, user, today);
  if (!key) return;
  try {
    window.localStorage.setItem(key, "1");
  } catch {
    // ignore storage errors
  }
}

export function hasSeenPinnedToday(user, today) {
  return hasReadSectionToday("sors_pinned_seen", user, today);
}

export function markPinnedSeenToday(user, today) {
  markSectionReadToday("sors_pinned_seen", user, today);
}

export function hasReadNoRecipeToday(user, today) {
  return hasReadSectionToday("sors_no_recipe_read", user, today);
}

export function markNoRecipeReadToday(user, today) {
  markSectionReadToday("sors_no_recipe_read", user, today);
}

export function formatReadableDateWithWeekday(isoDate) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate || "").trim());
  if (!m) return isoDate || "";
  const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return dt.toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

export function formatQtyUnit(qty, unitName) {
  if (qty == null || qty === "") return "";
  const n = Number(qty);
  if (!Number.isFinite(n)) return "";
  const rounded = Math.round(n * 1000) / 1000;
  const unit = String(unitName || "").trim();
  return `${rounded}${unit ? ` ${unit}` : ""}`;
}

export function formatReadableDate(isoDate) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate || "").trim());
  if (!m) return isoDate || "Today";
  const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return dt.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

