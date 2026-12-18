import { q } from "../db/index.js";
import { ensureExpenseLocationSchema } from "../models/expenseModel.js";

let anomalySchemaReady = false;

export async function ensureExpenseAnomalySchema() {
  if (anomalySchemaReady) return;
  await q(`
    CREATE TABLE IF NOT EXISTS public.expense_anomaly_dismissals (
      id BIGSERIAL PRIMARY KEY,
      anomaly_type TEXT NOT NULL CHECK (anomaly_type IN ('duplicate', 'headcount')),
      anomaly_key TEXT NOT NULL,
      accepted_by BIGINT NULL,
      accepted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (anomaly_type, anomaly_key)
    )
  `);
  anomalySchemaReady = true;
}

function round2(val) {
  const n = Number(val || 0);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

export function buildDuplicateKey(expenseDate, totalCost, locationId) {
  const dateKey = String(expenseDate || "").trim().slice(0, 10);
  const amt = round2(totalCost).toFixed(2);
  const locKey = /^\d+$/.test(String(locationId || "").trim())
    ? String(locationId).trim()
    : "0";
  return `${dateKey}|${amt}|${locKey}`;
}


async function fetchSharesByExpenseIds(expenseIds) {
  const ids = Array.from(
    new Set(
      (Array.isArray(expenseIds) ? expenseIds : [])
        .map((id) => String(id || "").trim())
        .filter((id) => /^\d+$/.test(id)),
    ),
  );
  if (!ids.length) return new Map();
  const res = await q(
    `SELECT es.expense_id::text AS "expenseId",
            es.survivor_id::text AS "survivorId",
            s.full_name AS "survivorName",
            es.share_type AS "shareType",
            es.amount::float8 AS amount
       FROM public.expense_shares es
       JOIN public.survivors s ON s.id = es.survivor_id
      WHERE es.expense_id = ANY($1::bigint[])
      ORDER BY s.full_name ASC, es.id ASC`,
    [ids],
  );
  const map = new Map();
  for (const row of res.rows || []) {
    if (!map.has(row.expenseId)) map.set(row.expenseId, []);
    map.get(row.expenseId).push({
      survivorId: row.survivorId,
      survivorName: row.survivorName,
      shareType: row.shareType,
      amount: round2(row.amount),
    });
  }
  return map;
}

async function fetchAllSurvivors() {
  const res = await q(
    `SELECT id::text AS id, full_name AS "fullName"
       FROM public.survivors
      ORDER BY full_name ASC, id ASC`,
  );
  return res.rows || [];
}

export async function getActiveHeadcount() {
  const res = await q(`SELECT COUNT(*)::int AS cnt FROM public.survivors`);
  return Number(res.rows?.[0]?.cnt || 0);
}

async function getExpectedSurvivorsForLocation(locationId) {
  const cleanLoc = /^\d+$/.test(String(locationId || "").trim())
    ? String(locationId).trim()
    : null;
  if (cleanLoc) {
    const locRes = await q(
      `SELECT DISTINCT s.id::text AS id, s.full_name AS "fullName"
         FROM public.expenses e
         JOIN public.expense_shares es ON es.expense_id = e.id
         JOIN public.survivors s ON s.id = es.survivor_id
        WHERE e.location_id = $1::bigint
        ORDER BY "fullName" ASC, id ASC`,
      [cleanLoc],
    );
    if (locRes.rows?.length) {
      return {
        survivors: locRes.rows,
        count: locRes.rows.length,
        scopedToLocation: true,
      };
    }
  }
  const all = await fetchAllSurvivors();
  return {
    survivors: all,
    count: all.length,
    scopedToLocation: false,
  };
}

async function fetchSurvivorsByLocationMap() {
  const res = await q(
    `SELECT DISTINCT e.location_id::text AS "locationId",
                     s.id::text AS id,
                     s.full_name AS "fullName"
       FROM public.expenses e
       JOIN public.expense_shares es ON es.expense_id = e.id
       JOIN public.survivors s ON s.id = es.survivor_id
      WHERE e.location_id IS NOT NULL
      ORDER BY "locationId" ASC, "fullName" ASC, id ASC`,
  );
  const map = new Map();
  for (const row of res.rows || []) {
    if (!map.has(row.locationId)) map.set(row.locationId, []);
    map.get(row.locationId).push({
      id: row.id,
      fullName: row.fullName,
    });
  }
  return map;
}

export async function acceptExpenseAnomaly({ anomalyType, anomalyKey, userId = null } = {}) {
  await ensureExpenseAnomalySchema();
  const type = String(anomalyType || "").trim();
  const key = String(anomalyKey || "").trim();
  if (!["duplicate", "headcount"].includes(type) || !key) {
    const err = new Error("Valid anomalyType ('duplicate' or 'headcount') and anomalyKey are required.");
    err.status = 400;
    throw err;
  }
  await q(
    `INSERT INTO public.expense_anomaly_dismissals (anomaly_type, anomaly_key, accepted_by)
     VALUES ($1, $2, $3)
     ON CONFLICT (anomaly_type, anomaly_key)
     DO UPDATE SET accepted_by = EXCLUDED.accepted_by, accepted_at = NOW()`,
    [type, key, userId || null],
  );
  return { ok: true, anomalyType: type, anomalyKey: key };
}

export async function acceptAllExpenseAnomalies({ items = [], userId = null } = {}) {
  await ensureExpenseAnomalySchema();
  const valid = [];
  const seen = new Set();
  for (const item of Array.isArray(items) ? items : []) {
    const type = String(item?.anomalyType || "").trim();
    const key = String(item?.anomalyKey || "").trim();
    if (!["duplicate", "headcount"].includes(type) || !key) continue;
    const dedupe = `${type}::${key}`;
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);
    valid.push({ type, key });
  }
  if (!valid.length) return { ok: true, acceptedCount: 0 };

  const types = valid.map((v) => v.type);
  const keys = valid.map((v) => v.key);
  await q(
    `INSERT INTO public.expense_anomaly_dismissals (anomaly_type, anomaly_key, accepted_by)
     SELECT t, k, $3
       FROM UNNEST($1::text[], $2::text[]) AS u(t, k)
     ON CONFLICT (anomaly_type, anomaly_key)
     DO UPDATE SET accepted_by = EXCLUDED.accepted_by, accepted_at = NOW()`,
    [types, keys, userId || null],
  );
  return { ok: true, acceptedCount: valid.length };
}

