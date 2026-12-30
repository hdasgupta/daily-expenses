/**
 * @file backend/src/routes/syncRoutes.js
 * @description Registers authenticated delta sync endpoint GET /sync/delta.
 * @exports createSyncRouter
 */

import { Router } from "express";
import { auth } from "../middleware/auth.js";
import * as deltaSyncController from "../controllers/deltaSyncController.js";

export function createSyncRouter() {
  const router = Router();
  router.get("/sync/delta", auth, deltaSyncController.pullDelta);
  return router;
}
