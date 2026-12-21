/**
 * @file backend/src/services/masterDataService.js
 * @description Backend business-logic service for Master Data Service.
 * @exports addCategory, editCategory, addItem, editItem, addUnit, editUnit
 */

import {
  createCategory,
  createItem,
  createUnit,
  deleteCategory,
  deleteItem,
  deleteUnit,
  listCategories,
  listItems,
  listItemsForMeta,
  listUnits,
  listUnitsForMeta,
  updateCategory,
  updateItem,
  updateUnit,
} from "../models/masterDataModel.js";
import { requiredText } from "../utils/validation.js";

export { listCategories, listItems, listItemsForMeta, listUnits, listUnitsForMeta };

export async function addCategory(name, showInInventory = true) {
  return createCategory(requiredText(name, "Category name"), showInInventory);
}

export async function editCategory(id, name, showInInventory = true) {
  return updateCategory(id, requiredText(name, "Category name"), showInInventory);
}

export async function addItem(categoryId, name, showInInventory = true) {
  if (!categoryId) throw new Error("Category is required");
  return createItem(categoryId, requiredText(name, "Item name"), showInInventory);
}

export async function editItem(id, categoryId, name, showInInventory = true) {
  if (!categoryId) throw new Error("Category is required");
  return updateItem(id, categoryId, requiredText(name, "Item name"), showInInventory);
}

export async function addUnit(name) {
  return createUnit(requiredText(name, "Unit name"));
}

export async function editUnit(id, name) {
  return updateUnit(id, requiredText(name, "Unit name"));
}

export { deleteCategory, deleteItem, deleteUnit };
