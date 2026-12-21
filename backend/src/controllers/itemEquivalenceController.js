/**
 * @file backend/src/controllers/itemEquivalenceController.js
 * @description Express request controller for Item Equivalence Controller.
 * @exports getSimilarItems, createSimilarItemGroup, updateSimilarItemGroup, removeSimilarItemGroup
 */

import {
  deleteItemEquivalenceGroup,
  listItemEquivalenceData,
  saveItemEquivalenceGroup,
} from "../services/itemEquivalenceService.js";

export async function getSimilarItems(req, res, next) {
  try {
    res.set("Cache-Control", "private, no-cache");
    res.json(await listItemEquivalenceData());
  } catch (error) {
    next(error);
  }
}

export async function createSimilarItemGroup(req, res, next) {
  try {
    const { groupName, canonicalItemId, itemIds } = req.body || {};
    const result = await saveItemEquivalenceGroup({
      groupName,
      canonicalItemId,
      itemIds,
      userId: req.user?.id || null,
    });
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
}

export async function updateSimilarItemGroup(req, res, next) {
  try {
    const { groupName, canonicalItemId, itemIds } = req.body || {};
    const result = await saveItemEquivalenceGroup({
      groupId: req.params.id,
      groupName,
      canonicalItemId,
      itemIds,
      userId: req.user?.id || null,
    });
    res.json(result);
  } catch (error) {
    next(error);
  }
}

export async function removeSimilarItemGroup(req, res, next) {
  try {
    res.json(await deleteItemEquivalenceGroup({ groupId: req.params.id }));
  } catch (error) {
    next(error);
  }
}
