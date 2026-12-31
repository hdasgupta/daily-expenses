/**
 * @file frontend/src/pages/Inventory/inventoryAuditHelpers.js
 * @description Formatting, key generation, and variance helpers for Physical Audit Mode.
 */

import { isKgUnit, isLitreUnit } from "./inventoryHelpers";

export function getAuditDraftKey(locationId, categoryId) {
  return `inventory_physical_audit_draft_v1:${locationId || "all"}:${categoryId || "all"}`;
}

export function getAuditRowKey(row) {
  return `${row.location_id ?? "none"}:${row.item_id}:${row.unit_id ?? "none"}`;
}

export function roundAuditQty(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 1000) / 1000;
}

export function formatAuditQty(val, unitName) {
  const num = roundAuditQty(val);
  const text = Number.isInteger(num) ? String(num) : String(Number(num.toFixed(3)));
  return unitName ? `${text} ${unitName}` : text;
}

export function formatAuditDiff(diff, unitName) {
  const num = roundAuditQty(diff);
  if (Math.abs(num) < 0.0005) return "Matched";
  const sign = num > 0 ? "+" : "−";
  const abs = Math.abs(num);
  const text = Number.isInteger(abs) ? String(abs) : String(Number(abs.toFixed(3)));
  return unitName ? `${sign}${text} ${unitName}` : `${sign}${text}`;
}

export function getAuditStepForUnit(unitName) {
  if (isKgUnit(unitName) || isLitreUnit(unitName)) return 0.1;
  return 1;
}

export function enrichAuditRows(auditRows, counts) {
  return (auditRows || []).map((row) => {
    const key = getAuditRowKey(row);
    const sysQty = roundAuditQty(row.quantity_on_hand || 0);
    const hasInput = Object.prototype.hasOwnProperty.call(counts, key) && counts[key] !== "";
    const parsedActual = hasInput ? Number(counts[key]) : null;
    const validActual =
      hasInput && Number.isFinite(parsedActual) && parsedActual >= 0
        ? roundAuditQty(parsedActual)
        : null;
    const diff = validActual !== null ? roundAuditQty(validActual - sysQty) : null;
    const status =
      validActual === null
        ? "pending"
        : Math.abs(diff) < 0.0005
          ? "matched"
          : diff < 0
            ? "shortage"
            : "surplus";
    return {
      row,
      key,
      sysQty,
      rawInput: hasInput ? counts[key] : "",
      actualQty: validActual,
      diff,
      status,
    };
  });
}

export function computeAuditStats(enrichedRows) {
  let audited = 0;
  let matched = 0;
  let shortages = 0;
  let surpluses = 0;
  for (const item of enrichedRows) {
    if (item.status !== "pending") audited += 1;
    if (item.status === "matched") matched += 1;
    else if (item.status === "shortage") shortages += 1;
    else if (item.status === "surplus") surpluses += 1;
  }
  return {
    total: enrichedRows.length,
    audited,
    matched,
    shortages,
    surpluses,
    changed: shortages + surpluses,
  };
}
