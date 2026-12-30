/**
 * @file backend/src/services/stockOutVariance/unitConversionHelpers.js
 * @description Unit-family normalization and base-quantity formatting for stock-out variance.
 */

export const DEFAULT_THRESHOLD_PCT = 20;

export function normalizeUnitFamily(unitName) {
  const raw = String(unitName || "")
    .trim()
    .toLowerCase();
  const compact = raw.replace(/[^a-z0-9]/g, "");
  if (!compact) return { family: "unknown", factor: 1, baseLabel: "" };
  if (
    ["kg", "kgs", "kilogram", "kilograms", "kilo", "kilos", "kilogramkg", "kgkilogram"].includes(
      compact,
    )
  ) {
    return { family: "mass", factor: 1000, baseLabel: "g" };
  }
  if (
    ["g", "gm", "gms", "gram", "grams", "gramg", "ggram", "gramme", "grammes"].includes(compact)
  ) {
    return { family: "mass", factor: 1, baseLabel: "g" };
  }
  if (["mg", "milligram", "milligrams", "milligramme", "milligrammes"].includes(compact)) {
    return { family: "mass", factor: 0.001, baseLabel: "g" };
  }
  if (
    [
      "l",
      "lt",
      "ltr",
      "ltrs",
      "liter",
      "liters",
      "litre",
      "litres",
      "litrel",
      "llitre",
      "literl",
      "lliter",
    ].includes(compact)
  ) {
    return { family: "volume", factor: 1000, baseLabel: "ml" };
  }
  if (
    [
      "ml",
      "milliliter",
      "milliliters",
      "millilitre",
      "millilitres",
      "millilitreml",
      "mlmillilitre",
    ].includes(compact)
  ) {
    return { family: "volume", factor: 1, baseLabel: "ml" };
  }
  if (["pc", "pcs", "piece", "pieces", "nos", "no", "unit", "units"].includes(compact)) {
    return { family: "count", factor: 1, baseLabel: "pcs" };
  }
  return { family: compact, factor: 1, baseLabel: raw };
}

export function toBaseQuantity(qty, unitName) {
  const num = Number(qty || 0);
  if (!Number.isFinite(num) || num <= 0) return { baseQty: 0, family: "unknown", baseLabel: "" };
  const norm = normalizeUnitFamily(unitName);
  return {
    baseQty: num * norm.factor,
    family: norm.family,
    baseLabel: norm.baseLabel,
  };
}

export function formatDisplayQty(baseQty, baseLabel) {
  const num = Number(baseQty || 0);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100) / 100;
}

export function pickDisplayUnit(baseQty, baseLabel) {
  const abs = Math.abs(Number(baseQty || 0));
  if (baseLabel === "g" && abs >= 1000) {
    return { value: Math.round((baseQty / 1000) * 1000) / 1000, unit: "kg" };
  }
  if (baseLabel === "ml" && abs >= 1000) {
    return { value: Math.round((baseQty / 1000) * 1000) / 1000, unit: "l" };
  }
  return { value: formatDisplayQty(baseQty, baseLabel), unit: baseLabel || "" };
}

export function round2(val) {
  const n = Number(val || 0);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