async function getDismissedSets() {
  await ensureExpenseAnomalySchema();
  const res = await q(
    `SELECT anomaly_type AS "anomalyType", anomaly_key AS "anomalyKey"
       FROM public.expense_anomaly_dismissals`,
  );
  const duplicateKeys = new Set();
  const headcountKeys = new Set();
  for (const row of res.rows || []) {
    const key = String(row.anomalyKey || "").trim();
    if (!key) continue;
    if (row.anomalyType === "duplicate") duplicateKeys.add(key);
    if (row.anomalyType === "headcount") headcountKeys.add(key);
  }
  return { duplicateKeys, headcountKeys };
}

export async function checkExpenseAnomalies({
  expenseDate = "",
  totalCost = 0,
  locationId = null,
  survivorIds = [],
  excludeId = null,
} = {}) {
  await Promise.all([ensureExpenseLocationSchema(), ensureExpenseAnomalySchema()]);
  const cleanDate = String(expenseDate || "").trim();
  const cleanAmount = round2(totalCost);
  const cleanLoc = /^\d+$/.test(String(locationId || "").trim())
    ? String(locationId).trim()
    : null;
  const cleanExcludeId = /^\d+$/.test(String(excludeId || "").trim())
    ? String(excludeId).trim()
    : null;
  const duplicateKey = buildDuplicateKey(cleanDate, cleanAmount, cleanLoc);
  const uniqueSurvivorCount = new Set(
    (Array.isArray(survivorIds) ? survivorIds : [])
      .map((id) => String(id || "").trim())
      .filter(Boolean),
  ).size;

  const [dupRes, locationExpected, dismissed] = await Promise.all([
    /^\d{4}-\d{2}-\d{2}$/.test(cleanDate) && cleanAmount > 0
      ? q(
          `SELECT e.id,
                  e.expense_date::text AS "expenseDate",
                  e.total_cost::float8 AS "totalCost",
                  e.expense_type AS "expenseType",
                  e.comment,
                  c.name AS category,
                  COALESCE(i.name, e.other_item, 'Total') AS item,
                  ml.name AS "locationName"
             FROM public.expenses e
             JOIN public.categories c ON c.id = e.category_id
             LEFT JOIN public.items i ON i.id = e.item_id
             LEFT JOIN public.marketing_locations ml ON ml.id = e.location_id
            WHERE e.expense_date = $1::date
              AND ROUND(e.total_cost::numeric, 2) = ROUND($2::numeric, 2)
              AND COALESCE(e.location_id, 0) = COALESCE($3::bigint, 0)
              AND ($4::bigint IS NULL OR e.id <> $4::bigint)
            ORDER BY e.id DESC
            LIMIT 25`,
          [cleanDate, cleanAmount, cleanLoc, cleanExcludeId],
        )
      : Promise.resolve({ rows: [] }),
    getExpectedSurvivorsForLocation(cleanLoc),
    getDismissedSets(),
  ]);
  const activeHeadcount = locationExpected.count;

  const dupDismissed = dismissed.duplicateKeys.has(duplicateKey);
  const headcountDismissed = cleanExcludeId
    ? dismissed.headcountKeys.has(cleanExcludeId)
    : false;

  const rawDuplicates = dupDismissed ? [] : dupRes.rows || [];
  const dupSharesMap = rawDuplicates.length
    ? await fetchSharesByExpenseIds(rawDuplicates.map((r) => r.id))
    : new Map();
  const duplicates = rawDuplicates.map((r) => ({
    ...r,
    totalCost: round2(r.totalCost),
    shares: dupSharesMap.get(String(r.id)) || [],
  }));
  const headcountMismatch =
    !headcountDismissed &&
    activeHeadcount > 0 &&
    uniqueSurvivorCount > 0 &&
    uniqueSurvivorCount !== activeHeadcount;

  return {
    hasAnomalies: duplicates.length > 0 || headcountMismatch,
    duplicateKey,
    duplicates,
    activeHeadcount,
    expectedHeadcount: activeHeadcount,
    headcountScope: locationExpected.scopedToLocation ? "location" : "global",
    allocatedCount: uniqueSurvivorCount,
    headcountMismatch,
  };
}

