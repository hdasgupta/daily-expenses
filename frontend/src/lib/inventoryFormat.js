/**
 * @file frontend/src/lib/inventoryFormat.js
 * @description Frontend helper library for Inventory Format.
 * @exports isKgUnit, isLitreUnit, formatInventoryAmount
 */

const KG_UNIT_NAMES = new Set([
  "kg",
  "kgs",
  "kilo",
  "kilos",
  "kilogram",
  "kilograms",
  "kilogramkg",
]);
const LITRE_UNIT_NAMES = new Set([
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
