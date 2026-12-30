/**
 * @file frontend/src/lib/proofScanner.js
 * @description Generalized proof scanning engine for images and PDFs (GPay/UPI screenshots,
 * bills, and receipts). Consolidates Tesseract OCR worker/pool management, native PDF image
 * extraction, canvas preprocessing, hero-digit & full-height rupee-symbol isolation, currency
 * amount parsing, payment date extraction, and concurrent batch scanning.
 * @exports loadTesseractScript, getWarmOcrWorker, terminateWarmOcrWorker, recognizeCanvasFast,
 *   createOcrWorkerPool, releaseCanvas, loadImageElement, parseStrictCurrencyNumber,
 *   extractPaymentDateFromText, extractAmountFromFullText, detectAmountFromImage,
 *   extractProofCanvasFromPdf, scanProofCanvas, scanProofPdfBuffer, scanProofFile,
 *   detectAmountFromProofFile, scanProofBatch
 */

import { Capacitor, registerPlugin } from "@capacitor/core";
import * as pdfjsLib from "pdfjs-dist";
import pdfjsWorker from "pdfjs-dist/build/pdf.worker.min.mjs?url";

const MlKitOcr = registerPlugin("MlKitOcr");

function isNativeAndroidMlKitAvailable() {
  try {
    return (
      typeof Capacitor !== "undefined" &&
      Capacitor.isNativePlatform() &&
      Capacitor.getPlatform() === "android" &&
      typeof MlKitOcr?.recognizeBase64 === "function"
    );
  } catch {
    return false;
  }
}

async function recognizeCanvasWithMlKit(canvas) {
  const dataUrl = canvas.toDataURL("image/jpeg", 0.92);
  const res = await MlKitOcr.recognizeBase64({ imageBase64: dataUrl });
  return {
    data: {
      text: String(res?.text || ""),
      blocks: Array.isArray(res?.blocks) ? res.blocks : [],
    },
  };
}

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorker;

/* -------------------------------------------------------------------------- */
/*  OCR Engine Lifecycle (Tesseract.js CDN + Warm Worker + Worker Pool)       */
/* -------------------------------------------------------------------------- */

let tesseractScriptPromise = null;
let warmWorkerPromise = null;

export function loadTesseractScript() {
  if (typeof window !== "undefined" && window.Tesseract) {
    return Promise.resolve(window.Tesseract);
  }
  if (tesseractScriptPromise) {
    return tesseractScriptPromise;
  }
  tesseractScriptPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-tesseract-cdn="true"]');
    if (existing && window.Tesseract) {
      resolve(window.Tesseract);
      return;
    }
    const script = document.createElement("script");
    script.src = "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js";
    script.async = true;
    script.dataset.tesseractCdn = "true";
    script.onload = () => {
      if (window.Tesseract) resolve(window.Tesseract);
      else reject(new Error("Tesseract failed to initialize"));
    };
    script.onerror = () => {
      const fallback = document.createElement("script");
      fallback.src = "https://unpkg.com/tesseract.js@5/dist/tesseract.min.js";
      fallback.async = true;
      fallback.onload = () => {
        if (window.Tesseract) resolve(window.Tesseract);
        else reject(new Error("Tesseract fallback failed to initialize"));
      };
      fallback.onerror = () => {
        tesseractScriptPromise = null;
        reject(new Error("Unable to load OCR engine"));
      };
      document.head.appendChild(fallback);
    };
    document.head.appendChild(script);
  });
  return tesseractScriptPromise;
}

export function getWarmOcrWorker() {
  if (isNativeAndroidMlKitAvailable()) {
    return Promise.resolve({ worker: null, Tesseract: null, nativeMlKit: true });
  }
  if (warmWorkerPromise) {
    return warmWorkerPromise;
  }
  warmWorkerPromise = (async () => {
    try {
      const Tesseract = await loadTesseractScript();
      if (typeof Tesseract.createWorker === "function") {
        const worker = await Tesseract.createWorker("eng");
        return { worker, Tesseract };
      }
      return { worker: null, Tesseract };
    } catch (err) {
      warmWorkerPromise = null;
      throw err;
    }
  })();
  return warmWorkerPromise;
}

