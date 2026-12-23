/**
 * @file frontend/src/lib/reminderNotifier.js
 * @description Builds concise reminder notification messages and dispatches them via native Android or Web Notification API.
 */

function isNativeAndroid() {
  try {
    return Boolean(
      typeof window !== "undefined" &&
        window.Capacitor &&
        typeof window.Capacitor.isNativePlatform === "function" &&
        window.Capacitor.isNativePlatform() &&
        window.Capacitor.getPlatform?.() === "android",
    );
  } catch {
    return false;
  }
}

function getNativePlugin() {
  try {
    return isNativeAndroid() ? window.Capacitor?.Plugins?.ReminderNotifier || null : null;
  } catch {
    return null;
  }
}

function formatShortDate(isoDate) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate || "").trim());
  if (!m) return String(isoDate || "").trim();
  const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return dt.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

export function buildReminderTitle(reminder) {
  const missingMeals = reminder?.missingMeals || [];
  const marketingItems = reminder?.marketingReminder?.items || [];
  const pinnedLowStockItems = reminder?.pinnedLowStockReminder?.items || [];
  const noRecipeDates = reminder?.noRecipeReminder?.missingDates || [];

  const hasMissingMeals = missingMeals.length > 0;
  const hasMarketingPending = marketingItems.length > 0;
  const hasPinnedLowStock = pinnedLowStockItems.length > 0;
  const hasNoRecipe = noRecipeDates.length > 0;

  const activeCategoryCount =
    (hasMissingMeals ? 1 : 0) +
    (hasMarketingPending ? 1 : 0) +
    (hasPinnedLowStock ? 1 : 0) +
    (hasNoRecipe ? 1 : 0);

  if (activeCategoryCount > 1) {
    return hasMissingMeals && hasMarketingPending && !hasPinnedLowStock && !hasNoRecipe
      ? "Stock Out & Marketing"
      : "Reminders";
  }
  if (hasMarketingPending) return "Marketing Pending";
  if (hasPinnedLowStock) return "Low Stock Alert";
  if (hasNoRecipe) return "No Recipes";
  return "Stock Out Pending";
}

export function buildReminderNotification(reminder) {
  if (!reminder) return null;

  const missingMeals = Array.isArray(reminder.missingMeals) ? reminder.missingMeals : [];
  const marketingItems = Array.isArray(reminder.marketingReminder?.items)
    ? reminder.marketingReminder.items
    : [];
  const pinnedLowStockItems = Array.isArray(reminder.pinnedLowStockReminder?.items)
    ? reminder.pinnedLowStockReminder.items
    : [];
  const noRecipeDates = Array.isArray(reminder.noRecipeReminder?.missingDates)
    ? reminder.noRecipeReminder.missingDates
    : [];

  const parts = [];

  if (missingMeals.length > 0) {
    const mealNames = missingMeals
      .map((m) => String(m?.meal || "").trim())
      .filter(Boolean);
    if (mealNames.length > 0 && mealNames.length <= 3) {
      parts.push(`Stock out: ${mealNames.join(", ")}`);
    } else {
      parts.push(`Stock out: ${missingMeals.length} meal${missingMeals.length === 1 ? "" : "s"}`);
    }
  }

  if (marketingItems.length > 0) {
    if (marketingItems.length <= 2) {
      const names = marketingItems
        .map((it) => String(it?.itemName || "").trim())
        .filter(Boolean);
      parts.push(
        names.length > 0
          ? `Marketing: ${names.join(", ")}`
          : `Marketing: ${marketingItems.length} item${marketingItems.length === 1 ? "" : "s"}`,
      );
    } else {
      parts.push(`Marketing: ${marketingItems.length} items pending`);
    }
  }

  if (pinnedLowStockItems.length > 0) {
    const outCount = pinnedLowStockItems.filter((it) => it?.status === "out_of_stock").length;
    if (pinnedLowStockItems.length === 1) {
      const only = pinnedLowStockItems[0];
      const statusLabel = only?.status === "out_of_stock" ? "Out" : "Low";
      parts.push(`Stock: ${String(only?.itemName || "Item").trim()} (${statusLabel})`);
    } else if (outCount > 0) {
      parts.push(`Low stock: ${pinnedLowStockItems.length} items (${outCount} out)`);
    } else {
      parts.push(`Low stock: ${pinnedLowStockItems.length} items`);
    }
  }

  if (noRecipeDates.length > 0) {
    if (noRecipeDates.length === 1) {
      parts.push(`No recipe: ${formatShortDate(noRecipeDates[0])}`);
    } else {
      parts.push(`No recipes: ${noRecipeDates.length} days`);
    }
  }

  if (parts.length === 0) return null;

  const baseTitle = buildReminderTitle(reminder);
  const locName = String(reminder.locationName || "").trim();
  const title = locName ? `${baseTitle} · ${locName}` : baseTitle;
  const body = parts.join(" · ");

  return { title, body };
}

export async function getReminderNotificationPermission() {
  const nativePlugin = getNativePlugin();
  if (nativePlugin) {
    try {
      const res = await nativePlugin.getPermissionState();
      return String(res?.state || "default");
    } catch {
      return "default";
    }
  }
  if (typeof window === "undefined" || !("Notification" in window)) {
    return "unsupported";
  }
  return String(window.Notification.permission || "default");
}

export async function requestReminderNotificationPermission() {
  const nativePlugin = getNativePlugin();
  if (nativePlugin) {
    try {
      const res = await nativePlugin.requestPermission();
      return String(res?.state || (res?.granted ? "granted" : "denied"));
    } catch {
      return "denied";
    }
  }
  if (typeof window === "undefined" || !("Notification" in window)) {
    return "unsupported";
  }
  try {
    const result = await window.Notification.requestPermission();
    return String(result || "default");
  } catch {
    return "denied";
  }
}

export async function sendReminderNotification({ title, body, tag = "daily-expenses-reminder" }) {
  if (!body) return { shown: false, reason: "empty-body" };

  const nativePlugin = getNativePlugin();
  if (nativePlugin) {
    try {
      return await nativePlugin.showNotification({ title, body, tag });
    } catch {
      return { shown: false, reason: "native-error" };
    }
  }

  if (typeof window === "undefined" || !("Notification" in window)) {
    return { shown: false, reason: "unsupported" };
  }
  if (window.Notification.permission !== "granted") {
    return { shown: false, reason: window.Notification.permission || "permission-required" };
  }
  try {
    const n = new window.Notification(title, {
      body,
      icon: "/logo.png",
      tag,
      renotify: false,
    });
    n.onclick = () => {
      try {
        window.focus();
        n.close();
      } catch {
        // ignore
      }
    };
    return { shown: true };
  } catch {
    return { shown: false, reason: "web-notification-error" };
  }
}

export async function clearReminderNotification(tag = "daily-expenses-reminder") {
  const nativePlugin = getNativePlugin();
  if (!nativePlugin) return;
  try {
    await nativePlugin.clearNotification({ tag });
  } catch {
    // ignore
  }
}
