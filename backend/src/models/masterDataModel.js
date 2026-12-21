/**
 * @file backend/src/models/masterDataModel.js
 * @description Database data-access model for Master Data Model.
 * @exports listCategories, createCategory, updateCategory, deleteCategory, listItems, createItem, +9 more
 */

import { q } from "../db/index.js";
import { masterDataSql } from "../../scripts/sql/masterDataSql.js";

let categoryVisibilitySchemaPromise = null;
async function ensureCategoryVisibilitySchema() {
  if (!categoryVisibilitySchemaPromise) {
    categoryVisibilitySchemaPromise = q(
      "ALTER TABLE public.categories ADD COLUMN IF NOT EXISTS show_in_inventory BOOLEAN NOT NULL DEFAULT true",
    )
      .then(() =>
        q(
          "ALTER TABLE public.categories ADD COLUMN IF NOT EXISTS is_recipe_category BOOLEAN NOT NULL DEFAULT false",
        ),
      )
      .then(() =>
        q(
          "ALTER TABLE public.items ADD COLUMN IF NOT EXISTS show_in_inventory BOOLEAN NOT NULL DEFAULT true",
        ),
      )
      .catch((err) => {
        categoryVisibilitySchemaPromise = null;
        console.error("Failed to ensure public.categories.show_in_inventory", err);
      });
  }
  await categoryVisibilitySchemaPromise;
}

export async function listCategories() {
  await ensureCategoryVisibilitySchema();
  const result = await q(masterDataSql.categories);
  return result.rows;
}
export async function createCategory(name, showInInventory = true) {
  await ensureCategoryVisibilitySchema();
  const result = await q(masterDataSql.addCategory, [name, showInInventory !== false]);
  return result.rows[0];
}
export async function updateCategory(id, name, showInInventory = true) {
  await ensureCategoryVisibilitySchema();
  const result = await q(masterDataSql.updateCategory, [name, showInInventory !== false, id]);
  return result.rows[0] || null;
}
export async function deleteCategory(id) {
  await q(masterDataSql.deleteCategory, [id]);
}

export async function listItems({ categoryId, page, pageSize, search, sortColumn, sortDirection }) {
  await ensureCategoryVisibilitySchema();
  const sort = sortColumn === "category" ? "c.name" : "i.name";
  const dir = sortDirection === "desc" ? "DESC" : "ASC";
  const conditions = [masterDataSql.itemSearchCondition];
  const params = [`%${search || ""}%`];
  if (categoryId) {
    params.push(categoryId);
    conditions.push(masterDataSql.itemCategoryCondition(params.length));
  }
  const where = conditions.join(" AND ");
  const count = await q(masterDataSql.itemCount(where), params);
  const offset = (page - 1) * pageSize;
  params.push(pageSize, offset);
  const rows = await q(
    masterDataSql.items(where, `${sort}`, `$${params.length - 1}`, `$${params.length}`),
    params,
  );
  return { rows: rows.rows, total: Number(count.rows[0].count), page, pageSize };
}
export async function createItem(categoryId, name, showInInventory = true) {
  await ensureCategoryVisibilitySchema();
  const result = await q(masterDataSql.addItem, [categoryId, name, showInInventory !== false]);
  return result.rows[0];
}
export async function updateItem(id, categoryId, name, showInInventory = true) {
  await ensureCategoryVisibilitySchema();
  const result = await q(masterDataSql.updateItem, [
    categoryId,
    name,
    showInInventory !== false,
    id,
  ]);
  return result.rows[0] || null;
}
export async function deleteItem(id) {
  await q(masterDataSql.deleteItem, [id]);
}

export async function listUnits({ page, pageSize, search, sortColumn, sortDirection }) {
  const sort = sortColumn === "created_at" ? "created_at" : "name";
  const dir = sortDirection === "desc" ? "DESC" : "ASC";
  const like = `%${search || ""}%`;
  const count = await q(masterDataSql.unitCount, [like]);
  const offset = (page - 1) * pageSize;
  const rows = await q(masterDataSql.units(sort, dir), [like, pageSize, offset]);
  return { rows: rows.rows, total: Number(count.rows[0].count), page, pageSize };
}
export async function createUnit(name) {
  const result = await q(masterDataSql.addUnit, [name]);
  return result.rows[0];
}
export async function updateUnit(id, name) {
  const result = await q(masterDataSql.updateUnit, [name, id]);
  return result.rows[0] || null;
}
export async function deleteUnit(id) {
  await q(masterDataSql.deleteUnit, [id]);
}
export async function listCategoriesForMeta() {
  return listCategories();
}
export async function listItemsForMeta(categoryId) {
  await ensureCategoryVisibilitySchema();
  const result = await q(masterDataSql.metaItems, [categoryId]);
  return result.rows;
}
export async function listUnitsForMeta() {
  const result = await q(masterDataSql.metaUnits);
  return result.rows;
}
