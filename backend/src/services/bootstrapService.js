import bcrypt from "bcryptjs";
import { q } from "../db/index.js";
import { env } from "../config/env.js";
import { bootstrapSql } from "../../scripts/sql/bootstrapSql.js";

const permissions = [
  "add-expense",
  "add-survivor",
  "add-item",
  "add-unit",
  "bulk-upload-expenses",
  "bulk-upload-categories-items",
  "report",
  "dashboard",
  "add-user",
  "job-status",
];

const rolePermissions = {
  admin: permissions,
  editor: ["add-expense"],
  manager: [
    "add-expense",
    "add-survivor",
    "add-item",
    "add-unit",
    "report",
    "dashboard",
    "job-status",
  ],
};

export async function seedApplication() {
  // Batch-ensure permissions, roles, and role-permission mappings in 3 queries
  // instead of 31 sequential round-trips on every cold start.
  await q(
    `INSERT INTO public.permissions (code)
     SELECT DISTINCT UNNEST($1::text[])
     ON CONFLICT (code) DO NOTHING`,
    [permissions],
  );

  const roles = Object.keys(rolePermissions);
  await q(
    `INSERT INTO public.roles (name)
     SELECT DISTINCT UNNEST($1::text[])
     ON CONFLICT (name) DO NOTHING`,
    [roles],
  );

  const pairRoles = [];
  const pairCodes = [];
  for (const [role, codes] of Object.entries(rolePermissions)) {
    for (const code of codes) {
      pairRoles.push(role);
      pairCodes.push(code);
    }
  }
  await q(
    `INSERT INTO public.role_permissions (role_id, permission_id)
     SELECT r.id, p.id
     FROM UNNEST($1::text[], $2::text[]) AS pair(role_name, perm_code)
     JOIN public.roles r ON r.name = pair.role_name
     JOIN public.permissions p ON p.code = pair.perm_code
     ON CONFLICT (role_id, permission_id) DO NOTHING`,
    [pairRoles, pairCodes],
  );

  // Skip expensive bcrypt hashing when the admin account already exists.
  const existingAdmin = await q(
    `SELECT 1 FROM public.users WHERE email = $1 LIMIT 1`,
    [env.adminEmail],
  );
  if (existingAdmin.rowCount === 0) {
    const hash = await bcrypt.hash(env.adminPassword, 12);
    await q(bootstrapSql.seedAdmin, [env.adminEmail, hash]);
  }
  await deduplicateAyodhyaHowrahLocations();
  await backfillMissingLocationsToAyodhyaHowrah();
}

