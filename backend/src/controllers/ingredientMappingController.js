/**
 * @file backend/src/controllers/ingredientMappingController.js
 * @description Express request controller for Ingredient Mapping Controller.
 * @exports getIngredientMappings, saveIngredientMapping, autoMapIngredients, updateCategoryVisibility, listSkippedIngredients
 */

import {
  getRecipeSearchIngredientMeta,
  listIngredientMappings,
  runAutoMapIngredients,
  setIngredientMappingCategoryAccepted,
  updateIngredientMapping,
} from "../services/ingredientMappingService.js";

export async function getIngredientMappings(req, res, next) {
  try {
    res.set("Cache-Control", "private, no-cache");
    const data = await listIngredientMappings({
      page: req.query.page,
      pageSize: req.query.pageSize,
      search: req.query.search,
      status: req.query.status,
      sortColumn: req.query.sortColumn,
      sortDirection: req.query.sortDirection,
      includeMeta: req.query.includeMeta !== "0",
      userId: req.user?.id || null,
    });
    res.json(data);
  } catch (error) {
    next(error);
  }
}

export async function saveIngredientMapping(req, res, next) {
  try {
    const body = req.body || {};
    const ingredientKey = String(body.ingredientKey ?? req.params.ingredientKey ?? "");
    const { action, itemId } = body;
    const result = await updateIngredientMapping({
      ingredientKey,
      action,
      itemId,
      userId: req.user?.id || null,
    });
    res.json(result);
  } catch (error) {
    next(error);
  }
}

export async function autoMapIngredients(req, res, next) {
  try {
    const result = await runAutoMapIngredients({
      userId: req.user?.id || null,
    });
    res.json(result);
  } catch (error) {
    next(error);
  }
}

export async function updateCategoryVisibility(req, res, next) {
  try {
    const { categoryId, accepted } = req.body || {};
    const result = await setIngredientMappingCategoryAccepted({
      categoryId,
      accepted,
      userId: req.user?.id || null,
    });
    res.json(result);
  } catch (error) {
    next(error);
  }
}

export async function listSkippedIngredients(req, res, next) {
  try {
    res.set("Cache-Control", "private, no-cache");
    const meta = await getRecipeSearchIngredientMeta();
    res.json(meta);
  } catch (error) {
    next(error);
  }
}
