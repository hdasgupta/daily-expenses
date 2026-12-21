import {
  buildDatabaseBackupZip,
  cleanDatabaseKeepingAdmin,
  getDatabaseBackupStatus,
  restoreDatabaseFromBackupZip,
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

export async function cleanDatabase(req, res, next) {
  try {
    const confirmText = String(req.body?.confirmText || "").trim();
    if (confirmText !== "CLEAN") {
      return res.status(400).json({
        error: 'Type "CLEAN" to confirm wiping all database data.',
      });
    }
    const result = await cleanDatabaseKeepingAdmin({ adminUserId: req.user?.id });
    return res.json({
      ok: true,
      ...result,
    });
  } catch (error) {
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
