/**
 * @file frontend/src/lib/proofScanner/scanners.js
 * @description High-level proof scanning entrypoints for images, PDFs, files, and concurrent batches.
 */

import { createOcrWorkerPool, recognizeCanvasFast } from "./ocrEngine";
import {
  buildBinarizedBandCanvas,
  buildNormalizedCanvas,
  buildOcrPreparedCanvas,
  imageElementToCanvas,
  loadImageElement,
  releaseCanvas,
  yieldToGc,
} from "./canvasUtils";
import { buildPureHeroDigitsCanvas } from "./heroDigits";
import { extractProofCanvasFromPdf } from "./pdfExtract";
import {
  extractAmountFromFullText,
  extractBillAmountFromText,
  extractPaymentDateFromText,
  parseStrictCurrencyNumber,
  stripMisreadRupeePrefixAgainstBill,
} from "./textParsers";

export async function detectAmountFromImage(
  img,
  precomputedFullText = "",
  recognizeFn = recognizeCanvasFast,
) {
  let heroCandidate = null;
  const pureDigitsCanvas = buildPureHeroDigitsCanvas(img);
  if (pureDigitsCanvas) {
    try {
      if (typeof window !== "undefined" && "TextDetector" in window) {
        try {
          const detector = new window.TextDetector();
          const blocks = await detector.detect(pureDigitsCanvas);
          const joined = (blocks || [])
            .map((b) => String(b?.rawValue || "").trim())
            .filter(Boolean)
            .join("")
            .replace(/(\d)\s*\.\s*(\d)/g, "$1.$2");
          const joinedVal = parseStrictCurrencyNumber(joined);
          if (joinedVal !== null) heroCandidate = joinedVal;
        } catch {
          // Continue to Tesseract worker
        }
      }

      if (heroCandidate === null) {
        const pureResult = await recognizeFn(pureDigitsCanvas);
        const pureText = String(pureResult?.data?.text || "")
          .replace(/(\d)\s*\.\s*(\d)/g, "$1.$2")
          .trim();
        const tokenMatch = pureText.match(/([1-9][0-9,]*(?:\.[0-9]{1,2})?)/);
        if (tokenMatch) {
          const val = parseStrictCurrencyNumber(tokenMatch[1]);
          if (val !== null) heroCandidate = val;
        }
      }
    } finally {
      releaseCanvas(pureDigitsCanvas);
    }
  }

  const heroIntStr = heroCandidate !== null ? String(Math.floor(heroCandidate)) : "";
  if (heroCandidate !== null && (heroIntStr.length < 4 || !/^[1237]/.test(heroIntStr))) {
    return heroCandidate;
  }

  let fullText = String(precomputedFullText || "");
  if (!fullText) {
    const fallbackWidth = Math.max(480, Math.min(720, (img.naturalWidth || img.width || 380) * 2));
    const fallbackCanvas = buildNormalizedCanvas(
      img,
      { x: 0.03, y: 0.04, w: 0.94, h: 0.78 },
      fallbackWidth,
    );
    try {
      const fullResult = await recognizeFn(fallbackCanvas);
      fullText = fullResult?.data?.text || "";
    } finally {
      releaseCanvas(fallbackCanvas);
    }
  }
  const billAmount = extractBillAmountFromText(fullText);
  const fallbackVal = extractAmountFromFullText(fullText);
  const cleanedHero = stripMisreadRupeePrefixAgainstBill(heroCandidate, billAmount);

  if (cleanedHero !== null && fallbackVal !== null) {
    const heroStr = String(cleanedHero);
    const fallbackStr = String(fallbackVal);
    if (
      heroStr.length === fallbackStr.length + 1 &&
      /^[1237]/.test(heroStr) &&
      heroStr.endsWith(fallbackStr)
    ) {
      return fallbackVal;
    }
    if (
      fallbackStr.length === heroStr.length + 1 &&
      /^[1237]/.test(fallbackStr) &&
      fallbackStr.endsWith(heroStr)
    ) {
      return cleanedHero;
    }
    return cleanedHero;
  }

  return cleanedHero ?? fallbackVal;
}

/**
 * Generalized scanner for any proof canvas (from an image file or extracted from a PDF).
 * Returns { amount, date, text }.
 */
export async function scanProofCanvas(
  imageCanvas,
  {
    recognizeFn = recognizeCanvasFast,
    extractAmount = true,
    extractDate = false,
    isCancelled,
  } = {},
) {
  if (!imageCanvas || isCancelled?.()) {
    return { amount: null, date: "", text: "" };
  }

  let ocrCanvas = null;
  let bandCanvas = null;
  try {
    let fullText = "";
    let date = "";

    // Fast path when only amount is requested: hero-digits isolation can succeed without full-page OCR
    if (extractAmount && !extractDate) {
      const quickAmount = await detectAmountFromImage(imageCanvas, "", recognizeFn);
      if (quickAmount != null) {
        return { amount: quickAmount, date: "", text: "" };
      }
    }

    ocrCanvas = buildOcrPreparedCanvas(imageCanvas);
    const targetForOcr = ocrCanvas || imageCanvas;
    const ocrRes = await recognizeFn(targetForOcr);
    fullText = ocrRes?.data?.text || "";

    if (extractDate) {
      date = extractPaymentDateFromText(fullText);
      const fallbackBands = [
        [0.29, 0.45],
        [0.72, 1.0],
        [0.08, 0.3],
      ];
      for (const [yStart, yEnd] of fallbackBands) {
        if (date || isCancelled?.()) break;
        bandCanvas = buildBinarizedBandCanvas(targetForOcr, yStart, yEnd);
        if (bandCanvas) {
          const bandRes = await recognizeFn(bandCanvas);
          releaseCanvas(bandCanvas);
          bandCanvas = null;
          const bandText = bandRes?.data?.text || "";
          date = extractPaymentDateFromText(bandText);
          if (bandText) {
            fullText = `${fullText}\n${bandText}`;
          }
        }
      }
    }

    releaseCanvas(ocrCanvas);
    ocrCanvas = null;

    if (isCancelled?.()) {
      return { amount: null, date: "", text: "" };
    }

    const amount = extractAmount
      ? await detectAmountFromImage(imageCanvas, fullText, recognizeFn)
      : null;

    return { amount, date, text: fullText };
  } finally {
    releaseCanvas(bandCanvas);
    releaseCanvas(ocrCanvas);
  }
}

