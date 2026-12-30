/**
 * @file frontend/src/lib/gpayPdfMatcher.js
 * @description Frontend helper library for Gpay Pdf Matcher.
 * @exports extractPaymentDateFromText, scanUnlinkedGpayPdfs
 */

import * as pdfjsLib from "pdfjs-dist";
import pdfjsWorker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { fetchApiArrayBuffer } from "./api";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorker;

const MONTH_MAP = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

function toIsoIfValid(yearNum, monthNum, dayNum) {
  const y = yearNum < 100 ? 2000 + yearNum : yearNum;
  if (y < 2020 || y > 2040 || monthNum < 1 || monthNum > 12 || dayNum < 1 || dayNum > 31) {
    return "";
  }
  const dt = new Date(Date.UTC(y, monthNum - 1, dayNum));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== monthNum - 1 ||
    dt.getUTCDate() !== dayNum
  ) {
    return "";
  }
  return `${y}-${String(monthNum).padStart(2, "0")}-${String(dayNum).padStart(2, "0")}`;
}

export function extractPaymentDateFromText(rawText) {
  const text = String(rawText || "")
    // Fix merged day+0ct/0ec like "10ct" -> "1 Oct", "10ec" -> "1 Dec"
    .replace(/\b([123])0(ct|ec)\b/gi, "$1 O$2")
    // Fix common OCR month confusions
    .replace(/\b(?:0ec|Oec)\b/gi, "Dec")
    .replace(/\b(?:0ct|Ocf|0cf|Qct|Ocl|Od)\b/gi, "Oct")
    .replace(/\bN0v\b/gi, "Nov")
    .replace(/\b(?:Sapt|5ept|Sep1|Sepl|Sepf)\b/gi, "Sept")
    .replace(/\b(?:Auaust|Auqust|Augu5t|Augus1|Au9ust)\b/gi, "August")
    // Fix OCR reading leading day "1" as "l", "I", or "|" before a month name
    .replace(/(^|[\s,(])([lI|])\s*(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)/gi, "$11 $3")
    // Fix OCR reading "2026" as "2O26", "202b", etc.
    .replace(/\b2[0Oo]2([0-9bBsS])\b/g, (_, d) => {
      const fixed = d === "b" || d === "B" ? "6" : d === "s" || d === "S" ? "5" : d;
      return `202${fixed}`;
    })
    .replace(/\s+/g, " ");

  // 1. "14 Dec 2026", "26 Sept 2026, 5:06 pm", "22? August 2026", "1Oct 2026"
  const dmyWord =
    /\b(\d{1,2})\s*[^\w\n]{0,2}\s*(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s*[.,]?\s*(\d{2,4})\b/i.exec(
      text,
    );
  if (dmyWord) {
    const iso = toIsoIfValid(
      Number(dmyWord[3]),
      MONTH_MAP[dmyWord[2].toLowerCase()],
      Number(dmyWord[1]),
    );
    if (iso) return iso;
  }

  // 2. "Dec 14, 2026" or "Sept 26, 2026"
  const mdyWord =
    /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{1,2})\s*[.,]?\s*(\d{2,4})\b/i.exec(
      text,
    );
  if (mdyWord) {
    const iso = toIsoIfValid(
      Number(mdyWord[3]),
      MONTH_MAP[mdyWord[1].toLowerCase()],
      Number(mdyWord[2]),
    );
    if (iso) return iso;
  }

  // 3. "2026-12-14" or "2026/12/14"
  const ymdNum = /\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b/.exec(text);
  if (ymdNum) {
    const iso = toIsoIfValid(Number(ymdNum[1]), Number(ymdNum[2]), Number(ymdNum[3]));
    if (iso) return iso;
  }

  // 4. "14/12/2026", "14-12-2026", "14/12/26" (Indian DD/MM/YYYY)
  const dmyNum = /\b(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})\b/.exec(text);
  if (dmyNum) {
    const iso = toIsoIfValid(Number(dmyNum[3]), Number(dmyNum[2]), Number(dmyNum[1]));
    if (iso) return iso;
  }

  return "";
}

function extractAmountFallbackFromText(rawText) {
  const text = String(rawText || "");
  const patterns = [
    /payment\s+of\s+[₹$%?ftzFrR]?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s+completed/i,
    /(?:grand\s*total|net\s*(?:amount|payable)|total\s*(?:amount|payable|paid)|amount\s*paid|bill\s*amount)\s*[:\-]?\s*(?:₹|rs\.?|inr)?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i,
    /(?:₹|rs\.?|inr)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i,
  ];
  for (const re of patterns) {
    const m = re.exec(text);
    if (m) {
      const val = Number(m[1].replace(/,/g, ""));
      if (Number.isFinite(val) && val > 0 && val <= 10000000) return val;
    }
  }
  return null;
}