export async function terminateWarmOcrWorker() {
  const pending = warmWorkerPromise;
  warmWorkerPromise = null;
  if (!pending) return;
  try {
    const { worker } = await pending;
    if (worker && typeof worker.terminate === "function") {
      await worker.terminate();
    }
  } catch {}
}

export async function recognizeCanvasFast(canvas) {
  if (isNativeAndroidMlKitAvailable()) {
    try {
      return await recognizeCanvasWithMlKit(canvas);
    } catch {
      // Fallback to Tesseract.js if native ML Kit call fails
    }
  }
  const { worker, Tesseract } = await getWarmOcrWorker();
  if (worker && typeof worker.recognize === "function") {
    return worker.recognize(canvas);
  }
  return Tesseract.recognize(canvas, "eng");
}

export async function createOcrWorkerPool(poolSize = 5) {
  if (isNativeAndroidMlKitAvailable()) {
    const count = Math.max(1, Math.min(4, Number(poolSize) || 3));
    return {
      size: count,
      nativeMlKit: true,
      recognizeWith: async (_idx, canvas) => {
        try {
          return await recognizeCanvasWithMlKit(canvas);
        } catch {
          return recognizeCanvasFast(canvas);
        }
      },
      terminateAll: async () => {},
    };
  }
  const Tesseract = await loadTesseractScript();
  const count = Math.max(1, Math.min(10, Number(poolSize) || 5));
  if (typeof Tesseract.createWorker !== "function") {
    return {
      size: count,
      recognizeWith: (_idx, canvas) => Tesseract.recognize(canvas, "eng"),
      terminateAll: async () => {},
    };
  }
  const workers = await Promise.all(
    Array.from({ length: count }, () => Tesseract.createWorker("eng")),
  );
  return {
    size: workers.length,
    recognizeWith: (workerIdx, canvas) => {
      const w = workers[workerIdx % workers.length];
      return w.recognize(canvas);
    },
    terminateAll: async () => {
      await Promise.all(
        workers.map(async (w) => {
          try {
            if (w && typeof w.terminate === "function") {
              await w.terminate();
            }
          } catch {}
        }),
      );
    },
  };
}

/* -------------------------------------------------------------------------- */
/*  Canvas & Image Helpers                                                    */
/* -------------------------------------------------------------------------- */

export function releaseCanvas(canvas) {
  if (!canvas) return;
  try {
    canvas.width = 0;
    canvas.height = 0;
  } catch {}
}

function yieldToGc(ms = 40) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function loadImageElement(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

function imageElementToCanvas(img) {
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  if (!w || !h) return null;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, w, h);
  return canvas;
}

/**
 * Strips wide white A4 margins and the top "Expense proof" PDF header so embedded
 * dark-mode or light-mode phone screenshots are detected at true contrast.
 */
function cropPdfScreenshotContent(srcCanvas) {
  const w = srcCanvas.width;
  const h = srcCanvas.height;
  if (!w || !h) return srcCanvas;

  const ctx = srcCanvas.getContext("2d", { willReadFrequently: true });
  const data = ctx.getImageData(0, 0, w, h).data;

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
 * Prepares a screenshot canvas for Tesseract OCR:
 * - Upscales narrow phone crops (< 560px wide) to 640px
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
 * Crops a vertical band of the black-on-white OCR canvas, upscales 2x,
 * and binarizes it so small date text is crisp with zero background noise.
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

function buildNormalizedCanvas(
  img,
  crop = { x: 0.05, y: 0.08, w: 0.9, h: 0.75 },
  targetWidth = 380,
) {
  const imgW = img.naturalWidth || img.width;
  const imgH = img.naturalHeight || img.height;
  const sx = Math.floor(imgW * crop.x);
  const sy = Math.floor(imgH * crop.y);
  const sw = Math.max(1, Math.floor(imgW * crop.w));
  const sh = Math.max(1, Math.floor(imgH * crop.h));

  const scale = Math.min(2.5, Math.max(0.6, targetWidth / sw));
  const dw = Math.max(1, Math.round(sw * scale));
  const dh = Math.max(1, Math.round(sh * scale));

  const canvas = document.createElement("canvas");
  canvas.width = dw;
  canvas.height = dh;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, dw, dh);

  const imageData = ctx.getImageData(0, 0, dw, dh);
  const data = imageData.data;

  let lumSum = 0;
  const pixelCount = data.length / 4;
  for (let i = 0; i < data.length; i += 4) {
    lumSum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  }
  const avgLum = lumSum / Math.max(pixelCount, 1);
  const isDarkTheme = avgLum < 125;

  for (let i = 0; i < data.length; i += 4) {
    let lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    if (isDarkTheme) {
      lum = 255 - lum;
    }
    const enhanced = Math.max(0, Math.min(255, Math.round((lum - 128) * 1.35 + 128)));
    data[i] = enhanced;
    data[i + 1] = enhanced;
    data[i + 2] = enhanced;
    data[i + 3] = 255;
  }

  ctx.putImageData(imageData, 0, 0);
  return canvas;
}

