/**
 * @file backend/src/models/holidayModel.js
 * @description Database data-access model for Holiday Model.
 * @exports ensureHolidaySchema, listHolidays, createHoliday, updateHoliday, deleteHoliday
 */

import { q } from "../db/index.js";

let holidaySchemaReady = false;

export async function ensureHolidaySchema() {
  if (holidaySchemaReady) return;
  await q(`
    CREATE TABLE IF NOT EXISTS public.holidays (
      id BIGSERIAL PRIMARY KEY,
      holiday_date DATE NOT NULL UNIQUE,
      name TEXT NOT NULL,
      notes TEXT NULL,
      created_by BIGINT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await q(`
    CREATE INDEX IF NOT EXISTS idx_holidays_date
      ON public.holidays (holiday_date ASC)
  `);
  holidaySchemaReady = true;
}

export async function listHolidays({ year = null } = {}) {
  await ensureHolidaySchema();
  const cleanYear = /^\d{4}$/.test(String(year || "").trim()) ? Number(year) : null;
  const params = [];
  let where = "";
  if (cleanYear) {
    params.push(cleanYear);
    where = "WHERE EXTRACT(YEAR FROM holiday_date)::int = $1";
  }
  const res = await q(
    `SELECT id::text AS id,
            holiday_date::text AS "holidayDate",
            name,
            COALESCE(notes, '') AS notes,
            created_by::text AS "createdBy",
            created_at AS "createdAt",
            updated_at AS "updatedAt"
       FROM public.holidays
       ${where}
      ORDER BY holiday_date ASC, id ASC`,
    params,
  );
  return res.rows || [];
}

export async function createHoliday({ holidayDate, name, notes = "", userId = null }) {
  await ensureHolidaySchema();
  const existing = await q(
    `SELECT id::text AS id, name
       FROM public.holidays
      WHERE holiday_date = $1::date
      LIMIT 1`,
    [holidayDate],
  );
  if (existing.rows?.length) {
    const err = new Error(
      `A holiday is already marked on ${holidayDate} (${existing.rows[0].name}).`,
    );
    err.status = 409;
    throw err;
  }
  try {
    const res = await q(
      `INSERT INTO public.holidays (holiday_date, name, notes, created_by)
       VALUES ($1::date, $2, NULLIF($3, ''), $4)
       RETURNING id::text AS id,
                 holiday_date::text AS "holidayDate",
                 name,
                 COALESCE(notes, '') AS notes,
                 created_by::text AS "createdBy",
                 created_at AS "createdAt",
                 updated_at AS "updatedAt"`,
      [holidayDate, name, notes, userId || null],
    );
    return res.rows?.[0] || null;
  } catch (err) {
    if (err?.code === "23505") {
      const dupErr = new Error(`A holiday is already marked on ${holidayDate}.`);
      dupErr.status = 409;
      throw dupErr;
    }
    throw err;
  }
}

export async function updateHoliday(id, { holidayDate, name, notes = "" }) {
  await ensureHolidaySchema();
  const existing = await q(
    `SELECT id::text AS id, name
       FROM public.holidays
      WHERE holiday_date = $1::date
        AND id <> $2::bigint
      LIMIT 1`,
    [holidayDate, id],
  );
  if (existing.rows?.length) {
    const err = new Error(
      `A holiday is already marked on ${holidayDate} (${existing.rows[0].name}).`,
    );
    err.status = 409;
    throw err;
  }
  const res = await q(
    `UPDATE public.holidays
        SET holiday_date = $2::date,
            name = $3,
            notes = NULLIF($4, ''),
            updated_at = NOW()
      WHERE id = $1::bigint
      RETURNING id::text AS id,
                holiday_date::text AS "holidayDate",
                name,
                COALESCE(notes, '') AS notes,
                created_by::text AS "createdBy",
                created_at AS "createdAt",
                updated_at AS "updatedAt"`,
    [id, holidayDate, name, notes],
  );
  return res.rows?.[0] || null;
}

export async function deleteHoliday(id) {
  await ensureHolidaySchema();
  const res = await q(
    `DELETE FROM public.holidays WHERE id = $1::bigint RETURNING id::text AS id`,
    [id],
  );
  return Boolean(res.rows?.length);
}
