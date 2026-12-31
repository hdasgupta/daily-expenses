/**
 * @file backend/src/routes/index.js
 * @description Express route definitions for Index.
 * @exports createRouter
 */

import { Router } from "express";
import multer from "multer";
import { indiaTimezoneOnly } from "../middleware/auth.js";
import { createAuthAndAccountRouter, createPublicHealthAndSchedulerRouter } from "./authRoutes.js";
import { createDietChartRouter } from "./dietChartRoutes.js";
import { createMarketingInventoryRouter } from "./marketingInventoryRoutes.js";
import { createMasterDataRouter } from "./masterDataRoutes.js";
import { createExpenseRouter } from "./expenseRoutes.js";
import { createAnalyticsReportRouter } from "./analyticsReportRoutes.js";
import { createDatabaseBackupRouter } from "./databaseBackupRoutes.js";
import { createEventsRouter } from "./eventsRoutes.js";
import { createRajaRouter } from "./rajaRoutes.js";
import { createSyncRouter } from "./syncRoutes.js";
import { createApprovalQueueRouter } from "./approvalQueueRoutes.js";
import { createSwaggerRouter } from "./swaggerRoutes.js";

export function createRouter(maxUploadBytes) {
  const router = Router();
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxUploadBytes },
  });

  router.use(createPublicHealthAndSchedulerRouter());
  router.use(indiaTimezoneOnly);

  router.use(createAuthAndAccountRouter());
  router.use(createDietChartRouter());
  router.use(createMarketingInventoryRouter());
  router.use(createMasterDataRouter());
  router.use(createExpenseRouter(upload));
  router.use(createAnalyticsReportRouter());
  router.use(createDatabaseBackupRouter());
  router.use(createEventsRouter());
  router.use(createRajaRouter());
  router.use(createSyncRouter());
  router.use(createApprovalQueueRouter());
  router.use(createSwaggerRouter(router));

  return router;
}