/**
 * Isolates the giant hero amount digits directly from the top-center region of a UPI/GPay
 * screenshot and strips any leading superscript or full-height '₹' column before OCR so
 * '₹' is never misread as '2', '3', or '7' and bank codes like "0808" are excluded.
 */
function buildPureHeroDigitsCanvas(img) {
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  if (!w || !h) return null;

  const srcCanvas = document.createElement("canvas");
  srcCanvas.width = w;
  srcCanvas.height = h;
  const srcCtx = srcCanvas.getContext("2d");
  srcCtx.drawImage(img, 0, 0, w, h);

  const imgData = srcCtx.getImageData(0, 0, w, h).data;
  releaseCanvas(srcCanvas);
  const lum = new Float32Array(w * h);
  const chroma = new Float32Array(w * h);
  for (let i = 0, p = 0; i < imgData.length; i += 4, p += 1) {
    const r = imgData[i];
    const g = imgData[i + 1];
    const b = imgData[i + 2];
    lum[p] = 0.299 * r + 0.587 * g + 0.114 * b;
    chroma[p] = Math.max(r, g, b) - Math.min(r, g, b);
  }

  const sampleY0 = Math.floor(h * 0.08);
  const sampleY1 = Math.floor(h * 0.55);
  const sampleX0 = Math.floor(w * 0.08);
  const sampleX1 = Math.floor(w * 0.92);
  let lumSum = 0;
  let lumCount = 0;
  for (let y = sampleY0; y < sampleY1; y += 2) {
    for (let x = sampleX0; x < sampleX1; x += 2) {
      lumSum += lum[y * w + x];
      lumCount += 1;
    }
  }
  const isDark = lumSum / Math.max(lumCount, 1) < 125;

  const fg = new Float32Array(w * h);
  for (let p = 0; p < lum.length; p += 1) {
    if (chroma[p] >= 48) {
      fg[p] = 0;
    } else {
      fg[p] = isDark ? lum[p] : 255 - lum[p];
    }
  }

  const yStart = Math.floor(h * 0.04);
  const yEnd = Math.floor(h * 0.55);
  const xStart = Math.floor(w * 0.08);
  const xEnd = Math.floor(w * 0.92);

  const runs = [];
  let inRun = false;
  let runStart = yStart;

  for (let y = yStart; y < yEnd; y += 1) {
    let brightCount = 0;
    for (let x = xStart; x < xEnd; x += 1) {
      if (fg[y * w + x] > 135) brightCount += 1;
    }
    const active = brightCount >= 2 && brightCount < Math.floor(w * 0.26);
    if (active && !inRun) {
      inRun = true;
      runStart = y;
    } else if (!active && inRun) {
      inRun = false;
      runs.push({ y0: runStart, y1: y - 1, bh: y - runStart });
    }
  }
  if (inRun) {
    runs.push({ y0: runStart, y1: yEnd - 1, bh: yEnd - runStart });
  }

  const minHeroHeight = Math.min(24, Math.max(14, Math.floor(Math.min(w, h) * 0.055)));
  const candidates = [];

  for (const band of runs) {
    if (band.bh < minHeroHeight) continue;
    const { y0: by0, y1: by1, bh } = band;

    const colRuns = [];
    let inCol = false;
    let colStart = xStart;

    const pushColRun = (cx0, cx1) => {
      let minY = bh;
      let maxY = -1;
      for (let ry = 0; ry <= by1 - by0; ry += 1) {
        for (let cx = cx0; cx <= cx1; cx += 1) {
          if (fg[(by0 + ry) * w + cx] > 130) {
            if (ry < minY) minY = ry;
            if (ry > maxY) maxY = ry;
          }
        }
      }
      if (maxY >= minY && cx1 - cx0 + 1 >= 2 && maxY - minY + 1 >= 2) {
        colRuns.push({
          x0: cx0,
          x1: cx1,
          w: cx1 - cx0 + 1,
          cy0: minY,
          cy1: maxY,
          ch: maxY - minY + 1,
        });
      }
    };

    for (let x = xStart; x < xEnd; x += 1) {
      let colMax = 0;
      for (let y = by0; y <= by1; y += 1) {
        const val = fg[y * w + x];
        if (val > colMax) colMax = val;
      }
      if (colMax > 130 && !inCol) {
        inCol = true;
        colStart = x;
      } else if (colMax <= 130 && inCol) {
        inCol = false;
        pushColRun(colStart, x - 1);
      }
    }
    if (inCol) {
      pushColRun(colStart, xEnd - 1);
    }

    if (colRuns.length < 2 || colRuns.length > 12) continue;

    const tallCols = colRuns.slice(1).filter((cr) => cr.ch > bh * 0.5);
    if (!tallCols.length) continue;

    const maxCh = Math.max(...tallCols.map((cr) => cr.ch));
    const maxCy1 = Math.max(...tallCols.map((cr) => cr.cy1));
    const first = colRuns[0];
    const hasSuperscriptRupee =
      first.ch < maxCh * 0.92 || maxCy1 - first.cy1 >= maxCh * 0.06 || first.cy0 > maxCh * 0.08;

    // Also detect full-height '₹' (e.g. GPay confirmation screen "₹4,000.00"):
    // two full-width horizontal bars in the upper half + empty lower-left quadrant.
    let hasFullHeightRupee = false;
    if (!hasSuperscriptRupee && first.w >= 6 && first.ch >= 12) {
      const fY0 = by0 + first.cy0;
      const fH = first.ch;
      const fW = first.w;
      const topEnd = fY0 + Math.max(1, Math.floor(fH * 0.25));
      const midStart = fY0 + Math.floor(fH * 0.25);
      const midEnd = fY0 + Math.floor(fH * 0.52);
      let topColsHit = 0;
      let midColsHit = 0;
      for (let x = first.x0; x <= first.x1; x += 1) {
        let hitTop = false;
        for (let y = fY0; y < topEnd; y += 1) {
          if (fg[y * w + x] > 130) {
            hitTop = true;
            break;
          }
        }
        if (hitTop) topColsHit += 1;
        let hitMid = false;
        for (let y = midStart; y < midEnd; y += 1) {
          if (fg[y * w + x] > 130) {
            hitMid = true;
            break;
          }
        }
        if (hitMid) midColsHit += 1;
      }
      const llYStart = fY0 + Math.floor(fH * 0.62);
      const llYEnd = fY0 + fH;
      const llXEnd = first.x0 + Math.max(1, Math.floor(fW * 0.42));
      let llLit = 0;
      let llTotal = 0;
      for (let y = llYStart; y < llYEnd; y += 1) {
        for (let x = first.x0; x < llXEnd; x += 1) {
          llTotal += 1;
          if (fg[y * w + x] > 130) llLit += 1;
        }
      }
      const topCov = topColsHit / fW;
      const midCov = midColsHit / fW;
      const llDens = llTotal > 0 ? llLit / llTotal : 1;
      hasFullHeightRupee = topCov >= 0.92 && midCov >= 0.88 && llDens <= 0.2;
    }

    const hasLeadingRupee = hasSuperscriptRupee || hasFullHeightRupee;

    candidates.push({
      by0,
      by1,
      bh,
      colRuns,
      hasSuperscriptRupee: hasLeadingRupee,
      digitRuns: hasLeadingRupee ? colRuns.slice(1) : colRuns,
      score: bh * 2 + (hasLeadingRupee ? 120 : 0),
    });
  }

  if (!candidates.length) return null;
  candidates.sort((a, b) => b.score - a.score);
  const chosen = candidates[0];
  const { by0, by1, colRuns, hasSuperscriptRupee, digitRuns } = chosen;

  const dx0 = hasSuperscriptRupee
    ? Math.max(colRuns[0].x1 + 1, digitRuns[0].x0 - 2)
    : Math.max(0, digitRuns[0].x0 - 6);
  const dx1 = Math.min(w, digitRuns[digitRuns.length - 1].x1 + 7);
  const dy0 = Math.max(0, by0 - 6);
  const dy1 = Math.min(h, by1 + 7);
  const cw = Math.max(1, dx1 - dx0);
  const ch = Math.max(1, dy1 - dy0);

  const cropCanvas = document.createElement("canvas");
  cropCanvas.width = cw;
  cropCanvas.height = ch;
  const cropCtx = cropCanvas.getContext("2d");
  const cropImgData = cropCtx.createImageData(cw, ch);
  const dst = cropImgData.data;
  for (let y = 0; y < ch; y += 1) {
    for (let x = 0; x < cw; x += 1) {
      const invVal = 255 - fg[(dy0 + y) * w + (dx0 + x)];
      const contrasted = Math.max(0, Math.min(255, Math.round((invVal - 128) * 1.4 + 128)));
      const idx = (y * cw + x) * 4;
      dst[idx] = contrasted;
      dst[idx + 1] = contrasted;
      dst[idx + 2] = contrasted;
      dst[idx + 3] = 255;
    }
  }
  cropCtx.putImageData(cropImgData, 0, 0);

  const upscale = ch < 60 ? Math.min(3, Math.max(1, Math.round(72 / Math.max(ch, 1)))) : 1;
  const scaledW = cw * upscale;
  const scaledH = ch * upscale;
  const padX = 32;
  const padY = 24;
  const outCanvas = document.createElement("canvas");
  outCanvas.width = scaledW + padX * 2;
  outCanvas.height = scaledH + padY * 2;
  const outCtx = outCanvas.getContext("2d");
  outCtx.fillStyle = "#ffffff";
  outCtx.fillRect(0, 0, outCanvas.width, outCanvas.height);
  outCtx.imageSmoothingEnabled = true;
  outCtx.imageSmoothingQuality = "high";
  outCtx.drawImage(cropCanvas, 0, 0, cw, ch, padX, padY, scaledW, scaledH);
  releaseCanvas(cropCanvas);
  return outCanvas;
}

