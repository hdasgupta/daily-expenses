/**
 * @file backend/src/routes/eventsRoutes.js
 * @description Registers admin-only /admin/events endpoint protected by auth and requireAdmin.
 * @exports createEventsRouter
 */

import { Router } from "express";
import { auth, requireAdmin } from "../middleware/auth.js";
import { listEvents } from "../controllers/eventsController.js";

export function createEventsRouter() {
  const router = Router();
  router.get("/admin/events", auth, requireAdmin, listEvents);
  return router;
}
