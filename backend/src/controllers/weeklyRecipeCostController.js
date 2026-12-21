/**
 * @file backend/src/controllers/weeklyRecipeCostController.js
 * @description Express request controller for Weekly Recipe Cost Controller.
 * @exports getWeeklyRecipeCostReport, getSpecialMapping, saveSpecialMapping
 */

import {
  getSpecialMealMapping,
  getWeeklyRecipeCost,
  saveSpecialMealMapping,
} from "../services/weeklyRecipeCostService.js";

export async function getWeeklyRecipeCostReport(req, res) {
  const data = await getWeeklyRecipeCost({
    locationId: req.query.locationId || "",
    from: req.query.from || "",
    to: req.query.to || "",
    period: req.query.period || "weekly",
  });
  res.json(data);
}

export async function getSpecialMapping(_req, res) {
  const mapping = await getSpecialMealMapping();
  res.json(mapping);
}

export async function saveSpecialMapping(req, res) {
  const body = req.body || {};
  const mapping = await saveSpecialMealMapping({
    categoryId: body.categoryId || "",
    breakfastItemId: body.breakfastItemId || "",
    lunchItemId: body.lunchItemId || "",
    eveningSnacksItemId: body.eveningSnacksItemId || "",
    dinnerItemId: body.dinnerItemId || "",
    userId: req.user?.id || null,
  });
  res.json(mapping);
}