/* -------------------------------------------------------------------------- */
/*  PDF Image Extraction & Page Rendering                                     */
/* -------------------------------------------------------------------------- */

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

async function extractEmbeddedImageFromPdfToCanvas(arrayBuffer) {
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

/**
 * Extracts the embedded proof image directly from page 1 of a PDF at native resolution;
 * falls back to rendering page 1 if the PDF contains no embedded raster image.
 */
export async function extractProofCanvasFromPdf(arrayBuffer) {
  if (!arrayBuffer) return null;
  const embedded = await extractEmbeddedImageFromPdfToCanvas(arrayBuffer.slice(0));
  if (embedded) return embedded;
  return renderPdfPage1ToCanvas(arrayBuffer);
}

/* -------------------------------------------------------------------------- */
/*  Text Parsing (Currency Amount & Payment Date)                             */
/* -------------------------------------------------------------------------- */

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
    .replace(/\b([123])0(ct|ec)\b/gi, "$1 O$2")
    .replace(/\b(?:0ec|Oec)\b/gi, "Dec")
    .replace(/\b(?:0ct|Ocf|0cf|Qct|Ocl|Od)\b/gi, "Oct")
    .replace(/\bN0v\b/gi, "Nov")
    .replace(/\b(?:Sapt|5ept|Sep1|Sepl|Sepf)\b/gi, "Sept")
    .replace(/\b(?:Auaust|Auqust|Augu5t|Augus1|Au9ust)\b/gi, "August")
    .replace(/(^|[\s,(])([lI|])\s*(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)/gi, "$11 $3")
    .replace(/\b2[0Oo]2([0-9bBsS])\b/g, (_, d) => {
      const fixed = d === "b" || d === "B" ? "6" : d === "s" || d === "S" ? "5" : d;
      return `202${fixed}`;
    })
    .replace(/\s+/g, " ");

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

  const ymdNum = /\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b/.exec(text);
  if (ymdNum) {
    const iso = toIsoIfValid(Number(ymdNum[1]), Number(ymdNum[2]), Number(ymdNum[3]));
    if (iso) return iso;
  }

  const dmyNum = /\b(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})\b/.exec(text);
  if (dmyNum) {
    const iso = toIsoIfValid(Number(dmyNum[3]), Number(dmyNum[2]), Number(dmyNum[1]));
    if (iso) return iso;
  }

  return "";
}

