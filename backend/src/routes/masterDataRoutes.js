/**
 * @file backend/src/routes/masterDataRoutes.js
 * @description Express route definitions for Master Data Routes.
 * @exports createMasterDataRouter
 */

import { Router } from "express";
import * as survivorController from "../controllers/survivorController.js";
import * as masterDataController from "../controllers/masterDataController.js";
import * as ingredientMappingController from "../controllers/ingredientMappingController.js";
import * as itemEquivalenceController from "../controllers/itemEquivalenceController.js";
import * as holidayController from "../controllers/holidayController.js";
import { auth, permit, requireAdmin } from "../middleware/auth.js";

export function createMasterDataRouter() {
  const router = Router();

  router.get("/meta/units", auth, masterDataController.metaUnits);
  router.get("/meta/items/:categoryId", auth, masterDataController.metaItems);
  router.get("/meta/survivors", auth, survivorController.meta);
  router.get("/meta/holidays", auth, holidayController.metaList);
  router.get("/pincode/:pincode", auth, survivorController.pincode);

  router.get("/survivors", auth, permit("add-survivor"), survivorController.list);
  router.post("/survivors", auth, permit("add-survivor"), survivorController.create);
  router.put("/survivors/:id", auth, permit("add-survivor"), survivorController.update);
  router.delete("/survivors/:id", auth, permit("add-survivor"), survivorController.remove);

  router.get("/categories", auth, permit("add-item"), masterDataController.categories);
  router.post("/categories", auth, permit("add-item"), masterDataController.addCategory);
  router.put("/categories/:id", auth, permit("add-item"), masterDataController.updateCategory);
  router.delete("/categories/:id", auth, permit("add-item"), masterDataController.removeCategory);
  router.get("/items", auth, permit("add-item"), masterDataController.items);
  router.post("/items", auth, permit("add-item"), masterDataController.addItem);
  router.put("/items/:id", auth, permit("add-item"), masterDataController.updateItem);
  router.delete("/items/:id", auth, permit("add-item"), masterDataController.removeItem);
  router.get(
    "/ingredient-mappings",
    auth,
    requireAdmin,
    permit("add-item"),
    ingredientMappingController.getIngredientMappings,
  );
  router.get(
    "/ingredient-mappings/skipped",
    auth,
    ingredientMappingController.listSkippedIngredients,
  );
  router.post(
    "/ingredient-mappings/auto-map",
    auth,
    requireAdmin,
    permit("add-item"),
    ingredientMappingController.autoMapIngredients,
  );
  router.put(
    "/ingredient-mappings/category-visibility",
    auth,
    requireAdmin,
    permit("add-item"),
    ingredientMappingController.updateCategoryVisibility,
  );
  router.put(
    "/ingredient-mappings",
    auth,
    requireAdmin,
    permit("add-item"),
    ingredientMappingController.saveIngredientMapping,
  );
  router.put(
    "/ingredient-mappings/:ingredientKey",
    auth,
    requireAdmin,
    permit("add-item"),
    ingredientMappingController.saveIngredientMapping,
  );
  router.get(
    "/similar-items",
    auth,
    requireAdmin,
    permit("add-item"),
    itemEquivalenceController.getSimilarItems,
  );
  router.post(
    "/similar-items",
    auth,
    requireAdmin,
    permit("add-item"),
    itemEquivalenceController.createSimilarItemGroup,
  );
  router.put(
    "/similar-items/:id",
    auth,
    requireAdmin,
    permit("add-item"),
    itemEquivalenceController.updateSimilarItemGroup,
  );
  router.delete(
    "/similar-items/:id",
    auth,
    requireAdmin,
    permit("add-item"),
    itemEquivalenceController.removeSimilarItemGroup,
  );
  router.get("/units", auth, permit("add-unit"), masterDataController.units);
  router.post("/units", auth, permit("add-unit"), masterDataController.addUnit);
  router.put("/units/:id", auth, permit("add-unit"), masterDataController.updateUnit);
  router.delete("/units/:id", auth, permit("add-unit"), masterDataController.removeUnit);

  router.get("/holidays", auth, requireAdmin, permit("add-item"), holidayController.list);
  router.post("/holidays", auth, requireAdmin, permit("add-item"), holidayController.create);
  router.put("/holidays/:id", auth, requireAdmin, permit("add-item"), holidayController.update);
  router.delete("/holidays/:id", auth, requireAdmin, permit("add-item"), holidayController.remove);

  return router;
}