async function deduplicateAyodhyaHowrahLocations() {
  const res = await q(
    `SELECT ml.id,
            ml.name,
            ml.address,
            ml.latitude,
            ml.longitude,
            (
              (SELECT COUNT(*) FROM public.expenses e WHERE e.location_id = ml.id) +
              (SELECT COUNT(*) FROM public.marketing_list_items m WHERE m.location_id = ml.id) +
              (SELECT COUNT(*) FROM public.food_chart_entries f WHERE f.location_id = ml.id) +
              (SELECT COUNT(*) FROM public.marketing_location_gps_logs g WHERE g.location_id = ml.id)
            )::bigint AS usage_count
       FROM public.marketing_locations ml
      WHERE (LOWER(ml.name) LIKE '%ayodhya%' OR LOWER(ml.name) LIKE '%ajodhya%')
        AND LOWER(ml.name) LIKE '%howrah%'
      ORDER BY CASE
                 WHEN LOWER(TRIM(ml.name)) = 'ayodhya, howrah' THEN 0
                 WHEN LOWER(ml.name) LIKE '%ayodhya%' THEN 1
                 ELSE 2
               END ASC,
               usage_count DESC,
               ml.id ASC`,
  );

  const rows = res.rows || [];
  if (rows.length === 0) return;

  const primary = rows[0];
  if (rows.length === 1) {
    if (String(primary.name || "").trim().toLowerCase() !== "ayodhya, howrah") {
      await q(
        `UPDATE public.marketing_locations
            SET name = 'Ayodhya, Howrah',
                updated_at = now()
          WHERE id = $1`,
        [primary.id],
      );
    }
    return;
  }

  const duplicates = rows.slice(1);
  const dupIds = duplicates.map((r) => r.id);
  const dupIdStrings = dupIds.map((id) => String(id));

  const fallbackAddr = duplicates.find((r) => r.address)?.address || null;
  const fallbackLat = duplicates.find((r) => r.latitude != null)?.latitude ?? null;
  const fallbackLng = duplicates.find((r) => r.longitude != null)?.longitude ?? null;
  if ((!primary.address && fallbackAddr) || (primary.latitude == null && fallbackLat != null)) {
    await q(
      `UPDATE public.marketing_locations
          SET address = COALESCE(address, $2),
              latitude = COALESCE(latitude, $3),
              longitude = COALESCE(longitude, $4),
              updated_at = now()
        WHERE id = $1`,
      [primary.id, fallbackAddr, fallbackLat, fallbackLng],
    );
  }

  await Promise.all([
    q(`UPDATE public.expenses SET location_id = $1 WHERE location_id = ANY($2::bigint[])`, [
      primary.id,
      dupIds,
    ]),
    q(
      `UPDATE public.marketing_list_items SET location_id = $1 WHERE location_id = ANY($2::bigint[])`,
      [primary.id, dupIds],
    ),
    q(
      `UPDATE public.food_chart_entries SET location_id = $1 WHERE location_id = ANY($2::bigint[])`,
      [primary.id, dupIds],
    ),
    q(
      `UPDATE public.marketing_location_gps_logs SET location_id = $1 WHERE location_id = ANY($2::bigint[])`,
      [primary.id, dupIds],
    ),
    q(
      `UPDATE public.price_trend_user_preferences SET location_id = $1 WHERE location_id = ANY($2::text[])`,
      [String(primary.id), dupIdStrings],
    ).catch(() => {}),
    q(
      `UPDATE public.order_frequency_user_preferences SET location_id = $1 WHERE location_id = ANY($2::text[])`,
      [String(primary.id), dupIdStrings],
    ).catch(() => {}),
  ]);

  await q(`DELETE FROM public.marketing_locations WHERE id = ANY($1::bigint[])`, [dupIds]);
}

async function backfillMissingLocationsToAyodhyaHowrah() {
  let locRes = await q(
    `SELECT ml.id,
            (
              (SELECT COUNT(*) FROM public.expenses e WHERE e.location_id = ml.id) +
              (SELECT COUNT(*) FROM public.marketing_list_items m WHERE m.location_id = ml.id) +
              (SELECT COUNT(*) FROM public.food_chart_entries f WHERE f.location_id = ml.id) +
              (SELECT COUNT(*) FROM public.marketing_location_gps_logs g WHERE g.location_id = ml.id)
            )::bigint AS usage_count
       FROM public.marketing_locations ml
      WHERE LOWER(TRIM(ml.name)) = 'ayodhya, howrah'
         OR ((LOWER(ml.name) LIKE '%ayodhya%' OR LOWER(ml.name) LIKE '%ajodhya%') AND LOWER(ml.name) LIKE '%howrah%')
      ORDER BY CASE
                 WHEN LOWER(TRIM(ml.name)) = 'ayodhya, howrah' THEN 0
                 WHEN LOWER(ml.name) LIKE '%ayodhya%' THEN 1
                 ELSE 2
               END ASC,
               usage_count DESC,
               ml.id ASC
      LIMIT 1`,
  );

  let locationId = locRes.rows[0]?.id || null;
  if (!locationId) {
    const inserted = await q(
      `INSERT INTO public.marketing_locations (name)
       VALUES ('Ayodhya, Howrah')
       ON CONFLICT (name) DO NOTHING
       RETURNING id`,
    );
    locationId = inserted.rows[0]?.id || null;
    if (!locationId) {
      locRes = await q(
        `SELECT id FROM public.marketing_locations WHERE LOWER(TRIM(name)) = 'ayodhya, howrah' LIMIT 1`,
      );
      locationId = locRes.rows[0]?.id || null;
    }
  }

  if (!locationId) return;

  await Promise.all([
    q(`UPDATE public.expenses SET location_id = $1 WHERE location_id IS NULL`, [locationId]),
    q(`UPDATE public.marketing_list_items SET location_id = $1 WHERE location_id IS NULL`, [
      locationId,
    ]),
    q(`UPDATE public.food_chart_entries SET location_id = $1 WHERE location_id IS NULL`, [
      locationId,
    ]),
  ]);
}