function releaseCanvas(canvas) {
  if (!canvas) return;
  try {
    canvas.width = 0;
    canvas.height = 0;
  } catch {}
}

/**
 * Strips wide white A4 margins and the top "Expense proof" PDF header so embedded
 * dark-mode or light-mode GPay phone screenshots are detected at true contrast.
 */
function cropPdfScreenshotContent(srcCanvas) {
  const w = srcCanvas.width;
  const h = srcCanvas.height;
  if (!w || !h) return srcCanvas;

  const ctx = srcCanvas.getContext("2d", { willReadFrequently: true });
  const data = ctx.getImageData(0, 0, w, h).data;

  // Skip top 6% ("Expense proof" header) and bottom 2% when locating the embedded screenshot box
  const yScanStart = Math.floor(h * 0.06);
  const yScanEnd = Math.floor(h * 0.98);
  let minX = w;
  let maxX = -1;
  let minY = h;
  let maxY = -1;

  for (let y = yScanStart; y < yScanEnd; y += 2) {
    let rowNonWhite = 0;
    let rowFirstX = w;
    let rowLastX = -1;
    for (let x = 0; x < w; x += 2) {
      const idx = (y * w + x) * 4;
      if (data[idx] < 240 || data[idx + 1] < 240 || data[idx + 2] < 240) {
        rowNonWhite += 1;
        if (x < rowFirstX) rowFirstX = x;
        if (x > rowLastX) rowLastX = x;
      }
    }
    if (rowNonWhite >= 8) {
      if (rowFirstX < minX) minX = rowFirstX;
      if (rowLastX > maxX) maxX = rowLastX;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }

  // Pad by 12px so bottom-line descenders (e.g., "g" in "August") are never clipped
  const pad = 12;
  const cropX = Math.max(0, minX - pad);
  const cropY = Math.max(yScanStart, minY - pad);
  const cropMaxX = Math.min(w - 1, maxX + pad);
  const cropMaxY = Math.min(h - 1, maxY + pad);

  const boxW = cropMaxX - cropX + 1;
  const boxH = cropMaxY - cropY + 1;
  if (maxX < 0 || boxW < 80 || boxH < 80) return srcCanvas;
  if (boxW >= w * 0.94 && boxH >= h * 0.94) return srcCanvas;

  const cropped = document.createElement("canvas");
  cropped.width = boxW;
  cropped.height = boxH;
  const cropCtx = cropped.getContext("2d", { willReadFrequently: true });
  cropCtx.drawImage(srcCanvas, cropX, cropY, boxW, boxH, 0, 0, boxW, boxH);
  releaseCanvas(srcCanvas);
  return cropped;
}

/**
 * Prepares a cropped screenshot canvas for Tesseract OCR:
 * - Upscales narrow phone crops (< 560px wide) to 640px so small date text is >= 14px tall
 * - Inverts & contrast-stretches dark-mode screenshots to crisp black-on-white
 */
function buildOcrPreparedCanvas(srcCanvas) {
  const w = srcCanvas.width;
  const h = srcCanvas.height;
  if (!w || !h) return null;

  const srcCtx = srcCanvas.getContext("2d", { willReadFrequently: true });
  const srcData = srcCtx.getImageData(0, 0, w, h).data;

  let lumSum = 0;
  let samples = 0;
  for (let i = 0; i < srcData.length; i += 16) {
    lumSum += 0.299 * srcData[i] + 0.587 * srcData[i + 1] + 0.114 * srcData[i + 2];
    samples += 1;
  }
  const isDark = lumSum / Math.max(samples, 1) < 125;

  const targetW = w < 560 ? 640 : w;
  const targetH = w < 560 ? Math.max(1, Math.round((h * 640) / w)) : h;
  if (!isDark && targetW === w) return null;

  const out = document.createElement("canvas");
  out.width = targetW;
  out.height = targetH;
  const outCtx = out.getContext("2d", { willReadFrequently: true });
  outCtx.imageSmoothingEnabled = true;
  outCtx.imageSmoothingQuality = "high";
  outCtx.drawImage(srcCanvas, 0, 0, w, h, 0, 0, targetW, targetH);

  if (isDark) {
    const outImg = outCtx.getImageData(0, 0, targetW, targetH);
    const d = outImg.data;
    for (let i = 0; i < d.length; i += 4) {
      for (let c = 0; c < 3; c += 1) {
        const inv = 255 - d[i + c];
        const stretched = Math.round(((inv - 20) * 255) / 200);
        d[i + c] = stretched < 0 ? 0 : stretched > 255 ? 255 : stretched;
      }
      d[i + 3] = 255;
    }
    outCtx.putImageData(outImg, 0, 0);
  }

  return out;
}

/**
 * Crops a specific vertical band of the black-on-white OCR canvas, upscales 2x,
 * and binarizes it to pure black-on-white so small date text is 30-40px tall with zero background noise.
 */
function buildBinarizedBandCanvas(ocrCanvas, yStartRatio, yEndRatio) {
  const w = ocrCanvas.width;
  const h = ocrCanvas.height;
  if (!w || !h) return null;
  const sy = Math.floor(h * yStartRatio);
  const sh = Math.max(30, Math.floor(h * (yEndRatio - yStartRatio)));
  const scale = w < 900 ? 2 : 1.5;
  const tw = Math.max(1, Math.round(w * scale));
  const th = Math.max(1, Math.round(sh * scale));

  const band = document.createElement("canvas");
  band.width = tw;
  band.height = th;
  const ctx = band.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(ocrCanvas, 0, sy, w, sh, 0, 0, tw, th);

  const img = ctx.getImageData(0, 0, tw, th);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    const v = lum < 175 ? 0 : 255;
    d[i] = v;
    d[i + 1] = v;
    d[i + 2] = v;
    d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return band;
}

async function renderPdfPage1ToCanvas(arrayBuffer) {
  const loadingTask = pdfjsLib.getDocument({
    data: arrayBuffer,
    disableAutoFetch: true,
    disableStream: true,
  });
  let pdfDoc = null;
  let page = null;
  try {
    pdfDoc = await loadingTask.promise;
    page = await pdfDoc.getPage(1);
    const baseViewport = page.getViewport({ scale: 1.0 });
    const maxDim = Math.max(baseViewport.width || 1, baseViewport.height || 1, 1);
    // Keep A4 render <= 1400px (~5.5MB temp), then crop immediately to the embedded screenshot
    const scale = Math.min(1.8, 1400 / maxDim);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    await page.render({ canvasContext: ctx, viewport }).promise;
    return cropPdfScreenshotContent(canvas);
  } finally {
    try {
      if (page) page.cleanup();
    } catch {}
    try {
      if (pdfDoc) {
        await pdfDoc.cleanup();
        await pdfDoc.destroy();
      }
    } catch {}
    try {
      await loadingTask.destroy();
    } catch {}
  }
}

function yieldToGc(ms = 60) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function scanUnlinkedGpayPdfs({
  files = [],
  missingExpenses = [],
  mappedExpenses = [],
  recognizeCanvas,
  createOcrWorkerPool,
  concurrency = 5,
  extractAmountFromImage,
  resetOcrWorker,
  onProgress,
  onFileScanned,
}) {
  const usedExpenseIds = new Set();
  for (const f of files) {
    if (!f.canRemap) continue;
    const list =
      Array.isArray(f.remapExpenses) && f.remapExpenses.length
        ? f.remapExpenses
        : f.remapExpense?.id
          ? [f.remapExpense]
          : [];
    for (const exp of list) {
      if (exp?.id) usedExpenseIds.add(Number(exp.id));
    }
  }
  const updatedFiles = [...files];

  const toScanIndices = [];
  for (let i = 0; i < updatedFiles.length; i += 1) {
    if (!updatedFiles[i].canRemap) {
      toScanIndices.push(i);
    }
  }

  if (!toScanIndices.length) {
    const remappableCount = updatedFiles.filter(
      (f) => f.canRemap && (f.remapExpenses?.length || f.remapExpense?.id),
    ).length;
    return { files: updatedFiles, remappableCount };
  }

  const threadCount = Math.max(1, Math.min(Number(concurrency) || 5, toScanIndices.length, 10));
  const pool =
    typeof createOcrWorkerPool === "function" ? await createOcrWorkerPool(threadCount) : null;
  const activeThreads = pool?.size || 1;

  let cursor = 0;
  let completed = 0;

  const processOne = async (idx, recognizeFn) => {
    const file = updatedFiles[idx];
    let pageCanvas = null;
    let ocrCanvas = null;
    let bandCanvas = null;
    let arrayBuffer = null;
    try {
      arrayBuffer = await fetchApiArrayBuffer(
        `/expenses/proofs/unlinked-pdf-file?key=${encodeURIComponent(file.key)}`,
      );
      pageCanvas = await renderPdfPage1ToCanvas(arrayBuffer);
      arrayBuffer = null;

      ocrCanvas = buildOcrPreparedCanvas(pageCanvas);
      const targetForOcr = ocrCanvas || pageCanvas;
      const ocrRes = await recognizeFn(targetForOcr);

      let fullText = ocrRes?.data?.text || "";
      let ocrDate = extractPaymentDateFromText(fullText);

      // Fallback bands: dark-mode middle strip (29-45%), white-mode bottom strip (72-100%), upper strip (8-30%)
      const fallbackBands = [
        [0.29, 0.45],
        [0.72, 1.0],
        [0.08, 0.3],
      ];
      for (const [yStart, yEnd] of fallbackBands) {
        if (ocrDate) break;
        bandCanvas = buildBinarizedBandCanvas(targetForOcr, yStart, yEnd);
        if (bandCanvas) {
          const bandRes = await recognizeFn(bandCanvas);
          releaseCanvas(bandCanvas);
          bandCanvas = null;
          const bandText = bandRes?.data?.text || "";
          ocrDate = extractPaymentDateFromText(bandText);
          if (bandText) {
            fullText = `${fullText}\n${bandText}`;
          }
        }
      }

      releaseCanvas(ocrCanvas);
      ocrCanvas = null;

      const ocrAmount =
        (await extractAmountFromImage(pageCanvas, fullText, recognizeFn)) ??
        extractAmountFallbackFromText(fullText);

      // Synchronous check+claim on usedExpenseIds avoids any race across concurrent workers
      if (ocrDate && ocrAmount != null) {
        const unmappedMatches = missingExpenses.filter(
          (exp) =>
            !usedExpenseIds.has(Number(exp.id)) &&
            String(exp.expenseDate || "").slice(0, 10) === ocrDate &&
            Math.abs(Number(exp.amount || 0) - Number(ocrAmount)) < 0.01,
        );
        const mappedMatches = mappedExpenses.filter(
          (exp) =>
            String(exp.expenseDate || "").slice(0, 10) === ocrDate &&
            Math.abs(Number(exp.amount || 0) - Number(ocrAmount)) < 0.01,
        );
        if (unmappedMatches.length === 1) {
          const match = unmappedMatches[0];
          const mappedObj = {
            id: Number(match.id),
            expenseDate: match.expenseDate,
            amount: Number(match.amount || 0),
            itemName: match.itemName || "Expense",
          };
          usedExpenseIds.add(mappedObj.id);
          updatedFiles[idx] = {
            ...file,
            canRemap: true,
            ocrDate,
            ocrAmount,
            statusNote: `Matched by GPay (${ocrDate} · ₹${Number(ocrAmount).toFixed(2)})`,
            remapExpense: mappedObj,
            remapExpenses: [mappedObj],
          };
        } else if (unmappedMatches.length > 1) {
          updatedFiles[idx] = {
            ...file,
            ocrDate,
            ocrAmount,
            statusNote: `GPay OCR: ${ocrDate} · ₹${Number(ocrAmount).toFixed(2)} (${unmappedMatches.length} similar unmapped expenses found)`,
          };
        } else if (mappedMatches.length > 0) {
          updatedFiles[idx] = {
            ...file,
            ocrDate,
            ocrAmount,
            statusNote: `GPay OCR: ${ocrDate} · ₹${Number(ocrAmount).toFixed(2)} (similar expense already mapped)`,
          };
        } else {
          updatedFiles[idx] = {
            ...file,
            ocrDate,
            ocrAmount,
            statusNote: `GPay OCR: ${ocrDate} · ₹${Number(ocrAmount).toFixed(2)} (no expenses to map)`,
          };
        }
      } else {
        updatedFiles[idx] = {
          ...file,
          ocrDate,
          ocrAmount,
          statusNote: `GPay OCR: ${ocrDate || "no date"} · ${
            ocrAmount != null ? `₹${Number(ocrAmount).toFixed(2)}` : "no amount"
          }`,
        };
      }
    } catch (err) {
      updatedFiles[idx] = {
        ...file,
        statusNote: `OCR scan failed: ${err?.message || "Unable to read PDF"}`,
      };
    } finally {
      arrayBuffer = null;
      releaseCanvas(bandCanvas);
      bandCanvas = null;
      releaseCanvas(ocrCanvas);
      ocrCanvas = null;
      releaseCanvas(pageCanvas);
      pageCanvas = null;

      completed += 1;
      const currentRemappable = updatedFiles.filter(
        (f) => f.canRemap && (f.remapExpenses?.length || f.remapExpense?.id),
      ).length;
      if (typeof onProgress === "function") {
        onProgress({
          current: completed,
          total: toScanIndices.length,
          threads: activeThreads,
          key: file.key,
        });
      }
      if (typeof onFileScanned === "function") {
        onFileScanned({
          index: idx,
          file: updatedFiles[idx],
          remappableCount: currentRemappable,
        });
      }
    }
  };

  try {
    if (typeof onProgress === "function") {
      onProgress({
        current: 0,
        total: toScanIndices.length,
        threads: activeThreads,
        key: "",
      });
    }
    const workers = Array.from({ length: activeThreads }, (_, workerIdx) =>
      (async () => {
        const recognizeFn = pool
          ? (canvas) => pool.recognizeWith(workerIdx, canvas)
          : recognizeCanvas;
        while (cursor < toScanIndices.length) {
          const nextIdx = toScanIndices[cursor];
          cursor += 1;
          await processOne(nextIdx, recognizeFn);
          await yieldToGc(20);
        }
      })(),
    );
    await Promise.all(workers);
  } finally {
    if (pool && typeof pool.terminateAll === "function") {
      await pool.terminateAll();
    } else if (typeof resetOcrWorker === "function") {
      await resetOcrWorker();
    }
  }

  const remappableCount = updatedFiles.filter(
    (f) => f.canRemap && (f.remapExpenses?.length || f.remapExpense?.id),
  ).length;
  return { files: updatedFiles, remappableCount };
}


function pdfImageObjToCanvas(imgObj) {
  if (!imgObj) return null;
  const width = Number(imgObj.width || imgObj.bitmap?.width || 0);
  const height = Number(imgObj.height || imgObj.bitmap?.height || 0);
  if (width <= 0 || height <= 0) return null;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;

  if (imgObj.bitmap) {
    ctx.drawImage(imgObj.bitmap, 0, 0, width, height);
    return canvas;
  }

  if (
    typeof HTMLImageElement !== "undefined" &&
    (imgObj instanceof HTMLImageElement || imgObj instanceof HTMLCanvasElement)
  ) {
    ctx.drawImage(imgObj, 0, 0, width, height);
    return canvas;
  }

  const data = imgObj.data;
  if (!data || !data.length) return null;

  const imageData = ctx.createImageData(width, height);
  const out = imageData.data;
  const pixelCount = width * height;

  if (data.length === pixelCount * 4) {
    out.set(data);
  } else if (data.length === pixelCount * 3) {
    for (let s = 0, d = 0; s < data.length; s += 3, d += 4) {
      out[d] = data[s];
      out[d + 1] = data[s + 1];
      out[d + 2] = data[s + 2];
      out[d + 3] = 255;
    }
  } else if (data.length === pixelCount) {
    for (let s = 0, d = 0; s < data.length; s += 1, d += 4) {
      const v = data[s];
      out[d] = v;
      out[d + 1] = v;
      out[d + 2] = v;
      out[d + 3] = 255;
    }
  } else {
    return null;
  }

  ctx.putImageData(imageData, 0, 0);
  return canvas;
}

async function extractOnlyImageFromPdfToCanvas(arrayBuffer) {
  const loadingTask = pdfjsLib.getDocument({
    data: arrayBuffer,
    disableAutoFetch: true,
    disableStream: true,
  });
  let pdfDoc = null;
  let page = null;
  try {
    pdfDoc = await loadingTask.promise;
    page = await pdfDoc.getPage(1);
    const opList = await page.getOperatorList();
    const { OPS } = pdfjsLib;

    let extractedCanvas = null;
    let bestArea = 0;

    for (let i = 0; i < opList.fnArray.length; i += 1) {
      const fn = opList.fnArray[i];
      const args = opList.argsArray[i];
      let candidateObj = null;

      if (fn === OPS.paintInlineImageXObject && args?.[0]) {
        candidateObj = args[0];
      } else if (
        (fn === OPS.paintImageXObject ||
          fn === OPS.paintImageXObjectRepeat ||
          fn === OPS.paintJpegXObject) &&
        args?.[0]
      ) {
        const imgName = String(args[0]);
        const store = imgName.startsWith("g_") ? page.commonObjs : page.objs;
        candidateObj = await new Promise((resolve) => {
          let done = false;
          const timer = setTimeout(() => {
            if (!done) {
              done = true;
              resolve(null);
            }
          }, 2500);
          try {
            store.get(imgName, (obj) => {
              if (!done) {
                done = true;
                clearTimeout(timer);
                resolve(obj || null);
              }
            });
          } catch {
            if (!done) {
              done = true;
              clearTimeout(timer);
              resolve(null);
            }
          }
        });
      }

      if (candidateObj) {
        const c = pdfImageObjToCanvas(candidateObj);
        if (c) {
          const area = c.width * c.height;
          if (area > bestArea) {
            releaseCanvas(extractedCanvas);
            extractedCanvas = c;
            bestArea = area;
          } else {
            releaseCanvas(c);
          }
        }
      }
    }

    return extractedCanvas;
  } finally {
    try {
      if (page) page.cleanup();
    } catch {}
    try {
      if (pdfDoc) {
        await pdfDoc.cleanup();
        await pdfDoc.destroy();
      }
    } catch {}
    try {
      await loadingTask.destroy();
    } catch {}
  }
}

export async function scanProofPdfAmounts({
  items = [],
  recognizeCanvas,
  createOcrWorkerPool,
  concurrency = 3,
  extractAmountFromImage,
  onItemScanned,
  isCancelled,
}) {
  if (!Array.isArray(items) || !items.length) return {};

  const results = {};
  const threadCount = Math.max(1, Math.min(Number(concurrency) || 3, items.length, 6));
  const pool =
    typeof createOcrWorkerPool === "function" ? await createOcrWorkerPool(threadCount) : null;

  let cursor = 0;

  const processOne = async (item, recognizeFn) => {
    if (isCancelled?.()) return;
    let imageCanvas = null;
    let ocrCanvas = null;
    let arrayBuffer = null;
    let amount = null;

    try {
      arrayBuffer = await fetchApiArrayBuffer(`/expenses/${encodeURIComponent(item.expenseId)}/proof-file`);
      if (isCancelled?.()) return;

      // Extract the embedded image directly from the PDF (fallback to page 1 render only if none found)
      imageCanvas = await extractOnlyImageFromPdfToCanvas(arrayBuffer.slice(0));
      if (!imageCanvas && !isCancelled?.()) {
        imageCanvas = await renderPdfPage1ToCanvas(arrayBuffer);
      }
      arrayBuffer = null;

      if (imageCanvas && !isCancelled?.()) {
        ocrCanvas = buildOcrPreparedCanvas(imageCanvas);
        const targetForOcr = ocrCanvas || imageCanvas;
        const ocrRes = await recognizeFn(targetForOcr);
        const fullText = ocrRes?.data?.text || "";
        releaseCanvas(ocrCanvas);
        ocrCanvas = null;

        if (!isCancelled?.()) {
          const imgAmt =
            typeof extractAmountFromImage === "function"
              ? await extractAmountFromImage(imageCanvas, fullText, recognizeFn)
              : null;
          amount = imgAmt ?? extractAmountFallbackFromText(fullText);
        }
      }
    } catch {
      amount = null;
    } finally {
      arrayBuffer = null;
      releaseCanvas(ocrCanvas);
      releaseCanvas(imageCanvas);
    }

    if (!isCancelled?.()) {
      results[item.id] = amount;
      onItemScanned?.({ id: item.id, amount });
    }
  };

  try {
    if (pool && pool.size > 0) {
      const workerLoop = async (slotIndex) => {
        const recognizeFn = (canvas) =>
          typeof pool.recognizeWith === "function"
            ? pool.recognizeWith(slotIndex, canvas)
            : recognizeCanvas(canvas);
        while (!isCancelled?.()) {
          const nextIdx = cursor;
          if (nextIdx >= items.length) break;
          cursor += 1;
          await processOne(items[nextIdx], recognizeFn);
          await yieldToGc(40);
        }
      };
      await Promise.all(Array.from({ length: pool.size }, (_, slot) => workerLoop(slot)));
    } else {
      for (const item of items) {
        if (isCancelled?.()) break;
        await processOne(item, recognizeCanvas);
        await yieldToGc(40);
      }
    }
  } finally {
    if (pool && typeof pool.terminateAll === "function") {
      await pool.terminateAll();
    }
  }

  return results;
}