/**
 * Generalized scanner for a PDF proof ArrayBuffer. Extracts the embedded proof image directly
 * (falling back to page 1 render) and scans it for amount and/or date.
 */
export async function scanProofPdfBuffer(
  arrayBuffer,
  {
    recognizeFn = recognizeCanvasFast,
    extractAmount = true,
    extractDate = false,
    isCancelled,
  } = {},
) {
  if (!arrayBuffer || isCancelled?.()) {
    return { amount: null, date: "", text: "" };
  }
  let imageCanvas = null;
  try {
    imageCanvas = await extractProofCanvasFromPdf(arrayBuffer);
    if (!imageCanvas || isCancelled?.()) {
      return { amount: null, date: "", text: "" };
    }
    return await scanProofCanvas(imageCanvas, {
      recognizeFn,
      extractAmount,
      extractDate,
      isCancelled,
    });
  } finally {
    releaseCanvas(imageCanvas);
  }
}

/**
 * Generalized scanner for any uploaded proof File (PNG/JPEG/WebP image OR PDF).
 */
export async function scanProofFile(
  file,
  { extractAmount = true, extractDate = false, recognizeFn = recognizeCanvasFast } = {},
) {
  if (!file) return { amount: null, date: "", text: "" };
  const name = String(file.name || "");
  const type = String(file.type || "").toLowerCase();
  const isPdf = type === "application/pdf" || /\.pdf$/i.test(name);
  const isImage = type.startsWith("image/") || /\.(?:png|jpe?g|webp)$/i.test(name);

  if (isPdf) {
    const buffer = await file.arrayBuffer();
    return scanProofPdfBuffer(buffer, { recognizeFn, extractAmount, extractDate });
  }
  if (isImage) {
    const img = await loadImageElement(file);
    let canvas = null;
    try {
      canvas = imageElementToCanvas(img);
      if (!canvas) return { amount: null, date: "", text: "" };
      return await scanProofCanvas(canvas, { recognizeFn, extractAmount, extractDate });
    } finally {
      releaseCanvas(canvas);
    }
  }
  return { amount: null, date: "", text: "" };
}

export async function detectAmountFromProofFile(file) {
  const { amount } = await scanProofFile(file, { extractAmount: true, extractDate: false });
  return amount;
}

/**
 * Generalized concurrent batch runner for scanning multiple remote proof PDFs.
 * Manages an OCR worker pool automatically and reports progress/results per item.
 */
export async function scanProofBatch({
  items = [],
  fetchBuffer,
  extractAmount = true,
  extractDate = false,
  concurrency = 3,
  onProgress,
  onItemScanned,
  isCancelled,
}) {
  if (!Array.isArray(items) || !items.length) return [];

  const threadCount = Math.max(1, Math.min(Number(concurrency) || 3, items.length, 10));
  const pool = await createOcrWorkerPool(threadCount);
  const activeThreads = pool?.size || 1;
  const results = new Array(items.length);

  let cursor = 0;
  let completed = 0;

  try {
    if (typeof onProgress === "function") {
      onProgress({ current: 0, total: items.length, threads: activeThreads, item: null });
    }

    const workerLoop = async (slotIndex) => {
      const recognizeFn =
        pool && typeof pool.recognizeWith === "function"
          ? (canvas) => pool.recognizeWith(slotIndex, canvas)
          : recognizeCanvasFast;

      while (!isCancelled?.()) {
        const idx = cursor;
        if (idx >= items.length) break;
        cursor += 1;
        const item = items[idx];

        let scanResult = { amount: null, date: "", text: "", error: null };
        try {
          const arrayBuffer = await fetchBuffer(item, idx);
          if (!isCancelled?.()) {
            const scanned = await scanProofPdfBuffer(arrayBuffer, {
              recognizeFn,
              extractAmount,
              extractDate,
              isCancelled,
            });
            scanResult = { ...scanned, error: null };
          }
        } catch (err) {
          scanResult = {
            amount: null,
            date: "",
            text: "",
            error: err?.message || "Unable to read proof PDF",
          };
        }

        if (!isCancelled?.()) {
          results[idx] = scanResult;
          completed += 1;
          onItemScanned?.({ index: idx, item, result: scanResult });
          onProgress?.({ current: completed, total: items.length, threads: activeThreads, item });
        }

        await yieldToGc(25);
      }
    };

    await Promise.all(Array.from({ length: activeThreads }, (_, slot) => workerLoop(slot)));
  } finally {
    if (pool && typeof pool.terminateAll === "function") {
      await pool.terminateAll();
    }
  }

  return results;
}