export function parseStrictCurrencyNumber(rawToken) {
  if (!rawToken) return null;
  const trimmed = String(rawToken)
    .replace(/^[₹$€£?%ftzFrR(]+/i, "")
    .trim();
  if (/[a-zA-Z]/.test(trimmed)) return null;
  const cleaned = trimmed.replace(/,/g, "").trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(cleaned)) return null;
  const integerPart = cleaned.split(".")[0];
  if (integerPart.length > 1 && integerPart.startsWith("0")) return null;
  if (integerPart.length >= 8) return null;
  const val = Number(cleaned);
  if (!Number.isFinite(val) || val <= 0 || val > 10000000) return null;
  return val;
}

function stripMisreadRupeePrefixAgainstBill(candidate, billAmount) {
  if (candidate === null || billAmount === null || billAmount <= 0) return candidate;
  const candStr = String(candidate);
  const intPart = candStr.split(".")[0];
  if (intPart.length >= 4 && /^[1237]/.test(intPart) && candidate > billAmount * 1.8) {
    const stripped = parseStrictCurrencyNumber(candStr.slice(1));
    if (stripped !== null && stripped >= billAmount * 0.95 && stripped <= billAmount * 1.5) {
      return stripped;
    }
  }
  return candidate;
}

function extractBillAmountFromText(rawText) {
  if (!rawText) return null;
  const lines = String(rawText)
    .split(/\r?\n/)
    .map((l) =>
      l
        .replace(/(\d)\s*[.,]\s*(\d{2})$/, "$1.$2")
        .replace(/(\d)\s*\.\s*(\d)/g, "$1.$2")
        .trim(),
    )
    .filter(Boolean);
  for (const line of lines) {
    const m = line.match(
      /\bbill\s*amount\b[^0-9₹$a-zA-Z]*(?:[₹$%?ftzFrR]\s*)?([1-9][0-9,]*(?:\.[0-9]{1,2})?)/i,
    );
    if (m) {
      const val = parseStrictCurrencyNumber(m[1]);
      if (val !== null) return val;
    }
  }
  return null;
}

