/**
 * @file backend/src/controllers/deltaSyncController.js
 * @description HTTP handler for GET /sync/delta?since=<timestamp>.
 * @exports pullDelta
 */

import { getSyncDelta } from "../services/deltaSyncService.js";

export async function pullDelta(req, res, next) {
  try {
    const since = req.query?.since || null;
    const limit = req.query?.limit || 500;
    const payload = await getSyncDelta({ since, limit });
    res.setHeader("Cache-Control", "no-store");
    return res.json(payload);
  } catch (err) {
    return next(err);
  }
}
