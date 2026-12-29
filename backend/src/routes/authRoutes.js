/**
 * @file backend/src/routes/authRoutes.js
 * @description Express route definitions for Auth Routes.
 * @exports createPublicHealthAndSchedulerRouter, createAuthAndAccountRouter
 */

import { Router } from "express";
import * as authController from "../controllers/authController.js";
import * as paginationController from "../controllers/paginationController.js";
import * as jobStatusController from "../controllers/jobStatusController.js";
import { auth, indiaTimezoneOnly, requireAdmin } from "../middleware/auth.js";
import * as pageAccessController from "../controllers/pageAccessController.js";
import * as minimalPagesController from "../controllers/minimalPagesController.js";
import * as rolesController from "../controllers/rolesController.js";
import { checkDbConnection } from "../db/index.js";

export function createPublicHealthAndSchedulerRouter() {
  const router = Router();

  router.get("/health", (req, res) =>
    res.json({
      ok: true,
      status: "alive",
      uptimeSeconds: Math.round(process.uptime()),
      pid: process.pid,
    }),
  );

  router.get("/health/ready", async (req, res) => {
    const startedAt = Date.now();

    if (!req.app.locals.ready) {
      return res.status(503).json({
        ok: false,
        status: req.app.locals.starting ? "starting" : "unavailable",
        error: req.app.locals.startupError || "Backend is still starting",
        uptimeSeconds: Math.round(process.uptime()),
      });
    }

    const db = await checkDbConnection();
    if (!db.ok) {
      return res.status(503).json({
        ok: false,
        status: "database-unavailable",
        error: "Database is temporarily unavailable",
        dbDurationMs: db.durationMs,
        durationMs: Date.now() - startedAt,
      });
    }

    return res.json({
      ok: true,
      status: "ready",
      uptimeSeconds: Math.round(process.uptime()),
      dbDurationMs: db.durationMs,
      durationMs: Date.now() - startedAt,
    });
  });

  // Allow both Vercel Cron (GET) and the frontend background heartbeat (POST)
  // to trigger due scheduled jobs regardless of active page or caller timezone header.
  router.get("/scheduler/tick", jobStatusController.tick);
  router.post("/scheduler/tick", jobStatusController.tick);

  return router;
}

export function createAuthAndAccountRouter() {
  const router = Router();
  router.use(indiaTimezoneOnly);

  router.post("/auth/login", authController.loginController);
  router.post("/auth/request-reset", authController.requestResetController);
  router.post("/auth/reset-password", authController.resetPasswordController);
  router.get("/me", auth, authController.meController);
  router.put("/me/last-page", auth, authController.updateLastPageController);
  router.get("/me/ui-preferences", auth, authController.getUiPreferencesController);
  router.put("/me/ui-preferences", auth, authController.updateUiPreferencesController);

  router.get("/pagination/:module", auth, paginationController.get);
  router.put("/pagination/:module", auth, paginationController.save);

  router.get("/page-access", auth, pageAccessController.getPageAccess);
  router.put("/page-access", auth, requireAdmin, pageAccessController.updatePageAccess);
  router.delete("/page-access", auth, requireAdmin, pageAccessController.resetPageAccess);
  router.get("/minimal-pages", auth, minimalPagesController.getMinimalPages);
  router.put("/minimal-pages", auth, requireAdmin, minimalPagesController.updateMinimalPages);
  router.delete("/minimal-pages", auth, requireAdmin, minimalPagesController.resetMinimalPages);

  router.get("/roles/manage", auth, requireAdmin, rolesController.listManagedRoles);
  router.post("/roles/manage", auth, requireAdmin, rolesController.createManagedRole);
  router.put("/roles/manage/:id", auth, requireAdmin, rolesController.updateManagedRole);
  router.delete("/roles/manage/:id", auth, requireAdmin, rolesController.deleteManagedRole);

  return router;
}
