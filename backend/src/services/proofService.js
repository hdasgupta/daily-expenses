/**
 * @file backend/src/services/proofService.js
 * @description Backend business-logic service for Proof Service.
 * @exports uploadExpenseProof, uploadRemoteProof
 */

import crypto from "crypto";
import { q } from "../db/index.js";
import { runPdfInWorker } from "./pdfWorkerPool.js";
import { deleteObject, uploadObject } from "./storageService.js";
import { findExpense, setProofKey } from "../models/expenseModel.js";

const allowedPdf = "application/pdf";
const allowedImages = new Set(["image/png", "image/jpeg", "image/jpg"]);
function imageToPdf(buffer, mimeType) {
  return runPdfInWorker("proof-image", { buffer, mimeType });
}
export async function uploadExpenseProof(expenseId, file) {
  if (file.mimetype !== allowedPdf && !allowedImages.has(file.mimetype))
    throw new Error("Only PDF, PNG, or JPEG proof files are supported");
  const existing = await findExpense(expenseId);
  const oldProofKey = String(existing?.proof_key || "").trim();
  const buffer = allowedImages.has(file.mimetype)
    ? await imageToPdf(file.buffer, file.mimetype)
    : file.buffer;
  const key = `expense-proofs/${expenseId}/${crypto.randomUUID()}.pdf`;
  await uploadObject(key, buffer, "application/pdf");
  await setProofKey(expenseId, key);
  if (oldProofKey && oldProofKey !== key) {
    try {
      const stillUsed = await q(`SELECT 1 FROM (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) expenses WHERE proof_key = $1 LIMIT 1`, [
        oldProofKey,
      ]);
      if (Number(stillUsed.rowCount || 0) === 0) {
        await deleteObject(oldProofKey);
      }
    } catch (err) {
      console.error("Failed to remove old expense proof from S3 bucket", {
        expenseId,
        oldProofKey,
        error: err?.message || String(err),
      });
    }
  }
  return key;
}
export async function uploadRemoteProof(expenseId, url) {
  const response = await fetch(url, {
    redirect: "follow",
    headers: { "User-Agent": "Mozilla/5.0" },
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const contentType = (response.headers.get("content-type") || allowedPdf)
    .split(";")[0]
    .trim()
    .toLowerCase();
  const buffer = Buffer.from(await response.arrayBuffer());
  if (contentType.includes("text/html"))
    throw new Error(
      "Google Drive returned an HTML page instead of the file. Make the Drive file accessible to anyone with the link.",
    );
  const fileLike = { mimetype: contentType, buffer };
  return uploadExpenseProof(expenseId, fileLike);
}
