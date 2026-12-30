/**
 * @file frontend/src/pages/Inventory/inventoryLocationHelpers.js
 * @description Normalizes marketing location filters and fallback labels for Inventory.
 */

export function normalizeInventoryLocationId(value) {
  if (value == null || value === "" || value === "all") return "";
  return String(value).trim();
}

export function formatInventoryLocationLabel(location, fallback = "All Locations") {
  if (!location) return fallback;
  const name = location.name || location.label || location.title || "";
  return String(name || fallback).trim();
}
