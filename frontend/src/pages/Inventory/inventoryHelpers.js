/**
 * @file frontend/src/pages/Inventory/inventoryHelpers.js
 * @description Unit classifiers, INR/quantity formatters, source/txn labels, and local preference loader.
 */

export const KG_UNIT_NAMES = new Set([
  "kg",
  "kgs",
  "kilo",
  "kilos",
  "kilogram",
  "kilograms",
  "kilogramkg",
]);
export const LITRE_UNIT_NAMES = new Set([
  "l",
  "ltr",
  "ltrs",
  "liter",
  "liters",
  "litre",
  "litres",
  "litrel",
  "literl",
]);

export function isKgUnit(unitName) {
  const lower = String(unitName || "")
    .trim()
    .toLowerCase();
  const norm = lower.replace(/[^a-z]/g, "");
  return (
    KG_UNIT_NAMES.has(norm) ||
    /\b(kg|kgs|kilo|kilos|kilo\s*gram|kilo\s*grams|kilogram|kilograms)\b/i.test(lower)
  );
}

export function isLitreUnit(unitName) {
  const lower = String(unitName || "")
    .trim()
    .toLowerCase();
  const norm = lower.replace(/[^a-z]/g, "");
  return (
    LITRE_UNIT_NAMES.has(norm) ||
    (/\b(l|ltr|ltrs|liter|liters|litre|litres)\b/i.test(lower) && !/milli/i.test(lower))
  );
}

export function formatInventoryAmount(value, unitName = "") {
  let num = Number(value || 0);
  let displayUnit = String(unitName || "").trim();

  if (num > 0 && num < 1) {
    if (isKgUnit(displayUnit)) {
      num = num * 1000;
      displayUnit = "g";
    } else if (isLitreUnit(displayUnit)) {
      num = num * 1000;
      displayUnit = "ml";
    }
  }

  const rounded = Number(num.toFixed(2));
  const formatted = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
  return displayUnit ? `${formatted} ${displayUnit}` : formatted;
}

export const SOURCE_LABELS = {
  marketing_purchase: "Marketing List",
  direct_expense: "Add Expense",
  food_chart: "Diet Chart",
  manual: "Manual",
};

export const TXN_LABELS = {
  stock_in: "Stock In",
  stock_out: "Stock Out",
  adjustment: "Adjustment",
};

export const INVENTORY_PREFS_PREFIX = "daily-expenses:inventory-prefs:";

export function readLocalInventoryPrefs(userId) {
  try {
    const raw = localStorage.getItem(`${INVENTORY_PREFS_PREFIX}${userId || "anon"}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

