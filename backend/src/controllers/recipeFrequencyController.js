import {
  getRecipeIngredientFrequency,
  listItemsWithRecipeUsage,
} from "../services/recipeFrequencyService.js";

export async function getItemsWithData(req, res) {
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
