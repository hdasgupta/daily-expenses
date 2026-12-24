/**
 * @file backend/src/routes/analyticsReportRoutes.js
 * @description Express route definitions for Analytics Report Routes.
 * @exports createAnalyticsReportRouter
 */

import { Router } from "express";
import * as userController from "../controllers/userController.js";
import * as reportController from "../controllers/reportController.js";
import * as dashboardController from "../controllers/dashboardController.js";
import * as priceTrendController from "../controllers/priceTrendController.js";
import * as orderFrequencyController from "../controllers/orderFrequencyController.js";
import * as recipeFrequencyController from "../controllers/recipeFrequencyController.js";
import * as weeklyRecipeCostController from "../controllers/weeklyRecipeCostController.js";
import * as survivorMonthlyReportController from "../controllers/survivorMonthlyReportController.js";
import * as auditPackController from "../controllers/auditPackController.js";
import * as jobStatusController from "../controllers/jobStatusController.js";
import * as scheduledReportController from "../controllers/scheduledReportController.js";
import { auth, permit } from "../middleware/auth.js";

export function createAnalyticsReportRouter() {
  const router = Router();

  router.post("/reports/query", auth, permit("report"), reportController.query);
  router.post("/reports/drilldown", auth, permit("report"), reportController.drilldown);
  router.get("/reports/preferences", auth, permit("report"), reportController.getPreference);
  router.put("/reports/preferences", auth, permit("report"), reportController.savePreference);
  router.post("/reports/export-pdf", auth, permit("report"), reportController.exportPdf);
  router.post("/reports/export-html", auth, permit("report"), reportController.exportHtml);
  router.get(
    "/survivor-monthly-report",
    auth,
    permit("report"),
    survivorMonthlyReportController.getMonthlyReport,
  );
  router.post(
    "/survivor-monthly-report/pdf",
    auth,
    permit("report"),
    survivorMonthlyReportController.exportMonthlyReportPdf,
  );
  router.post(
    "/survivor-monthly-report/html",
    auth,
    permit("report"),
    survivorMonthlyReportController.exportMonthlyReportHtml,
  );
  router.get("/reports/audit-pack/preview", auth, permit("report"), auditPackController.preview);
  router.get("/reports/audit-pack/download", auth, permit("report"), auditPackController.download);
  router.get(
    "/reports/audit-pack/download-html",
    auth,
    permit("report"),
    auditPackController.downloadHtml,
  );
  router.post("/reports/email-pdf", auth, permit("report"), reportController.emailReport);
  router.post("/reports/schedule-email", auth, permit("report"), reportController.scheduleEmail);
  router.delete(
    "/reports/schedule-email/:id",
    auth,
    permit("job-status"),
    reportController.removeScheduledEmail,
  );
  router.get("/report-selections", auth, permit("report"), reportController.selections);
  router.post("/report-selections", auth, permit("report"), reportController.save);
  router.delete("/report-selections/:id", auth, permit("report"), reportController.remove);
  router.get(
    "/report-selections/:id/shareable-users",
    auth,
    permit("report"),
    reportController.shareableUsers,
  );
  router.put("/report-selections/:id/share", auth, permit("report"), reportController.share);
  router.delete(
    "/report-selections/:id/share/me",
    auth,
    permit("report"),
    reportController.unshareMe,
  );

  router.get("/dashboard/overview", auth, permit("dashboard"), dashboardController.overview);
  router.get("/price-trend", auth, permit("dashboard"), priceTrendController.getPriceTrend);
  router.get(
    "/price-trend/items",
    auth,
    permit("dashboard"),
    priceTrendController.getItemsWithData,
  );
  router.get(
    "/price-trend/smart-unit",
    auth,
    permit("dashboard"),
    priceTrendController.getSmartUnit,
  );
  router.get(
    "/price-trend/preferences",
    auth,
    permit("dashboard"),
    priceTrendController.getPreferences,
  );
  router.put(
    "/price-trend/preferences",
    auth,
    permit("dashboard"),
    priceTrendController.savePreferences,
  );
  router.get(
    "/order-frequency",
    auth,
    permit("dashboard"),
    orderFrequencyController.getOrderFrequency,
  );
  router.get(
    "/order-frequency/items",
    auth,
    permit("dashboard"),
    orderFrequencyController.getItemsWithData,
  );
  router.get(
    "/order-frequency/preferences",
    auth,
    permit("dashboard"),
    orderFrequencyController.getPreferences,
  );
  router.put(
    "/order-frequency/preferences",
    auth,
    permit("dashboard"),
    orderFrequencyController.savePreferences,
  );
  router.get(
    "/recipe-frequency",
    auth,
    permit("dashboard"),
    recipeFrequencyController.getRecipeFrequency,
  );
  router.get(
    "/recipe-frequency/items",
    auth,
    permit("dashboard"),
    recipeFrequencyController.getItemsWithData,
  );
  router.get(
    "/recipe-frequency/preferences",
    auth,
    permit("dashboard"),
    recipeFrequencyController.getPreferences,
  );
  router.put(
    "/recipe-frequency/preferences",
    auth,
    permit("dashboard"),
    recipeFrequencyController.savePreferences,
  );
  router.get(
    "/weekly-recipe-cost",
    auth,
    permit("dashboard"),
    weeklyRecipeCostController.getWeeklyRecipeCostReport,
  );
  router.get(
    "/weekly-recipe-cost/special-mapping",
    auth,
    permit("dashboard"),
    weeklyRecipeCostController.getSpecialMapping,
  );
  router.put(
    "/weekly-recipe-cost/special-mapping",
    auth,
    permit("dashboard"),
    weeklyRecipeCostController.saveSpecialMapping,
  );
  router.post("/dashboard/query", auth, permit("dashboard"), dashboardController.queryReport);
  router.post(
    "/dashboard/export-xlsx",
    auth,
    permit("dashboard"),
    dashboardController.exportReportXlsx,
  );
  router.post(
    "/dashboard/export-html",
    auth,
    permit("dashboard"),
    dashboardController.exportReportHtml,
  );
  router.get(
    "/dashboard/filters/:reportKey",
    auth,
    permit("dashboard"),
    dashboardController.getFilters,
  );
  router.get(
    "/dashboard/filters-all",
    auth,
    permit("dashboard"),
    dashboardController.getAllFilters,
  );
  router.put(
    "/dashboard/filters-all",
    auth,
    permit("dashboard"),
    dashboardController.saveAllFilters,
  );
  router.put(
    "/dashboard/filters/:reportKey",
    auth,
    permit("dashboard"),
    dashboardController.saveFilters,
  );
  router.get(
    "/dashboard/filter-presets",
    auth,
    permit("dashboard"),
    dashboardController.listFilterPresets,
  );
  router.post(
    "/dashboard/filter-presets",
    auth,
    permit("dashboard"),
    dashboardController.saveFilterPreset,
  );
  router.delete(
    "/dashboard/filter-presets/:id",
    auth,
    permit("dashboard"),
    dashboardController.deleteFilterPreset,
  );

  router.get("/job-status", auth, permit("job-status"), jobStatusController.status);
  router.get(
    "/job-status/scheduler",
    auth,
    permit("job-status"),
    jobStatusController.getSchedulerState,
  );
  router.put(
    "/job-status/scheduler",
    auth,
    permit("job-status"),
    jobStatusController.updateSchedulerState,
  );
  router.put(
    "/job-status/scheduler/jobs/:jobName",
    auth,
    permit("job-status"),
    jobStatusController.updateJobState,
  );
  router.get("/scheduled-reports", auth, permit("job-status"), scheduledReportController.list);
  router.get(
    "/scheduled-reports/recipients",
    auth,
    permit("job-status"),
    scheduledReportController.recipients,
  );
  router.post("/scheduled-reports", auth, permit("job-status"), scheduledReportController.create);
  router.put(
    "/scheduled-reports/:id",
    auth,
    permit("job-status"),
    scheduledReportController.update,
  );
  router.delete(
    "/scheduled-reports/:id",
    auth,
    permit("job-status"),
    scheduledReportController.remove,
  );

  router.get("/roles", auth, permit("add-user"), userController.roles);
  router.get("/users", auth, permit("add-user"), userController.list);
  router.post("/users", auth, permit("add-user"), userController.create);
  router.put("/users/:id", auth, permit("add-user"), userController.update);
  router.delete("/users/:id", auth, permit("add-user"), userController.remove);

  return router;
}
