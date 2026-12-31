/**
 * @file frontend/src/pages/RecipeFrequency/recipeFrequencyHelpers.js
 * @description Chart palette, unit amount formatting, and cached preference helpers for Recipe Frequency.
 */

export const STACK_COLORS = [
  "#1769aa",
  "#16a34a",
  "#d97706",
  "#7c3aed",
  "#0891b2",
  "#dc2626",
  "#db2777",
  "#65a30d",
  "#ea580c",
  "#4f46e5",
];
import {
  ChevronDown,
  ChevronRight,
  Filter,
  LocateFixed,
  RefreshCw,
  RotateCcw,
  Utensils,
} from "lucide-react";
import { api } from "../../lib/api";
import { formatDateKolkata } from "../../utils/dates";
import {
  describeAutoMatchReason,
  fetchLocationsWithGps,
  formatLocationOptionLabel,
  getCurrentGpsPosition,
  isValidCoordinates,
  pickBestLocation,
} from "../../lib/locationTracker";

const KG_UNIT_NAMES = new Set(["kg", "kgs", "kilo", "kilos", "kilogram", "kilograms"]);
const LITRE_UNIT_NAMES = new Set(["l", "ltr", "ltrs", "liter", "liters", "litre", "litres"]);

export function formatAmount(value, unitName = "") {
  let num = Number(value || 0);
  let displayUnit = String(unitName || "").trim();
  const normUnit = displayUnit.toLowerCase().replace(/[^a-z]/g, "");

  if (num > 0 && num < 1) {
    if (KG_UNIT_NAMES.has(normUnit)) {
      num = num * 1000;
      displayUnit = "g";
    } else if (LITRE_UNIT_NAMES.has(normUnit)) {
      num = num * 1000;
      displayUnit = "ml";
    }
  }

  const rounded = Number(num.toFixed(2));
  const formatted = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
  return displayUnit ? `${formatted} ${displayUnit}` : formatted;
}

function prefStorageKey(userId) {
  return `recipe_frequency_prefs:${userId || "anon"}`;
}

export function readCachedPrefs(userId) {
  try {
    const raw = localStorage.getItem(prefStorageKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    return {
      locationId: String(parsed.locationId || ""),
      categoryId: String(parsed.categoryId || ""),
      itemId: String(parsed.itemId || ""),
      unitId: String(parsed.unitId || ""),
    };
  } catch {
    return null;
  }
}

export function writeCachedPrefs(userId, prefs) {
  try {
    localStorage.setItem(prefStorageKey(userId), JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

