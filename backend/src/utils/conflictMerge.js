/**
 * @file backend/src/utils/conflictMerge.js
 * @description Field-level offline conflict resolution utility for PUT/PATCH endpoints.
 * When a client sends `base_updated_at` and `changed_fields` / `field_diff` (via `_conflictMeta`
 * or `X-Base-Updated-At` header) and the server row was modified concurrently (`updated_at > base_updated_at`),
 * non-overlapping fields modified on the server are preserved automatically instead of blindly overwritten.
 * @exports extractConflictMeta, resolveFieldLevelMerge
 */

export function extractConflictMeta(body = {}, req = null) {
  const meta = body && typeof body._conflictMeta === "object" ? body._conflictMeta : {};
  const headerBase =
    req?.headers?.["x-base-updated-at"] || req?.headers?.["X-Base-Updated-At"] || null;
  const baseUpdatedAt =
    meta.base_updated_at ||
    body.base_updated_at ||
    body.baseUpdatedAt ||
    headerBase ||
    null;

  const rawChanged = Array.isArray(meta.changed_fields)
    ? meta.changed_fields
    : Array.isArray(body.changed_fields)
      ? body.changed_fields
      : null;

  const fieldDiff =
    meta.field_diff && typeof meta.field_diff === "object"
      ? meta.field_diff
      : body.field_diff && typeof body.field_diff === "object"
        ? body.field_diff
        : null;

  const changedFields = rawChanged
    ? new Set(rawChanged.map((k) => String(k)))
    : fieldDiff
      ? new Set(Object.keys(fieldDiff))
      : null;

  return {
    baseUpdatedAt: baseUpdatedAt ? String(baseUpdatedAt).trim() : null,
    changedFields,
    fieldDiff,
  };
}

function parseTsMs(value) {
  if (!value) return null;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Resolves field-level values for an update.
 *
 * @param {object} params
 * @param {object} params.currentRow - Current DB row (must include `updated_at`)
 * @param {object} params.incoming - Map of payloadKey -> normalized incoming value
 * @param {object} params.conflictMeta - Result of extractConflictMeta(body, req)
 * @param {Array<{ payloadKey: string, dbKey: string, aliases?: string[] }>} params.fieldMap
 * @returns {{ values: object, conflictMerged: boolean, preservedServerFields: string[], appliedClientFields: string[] }}
 */
export function resolveFieldLevelMerge({
  currentRow,
  incoming,
  conflictMeta,
  fieldMap = [],
}) {
  const baseMs = parseTsMs(conflictMeta?.baseUpdatedAt);
  const serverMs = parseTsMs(currentRow?.updated_at);
  const hasConcurrentServerEdit =
    baseMs !== null && serverMs !== null && serverMs > baseMs + 500;

  if (!hasConcurrentServerEdit || !conflictMeta?.changedFields) {
    return {
      values: { ...incoming },
      conflictMerged: false,
      preservedServerFields: [],
      appliedClientFields: Object.keys(incoming),
    };
  }

  const values = {};
  const preservedServerFields = [];
  const appliedClientFields = [];

  for (const spec of fieldMap) {
    const keysToCheck = [spec.payloadKey, spec.dbKey, ...(spec.aliases || [])];
    const clientChangedField = keysToCheck.some((k) => conflictMeta.changedFields.has(k));

    if (clientChangedField) {
      values[spec.payloadKey] = incoming[spec.payloadKey];
      appliedClientFields.push(spec.payloadKey);
    } else {
      // Preserve the newer server value for non-overlapping fields
      values[spec.payloadKey] = currentRow?.[spec.dbKey];
      preservedServerFields.push(spec.payloadKey);
    }
  }

  return {
    values,
    conflictMerged: preservedServerFields.length > 0,
    preservedServerFields,
    appliedClientFields,
  };
}
