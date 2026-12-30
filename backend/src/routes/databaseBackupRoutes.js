/**
 * @file backend/src/routes/databaseBackupRoutes.js
 * @description Registers admin-only /admin/database/* endpoints protected by auth and requireAdmin.
 * @exports createDatabaseBackupRouter
 */

import { Router } from "express";
import multer from "multer";
import { auth, requireAdmin } from "../middleware/auth.js";
import * as databaseBackupController from "../controllers/databaseBackupController.js";

const MAX_RESTORE_ZIP_BYTES = 50 * 1024 * 1024;

export function createDatabaseBackupRouter() {
  const router = Router();
  const uploadZip = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_RESTORE_ZIP_BYTES },
  });

  router.get("/admin/database/status", auth, requireAdmin, databaseBackupController.getStatus);
  router.post(
    "/admin/database/backup",
    auth,
    requireAdmin,
    databaseBackupController.downloadBackup,
  );
  router.put("/admin/database/reset-pin", auth, requireAdmin, databaseBackupController.setResetPin);
  router.post("/admin/database/clean", auth, requireAdmin, databaseBackupController.cleanDatabase);
  router.post(
    "/admin/database/restore",
    auth,
    requireAdmin,
    uploadZip.single("file"),
    databaseBackupController.restoreBackup,
  );

  router.post(
    "/admin/database/clone-to-target",
    auth,
    requireAdmin,
    databaseBackupController.cloneToTarget,
  );
  router.post(
    "/admin/database/move-proofs",
    auth,
    requireAdmin,
    databaseBackupController.moveProofs,
  );

  return router;
}