export function extractAmountFromFullText(rawText) {
  if (!rawText) return null;
  const lines = String(rawText)
    .split(/\r?\n/)
    .map((l) => l.replace(/(\d)\s*\.\s*(\d)/g, "$1.$2").trim())
    .filter(Boolean);

  let paymentOfRaw = null;
  for (const line of lines) {
    const totalMatch = line.match(
      /\b(?:total\s*amount|grand\s*total|net\s*(?:amount|payable)|total\s*payable|amount\s*paid|you\s*paid)\b[^0-9₹$a-zA-Z]*(?:[₹$%?ftzFrR]\s*)?([1-9][0-9,]*(?:\.[0-9]{1,2})?)(?=\s|$)/i,
    );
    if (totalMatch) {
      const val = parseStrictCurrencyNumber(totalMatch[1]);
      if (val !== null) {
        const cleanedTotal = stripMisreadRupeePrefixAgainstBill(
          val,
          extractBillAmountFromText(rawText),
        );
        const totalStr = String(cleanedTotal);
        if (String(Math.floor(cleanedTotal)).length >= 4 && /^[1237]/.test(totalStr)) {
          const withoutFirst = parseStrictCurrencyNumber(totalStr.slice(1));
          if (withoutFirst !== null) {
            const strippedStr = String(withoutFirst);
            if (lines.some((other) => other !== line && other.includes(strippedStr))) {
              return withoutFirst;
            }
          }
        }
        return cleanedTotal;
      }
    }

    const paidMatch = line.match(/(?:^|[\s₹$])[₹$]?\s*([1-9][0-9,]*(?:\.[0-9]{1,2})?)\s+\bpaid\b/i);
    if (paidMatch) {
      const val = parseStrictCurrencyNumber(paidMatch[1]);
      if (val !== null) return val;
    }

    const completedMatch = line.match(
      /payment\s+of\s+([₹$%?ftzFrR]?\s*[0-9][0-9,.]*)\s+completed/i,
    );
    if (completedMatch && !paymentOfRaw) {
      paymentOfRaw = completedMatch[1].replace(/[^0-9.]/g, "");
    }
  }

  let heroRaw = null;
  const toIdx = lines.findIndex((l) => /^to\s+/i.test(l));
  const completedIdx = lines.findIndex((l) => /\b(?:completed|pay\s*again)\b/i.test(l));
  if (toIdx !== -1 && completedIdx !== -1 && completedIdx > toIdx) {
    for (let i = toIdx + 1; i < completedIdx; i += 1) {
      const m = lines[i].match(/^[₹$%?ftzFrR]?\s*([0-9][0-9,.]*)$/);
      if (m) {
        heroRaw = m[1].replace(/,/g, "");
        break;
      }
    }
  }

  if (!heroRaw && completedIdx > 0) {
    for (let i = completedIdx - 1; i >= Math.max(0, completedIdx - 3); i -= 1) {
      const m = lines[i].match(/^[₹$%?ftzFrR]?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)$/);
      if (m) {
        heroRaw = m[1].replace(/,/g, "");
        break;
      }
    }
  }

  if (!heroRaw) {
    const paidToIdx = lines.findIndex((l) => /^paid\s+to\b/i.test(l));
    if (paidToIdx > 0) {
      for (let i = paidToIdx - 1; i >= 0; i -= 1) {
        const m = lines[i].match(/^[₹$%?ftzFrR]?\s*([0-9][0-9,.]*)$/);
        if (m) {
          heroRaw = m[1].replace(/,/g, "");
          break;
        }
      }
    }
  }

  if (heroRaw && paymentOfRaw) {
    if (heroRaw.length === paymentOfRaw.length - 1 && paymentOfRaw.endsWith(heroRaw)) {
      return parseStrictCurrencyNumber(heroRaw);
    }
    if (paymentOfRaw.length === heroRaw.length - 1 && heroRaw.endsWith(paymentOfRaw)) {
      return parseStrictCurrencyNumber(paymentOfRaw);
    }
  }

  if (heroRaw) {
    const val = parseStrictCurrencyNumber(heroRaw);
    if (val !== null) return val;
  }

  const bankOrMetaPattern =
    /\b(?:bank|banking\s*name|a\/c|account|upi\s*transaction|google\s*transaction|transaction\s*id|@|phonepe|okicici|oksbi|okaxis|okhdfcbank)\b/i;
  const subItemPattern =
    /\b(?:bill\s*amount|platform\s*fee|convenience\s*fee|fee\s*for|gst|tax|discount|cashback)\b/i;

  for (const line of lines) {
    if (bankOrMetaPattern.test(line) || subItemPattern.test(line)) continue;
    const m = line.match(
      /(?:₹|rs\.?|inr)\s*([0-9]{1,3}(?:,[0-9]{2,3})+(?:\.[0-9]{1,2})?|[1-9][0-9]*(?:\.[0-9]{1,2})?)/i,
    );
    if (m) {
      const val = parseStrictCurrencyNumber(m[1]);
      if (val !== null) return val;
    }
  }

  if (paymentOfRaw) {
    return parseStrictCurrencyNumber(paymentOfRaw);
  }

  return null;
}

/* -------------------------------------------------------------------------- */
/*  Generalized Proof Scanners (Image, Canvas, PDF Buffer, File, Batch)       */
/* -------------------------------------------------------------------------- */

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