export async function scanPastExpenseAnomalies() {
  await Promise.all([ensureExpenseLocationSchema(), ensureExpenseAnomalySchema()]);
  const [activeHeadcount, dismissed] = await Promise.all([
    getActiveHeadcount(),
    getDismissedSets(),
  ]);

  const [dupRes, headcountRes, totalRes] = await Promise.all([
    q(
      `WITH dup_keys AS (
         SELECT expense_date,
                ROUND(total_cost::numeric, 2) AS amt,
                COALESCE(location_id, 0) AS loc_key,
                COUNT(*)::int AS cnt
           FROM public.expenses
          GROUP BY expense_date, ROUND(total_cost::numeric, 2), COALESCE(location_id, 0)
         HAVING COUNT(*) > 1
            AND NOT EXISTS (
              SELECT 1
                FROM public.expense_anomaly_dismissals d
               WHERE d.anomaly_type = 'duplicate'
                 AND d.anomaly_key =
                   expense_date::text || '|' ||
                   TO_CHAR(ROUND(total_cost::numeric, 2), 'FM999999999990.00') || '|' ||
                   COALESCE(location_id, 0)::text
            )
       )
       SELECT e.id,
              e.expense_date::text AS "expenseDate",
              e.total_cost::float8 AS "totalCost",
              ROUND(e.total_cost::numeric, 2)::float8 AS "amtKey",
              COALESCE(e.location_id, 0)::text AS "locKey",
              e.expense_type AS "expenseType",
              e.comment,
              c.name AS category,
              COALESCE(i.name, e.other_item, 'Total') AS item,
              ml.name AS "locationName"
         FROM public.expenses e
         JOIN dup_keys dk
           ON dk.expense_date = e.expense_date
          AND dk.amt = ROUND(e.total_cost::numeric, 2)
          AND dk.loc_key = COALESCE(e.location_id, 0)
         JOIN public.categories c ON c.id = e.category_id
         LEFT JOIN public.items i ON i.id = e.item_id
         LEFT JOIN public.marketing_locations ml ON ml.id = e.location_id
        ORDER BY e.expense_date DESC, ROUND(e.total_cost::numeric, 2) DESC, COALESCE(e.location_id, 0) ASC, e.id ASC
        LIMIT 500`,
    ),
    activeHeadcount > 0
      ? q(
          `WITH loc_headcount AS (
             SELECT e.location_id,
                    COUNT(DISTINCT es.survivor_id)::int AS loc_cnt
               FROM public.expenses e
               JOIN public.expense_shares es ON es.expense_id = e.id
              WHERE e.location_id IS NOT NULL
              GROUP BY e.location_id
           )
           SELECT e.id,
                  e.expense_date::text AS "expenseDate",
                  e.total_cost::float8 AS "totalCost",
                  e.expense_type AS "expenseType",
                  e.location_id::text AS "locationId",
                  c.name AS category,
                  COALESCE(i.name, e.other_item, 'Total') AS item,
                  ml.name AS "locationName",
                  COUNT(DISTINCT es.survivor_id)::int AS "allocatedCount",
                  COALESCE(lh.loc_cnt, $1)::int AS "expectedHeadcount",
                  (lh.loc_cnt IS NOT NULL) AS "scopedToLocation"
             FROM public.expenses e
             JOIN public.categories c ON c.id = e.category_id
             LEFT JOIN public.items i ON i.id = e.item_id
             LEFT JOIN public.marketing_locations ml ON ml.id = e.location_id
             LEFT JOIN public.expense_shares es ON es.expense_id = e.id
             LEFT JOIN loc_headcount lh ON lh.location_id = e.location_id
            GROUP BY e.id, e.location_id, c.name, i.name, ml.name, lh.loc_cnt
           HAVING COUNT(DISTINCT es.survivor_id) <> COALESCE(lh.loc_cnt, $1)
              AND NOT EXISTS (
                SELECT 1
                  FROM public.expense_anomaly_dismissals d
                 WHERE d.anomaly_type = 'headcount'
                   AND d.anomaly_key = e.id::text
              )
            ORDER BY e.expense_date DESC, e.id DESC
            LIMIT 300`,
          [activeHeadcount],
        )
      : Promise.resolve({ rows: [] }),
    q(`SELECT COUNT(*)::int AS cnt FROM public.expenses`),
  ]);

  const groupMap = new Map();
  for (const row of dupRes.rows || []) {
    const key = `${String(row.expenseDate || "").trim().slice(0, 10)}|${Number(row.amtKey || 0).toFixed(2)}|${String(row.locKey || "0").trim()}`;
    if (dismissed.duplicateKeys.has(key)) continue;
    if (!groupMap.has(key)) {
      groupMap.set(key, {
        key,
        expenseDate: row.expenseDate,
        totalCost: round2(row.amtKey),
        locationName: row.locationName || "No Location",
        expenses: [],
      });
    }
    groupMap.get(key).expenses.push({
      id: row.id,
      expenseDate: row.expenseDate,
      totalCost: round2(row.totalCost),
      expenseType: row.expenseType,
      comment: row.comment,
      category: row.category,
      item: row.item,
      locationName: row.locationName || "No Location",
    });
  }

  const duplicateGroups = Array.from(groupMap.values());
  const filteredHeadcountRows = (headcountRes.rows || []).filter(
    (r) => !dismissed.headcountKeys.has(String(r.id)),
  );
  const allFlaggedIds = [
    ...duplicateGroups.flatMap((g) => g.expenses.map((e) => e.id)),
    ...filteredHeadcountRows.map((r) => r.id),
  ];
  const [sharesMap, allSurvivors, locSurvivorsMap] = await Promise.all([
    fetchSharesByExpenseIds(allFlaggedIds),
    filteredHeadcountRows.length ? fetchAllSurvivors() : Promise.resolve([]),
    filteredHeadcountRows.length ? fetchSurvivorsByLocationMap() : Promise.resolve(new Map()),
  ]);

  for (const group of duplicateGroups) {
    group.expenses = group.expenses.map((ex) => ({
      ...ex,
      shares: sharesMap.get(String(ex.id)) || [],
    }));
  }

  const totalDuplicateExpenses = duplicateGroups.reduce((s, g) => s + g.expenses.length, 0);
  const headcountAnomalies = filteredHeadcountRows.map((r) => {
    const shares = sharesMap.get(String(r.id)) || [];
    const presentIds = new Set(shares.map((s) => String(s.survivorId)));
    const locPool =
      r.locationId && locSurvivorsMap.has(String(r.locationId))
        ? locSurvivorsMap.get(String(r.locationId))
        : allSurvivors;
    const expectedHeadcount = Number(r.expectedHeadcount || locPool.length || activeHeadcount);
    const missingSurvivors = locPool
      .filter((s) => !presentIds.has(String(s.id)))
      .map((s) => s.fullName);
    return {
      ...r,
      totalCost: round2(r.totalCost),
      locationName: r.locationName || "No Location",
      expectedHeadcount,
      headcountScope: r.scopedToLocation ? "location" : "global",
      delta: Number(r.allocatedCount || 0) - expectedHeadcount,
      shares,
      missingSurvivors,
    };
  });

  return {
    scannedExpenses: Number(totalRes.rows?.[0]?.cnt || 0),
    activeHeadcount,
    duplicateGroups,
    totalDuplicateExpenses,
    headcountAnomalies,
  };
}
