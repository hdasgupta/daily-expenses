/**
 * @file backend/src/services/proofDedupe/pdfSignature.js
 * @description Deterministic PDF embedded-image SHA-256 hashing and S3 proof key helpers.
 */

import crypto from "node:crypto";
import { q } from "../../db/index.js";
import { runCpuInWorker } from "../cpuWorkerPool.js";
import { getObjectBuffer, headObjectMeta } from "../storageService.js";

export function isPdfMagic(buffer) {
  return (
    Buffer.isBuffer(buffer) &&
    buffer.length >= 5 &&
    buffer.subarray(0, 5).toString("ascii") === "%PDF-"
  );
}

/**
 * Extracts deterministic SHA-256 signatures for all embedded `/Subtype /Image`
 * streams inside a PDF buffer so identical receipt images wrapped in different
 * PDF metadata/timestamps are still detected as duplicates.
 */
export function computePdfContentSignature(pdfBuffer) {
  const text = pdfBuffer.toString("latin1");
  const imageHashes = [];
  const streamToken = "stream";
  let searchPos = 0;

  while (searchPos < text.length) {
    const streamIdx = text.indexOf(streamToken, searchPos);
    if (streamIdx === -1) break;

    // Ensure "stream" is preceded by whitespace/dict end and followed by newline
    const prevChar = streamIdx > 0 ? text[streamIdx - 1] : " ";
    const afterStreamIdx = streamIdx + streamToken.length;
    const next1 = text[afterStreamIdx];
    const next2 = text[afterStreamIdx + 1];

    let dataStart = -1;
    if (next1 === "\r" && next2 === "\n") {
      dataStart = afterStreamIdx + 2;
    } else if (next1 === "\n" || next1 === "\r") {
      dataStart = afterStreamIdx + 1;
    }

    if (dataStart === -1 || !/[\s>\]]/.test(prevChar)) {
      searchPos = afterStreamIdx;
      continue;
    }

    const endStreamIdx = text.indexOf("endstream", dataStart);
    if (endStreamIdx === -1) break;

    // Inspect the preceding object dictionary (bounded lookback)
    const dictWindowStart = Math.max(0, streamIdx - 1200);
    const dictSlice = text.slice(dictWindowStart, streamIdx);
    const lastDictOpen = dictSlice.lastIndexOf("<<");
    const dictText = lastDictOpen !== -1 ? dictSlice.slice(lastDictOpen) : dictSlice;

    if (/\/Subtype\s*\/Image\b/.test(dictText)) {
      let dataEnd = endStreamIdx;
      if (dataEnd > dataStart && text[dataEnd - 1] === "\n") dataEnd -= 1;
      if (dataEnd > dataStart && text[dataEnd - 1] === "\r") dataEnd -= 1;

      if (dataEnd > dataStart) {
        const imgBytes = pdfBuffer.subarray(dataStart, dataEnd);
        const widthMatch = dictText.match(/\/Width\s+(\d+)/);
        const heightMatch = dictText.match(/\/Height\s+(\d+)/);
        const dims = `${widthMatch ? widthMatch[1] : ""}x${heightMatch ? heightMatch[1] : ""}`;
        const streamHash = crypto.createHash("sha256").update(imgBytes).digest("hex");
        imageHashes.push(`${dims}:${streamHash}`);
      }
    }

    searchPos = endStreamIdx + "endstream".length;
  }

  if (imageHashes.length > 0) {
    imageHashes.sort();
    const combined = crypto.createHash("sha256").update(imageHashes.join("|")).digest("hex");
    return `img:${combined}`;
  }

  const fullHash = crypto.createHash("sha256").update(pdfBuffer).digest("hex");
  return `pdf:${fullHash}`;
}

export async function mapInBatches(items, batchSize, worker) {
  const results = [];
  for (let i = 0; i < items.length; i += batchSize) {
    const slice = items.slice(i, i + batchSize);
    const batchOut = await Promise.all(slice.map(worker));
    results.push(...batchOut);
  }
  return results;
}

export async function fetchExpensePdfRows() {
  const res = await q(
    `SELECT e.id,
            e.expense_date::text AS expense_date,
            e.total_cost::float8 AS amount,
            e.proof_key,
            c.name AS category_name,
            COALESCE(i.name, e.other_item, '') AS item_name
       FROM (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e
       LEFT JOIN public.categories c ON c.id = e.category_id
       LEFT JOIN public.items i ON i.id = e.item_id
      WHERE e.proof_key IS NOT NULL
        AND TRIM(e.proof_key) <> ''
      ORDER BY e.expense_date DESC, e.id DESC`,
  );
  return res.rows || [];
}

export async function resolvePdfHashForKey(key) {
  const lower = String(key || "").toLowerCase();
  const looksLikePdfKey = lower.endsWith(".pdf") || lower.includes(".pdf?");
  if (!looksLikePdfKey) {
    const meta = await headObjectMeta(key);
    if (
      !meta ||
      !String(meta.contentType || "")
        .toLowerCase()
        .includes("pdf")
    ) {
      return null;
    }
  }
  try {
    const buf = await getObjectBuffer(key);
    if (!buf || !buf.length) return null;
    if (!looksLikePdfKey && !isPdfMagic(buf)) return null;
    const sha256 =
      buf.length >= 16_384
        ? await runCpuInWorker("pdf-signature", { buffer: buf })
        : computePdfContentSignature(buf);
    return {
      key,
      sha256,
      sizeBytes: buf.length,
    };
  } catch (err) {
    console.warn("Skipped unreadable S3 proof key during PDF scan", {
      key,
      error: err?.message || String(err),
    });
    return null;
  }
}


export function parseExpenseIdFromProofKey(key) {
  const m = /^expense-proofs\/(\d+)\/[^/]+\.pdf$/i.exec(String(key || "").trim());
  return m ? Number(m[1]) : null;
}

