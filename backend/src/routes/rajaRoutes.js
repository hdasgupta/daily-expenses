/**
 * @file backend/src/routes/rajaRoutes.js
 * @description Authenticated /raja/* endpoints for AI-assisted intent interpretation.
 * @exports createRajaRouter
 */

import { Router } from "express";
import { auth } from "../middleware/auth.js";
import { interpretRajaCommand } from "../controllers/rajaAiController.js";

export function createRajaRouter() {
  const router = Router();
  router.post("/raja/interpret", auth, interpretRajaCommand);
  return router;
}
