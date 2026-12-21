/**
 * @file backend/src/controllers/recipeFrequencyController.js
 * @description Express request controller for Recipe Frequency Controller.
 * @exports getItemsWithData, getRecipeFrequency, getPreferences, savePreferences
 */

import {
  getRecipeIngredientFrequency,
  getUserRecipeFrequencyPreferences,
  listItemsWithRecipeUsage,
  saveUserRecipeFrequencyPreferences,
} from "../services/recipeFrequencyService.js";

export async function getItemsWithData(req, res) {
  res.set("Cache-Control", "private, no-cache");
  const { categoryId = "", locationId = "" } = req.query || {};
  const items = await listItemsWithRecipeUsage({ categoryId, locationId });
  res.json(items);
}

export async function getRecipeFrequency(req, res) {
  const { locationId = "", categoryId = "", itemId = "", unitId = "" } = req.query || {};
  const result = await getRecipeIngredientFrequency({
    locationId,
    categoryId,
    itemId,
    unitId,
  });
  res.json(result);
}

export async function getPreferences(req, res) {
  const data = await getUserRecipeFrequencyPreferences(req.user.id);
  res.json(data);
}

export async function savePreferences(req, res) {
  const data = await saveUserRecipeFrequencyPreferences(req.user.id, req.body || {});
  res.json(data);
}
