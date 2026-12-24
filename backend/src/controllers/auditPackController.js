/**
 * @file backend/src/controllers/auditPackController.js
 * @description Express request controller for Audit Pack Controller.
 * @exports preview, download, downloadHtml
 */

import {
  generateAuditPackHtml,
  generateAuditPackPdf,
  getAuditPackPreview,
} from "../services/auditPackService.js";

export async function preview(req, res) {
  const month = String(req.query.month || "").trim();
  const locationId = String(req.query.locationId || "").trim();
  const data = await getAuditPackPreview({ month, locationId });
  res.json(data);
}

export async function download(req, res) {
  const month = String(req.query.month || "").trim();
  const locationId = String(req.query.locationId || "").trim();
  const { filename, buffer } = await generateAuditPackPdf({ month, locationId });
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.setHeader("Content-Length", String(buffer.length));
  res.setHeader("Cache-Control", "no-store");
  res.send(buffer);
}

export async function downloadHtml(req, res) {
  const month = String(req.query.month || "").trim();
  const locationId = String(req.query.locationId || "").trim();
  const { filename, html } = await generateAuditPackHtml({ month, locationId });
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.setHeader("Cache-Control", "no-store");
  res.send(html);
}
