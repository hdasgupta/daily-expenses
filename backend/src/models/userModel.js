/**
 * @file backend/src/models/userModel.js
 * @description Database data-access model for User Model.
 * @exports ensureUserLocationColumn, findUserWithPermissions, findByEmail, listUsers
 */

import { q } from "../db/index.js";
import { userSql } from "../../scripts/sql/userSql.js";

let locationColEnsured = false;
export async function ensureUserLocationColumn() {
  if (locationColEnsured) return;
  try {
    await q(
      "ALTER TABLE public.users ADD COLUMN IF NOT EXISTS allowed_location_ids BIGINT[] DEFAULT ARRAY[]::BIGINT[]",
    );
    locationColEnsured = true;
  } catch (err) {
    // Only cache as ensured when column already exists or DDL permission is denied; retry on transient DB errors.
    const code = String(err?.code || "");
    if (code === "42701" || code === "42501") {
      locationColEnsured = true;
    }
  }
}

export async function findUserWithPermissions(id) {
  await ensureUserLocationColumn();
  const result = await q(userSql.findById, [id]);
  return result.rows[0] || null;
}

export async function findByEmail(email) {
  await ensureUserLocationColumn();
  const result = await q(userSql.findByEmail, [email]);
  return result.rows[0] || null;
}

export async function listUsers({ page, pageSize, search, sortColumn, sortDirection }) {
  await ensureUserLocationColumn();
  const sortMap = {
    full_name: "u.full_name",
    email: "u.email",
    role: "r.name",
    created_at: "u.created_at",
  };
  const sort = sortMap[sortColumn] || "u.full_name";
  const dir = sortDirection === "desc" ? "DESC" : "ASC";
  const like = `%${search || ""}%`;
  const offset = (page - 1) * pageSize;
  const count = await q(userSql.userCount, [like]);
  const rows = await q(userSql.userList(sort, dir), [like, pageSize, offset]);
  return { rows: rows.rows, total: Number(count.rows[0].count), page, pageSize };
}
