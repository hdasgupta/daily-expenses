/**
 * @file backend/src/controllers/databaseBackupController.js
 * @description Admin-only HTTP handlers for database status checks, ZIP backup downloads, reset PIN configuration, database cleaning, and ZIP restore uploads.
 * @exports getStatus, downloadBackup, setResetPin, cleanDatabase, restoreBackup
 */

import {
  buildDatabaseBackupZip,
  cleanDatabaseKeepingAdmin,
  cloneDatabaseToTarget,
  getDatabaseBackupStatus,
  moveProofsToNewBucket,
  restoreDatabaseFromBackupZip,
  setDatabaseResetPin,
} from "../services/databaseBackupService.js";

export async function getStatus(req, res, next) {
  try {
    const status = await getDatabaseBackupStatus();
    return res.json(status);
  } catch (error) {
    return next(error);
  }
}

export async function downloadBackup(req, res, next) {
  try {
    const createdBy = req.user?.email || req.user?.full_name || String(req.user?.id || "");
    const { buffer, filename, tableCount, totalRows } = await buildDatabaseBackupZip({ createdBy });
    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.setHeader("X-Backup-Tables", String(tableCount));
    res.setHeader("X-Backup-Rows", String(totalRows));
    return res.send(buffer);
  } catch (error) {
    return next(error);
  }
}

export async function setResetPin(req, res, next) {
  try {
    const result = await setDatabaseResetPin({
      currentPin: req.body?.currentPin,
      newPin: req.body?.newPin,
      updatedBy: req.user?.id || null,
    });
    return res.json({
      ok: true,
      ...result,
    });
  } catch (error) {
    if (error?.status) {
      return res.status(error.status).json({ error: error.message });
    }
    return next(error);
  }
}

export async function cleanDatabase(req, res, next) {
  try {
    const result = await cleanDatabaseKeepingAdmin({
      adminUserId: req.user?.id,
      resetPin: req.body?.resetPin,
    });
    return res.json({
      ok: true,
      ...result,
    });
  } catch (error) {
    if (error?.status) {
      return res.status(error.status).json({ error: error.message });
    }
    return next(error);
  }
}

export async function restoreBackup(req, res, next) {
  try {
    const file = req.file;
    if (!file || !file.buffer) {
      return res.status(400).json({ error: "Backup ZIP file is required." });
    }
    const result = await restoreDatabaseFromBackupZip(file.buffer);
    return res.json({
      ok: true,
      ...result,
    });
  } catch (error) {
    if (error?.status) {
      return res.status(error.status).json({
        error: error.message,
        ...(error.details ? error.details : {}),
      });
    }
    return next(error);
  }
}


export async function cloneToTarget(req, res, next) {
  try {
    const result = await cloneDatabaseToTarget({
      connectionUrl: req.body?.connectionUrl,
      username: req.body?.username,
      password: req.body?.password,
      ssl: req.body?.ssl,
    });
    return res.json({
      ok: true,
      ...result,
    });
  } catch (error) {
    if (error?.status) {
      return res.status(error.status).json({
        error: error.message,
        ...(error.details ? error.details : {}),
      });
    }
    return next(error);
  }
}


export async function moveProofs(req, res, next) {
  try {
    const result = await moveProofsToNewBucket({
      targetBucket: req.body?.targetBucket,
      targetEndpoint: req.body?.targetEndpoint,
      targetRegion: req.body?.targetRegion,
      targetAccessKeyId: req.body?.targetAccessKeyId,
      targetSecretAccessKey: req.body?.targetSecretAccessKey,
      deleteFromSource: req.body?.deleteFromSource !== false,
      prefix: req.body?.prefix,
    });
    return res.json({
      ok: true,
      ...result,
    });
  } catch (error) {
    if (error?.status) {
      return res.status(error.status).json({
        error: error.message,
        ...(error.details ? error.details : {}),
      });
    }
    return next(error);
  }
}
