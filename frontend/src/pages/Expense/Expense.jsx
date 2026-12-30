import { isGesturesEnabled } from "../../hooks/useGesturesPreference";
import { useGlobalLocationFilter } from "../../hooks/useGlobalLocationFilter";
/**
 * @file frontend/src/pages/Expense/Expense.jsx
 * @description React page component for Expense.
 * @exports Expense
 */

import { useHolidayTheme } from "../../hooks/useHolidayTheme";
import { useOfflineStatus } from "../../hooks/useOfflineStatus";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import RequiredStar from "../../components/RequiredStar/RequiredStar";
import { usePersistedModalState } from "../../hooks/usePersistedModalState";
import {
  AlertTriangle,
  Calendar,
  Check,
  ChevronLeft,
  ChevronDown,
  ChevronRight,
  CloudOff,
  Eye,
  FileText,
  FileUp,
  LocateFixed,
  MessageSquareText,
  Plus,
  RotateCcw,
  ShoppingCart,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import { api, assetUrl, showToast } from "../../lib/api";
import { triggerHaptic } from "../../lib/haptics";
import {
  OFFLINE_QUEUE_EVENT,
  isOfflineTempId,
  listOfflineJobs,
  removeOfflineJobWithDependents,
} from "../../lib/offlineJobQueue";
import { scanProofPdfAmounts, scanUnlinkedGpayPdfs } from "../../lib/gpayPdfMatcher";
import {
  describeAutoMatchReason,
  fetchLocationsWithGps,
  formatLocationOptionLabel,
  getCurrentGpsPosition,
  isValidCoordinates,
  pickBestLocation,
  recordLocationSelection,
} from "../../lib/locationTracker";
import Pagination from "../../components/Pagination/Pagination";
import {
  formatDateKolkata,
  formatLongDateWithWeekday,
  isOneWeekOldOrOlder,
  shiftIsoDate,
  todayKolkata,
} from "../../utils/dates.js";
import Modal from "../../components/Modal/Modal";
import ProofViewer from "../../components/ProofViewer/ProofViewer";
import ConfirmDialog from "../../components/ConfirmDialog/ConfirmDialog";
import { usePagination } from "../../hooks/usePagination";
import { useCollapsibleState } from "../../hooks/useCollapsiblePreference";
import { useSwipePagination } from "../../hooks/useSwipePagination";
import { useSwipeTransition } from "../../hooks/useSwipeTransition";

const TOTAL_ITEM = "__total__";
const OTHER_ITEM = "__other__";

let tesseractScriptPromise = null;
let warmWorkerPromise = null;

function loadTesseractScript() {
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

function getWarmOcrWorker() {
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

function getFileRemapExpenses(file) {
  if (!file?.canRemap) return [];
  if (Array.isArray(file.remapExpenses) && file.remapExpenses.length) {
    return file.remapExpenses.filter((e) => e?.id);
  }
  return file.remapExpense?.id ? [file.remapExpense] : [];
}

function releaseCanvas(canvas) {
  if (!canvas) return;
  try {
    canvas.width = 0;
    canvas.height = 0;
  } catch {}
}

async function terminateWarmOcrWorker() {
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

async function recognizeCanvasFast(canvas) {
  const { worker, Tesseract } = await getWarmOcrWorker();
  if (worker && typeof worker.recognize === "function") {
    return worker.recognize(canvas);
  }
  return Tesseract.recognize(canvas, "eng");
}

async function createOcrWorkerPool(poolSize = 5) {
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

function loadImageElement(file) {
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

function parseStrictCurrencyNumber(rawToken) {
  if (!rawToken) return null;
  const trimmed = String(rawToken)
    .replace(/^[₹$€£?%ftzFrR(]+/i, "")
    .trim();
  // Reject tokens that contain trailing letters (e.g. "080s" from bank account "0808")
  if (/[a-zA-Z]/.test(trimmed)) return null;
  const cleaned = trimmed.replace(/,/g, "").trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(cleaned)) return null;
  const integerPart = cleaned.split(".")[0];
  // Bank account masks (e.g. "0808") start with leading '0'; valid rupee amounts >= 1 never start with '0'
  if (integerPart.length > 1 && integerPart.startsWith("0")) return null;
  if (integerPart.length >= 8) return null;
  const val = Number(cleaned);
  if (!Number.isFinite(val) || val <= 0 || val > 10000000) return null;
  return val;
}

/**
 * Isolates the giant hero amount digits (e.g. "18" in "₹18") directly from the top-center
 * region of a Google Pay / UPI screenshot and strips the shorter superscript '₹' column
 * before OCR so '₹' is never misread as '2', '3', or '7' and bank codes like "0808" are excluded.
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

  // Determine whether screenshot is dark theme or light theme across y: 8%..55%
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

  // Neutral foreground intensity: zero out saturated colored pixels (blue checkmark circle, purple avatar, green tick)
  const fg = new Float32Array(w * h);
  for (let p = 0; p < lum.length; p += 1) {
    if (chroma[p] >= 48) {
      fg[p] = 0;
    } else {
      fg[p] = isDark ? lum[p] : 255 - lum[p];
    }
  }

  // Search for hero amount bands across y: 4%..55% (covers both standard and tall scrolling bill/UPI receipts)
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

  // Font size on mobile screenshots scales with screen width, not scrolling height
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

    // A hero rupee amount ("₹" + 1..9 digit/comma columns) has between 2 and 10 character columns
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

  // Upscale small crops (common in narrow/scrolling screenshots) so decimal points and digits stay crisp for OCR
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

function extractAmountFromFullText(rawText) {
  if (!rawText) return null;
  const lines = String(rawText)
    .split(/\r?\n/)
    .map((l) => l.replace(/(\d)\s*\.\s*(\d)/g, "$1.$2").trim())
    .filter(Boolean);

  // 1. Check explicit bill / payment total lines first (e.g. "Total amount ₹532.72", "₹532.72 paid", "Payment of ₹18 completed")
  let paymentOfRaw = null;
  for (const line of lines) {
    const totalMatch = line.match(
      /\b(?:total\s*amount|grand\s*total|total\s*payable|amount\s*paid|you\s*paid)\b[^0-9₹$a-zA-Z]*(?:[₹$%?ftzFrR]\s*)?([1-9][0-9,]*(?:\.[0-9]{1,2})?)(?=\s|$)/i,
    );
    if (totalMatch) {
      const val = parseStrictCurrencyNumber(totalMatch[1]);
      if (val !== null) {
        const cleanedTotal = stripMisreadRupeePrefixAgainstBill(
          val,
          extractBillAmountFromText(rawText),
        );
        // Check if another line has the same amount without a leading 1/2/3/7 from '₹'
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

  // 2. Check standalone numeric line between "To <Name>" and "Completed" / "Pay again",
  //    immediately above "Completed" (for bill payment receipts like "Airtel Postpaid Mobile"),
  //    or immediately above "Paid to" (for Google Pay's blue-checkmark confirmation screen)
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

async function detectAmountFromScreenshot(file) {
  const img = await loadImageElement(file);
  return detectAmountFromImage(img);
}

async function detectAmountFromImage(
  img,
  precomputedFullText = "",
  recognizeFn = recognizeCanvasFast,
) {
  // Step 1: Isolate the pure hero digits canvas (with the shorter superscript '₹' column removed!)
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

  // If heroCandidate is clean and has < 4 integer digits (or doesn't start with 1/2/3/7), return immediately
  const heroIntStr = heroCandidate !== null ? String(Math.floor(heroCandidate)) : "";
  if (heroCandidate !== null && (heroIntStr.length < 4 || !/^[1237]/.test(heroIntStr))) {
    return heroCandidate;
  }

  // Step 2: Full-receipt OCR fallback / cross-verification (catches '₹' misread as leading 1/2/3/7, e.g. 2532.72 -> 532.72)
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

function formatExpenseDate(value) {
  return formatDateKolkata(value);
}

const today = todayKolkata;

function asArray(value) {
  if (Array.isArray(value)) return value;
  if (Array.isArray(value?.rows)) return value.rows;
  if (Array.isArray(value?.data)) return value.data;
  if (Array.isArray(value?.items)) return value.items;
  return [];
}

function emptyForm(date = today(), locationId = "") {
  return {
    expenseDate: date,
    locationId,
    categoryId: "",
    itemId: TOTAL_ITEM,
    otherItem: "",
    quantity: "",
    unitId: "",
    totalCost: "",
    expenseType: "cash",
    comment: "",
    proofFile: null,
    shares: [],
  };
}

function resolvedShares(totalCost, shares) {
  if (!Array.isArray(shares) || shares.length === 0) {
    return {
      values: {},
      valid: false,
      reason: "Add at least one survivor share",
    };
  }

  const fixedShares = shares.filter((share) => share.shareType === "fixed");
  for (const share of fixedShares) {
    const raw = String(share.amount ?? "").trim();
    if (raw === "") {
      return {
        values: {},
        valid: false,
        reason: "Fixed amount of a survivor cannot be blank",
      };
    }
    const num = Number(raw);
    if (!Number.isFinite(num) || num <= 0) {
      return {
        values: {},
        valid: false,
        reason: "Fixed amount of a survivor must be greater than zero",
      };
    }
  }

  const total = Number(totalCost || 0);
  const fixed = fixedShares.reduce((sum, share) => sum + Number(share.amount || 0), 0);

  const average = shares.filter((share) => share.shareType === "average");
  const remainingList = shares.filter((share) => share.shareType === "remaining");
  const remaining = remainingList[0];

  if (average.length === 1) {
    return {
      values: {},
      valid: false,
      reason: "Average amount requires at least 2 survivors",
    };
  }

  if (remainingList.length > 1) {
    return {
      values: {},
      valid: false,
      reason: "Only one remaining share is allowed",
    };
  }

  if (average.length && remainingList.length) {
    return {
      values: {},
      valid: false,
      reason: "Use average shares or one remaining share, not both",
    };
  }

  let left = Math.round((total - fixed) * 100) / 100;

  if (left < 0) {
    return {
      values: {},
      valid: false,
      reason: "Fixed shares exceed total cost",
    };
  }

  const values = {};

  if (average.length) {
    const cents = Math.round(left * 100);
    const baseCents = Math.floor(cents / average.length);
    const extraCents = cents % average.length;

    average.forEach((share, index) => {
      values[share.survivorId] = (baseCents + (index < extraCents ? 1 : 0)) / 100;
    });

    left = 0;
  }

  if (remaining) {
    values[remaining.survivorId] = Math.max(0, left);
    left = 0;
  }

  shares
    .filter((share) => share.shareType === "fixed")
    .forEach((share) => {
      values[share.survivorId] = Number(share.amount || 0);
    });

  const hasDynamic = average.length || Boolean(remaining);

  const valid = Math.abs(left) < 0.01 && (hasDynamic || Math.abs(fixed - total) < 0.01);

  return {
    values,
    valid,
    reason: valid ? "" : "Share amounts must equal total cost",
  };
}

function isValidMarketingItemId(value) {
  const trimmed = String(value ?? "").trim();
  return /^\d+$/.test(trimmed) || isOfflineTempId(trimmed);
}

function getLinkedMarketingItemIdsFromStorage() {
  try {
    const mp = JSON.parse(localStorage.getItem("marketing-purchase-prefill") || "null");
    if (Array.isArray(mp?.marketingItemIds)) {
      return mp.marketingItemIds
        .map((v) => String(v ?? "").trim())
        .filter(isValidMarketingItemId);
    }
    if (mp?.marketingItemId && isValidMarketingItemId(mp.marketingItemId)) {
      return [String(mp.marketingItemId).trim()];
    }
  } catch {
    // ignore invalid storage payload
  }
  return [];
}

export default function Expense({ user } = {}) {
  const isAdmin =
    String(user?.role || "")
      .trim()
      .toLowerCase() === "admin";
  const isEditor =
    String(user?.role || "")
      .trim()
      .toLowerCase() === "editor";
  const isProtectedForEditor = (row) => {
    if (!isEditor) return false;
    const creatorRole = String(row?.created_by_role || row?.createdByRole || "")
      .trim()
      .toLowerCase();
    return creatorRole === "admin" || creatorRole === "manager";
  };
  const pagination = usePagination("expenses", "expense_date");

  const [page, setPage] = useState(1);
  const [date, setDate] = useState(today());
  const globalLocation = useGlobalLocationFilter();
  const [filterLocationId, setFilterLocationId] = useState(() =>
    globalLocation.isLocked ? globalLocation.id : "",
  );
  const [filterCategoryId, setFilterCategoryId] = useState("");
  const [form, setForm] = useState(emptyForm());
  const [editingId, setEditingId] = useState(null);
  const [hasLinkedMarketingList, setHasLinkedMarketingList] = useState(() => {
    try {
      const prefill = JSON.parse(localStorage.getItem("marketing-purchase-prefill") || "null");
      return Boolean(
        prefill?.marketingItemId ||
        (Array.isArray(prefill?.marketingItemIds) && prefill.marketingItemIds.length > 0),
      );
    } catch {
      return false;
    }
  });

  const [locations, setLocations] = useState([]);
  useEffect(() => {
    if (!globalLocation.isLocked) return;
    userChoseLocationRef.current = true;
    setAutoLocationHint("Locked by Settings location filter");
    setFilterLocationId((prev) => (prev === globalLocation.id ? prev : globalLocation.id));
    setForm((prev) =>
      String(prev.locationId) === globalLocation.id
        ? prev
        : { ...prev, locationId: globalLocation.id },
    );
    setPage(1);
  }, [globalLocation.isLocked, globalLocation.id, form.locationId, filterLocationId]);
  const [currentCoords, setCurrentCoords] = useState(null);
  const [autoLocationHint, setAutoLocationHint] = useState("");
  const [detectingGps, setDetectingGps] = useState(false);
  const userChoseLocationRef = useRef(false);
  const defaultLocationIdRef = useRef("");
  const [categories, setCategories] = useState([]);
  const [items, setItems] = useState([]);
  const [units, setUnits] = useState([]);
  const [survivors, setSurvivors] = useState([]);

  const [rows, setRows] = useState([]);
  const [offlineExpenseJobs, setOfflineExpenseJobs] = useState([]);
  const [offlineProofTempIds, setOfflineProofTempIds] = useState(() => new Set());

  const refreshOfflineExpenseJobs = useCallback(async () => {
    const jobs = await listOfflineJobs();
    const creates = jobs.filter((job) => {
      const clean = String(job?.path || "").split("?")[0].toLowerCase();
      return job.method === "POST" && clean === "/expenses";
    });
    const proofIds = new Set();
    for (const job of jobs) {
      if (job.method !== "POST") continue;
      const clean = String(job?.path || "").split("?")[0];
      const m = clean.match(/^\/expenses\/(offline_temp:[^/]+)\/proof$/i);
      if (m) proofIds.add(m[1]);
    }
    setOfflineExpenseJobs(creates);
    setOfflineProofTempIds(proofIds);
  }, []);
  const [total, setTotal] = useState(0);
  const [dateTotalAmount, setDateTotalAmount] = useState(0);
  const [filteredTotalAmount, setFilteredTotalAmount] = useState(0);
  const expenseListRef = useRef(null);
  const triggerExpenseDateSwipe = useSwipeTransition(form.expenseDate, expenseListRef);
  const listSwipeProps = useSwipePagination({
    page,
    total,
    pageSize: pagination.pageSize,
    setPage,
    stopPropagationOnSwipe: true,
    dataKey: rows,
  });

  const [proofExpense, setProofExpense] = usePersistedModalState("proofExpense", null);
  const isSelectedDateLocked = isOneWeekOldOrOlder(form.expenseDate || date);
  const [proofFile, setProofFile] = useState(null);
  const [proofViewerUrl, setProofViewerUrl] = useState("");
  const [proofViewerTitle, setProofViewerTitle] = useState("");
  const [proofViewerExpenseId, setProofViewerExpenseId] = usePersistedModalState(
    "proofViewerExpenseId",
    null,
  );
  const [deleteId, setDeleteId] = usePersistedModalState("deleteId", null);
  const [marketingItemsModalExpense, setMarketingItemsModalExpense] = useState(null);
  const [commentModalExpense, setCommentModalExpense] = useState(null);
  const [dedupeModalOpen, setDedupeModalOpen] = usePersistedModalState("dedupeModalOpen", false);
  const [dedupeLoading, setDedupeLoading] = useState(false);
  const [dedupeSaving, setDedupeSaving] = useState(false);
  const [dedupeData, setDedupeData] = useState(null);
  const [dedupeError, setDedupeError] = useState("");
  const [dedupePdfAmounts, setDedupePdfAmounts] = useState({});
  const [anomalyScanModalOpen, setAnomalyScanModalOpen] = usePersistedModalState(
    "anomalyScanModalOpen",
    false,
  );
  const [anomalyScanLoading, setAnomalyScanLoading] = useState(false);
  const [anomalyScanData, setAnomalyScanData] = useState(null);
  const [anomalyScanError, setAnomalyScanError] = useState("");
  const [anomalyActionBusyKey, setAnomalyActionBusyKey] = useState("");
  const [anomalyWarnModalOpen, setAnomalyWarnModalOpen] = useState(false);
  const [anomalyWarnData, setAnomalyWarnData] = useState(null);
  const [anomalyPendingSave, setAnomalyPendingSave] = useState(null);
  const [unlinkedModalOpen, setUnlinkedModalOpen] = usePersistedModalState(
    "unlinkedModalOpen",
    false,
  );
  const [unlinkedLoading, setUnlinkedLoading] = useState(false);
  const [unlinkedDeleting, setUnlinkedDeleting] = useState(false);
  const [unlinkedRemapping, setUnlinkedRemapping] = useState(false);
  const [unlinkedScanningOcr, setUnlinkedScanningOcr] = useState(false);
  const [unlinkedScanProgress, setUnlinkedScanProgress] = useState("");
  const [unlinkedData, setUnlinkedData] = useState(null);
  const [unlinkedError, setUnlinkedError] = useState("");
  const [selectedUnlinkedKeys, setSelectedUnlinkedKeys] = useState([]);
  const [dateExpensesModal, setDateExpensesModal] = useState({
    open: false,
    pdfFile: null,
    date: "",
    loading: false,
    error: "",
    expenses: [],
    selectedExpenseIds: [],
  });
  const [formError, setFormError] = useState("");
  const [proofInputKey, setProofInputKey] = useState(0);
  const [scanningProof, setScanningProof] = useState(false);
  const [scanFeedback, setScanFeedback] = useState("");
  const proofInputRef = useRef(null);
  const modalProofInputRef = useRef(null);
  const scanSeqRef = useRef(0);
  const [stickyHeaderOffset, setStickyHeaderOffset] = useState(64);
  const [showFloatingDate, setShowFloatingDate] = useState(false);
  const isOffline = useOfflineStatus();
  const isMarketingLocked = Boolean(hasLinkedMarketingList && !editingId);
  const isDateLocked = isMarketingLocked || isOffline;

  useEffect(() => {
    if (!isOffline) return;
    const todayIso = today();
    setDate(todayIso);
    setForm((current) =>
      current.expenseDate === todayIso ? current : { ...current, expenseDate: todayIso },
    );
  }, [isOffline]);
  const holidayInfo = useHolidayTheme(form.expenseDate);
  const [formCollapsed, setFormCollapsed] = useCollapsibleState("add-expense", false);
  useEffect(() => {
    if (editingId) setFormCollapsed(false);
  }, [editingId, setFormCollapsed]);

  useEffect(() => {
    try {
      const prefill = JSON.parse(localStorage.getItem("marketing-purchase-prefill") || "null");
      if (
        prefill?.marketingItemId ||
        (Array.isArray(prefill?.marketingItemIds) && prefill.marketingItemIds.length)
      ) {
        setFormCollapsed(false);
      }
    } catch {
      // Ignore invalid prefill
    }
  }, [setFormCollapsed]);
  const dateFieldRef = useRef(null);
  const formCardRef = useRef(null);
  const touchSwipeRef = useRef({ x: 0, y: 0, t: 0, ignore: true });
  const lastTapRef = useRef({ t: 0, x: 0, y: 0 });
  const jumpToToday = () => {
    const target = today();
    if (form.expenseDate !== target || date !== target) {
      setDate(target);
      updateField("expenseDate", target);
    }
  };
  const handleDoubleClick = (e) => {
    const target = e.target;
    if (
      target &&
      typeof target.closest === "function" &&
      target.closest("button, a, input, select, textarea, label, .modal-backdrop")
    ) {
      return;
    }
    jumpToToday();
  };

  useEffect(() => {
    const headerEl = document.querySelector(".site-header");
    const updateOffset = () => {
      const h = headerEl ? Math.round(headerEl.getBoundingClientRect().height || 0) : 64;
      const offset = h > 0 ? h : 64;
      setStickyHeaderOffset(offset);
      const targetEl = dateFieldRef.current || formCardRef.current;
      if (targetEl) {
        const rect = targetEl.getBoundingClientRect();
        setShowFloatingDate(rect.bottom <= offset + 2);
      }
    };
    updateOffset();
    let ro = null;
    if (headerEl && typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(updateOffset);
      ro.observe(headerEl);
    }
    window.addEventListener("scroll", updateOffset, { passive: true, capture: true });
    window.addEventListener("resize", updateOffset);
    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener("scroll", updateOffset, { capture: true });
      window.removeEventListener("resize", updateOffset);
    };
  }, [formCollapsed]);

  const handleTouchStart = (e) => {
    if (!isGesturesEnabled()) return;
    if (
      e.touches.length !== 1 ||
      Boolean(proofExpense) ||
      Boolean(proofViewerUrl || proofViewerExpenseId) ||
      Boolean(deleteId) ||
      dedupeModalOpen ||
      unlinkedModalOpen ||
      anomalyScanModalOpen ||
      anomalyWarnModalOpen
    ) {
      touchSwipeRef.current = { x: 0, y: 0, t: 0, ignore: true };
      return;
    }
    const target = e.target;
    if (
      target &&
      typeof target.closest === "function" &&
      target.closest("input, select, textarea, .table-scroll, .modal-backdrop")
    ) {
      touchSwipeRef.current = { x: 0, y: 0, t: 0, ignore: true };
      return;
    }
    const touch = e.touches[0];
    touchSwipeRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      t: Date.now(),
      ignore: false,
    };
  };

  const handleTouchEnd = (e) => {
    const start = touchSwipeRef.current;
    if (!start || start.ignore || !e.changedTouches || !e.changedTouches.length) return;
    touchSwipeRef.current.ignore = true;
    const touch = e.changedTouches[0];
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    const dt = Date.now() - start.t;
    if (dt < 300 && Math.abs(dx) < 12 && Math.abs(dy) < 12) {
      const target = e.target;
      if (!(
        target &&
        typeof target.closest === "function" &&
        target.closest("button, a, input, select, textarea, label, .modal-backdrop")
      )) {
        const now = Date.now();
        const prev = lastTapRef.current;
        if (now - prev.t < 320 && Math.hypot(touch.clientX - prev.x, touch.clientY - prev.y) < 40) {
          lastTapRef.current = { t: 0, x: 0, y: 0 };
          jumpToToday();
          return;
        }
        lastTapRef.current = { t: now, x: touch.clientX, y: touch.clientY };
      }
      return;
    }
    if (dt > 700 || Math.abs(dx) < 60 || Math.abs(dx) <= Math.abs(dy) * 1.5) {
      return;
    }
    const maxDate = today();
    const baseDate = form.expenseDate || maxDate;
    if (dx > 0) {
      const target = shiftIsoDate(baseDate, -1);
      setDate(target);
      updateField("expenseDate", target);
    } else if (baseDate < maxDate) {
      const candidate = shiftIsoDate(baseDate, 1);
      const target = candidate > maxDate ? maxDate : candidate;
      setDate(target);
      updateField("expenseDate", target);
    }
  };

  // Pre-warm the OCR worker as soon as the Add Expense page opens so scanning is instant when an image is picked
  useEffect(() => {
    const timer = setTimeout(() => {
      getWarmOcrWorker().catch(() => {});
    }, 100);
    return () => clearTimeout(timer);
  }, []);

  const resetProofInput = () => {
    scanSeqRef.current += 1;
    setScanningProof(false);
    setScanFeedback("");
    if (proofInputRef.current) {
      proofInputRef.current.value = "";
    }
    setProofInputKey((current) => current + 1);
  };

  const handleProofFileChange = async (file) => {
    if (!file) {
      scanSeqRef.current += 1;
      setScanningProof(false);
      setScanFeedback("");
      updateField("proofFile", null);
      return;
    }

    const isImage =
      String(file.type || "").startsWith("image/") ||
      /\.(?:png|jpe?g|webp)$/i.test(String(file.name || ""));

    if (!isImage) {
      scanSeqRef.current += 1;
      setScanningProof(false);
      setScanFeedback("");
      updateField("proofFile", file);
      return;
    }

    const seq = ++scanSeqRef.current;

    // Instantly switch Expense type to Online as soon as the screenshot is chosen
    setForm((current) => ({
      ...current,
      proofFile: file,
      expenseType: "online",
    }));

    setScanningProof(true);
    setScanFeedback("Scanning screenshot amount…");

    try {
      const detectedAmount = await detectAmountFromScreenshot(file);
      if (scanSeqRef.current !== seq) return;
      if (detectedAmount !== null && detectedAmount > 0) {
        const formatted = String(Number(detectedAmount.toFixed(2)));
        setForm((current) => ({
          ...current,
          proofFile: file,
          expenseType: "online",
          totalCost: formatted,
        }));
        setScanFeedback(
          `Auto-filled ₹${Number(detectedAmount).toFixed(2)} & set Expense type to Online.`,
        );
      } else {
        setScanFeedback(
          "Expense type set to Online. Could not read amount from image — please enter Total cost.",
        );
      }
    } catch {
      if (scanSeqRef.current !== seq) return;
      setScanFeedback("Expense type set to Online. Please enter Total cost.");
    } finally {
      if (scanSeqRef.current === seq) {
        setScanningProof(false);
      }
    }
  };

  const shareCalculation = useMemo(
    () => resolvedShares(form.totalCost, form.shares),
    [form.totalCost, form.shares],
  );

  const loadMeta = async () => {
    const [categoryData, unitData, survivorData, locBundle] = await Promise.all([
      api("/meta/categories", {
        loadingMessage: "Loading expense categories…",
      }),
      api("/meta/units", {
        loadingMessage: "Loading expense units…",
      }),
      api("/meta/survivors", {
        loadingMessage: "Loading survivors…",
      }),
      fetchLocationsWithGps({ silent: true, fastInitial: true }).catch(() => ({ locations: [] })),
    ]);

    setCategories(asArray(categoryData));
    setUnits(asArray(unitData));
    setSurvivors(asArray(survivorData));

    const locList = asArray(locBundle?.locations);
    setLocations(locList);
    if (isValidCoordinates(locBundle?.coords)) {
      setCurrentCoords(locBundle.coords);
    }
    const initialBest = locBundle?.bestLocation || (locList.length ? locList[0] : null);
    if (initialBest) {
      const bestId = String(initialBest.id);
      defaultLocationIdRef.current = bestId;
      if (!userChoseLocationRef.current) {
        setFilterLocationId(bestId);
      }
      setForm((current) => {
        if (current.locationId || userChoseLocationRef.current) return current;
        if (locBundle?.bestLocation) {
          setAutoLocationHint(describeAutoMatchReason(locBundle.bestLocation));
        }
        return { ...current, locationId: bestId };
      });
    }

    // Refine nearest location with live GPS in the background
    getCurrentGpsPosition({ timeout: 6000 })
      .then(async (liveCoords) => {
        if (!isValidCoordinates(liveCoords)) return;
        setCurrentCoords(liveCoords);
        try {
          const refreshed = await fetchLocationsWithGps({ coords: liveCoords, silent: true });
          if (Array.isArray(refreshed?.locations) && refreshed.locations.length) {
            setLocations(refreshed.locations);
            if (refreshed.bestLocation) {
              const bestId = String(refreshed.bestLocation.id);
              defaultLocationIdRef.current = bestId;
              if (!userChoseLocationRef.current) {
                setFilterLocationId(bestId);
                setForm((current) => ({
                  ...current,
                  locationId: bestId,
                }));
                setAutoLocationHint(describeAutoMatchReason(refreshed.bestLocation));
              }
            }
          }
        } catch {
          const localRefined = pickBestLocation(locList, liveCoords);
          if (localRefined.bestLocation) {
            const bestId = String(localRefined.bestLocation.id);
            setLocations(localRefined.locations);
            defaultLocationIdRef.current = bestId;
            if (!userChoseLocationRef.current) {
              setFilterLocationId(bestId);
              setForm((current) => ({
                ...current,
                locationId: bestId,
              }));
              setAutoLocationHint(describeAutoMatchReason(localRefined.bestLocation));
            }
          }
        }
      })
      .catch(() => {});
  };

  const handleAutoDetectLocation = async () => {
    setDetectingGps(true);
    try {
      const coords = await getCurrentGpsPosition({
        timeout: 8000,
        maximumAge: 0,
        enableHighAccuracy: true,
      });
      setCurrentCoords(coords);
      const refreshed = await fetchLocationsWithGps({ coords, silent: true });
      const locList = Array.isArray(refreshed?.locations) ? refreshed.locations : locations;
      setLocations(locList);
      const best = refreshed?.bestLocation || pickBestLocation(locList, coords).bestLocation;
      if (best) {
        userChoseLocationRef.current = false;
        defaultLocationIdRef.current = String(best.id);
        updateField("locationId", String(best.id));
        if (!hasLinkedMarketingList && !editingId) {
          setFilterLocationId(String(best.id));
          setPage(1);
        }
        setAutoLocationHint(describeAutoMatchReason(best));
      }
    } catch {
      const fallback = pickBestLocation(locations, currentCoords);
      if (fallback?.bestLocation) {
        setLocations(fallback.locations);
        updateField("locationId", String(fallback.bestLocation.id));
        if (!hasLinkedMarketingList && !editingId) {
          setFilterLocationId(String(fallback.bestLocation.id));
          setPage(1);
        }
        setAutoLocationHint(describeAutoMatchReason(fallback.bestLocation));
      }
    } finally {
      setDetectingGps(false);
    }
  };

  const loadItems = async (selectedCategory) => {
    if (!selectedCategory) {
      setItems([]);
      return;
    }

    const data = await api(`/meta/items/${selectedCategory}`, {
      loadingMessage: "Loading items…",
    });

    setItems(asArray(data));
  };

  useEffect(() => {
    const onVoice = (event) => {
      const detail = event?.detail;
      if (!detail) return;
      if (detail.type === "refresh-expenses") {
        const targetDate = detail.date || date;
        if (detail.date) {
          setDate(detail.date);
          updateField("expenseDate", detail.date);
        }
        void loadExpenses(1, targetDate);
      } else if (detail.type === "date-step") {
        const maxDate = todayKolkata();
        if (detail.direction === "today") {
          setDate(maxDate);
          updateField("expenseDate", maxDate);
        } else if (detail.direction === "prev") {
          const target = shiftIsoDate(date || maxDate, -1);
          setDate(target);
          updateField("expenseDate", target);
        } else if (detail.direction === "next") {
          const cand = shiftIsoDate(date || maxDate, 1);
          const target = cand > maxDate ? maxDate : cand;
          setDate(target);
          updateField("expenseDate", target);
        }
      }
    };
    window.addEventListener("app:voice-action", onVoice);
    return () => window.removeEventListener("app:voice-action", onVoice);
  }, [date]);

  const initialExpensesLoadedRef = useRef(false);
  const loadExpenses = async (
    requestedPage = page,
    requestedDate = date,
    requestedLocationId = filterLocationId,
    requestedCategoryId = filterCategoryId,
  ) => {
    if (!pagination.ready) return;
    const isSilent = initialExpensesLoadedRef.current;

    const params = new URLSearchParams({
      date: requestedDate,
      page: String(requestedPage),
      pageSize: String(pagination.pageSize),
      search: pagination.search || "",
      sortColumn: pagination.sortColumn || "expense_date",
      sortDirection: pagination.sortDirection,
    });
    if (requestedLocationId) params.set("locationId", String(requestedLocationId));
    if (requestedCategoryId) params.set("categoryId", String(requestedCategoryId));

    const result = await api(`/expenses?${params.toString()}`, {
      silent: isSilent,
    }).finally(() => {
      initialExpensesLoadedRef.current = true;
    });

    const nextRows = Array.isArray(result?.rows) ? result.rows : [];
    setRows(nextRows);
    setTotal(Number(result?.total || 0));
    if (result?.totalAmount !== undefined && result?.totalAmount !== null) {
      setDateTotalAmount(Number(result.totalAmount) || 0);
    } else {
      setDateTotalAmount(nextRows.reduce((sum, row) => sum + (Number(row?.total_cost) || 0), 0));
    }
    if (result?.filteredTotalAmount !== undefined && result?.filteredTotalAmount !== null) {
      setFilteredTotalAmount(Number(result.filteredTotalAmount) || 0);
    } else {
      setFilteredTotalAmount(
        nextRows.reduce((sum, row) => sum + (Number(row?.total_cost) || 0), 0),
      );
    }
  };

  useEffect(() => {
    loadMeta().catch(() => {});
  }, []);

  useEffect(() => {
    let active = true;
    const qs = form.locationId ? `?locationId=${encodeURIComponent(form.locationId)}` : "";
    api(`/meta/survivors${qs}`, { silent: true })
      .then((data) => {
        if (!active) return;
        const list = asArray(data);
        if (list.length) setSurvivors(list);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [form.locationId]);

  useEffect(() => {
    if (!categories.length || !units.length) return;
    let prefill;
    try {
      prefill = JSON.parse(localStorage.getItem("marketing-purchase-prefill") || "null");
    } catch {
      prefill = null;
    }
    const linked = Boolean(
      prefill?.marketingItemId ||
      (Array.isArray(prefill?.marketingItemIds) && prefill.marketingItemIds.length > 0),
    );
    if (!linked) {
      setHasLinkedMarketingList(false);
      return;
    }
    setHasLinkedMarketingList(true);
    setFormCollapsed(false);
    setEditingId(null);
    setDate(prefill.expenseDate || today());
    const isMultiBulk =
      Array.isArray(prefill.marketingItemIds) && prefill.marketingItemIds.length > 1;
    setForm({
      ...emptyForm(
        prefill.expenseDate || today(),
        String(prefill.locationId || defaultLocationIdRef.current || ""),
      ),
      categoryId: String(prefill.categoryId || ""),
      itemId: isMultiBulk
        ? TOTAL_ITEM
        : String(prefill.itemId || (prefill.itemName ? OTHER_ITEM : TOTAL_ITEM)),
      otherItem: isMultiBulk ? "" : prefill.itemId ? "" : String(prefill.itemName || ""),
      quantity: isMultiBulk ? "" : (prefill.quantity ?? ""),
      unitId: isMultiBulk ? "" : String(prefill.unitId || ""),
      totalCost:
        prefill.totalCost !== undefined && prefill.totalCost !== null && prefill.totalCost !== ""
          ? String(prefill.totalCost)
          : "",
      comment: String(prefill.comment || ""),
    });
    resetProofInput();
    if (prefill.categoryId) loadItems(String(prefill.categoryId)).catch(() => {});
  }, [categories, units]);

  useEffect(() => {
    loadExpenses().catch(() => {});
  }, [
    date,
    filterLocationId,
    filterCategoryId,
    page,
    pagination.pageSize,
    pagination.search,
    pagination.sortColumn,
    pagination.sortDirection,
    pagination.ready,
  ]);

  useEffect(() => {
    setPage(1);
  }, [date, pagination.pageSize, pagination.search]);

  useEffect(() => {
    if (!form.categoryId) {
      setItems([]);
      return;
    }

    loadItems(form.categoryId).catch(() => {});
  }, [form.categoryId]);

  const updateField = (key, value) =>
    setForm((current) => ({
      ...current,
      [key]: value,
    }));

  const addShare = () => {
    const used = new Set(form.shares.map((share) => String(share.survivorId)));

    const available = survivors.find((survivor) => !used.has(String(survivor.id)));

    if (!available) return;

    updateField("shares", [
      ...form.shares,
      {
        survivorId: String(available.id),
        shareType: "remaining",
        amount: "",
      },
    ]);
  };

  const editShare = (index, key, value) =>
    updateField(
      "shares",
      form.shares.map((share, currentIndex) =>
        currentIndex === index
          ? {
              ...share,
              [key]: value,
            }
          : share,
      ),
    );

  const removeShare = (index) =>
    setForm((current) => {
      const nextShares = current.shares.filter((_, currentIndex) => currentIndex !== index);
      if (nextShares.length === 1 && nextShares[0].shareType === "average") {
        nextShares[0] = { ...nextShares[0], shareType: "remaining", amount: "" };
      }
      return { ...current, shares: nextShares };
    });

  const executeSaveExpense = async ({
    payload,
    editingIdSnapshot,
    proofFileSnapshot,
    locationIdSnapshot,
  }) => {
    const result = await api(editingIdSnapshot ? `/expenses/${editingIdSnapshot}` : "/expenses", {
      method: editingIdSnapshot ? "PUT" : "POST",
      body: JSON.stringify(payload),
      loadingMessage: editingIdSnapshot ? "Updating expense…" : "Adding expense…",
    });

    triggerHaptic("success");
    const expenseId = result.id;
    let marketingPrefill = null;
    try {
      marketingPrefill = JSON.parse(localStorage.getItem("marketing-purchase-prefill") || "null");
    } catch {
      marketingPrefill = null;
    }
    if (
      (marketingPrefill?.marketingItemId || Array.isArray(marketingPrefill?.marketingItemIds)) &&
      expenseId
    ) {
      try {
        if (Array.isArray(marketingPrefill.marketingItemIds)) {
          await api("/marketing-list/purchased-bulk", {
            method: "POST",
            body: JSON.stringify({
              itemIds: marketingPrefill.marketingItemIds,
              expenseId,
              price: payload.totalCost,
            }),
          });
        } else {
          await api(`/marketing-list/${marketingPrefill.marketingItemId}/purchased`, {
            method: "POST",
            body: JSON.stringify({
              expenseId,
              price: payload.totalCost,
              quantity: payload.quantity,
              unitId: payload.unitId,
            }),
          });
        }
        localStorage.removeItem("marketing-purchase-prefill");
        setHasLinkedMarketingList(false);
      } catch (error) {
        setFormError(
          `Expense saved, but the Marketing List status could not be updated: ${error.message || "Please retry from Marketing List"}`,
        );
      }
    }

    if (proofFileSnapshot && expenseId) {
      const data = new FormData();
      data.append("proof", proofFileSnapshot);

      await api(`/expenses/${expenseId}/proof`, {
        method: "POST",
        body: data,
        loadingMessage: "Uploading proof…",
      });
    }

    const savedDate = String(payload.expenseDate);

    setEditingId(null);
    setDate(savedDate);
    setPage(1);
    setForm(emptyForm(savedDate, locationIdSnapshot || defaultLocationIdRef.current || ""));
    resetProofInput();

    await refreshOfflineExpenseJobs();
    await loadExpenses(1, savedDate);
  };

  const submit = async (event) => {
    event.preventDefault();
    setFormError("");

    if (!shareCalculation.valid) {
      setFormError(shareCalculation.reason);
      return;
    }

    const marketingItemIds = getLinkedMarketingItemIdsFromStorage();
    const hasMarketingPrefill = marketingItemIds.length > 0;
    if (!editingId && !hasMarketingPrefill) {
      setFormError(
        "New expenses must be linked to a Marketing List item. Open Marketing List and use Purchase to add an expense.",
      );
      return;
    }
    const payload = {
      ...form,
      fromMarketingList: hasMarketingPrefill,
      marketingItemIds,
    };
    delete payload.proofFile;

    const saveContext = {
      payload,
      editingIdSnapshot: editingId,
      proofFileSnapshot: form.proofFile || null,
      locationIdSnapshot: form.locationId || "",
    };

    const isOfflineNow = typeof navigator !== "undefined" && navigator.onLine === false;
    if (!isOfflineNow) {
      try {
        const survivorIds = (Array.isArray(form.shares) ? form.shares : [])
          .map((s) => s?.survivorId)
          .filter(Boolean);
        const check = await api("/expenses/check-anomalies", {
          method: "POST",
          skipOfflineQueue: true,
          body: JSON.stringify({
            expenseDate: payload.expenseDate,
            totalCost: payload.totalCost,
            locationId: payload.locationId || null,
            survivorIds,
            excludeId: editingId || null,
          }),
          loadingMessage: "Checking for duplicates & anomalies…",
        });
        if (check?.hasAnomalies) {
          setAnomalyWarnData(check);
          setAnomalyPendingSave(saveContext);
          setAnomalyWarnModalOpen(true);
          return;
        }
      } catch {
        window.dispatchEvent(
          new CustomEvent("app:toast", {
            detail: {
              type: "warning",
              message: "Could not run duplicate/anomaly check. Saving expense anyway.",
            },
          }),
        );
      }
    }

    await executeSaveExpense(saveContext);
  };

  const handleConfirmSaveDespiteAnomaly = async () => {
    const ctx = anomalyPendingSave;
    const warn = anomalyWarnData;
    setAnomalyWarnModalOpen(false);
    setAnomalyWarnData(null);
    setAnomalyPendingSave(null);
    if (warn) {
      const acceptItems = [];
      if (warn.duplicates?.length && warn.duplicateKey) {
        acceptItems.push({ anomalyType: "duplicate", anomalyKey: warn.duplicateKey });
      }
      if (warn.headcountMismatch && ctx?.editingIdSnapshot) {
        acceptItems.push({ anomalyType: "headcount", anomalyKey: String(ctx.editingIdSnapshot) });
      }
      if (isAdmin && acceptItems.length) {
        try {
          await api("/expenses/anomalies/accept-all", {
            method: "POST",
            body: JSON.stringify({ items: acceptItems }),
            silent: true,
          });
        } catch {
          // do not block save if dismissal persistence fails
        }
      }
    }
    if (ctx) {
      await executeSaveExpense(ctx);
    }
  };

  const beginEdit = async (row) => {
    if (isOneWeekOldOrOlder(row?.expense_date)) return;
    setEditingId(row.id);
    setDate(row.expense_date.slice(0, 10));

    userChoseLocationRef.current = Boolean(row.location_id);
    setAutoLocationHint("");
    setForm({
      expenseDate: row.expense_date.slice(0, 10),
      locationId: row.location_id ? String(row.location_id) : "",
      categoryId: String(row.category_id),
      itemId: row.item_id ? String(row.item_id) : row.other_item ? OTHER_ITEM : TOTAL_ITEM,
      otherItem: row.other_item || "",
      quantity: row.quantity ?? "",
      unitId: row.unit_id ? String(row.unit_id) : "",
      totalCost: row.total_cost,
      expenseType: row.expense_type || "cash",
      comment: row.comment || "",
      proofFile: null,
      shares: Array.isArray(row.shares)
        ? row.shares.map((share) => ({
            survivorId: String(share.survivorId),
            shareType: share.shareType,
            amount: share.shareType === "fixed" ? share.amount : "",
          }))
        : [],
    });

    resetProofInput();

    window.scrollTo({
      top: 0,
      behavior: "smooth",
    });
  };

  const loadExpensesRef = useRef(loadExpenses);
  loadExpensesRef.current = loadExpenses;

  useEffect(() => {
    void refreshOfflineExpenseJobs();
    const onQueueChange = (e) => {
      void refreshOfflineExpenseJobs();
      const d = e?.detail || {};
      if (Number(d.succeeded || 0) > 0 || d.syncing === false || d.online === true) {
        void loadExpensesRef.current?.();
      }
    };
    const onOnlineRefresh = () => {
      void loadExpensesRef.current?.();
    };
    window.addEventListener(OFFLINE_QUEUE_EVENT, onQueueChange);
    window.addEventListener("online", onOnlineRefresh);
    return () => {
      window.removeEventListener(OFFLINE_QUEUE_EVENT, onQueueChange);
      window.removeEventListener("online", onOnlineRefresh);
    };
  }, [refreshOfflineExpenseJobs]);

  const offlineExpenseRows = useMemo(() => {
    const selectedDate = String(date || "").slice(0, 10);
    const term = String(pagination.search || "").trim().toLowerCase();
    return offlineExpenseJobs
      .map((job) => {
        let payload = {};
        try {
          payload = job.body ? JSON.parse(job.body) : {};
        } catch {
          payload = {};
        }
        const expDate = String(payload.expenseDate || "").slice(0, 10);
        if (selectedDate && expDate && expDate !== selectedDate) return null;
        const cat = categories.find((c) => String(c.id) === String(payload.categoryId));
        const unit = units.find((u) => String(u.id) === String(payload.unitId));
        const loc = locations.find((l) => String(l.id) === String(payload.locationId));
        const rowId = job.tempId || `offline:${job.id}`;
        const row = {
          id: rowId,
          offlineJobId: job.id,
          isOffline: true,
          offlineStatus: job.status || "pending",
          offlineError: job.lastError || null,
          hasOfflineProof: job.tempId ? offlineProofTempIds.has(job.tempId) : false,
          expense_date: expDate || selectedDate,
          total_cost: payload.totalCost ?? 0,
          category: cat?.name || "Category",
          item: payload.otherItem || payload.itemName || (payload.itemId ? "Item" : "Total"),
          other_item: payload.otherItem || "",
          location_name: loc?.name || "",
          quantity: payload.quantity ?? "",
          unit: unit?.name || "",
          comment: payload.comment || "",
          shares: Array.isArray(payload.shares) ? payload.shares : [],
          marketing_items: [],
        };
        if (term) {
          const hay = `${row.category} ${row.item} ${row.location_name} ${row.total_cost} ${row.comment}`.toLowerCase();
          if (!hay.includes(term)) return null;
        }
        return row;
      })
      .filter(Boolean);
  }, [offlineExpenseJobs, offlineProofTempIds, date, pagination.search, categories, units, locations]);

  const displayExpenseRows = useMemo(
    () => (page === 1 ? [...offlineExpenseRows, ...rows] : rows),
    [page, offlineExpenseRows, rows],
  );

  const remove = async () => {
    const targetOffline = offlineExpenseJobs.find(
      (j) => (j.tempId || `offline:${j.id}`) === String(deleteId || ""),
    );
    if (targetOffline) {
      await removeOfflineJobWithDependents(targetOffline.id);
      setDeleteId(null);
      await refreshOfflineExpenseJobs();
      return;
    }
    const removedId = deleteId;
    const delRes = await api(`/expenses/${removedId}`, {
      method: "DELETE",
      loadingMessage: "Removing expense…",
      silentToast: true,
    });

    triggerHaptic("warning");
    setDeleteId(null);
    await loadExpenses();
    if (!delRes?.offlineQueued && removedId) {
      showToast("success", "Expense removed.", {
        durationMs: 5000,
        action: {
          label: "Undo",
          onClick: async () => {
            await api(`/expenses/${removedId}/restore`, {
              method: "POST",
              silentToast: true,
            });
            await loadExpenses();
            showToast("success", "Expense restored.");
          },
        },
      });
    }
  };

  const submitProof = async (event) => {
    event.preventDefault();

    if (!proofFile || !proofExpense) return;

    const data = new FormData();
    data.append("proof", proofFile);

    await api(`/expenses/${proofExpense.id}/proof`, {
      method: "POST",
      body: data,
      loadingMessage: "Uploading proof…",
    });
    await refreshOfflineExpenseJobs();

    setProofFile(null);
    setProofExpense(null);

    await loadExpenses();
  };

  const openProof = (row) => {
    if (!row?.id) return;
    setProofViewerExpenseId(row.id);
    setProofViewerTitle("");
    setProofViewerUrl("");
  };

  const openUnlinkedPdfPreview = (file) => {
    if (!file?.key) return;
    setProofViewerExpenseId(null);
    setProofViewerTitle(file.key.split("/").pop() || "Unlinked PDF");
    setProofViewerUrl(
      assetUrl(`/expenses/proofs/unlinked-pdf-file?key=${encodeURIComponent(file.key)}`),
    );
  };

  useEffect(() => {
    if (!dedupeModalOpen) return;
    let cancelled = false;
    setDedupeLoading(true);
    setDedupeError("");
    api("/expenses/proofs/duplicate-pdfs", { silent: true })
      .then((res) => {
        if (!cancelled) setDedupeData(res || null);
      })
      .catch((err) => {
        if (!cancelled) setDedupeError(err?.message || "Failed to scan proof PDFs.");
      })
      .finally(() => {
        if (!cancelled) setDedupeLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [dedupeModalOpen]);

  useEffect(() => {
    if (!dedupeModalOpen || !dedupeData) {
      setDedupePdfAmounts({});
      return undefined;
    }

    const items = [];
    const seen = new Set();
    for (const g of dedupeData.groups || []) {
      const firstId = g?.expenses?.[0]?.id;
      if (g?.sha256 && firstId && !seen.has(g.sha256)) {
        seen.add(g.sha256);
        items.push({ id: g.sha256, expenseId: firstId });
      }
    }
    for (const sp of dedupeData.sharedProofs || []) {
      const firstId = sp?.expenses?.[0]?.id;
      if (sp?.proofKey && firstId && !seen.has(sp.proofKey)) {
        seen.add(sp.proofKey);
        items.push({ id: sp.proofKey, expenseId: firstId });
      }
    }

    if (!items.length) {
      setDedupePdfAmounts({});
      return undefined;
    }

    let cancelled = false;
    const initialMap = {};
    for (const it of items) {
      initialMap[it.id] = { status: "loading", amount: null };
    }
    setDedupePdfAmounts(initialMap);

    void scanProofPdfAmounts({
      items,
      recognizeCanvas: recognizeCanvasFast,
      createOcrWorkerPool,
      concurrency: 3,
      extractAmountFromImage: detectAmountFromImage,
      isCancelled: () => cancelled,
      onItemScanned: ({ id, amount }) => {
        if (cancelled) return;
        setDedupePdfAmounts((prev) => ({
          ...prev,
          [id]: { status: "done", amount },
        }));
      },
    });

    return () => {
      cancelled = true;
    };
  }, [dedupeModalOpen, dedupeData]);

  const anomalyScanSeqRef = useRef(0);

  const runAnomalyScan = async () => {
    const seq = ++anomalyScanSeqRef.current;
    setAnomalyScanLoading(true);
    setAnomalyScanError("");
    try {
      const res = await api("/expenses/anomalies", { silent: true });
      if (anomalyScanSeqRef.current === seq) {
        setAnomalyScanData(res || null);
      }
    } catch (err) {
      if (anomalyScanSeqRef.current === seq) {
        setAnomalyScanError(err?.message || "Failed to scan past expenses.");
      }
    } finally {
      if (anomalyScanSeqRef.current === seq) {
        setAnomalyScanLoading(false);
      }
    }
  };

  useEffect(() => {
    if (!anomalyScanModalOpen) return;
    void runAnomalyScan();
    return () => {
      anomalyScanSeqRef.current += 1;
    };
  }, [anomalyScanModalOpen]);

  const openAnomalyScanModal = () => {
    setAnomalyScanData(null);
    setAnomalyScanError("");
    if (anomalyScanModalOpen) {
      void runAnomalyScan();
    } else {
      setAnomalyScanModalOpen(true);
    }
  };

  const handleAcceptAllAnomalies = async () => {
    const dupItems = (anomalyScanData?.duplicateGroups || []).map((g) => ({
      anomalyType: "duplicate",
      anomalyKey: g.key,
    }));
    const hcItems = (anomalyScanData?.headcountAnomalies || []).map((r) => ({
      anomalyType: "headcount",
      anomalyKey: String(r.id),
    }));
    const items = [...dupItems, ...hcItems];
    if (!items.length) return;
    setAnomalyActionBusyKey("accept-all");
    setAnomalyScanError("");
    try {
      const res = await api("/expenses/anomalies/accept-all", {
        method: "POST",
        body: JSON.stringify({ items }),
        loadingMessage: "Accepting all anomalies…",
      });
      setAnomalyScanData((prev) =>
        prev
          ? {
              ...prev,
              duplicateGroups: [],
              totalDuplicateExpenses: 0,
              headcountAnomalies: [],
            }
          : prev,
      );
      window.dispatchEvent(
        new CustomEvent("app:toast", {
          detail: {
            type: "success",
            message: `Accepted ${res?.acceptedCount ?? items.length} anomaly item(s). They will not be shown again.`,
          },
        }),
      );
    } catch (err) {
      setAnomalyScanError(err?.message || "Failed to accept all anomalies.");
    } finally {
      setAnomalyActionBusyKey("");
    }
  };

  const handleAcceptDuplicateGroup = async (groupKey, fromWarnModal = false) => {
    if (!groupKey) return;
    const busyKey = `dup-accept-${groupKey}`;
    setAnomalyActionBusyKey(busyKey);
    setAnomalyScanError("");
    try {
      await api("/expenses/anomalies/accept", {
        method: "POST",
        body: JSON.stringify({ anomalyType: "duplicate", anomalyKey: groupKey }),
        loadingMessage: "Accepting anomaly…",
      });
      if (fromWarnModal) {
        setAnomalyWarnData((prev) => {
          if (!prev) return prev;
          const next = { ...prev, duplicates: [], hasAnomalies: Boolean(prev.headcountMismatch) };
          if (!next.hasAnomalies) {
            setAnomalyWarnModalOpen(false);
          }
          return next;
        });
      } else {
        setAnomalyScanData((prev) => {
          if (!prev) return prev;
          const nextGroups = (prev.duplicateGroups || []).filter((g) => g.key !== groupKey);
          return {
            ...prev,
            duplicateGroups: nextGroups,
            totalDuplicateExpenses: nextGroups.reduce((s, g) => s + g.expenses.length, 0),
          };
        });
      }
      window.dispatchEvent(
        new CustomEvent("app:toast", {
          detail: {
            type: "success",
            message: "Duplicate anomaly accepted. It will not be shown again.",
          },
        }),
      );
    } catch (err) {
      setAnomalyScanError(err?.message || "Failed to accept anomaly.");
    } finally {
      setAnomalyActionBusyKey("");
    }
  };

  const handleRejectDuplicateGroup = async (group, fromWarnModal = false) => {
    const list = Array.isArray(group?.expenses) ? group.expenses : [];
    if (!list.length) return;
    const target = list[list.length - 1];
    const busyKey = `dup-reject-${group.key}`;
    setAnomalyActionBusyKey(busyKey);
    setAnomalyScanError("");
    try {
      await api(`/expenses/anomalies/${target.id}`, {
        method: "DELETE",
        loadingMessage: `Deleting expense #${target.id}…`,
      });
      if (fromWarnModal) {
        setAnomalyWarnData((prev) => {
          if (!prev) return prev;
          const nextDups = (prev.duplicates || []).filter(
            (d) => String(d.id) !== String(target.id),
          );
          return {
            ...prev,
            duplicates: nextDups,
            hasAnomalies: nextDups.length > 0 || Boolean(prev.headcountMismatch),
          };
        });
      } else {
        setAnomalyScanData((prev) => {
          if (!prev) return prev;
          const nextGroups = (prev.duplicateGroups || [])
            .map((g) =>
              g.key === group.key
                ? { ...g, expenses: g.expenses.filter((ex) => String(ex.id) !== String(target.id)) }
                : g,
            )
            .filter((g) => g.expenses.length > 1);
          return {
            ...prev,
            scannedExpenses: Math.max(0, Number(prev.scannedExpenses || 0) - 1),
            duplicateGroups: nextGroups,
            totalDuplicateExpenses: nextGroups.reduce((s, g) => s + g.expenses.length, 0),
          };
        });
      }
      window.dispatchEvent(
        new CustomEvent("app:toast", {
          detail: {
            type: "success",
            message: `Deleted duplicate expense #${target.id}.`,
          },
        }),
      );
      await loadExpenses();
    } catch (err) {
      setAnomalyScanError(err?.message || `Could not delete expense #${target.id}.`);
      window.dispatchEvent(
        new CustomEvent("app:toast", {
          detail: {
            type: "error",
            message: err?.message || `Could not delete expense #${target.id}.`,
          },
        }),
      );
    } finally {
      setAnomalyActionBusyKey("");
    }
  };

  const handleAcceptHeadcountAnomaly = async (expenseId, fromWarnModal = false) => {
    const key = String(expenseId || "").trim();
    if (!key) return;
    setAnomalyActionBusyKey(`hc-accept-${key}`);
    setAnomalyScanError("");
    try {
      await api("/expenses/anomalies/accept", {
        method: "POST",
        body: JSON.stringify({ anomalyType: "headcount", anomalyKey: key }),
        loadingMessage: "Accepting anomaly…",
      });
      if (fromWarnModal) {
        setAnomalyWarnData((prev) => {
          if (!prev) return prev;
          const next = {
            ...prev,
            headcountMismatch: false,
            hasAnomalies: (prev.duplicates || []).length > 0,
          };
          if (!next.hasAnomalies) {
            setAnomalyWarnModalOpen(false);
          }
          return next;
        });
      } else {
        setAnomalyScanData((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            headcountAnomalies: (prev.headcountAnomalies || []).filter((r) => String(r.id) !== key),
          };
        });
      }
      window.dispatchEvent(
        new CustomEvent("app:toast", {
          detail: {
            type: "success",
            message: "Headcount anomaly accepted. It will not be shown again.",
          },
        }),
      );
    } catch (err) {
      setAnomalyScanError(err?.message || "Failed to accept anomaly.");
    } finally {
      setAnomalyActionBusyKey("");
    }
  };

  const handleRejectHeadcountAnomaly = async (row, fromWarnModal = false) => {
    const key = String(row?.id || "").trim();
    if (!key) return;
    setAnomalyActionBusyKey(`hc-reject-${key}`);
    setAnomalyScanError("");
    try {
      await api(`/expenses/anomalies/${key}`, {
        method: "DELETE",
        loadingMessage: `Deleting expense #${key}…`,
      });
      if (fromWarnModal) {
        setAnomalyWarnModalOpen(false);
        setAnomalyWarnData(null);
        setAnomalyPendingSave(null);
      } else {
        setAnomalyScanData((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            scannedExpenses: Math.max(0, Number(prev.scannedExpenses || 0) - 1),
            headcountAnomalies: (prev.headcountAnomalies || []).filter((r) => String(r.id) !== key),
          };
        });
      }
      window.dispatchEvent(
        new CustomEvent("app:toast", {
          detail: {
            type: "success",
            message: `Deleted expense #${key}.`,
          },
        }),
      );
      await loadExpenses();
    } catch (err) {
      setAnomalyScanError(err?.message || `Could not delete expense #${key}.`);
      window.dispatchEvent(
        new CustomEvent("app:toast", {
          detail: {
            type: "error",
            message: err?.message || `Could not delete expense #${key}.`,
          },
        }),
      );
    } finally {
      setAnomalyActionBusyKey("");
    }
  };

  const openDedupePdfModal = () => {
    setDedupeData(null);
    setDedupeError("");
    setDedupeModalOpen(true);
  };

  const handleConfirmDeduplicatePdfs = async () => {
    if (!dedupeData?.groups?.length) return;
    setDedupeSaving(true);
    setDedupeError("");
    try {
      const res = await api("/expenses/proofs/deduplicate-pdfs", {
        method: "POST",
        body: JSON.stringify({
          hashes: dedupeData.groups.map((g) => g.sha256),
        }),
        loadingMessage: "Removing duplicate PDF proofs…",
      });
      setDedupeModalOpen(false);
      setDedupeData(null);
      window.dispatchEvent(
        new CustomEvent("app:toast", {
          detail: {
            type: "success",
            message: `Removed ${res?.deletedFiles || 0} duplicate PDF(s) and remapped ${res?.remappedExpenses || 0} expense(s).`,
          },
        }),
      );
      await loadExpenses();
    } catch (err) {
      setDedupeError(err?.message || "Failed to remove duplicate PDF proofs.");
    } finally {
      setDedupeSaving(false);
    }
  };

  useEffect(() => {
    if (!unlinkedModalOpen) return;
    let cancelled = false;
    setUnlinkedLoading(true);
    setUnlinkedError("");
    api("/expenses/proofs/unlinked-pdfs", { silent: true })
      .then((res) => {
        if (!cancelled) {
          setUnlinkedData(res || null);
          setSelectedUnlinkedKeys(
            (res?.files || []).filter((f) => f.canRemap && f.remapExpense?.id).map((f) => f.key),
          );
        }
      })
      .catch((err) => {
        if (!cancelled) setUnlinkedError(err?.message || "Failed to scan for unlinked proof PDFs.");
      })
      .finally(() => {
        if (!cancelled) setUnlinkedLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [unlinkedModalOpen]);

  const openUnlinkedPdfModal = () => {
    setUnlinkedData(null);
    setUnlinkedError("");
    setSelectedUnlinkedKeys([]);
    setUnlinkedModalOpen(true);
  };

  const handleConfirmDeleteUnlinkedPdfs = async () => {
    if (!unlinkedData?.files?.length) return;
    setUnlinkedDeleting(true);
    setUnlinkedError("");
    try {
      const res = await api("/expenses/proofs/delete-unlinked-pdfs", {
        method: "POST",
        body: JSON.stringify({
          keys: unlinkedData.files.map((f) => f.key),
        }),
        loadingMessage: "Deleting unlinked proof PDFs…",
      });
      setUnlinkedModalOpen(false);
      setUnlinkedData(null);
      window.dispatchEvent(
        new CustomEvent("app:toast", {
          detail: {
            type: "success",
            message: `Deleted ${res?.deletedFiles || 0} unlinked proof PDF(s) (${Math.round(
              (res?.bytesFreed || 0) / 1024,
            )} KB freed).`,
          },
        }),
      );
    } catch (err) {
      setUnlinkedError(err?.message || "Failed to delete unlinked proof PDFs.");
    } finally {
      setUnlinkedDeleting(false);
    }
  };

  const handleAutoMatchGpayPdfs = async () => {
    if (!unlinkedData?.files?.length) return;
    setUnlinkedScanningOcr(true);
    setUnlinkedError("");
    setUnlinkedScanProgress("Loading missing-proof expenses…");
    try {
      await terminateWarmOcrWorker();
      const expRes = await api("/expenses/proofs/missing-proof-expenses", { silent: true });
      const missingExpenses = Array.isArray(expRes?.expenses) ? expRes.expenses : [];
      const mappedExpenses = Array.isArray(expRes?.mappedExpenses) ? expRes.mappedExpenses : [];
      const toScanCount = (unlinkedData.files || []).filter((f) => !f.canRemap).length;
      const cores =
        typeof navigator !== "undefined" ? Number(navigator.hardwareConcurrency || 0) : 0;
      const isMobile =
        typeof navigator !== "undefined" && /Mobi|Android/i.test(navigator.userAgent || "");
      const desiredThreads = isMobile ? 5 : Math.min(10, Math.max(5, cores || 8));
      const concurrency = Math.max(1, Math.min(desiredThreads, toScanCount || 1));
      setUnlinkedScanProgress(`Starting ${concurrency} OCR thread${concurrency > 1 ? "s" : ""}…`);
      const result = await scanUnlinkedGpayPdfs({
        files: unlinkedData.files,
        missingExpenses,
        mappedExpenses,
        recognizeCanvas: recognizeCanvasFast,
        createOcrWorkerPool,
        concurrency,
        extractAmountFromImage: detectAmountFromImage,
        resetOcrWorker: terminateWarmOcrWorker,
        onProgress: ({ current, total, threads }) => {
          setUnlinkedScanProgress(
            `Scanning GPay PDF ${current} / ${total} (${threads || concurrency} threads)…`,
          );
        },
        onFileScanned: ({ index, file: updatedFile }) => {
          if (updatedFile?.canRemap && getFileRemapExpenses(updatedFile).length > 0) {
            setSelectedUnlinkedKeys((prevKeys) =>
              prevKeys.includes(updatedFile.key) ? prevKeys : [...prevKeys, updatedFile.key],
            );
          }
          setUnlinkedData((prev) => {
            if (!prev?.files) return prev;
            const nextFiles = [...prev.files];
            nextFiles[index] = updatedFile;
            const nextRemappableCount = nextFiles.filter(
              (f) => getFileRemapExpenses(f).length > 0,
            ).length;
            return {
              ...prev,
              files: nextFiles,
              remappableCount: nextRemappableCount,
            };
          });
        },
      });
      setUnlinkedData((prev) =>
        prev
          ? {
              ...prev,
              files: result.files,
              remappableCount: result.remappableCount,
            }
          : prev,
      );
      window.dispatchEvent(
        new CustomEvent("app:toast", {
          detail: {
            type: result.remappableCount > 0 ? "success" : "info",
            message:
              result.remappableCount > 0
                ? `Found ${result.remappableCount} remappable PDF(s). Review and click Remap.`
                : "No matching missing-proof expenses found from GPay PDF screenshots.",
          },
        }),
      );
    } catch (err) {
      setUnlinkedError(err?.message || "Failed to scan GPay PDF screenshots.");
    } finally {
      setUnlinkedScanningOcr(false);
      setUnlinkedScanProgress("");
    }
  };

  const toggleSelectUnlinkedKey = (key) => {
    setSelectedUnlinkedKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  };

  const toggleSelectAllRemappable = () => {
    const remappableKeys = (unlinkedData?.files || [])
      .filter((f) => f.canRemap && f.remapExpense?.id)
      .map((f) => f.key);
    if (!remappableKeys.length) return;
    const allSelected = remappableKeys.every((k) => selectedUnlinkedKeys.includes(k));
    setSelectedUnlinkedKeys(allSelected ? [] : remappableKeys);
  };

  const openDateExpensesModal = async (pdfFile) => {
    if (!pdfFile?.ocrDate) return;
    setDateExpensesModal({
      open: true,
      pdfFile,
      date: pdfFile.ocrDate,
      loading: true,
      error: "",
      expenses: [],
      selectedExpenseIds: getFileRemapExpenses(pdfFile).map((e) => Number(e.id)),
    });
    try {
      let expensesList = [];
      try {
        const res = await api(
          `/expenses/proofs/expenses-by-date?date=${encodeURIComponent(pdfFile.ocrDate)}`,
          { silent: true },
        );
        expensesList = Array.isArray(res?.expenses) ? res.expenses : [];
      } catch (routeErr) {
        const msg = String(routeErr?.message || "").toLowerCase();
        if (!msg.includes("route not found") && !msg.includes("404")) {
          throw routeErr;
        }
        // Fallback to existing GET /expenses?date=... if backend hasn't been redeployed yet
        let page = 1;
        let total = Infinity;
        const collected = [];
        while (collected.length < total && page <= 10) {
          const listRes = await api(
            `/expenses?date=${encodeURIComponent(pdfFile.ocrDate)}&page=${page}&pageSize=50&sortColumn=expense_date&sortDirection=asc`,
            { silent: true },
          );
          const rows = Array.isArray(listRes?.rows) ? listRes.rows : [];
          total = Number(listRes?.total || rows.length || 0);
          collected.push(...rows);
          if (!rows.length || rows.length < 50) break;
          page += 1;
        }
        expensesList = collected.map((r) => {
          const proofKey = String(r.proof_key || "").trim();
          return {
            id: Number(r.id),
            expenseDate: String(r.expense_date || pdfFile.ocrDate).slice(0, 10),
            amount: Number(r.total_cost || 0),
            expenseType: r.expense_type || "",
            quantity: r.quantity != null ? Number(r.quantity) : null,
            unitName: r.unit || "",
            categoryName: r.category || "",
            itemName: r.item || r.other_item || r.category || "Expense",
            locationName: r.location_name || "",
            comment: r.comment || "",
            proofKey,
            hasProof: Boolean(proofKey),
          };
        });
      }
      setDateExpensesModal((prev) => ({
        ...prev,
        loading: false,
        expenses: expensesList,
      }));
    } catch (err) {
      setDateExpensesModal((prev) => ({
        ...prev,
        loading: false,
        error: err?.message || "Failed to load expenses for this date.",
      }));
    }
  };

  const toggleDateExpenseSelection = (expenseId) => {
    const numId = Number(expenseId);
    setDateExpensesModal((prev) => {
      const exists = prev.selectedExpenseIds.includes(numId);
      return {
        ...prev,
        selectedExpenseIds: exists
          ? prev.selectedExpenseIds.filter((id) => id !== numId)
          : [...prev.selectedExpenseIds, numId],
      };
    });
  };

  const applyDateExpenseMapping = () => {
    const { pdfFile, expenses, selectedExpenseIds } = dateExpensesModal;
    if (!pdfFile || !selectedExpenseIds.length) return;
    const pickedSet = new Set(selectedExpenseIds.map((id) => Number(id)));
    const pickedList = expenses
      .filter((e) => pickedSet.has(Number(e.id)) && !e.hasProof)
      .map((e) => ({
        id: Number(e.id),
        expenseDate: e.expenseDate,
        amount: Number(e.amount || 0),
        itemName: e.itemName || "Expense",
      }));
    if (!pickedList.length) return;

    const clearedKeys = [];
    setUnlinkedData((prev) => {
      if (!prev?.files) return prev;
      const nextFiles = prev.files.map((item) => {
        if (item.key === pdfFile.key) {
          const totalAmt = pickedList.reduce((sum, e) => sum + Number(e.amount || 0), 0);
          return {
            ...item,
            canRemap: true,
            statusNote:
              pickedList.length === 1
                ? `Selected manually (${formatDateKolkata(pickedList[0].expenseDate)} · ₹${Number(pickedList[0].amount || 0).toFixed(2)})`
                : `Selected ${pickedList.length} expenses (${formatDateKolkata(pickedList[0].expenseDate)} · ₹${totalAmt.toFixed(2)})`,
            remapExpense: pickedList[0],
            remapExpenses: pickedList,
          };
        }
        const existingList = getFileRemapExpenses(item);
        if (existingList.some((e) => pickedSet.has(Number(e.id)))) {
          const remaining = existingList.filter((e) => !pickedSet.has(Number(e.id)));
          if (!remaining.length) {
            clearedKeys.push(item.key);
            return {
              ...item,
              canRemap: false,
              remapExpense: null,
              remapExpenses: [],
              statusNote: "Reassigned to another PDF",
            };
          }
          return {
            ...item,
            remapExpense: remaining[0],
            remapExpenses: remaining,
          };
        }
        return item;
      });
      const remappableCount = nextFiles.filter((f) => getFileRemapExpenses(f).length > 0).length;
      return { ...prev, files: nextFiles, remappableCount };
    });

    setSelectedUnlinkedKeys((prev) => {
      const filtered = prev.filter((k) => !clearedKeys.includes(k));
      return filtered.includes(pdfFile.key) ? filtered : [...filtered, pdfFile.key];
    });
    setDateExpensesModal((prev) => ({ ...prev, open: false }));
  };

  const handleRemapUnlinkedPdfs = async () => {
    const selectedSet = new Set(selectedUnlinkedKeys);
    const mappings = (unlinkedData?.files || [])
      .filter((f) => selectedSet.has(f.key) && getFileRemapExpenses(f).length > 0)
      .flatMap((f) => getFileRemapExpenses(f).map((exp) => ({ key: f.key, expenseId: exp.id })));
    if (!mappings.length) return;
    setUnlinkedRemapping(true);
    setUnlinkedError("");
    try {
      const res = await api("/expenses/proofs/remap-unlinked-pdfs", {
        method: "POST",
        body: JSON.stringify({ mappings }),
        loadingMessage: "Remapping unlinked proof PDFs…",
      });
      window.dispatchEvent(
        new CustomEvent("app:toast", {
          detail: {
            type: "success",
            message: `Remapped ${res?.remappedCount || 0} unlinked PDF(s) back to expenses.`,
          },
        }),
      );
      await loadExpenses();
      const refreshed = await api("/expenses/proofs/unlinked-pdfs", { silent: true });
      if (!refreshed?.files?.length) {
        setUnlinkedModalOpen(false);
        setUnlinkedData(null);
      } else {
        setUnlinkedData(refreshed);
        setSelectedUnlinkedKeys(
          (refreshed?.files || [])
            .filter((f) => f.canRemap && f.remapExpense?.id)
            .map((f) => f.key),
        );
      }
    } catch (err) {
      setUnlinkedError(err?.message || "Failed to remap unlinked proof PDFs.");
    } finally {
      setUnlinkedRemapping(false);
    }
  };

  return (
    <section
      style={{ touchAction: "pan-y" }}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      onDoubleClick={handleDoubleClick}
    >
      {showFloatingDate &&
      (form.expenseDate ||
        form.locationId ||
        filterLocationId ||
        form.categoryId ||
        filterCategoryId) ? (
        <div className="expense-sticky-date-banner" style={{ top: `${stickyHeaderOffset}px` }}>
          <Calendar size={16} />
          <span>
            {[
              form.expenseDate ? formatLongDateWithWeekday(form.expenseDate) : null,
              (() => {
                const activeLocId =
                  hasLinkedMarketingList || editingId
                    ? form.locationId
                    : filterLocationId || form.locationId;
                const loc = locations.find((l) => String(l.id) === String(activeLocId));
                return loc?.name ? `Location: ${loc.name}` : null;
              })(),
              (() => {
                const activeCatId =
                  hasLinkedMarketingList || editingId
                    ? form.categoryId
                    : filterCategoryId || form.categoryId;
                const cat = categories.find((c) => String(c.id) === String(activeCatId));
                return cat?.name ? `Category: ${cat.name}` : null;
              })(),
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </div>
      ) : null}
      <div className="page-heading">
        <div>
          <h1>Add Expenses</h1>
          <p>Record an expense and allocate its cost across survivors.</p>
        </div>
        {isAdmin ? (
          <div className="form-actions">
            <button
              type="button"
              className="secondary"
              disabled={isOffline}
              onClick={() => openAnomalyScanModal()}
              title={
                isOffline
                  ? "Unavailable offline"
                  : "Scan past expenses for duplicates and headcount allocation deviations"
              }
            >
              <AlertTriangle size={15} /> Check Anomalies
            </button>
            <button
              type="button"
              className="secondary"
              disabled={isOffline}
              onClick={() => void openDedupePdfModal()}
              title={isOffline ? "Unavailable offline" : "Scan for duplicate proof PDFs by content"}
            >
              <FileText size={15} /> Dedup Proofs
            </button>
            <button
              type="button"
              className="secondary"
              disabled={isOffline}
              onClick={() => void openUnlinkedPdfModal()}
              title={
                isOffline
                  ? "Unavailable offline"
                  : "Scan for proof PDFs not linked to any expense and delete all"
              }
            >
              <Trash2 size={15} /> Unlinked Proofs
            </button>
          </div>
        ) : null}
      </div>

      <form ref={formCardRef} className="card form-stack" onSubmit={submit}>
        <button
          type="button"
          className="collapsible-form-toggle"
          aria-expanded={!formCollapsed}
          onClick={() => setFormCollapsed((v) => !v)}
        >
          <span className="section-label" style={{ marginBottom: 0 }}>
            {editingId
              ? "Edit expense details"
              : hasLinkedMarketingList
                ? "Expense details"
                : "Filter / Expense details"}
          </span>
          <span className="collapsible-form-toggle-left">
            {formCollapsed && form.expenseDate ? (
              <span className="collapsible-form-toggle-hint">
                {formatLongDateWithWeekday(form.expenseDate)}
              </span>
            ) : null}
            {formCollapsed ? <ChevronRight size={17} /> : <ChevronDown size={17} />}
          </span>
        </button>
        {!formCollapsed ? (
          <>
            <label ref={dateFieldRef}>
              <span>
                Date of expense <RequiredStar />
              </span>
              <input
                type="date"
                max={today()}
                value={form.expenseDate}
                readOnly={isDateLocked}
                disabled={isDateLocked}
                onChange={(e) => {
                  if (isDateLocked) return;
                  setDate(e.target.value);
                  updateField("expenseDate", e.target.value);
                  setPage(1);
                }}
                required
              />
              {form.expenseDate ? (
                <span className="date-long-preview">
                  {formatLongDateWithWeekday(form.expenseDate)}
                </span>
              ) : null}
              {holidayInfo.isHolidayTheme ? (
                <span
                  className="holiday-date-pill"
                  style={{ marginTop: "0.25rem", width: "fit-content" }}
                >
                  {holidayInfo.label}
                </span>
              ) : null}
              <div className="date-nav-row">
                <button
                  type="button"
                  className="secondary date-nav-btn"
                  disabled={isDateLocked}
                  onClick={() => {
                    triggerExpenseDateSwipe("prev", () => {
                      const target = shiftIsoDate(form.expenseDate || today(), -1);
                      setDate(target);
                      updateField("expenseDate", target);
                    });
                  }}
                >
                  <ChevronLeft size={14} />
                  <span>Previous date</span>
                </button>
                <button
                  type="button"
                  className="secondary date-nav-btn"
                  disabled={isDateLocked || form.expenseDate === today()}
                  onClick={() => {
                    const target = today();
                    setDate(target);
                    updateField("expenseDate", target);
                  }}
                  title="Reset date to today"
                >
                  <span>Today</span>
                </button>
                <button
                  type="button"
                  className="secondary date-nav-btn"
                  disabled={isDateLocked || !form.expenseDate || form.expenseDate >= today()}
                  onClick={() => {
                    triggerExpenseDateSwipe("next", () => {
                      const candidate = shiftIsoDate(form.expenseDate || today(), 1);
                      const maxDate = today();
                      const target = candidate > maxDate ? maxDate : candidate;
                      setDate(target);
                      updateField("expenseDate", target);
                    });
                  }}
                >
                  <span>Next date</span>
                  <ChevronRight size={14} />
                </button>
              </div>
            </label>

            <label>
              <span
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                }}
              >
                <span>Location</span>
                <button
                  type="button"
                  className="secondary"
                  style={{ padding: "2px 8px", fontSize: 11.5 }}
                  onClick={handleAutoDetectLocation}
                  disabled={globalLocation.isLocked || isMarketingLocked || detectingGps || !locations.length}
                  title="Auto-select nearest location using GPS"
                >
                  <LocateFixed size={13} />
                  {detectingGps ? "Locating…" : "Auto GPS"}
                </button>
              </span>
              <select
                value={
                  globalLocation.isLocked
                    ? globalLocation.id
                    : hasLinkedMarketingList || editingId
                      ? form.locationId
                      : filterLocationId
                }
                disabled={globalLocation.isLocked || isMarketingLocked}
                onChange={(e) => {
                  const val = e.target.value;
                  userChoseLocationRef.current = Boolean(val);
                  setAutoLocationHint("");
                  updateField("locationId", val);
                  setFilterLocationId(val);
                  setPage(1);
                  if (val) {
                    void recordLocationSelection(val, {
                      coords: currentCoords,
                      source: "expense_select",
                    });
                  }
                }}
              >
                {hasLinkedMarketingList || editingId ? (
                  <option value="">Choose location (optional)</option>
                ) : null}
                {locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {formatLocationOptionLabel(loc)}
                  </option>
                ))}
              </select>
              {autoLocationHint ? (
                <small className="field-note" style={{ color: "var(--primary)" }}>
                  {autoLocationHint}
                </small>
              ) : null}
            </label>

            <label>
              <span>Category {hasLinkedMarketingList || editingId ? <RequiredStar /> : null}</span>
              <select
                value={hasLinkedMarketingList || editingId ? form.categoryId : filterCategoryId}
                required={hasLinkedMarketingList || Boolean(editingId)}
                disabled={isMarketingLocked}
                onChange={(e) => {
                  const val = e.target.value;
                  updateField("categoryId", val);
                  updateField("itemId", TOTAL_ITEM);
                  updateField("otherItem", "");
                  setFilterCategoryId(val);
                  setPage(1);
                }}
              >
                <option value="">
                  {hasLinkedMarketingList || editingId ? "Select category" : "All categories"}
                </option>

                {categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </select>
            </label>

            {!(hasLinkedMarketingList || editingId) ? (
              <div
                className="form-actions"
                style={{ justifyContent: "space-between", flexWrap: "wrap", gap: "8px" }}
              >
                <button
                  type="button"
                  className="secondary"
                  onClick={() => {
                    const todayStr = today();
                    setDate(todayStr);
                    updateField("expenseDate", todayStr);
                    updateField("categoryId", "");
                    setFilterCategoryId("");
                    if (typeof pagination.setSearch === "function") {
                      pagination.setSearch("");
                    }
                    setPage(1);
                  }}
                  title="Reset date, category, and search filters"
                >
                  <RotateCcw size={15} />
                  <span>Reset</span>
                </button>
              </div>
            ) : null}

            {hasLinkedMarketingList || editingId ? (
              <>
                <label>
                  Item
                  <select
                    value={form.itemId}
                    onChange={(e) => {
                      updateField("itemId", e.target.value);

                      if (e.target.value !== OTHER_ITEM) {
                        updateField("otherItem", "");
                      }
                    }}
                    disabled={isMarketingLocked || !form.categoryId}
                  >
                    <option value={TOTAL_ITEM}>Total</option>

                    {items.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}

                    <option value={OTHER_ITEM}>Other</option>
                  </select>
                </label>

                {form.itemId === OTHER_ITEM ? (
                  <label>
                    <span>
                      Other item <RequiredStar />
                    </span>
                    <input
                      required
                      readOnly={isMarketingLocked}
                      value={form.otherItem}
                      onChange={(e) => {
                        if (isMarketingLocked) return;
                        updateField("otherItem", e.target.value);
                      }}
                    />
                  </label>
                ) : null}

                <label>
                  Quantity
                  <input
                    type="number"
                    min="0"
                    step="0.0001"
                    readOnly={isMarketingLocked}
                    disabled={isMarketingLocked}
                    value={form.quantity}
                    onChange={(e) => {
                      if (isMarketingLocked) return;
                      updateField("quantity", e.target.value);
                    }}
                  />
                </label>

                <label>
                  Unit
                  <select
                    value={form.unitId}
                    disabled={isMarketingLocked}
                    onChange={(e) => {
                      if (isMarketingLocked) return;
                      updateField("unitId", e.target.value);
                    }}
                  >
                    <option value="">No unit</option>

                    {units.map((unit) => (
                      <option key={unit.id} value={unit.id}>
                        {unit.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Attach proof (optional — choosing a Google Pay / UPI screenshot auto-fills Total
                  cost & Online mode)
                  <input
                    key={proofInputKey}
                    ref={proofInputRef}
                    className="expense-proof-file-input"
                    type="file"
                    accept="application/pdf,image/png,image/jpeg"
                    onChange={(e) => handleProofFileChange(e.target.files?.[0] || null)}
                  />
                  {scanFeedback ? (
                    <small
                      className="field-note"
                      style={{
                        color: scanningProof ? "#2563eb" : "#15803d",
                        fontWeight: 600,
                      }}
                    >
                      {scanFeedback}
                    </small>
                  ) : null}
                  <small className="field-note">
                    Images are converted to PDF before proof storage upload.
                  </small>
                </label>

                <label>
                  <span>
                    Total cost <RequiredStar />
                  </span>
                  <input
                    required
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.totalCost}
                    placeholder={scanningProof ? "Scanning screenshot amount…" : ""}
                    onChange={(e) => updateField("totalCost", e.target.value)}
                  />
                </label>

                <label>
                  Expense type
                  <select
                    value={form.expenseType}
                    onChange={(e) => updateField("expenseType", e.target.value)}
                  >
                    <option value="cash">Cash</option>
                    <option value="online">Online</option>
                  </select>
                </label>

                <label>
                  Comment
                  <textarea
                    rows="3"
                    readOnly={isMarketingLocked}
                    value={form.comment}
                    onChange={(e) => {
                      if (isMarketingLocked) return;
                      updateField("comment", e.target.value);
                    }}
                  />
                </label>

                <div className="shares-panel">
                  <div className="shares-heading">
                    <div>
                      <strong>Share of expense — mandatory</strong>

                      <span>
                        Fixed, average and remaining shares are resolved against total cost.
                      </span>
                    </div>

                    <button
                      className="secondary"
                      type="button"
                      onClick={addShare}
                      disabled={!survivors.length || form.shares.length >= survivors.length}
                    >
                      <Plus size={17} /> Add survivor
                    </button>
                  </div>

                  {form.shares.map((share, index) => (
                    <div className="share-row" key={`${share.survivorId}-${index}`}>
                      <label>
                        <span>
                          Survivor <RequiredStar />
                        </span>
                        <select
                          required
                          value={share.survivorId}
                          onChange={(e) => editShare(index, "survivorId", e.target.value)}
                        >
                          {survivors.map((survivor) => (
                            <option
                              key={survivor.id}
                              value={survivor.id}
                              disabled={form.shares.some(
                                (other, otherIndex) =>
                                  otherIndex !== index &&
                                  String(other.survivorId) === String(survivor.id),
                              )}
                            >
                              {survivor.full_name}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label>
                        Share type
                        <div
                          role="group"
                          aria-label="Share type"
                          style={{
                            display: "grid",
                            gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                            gap: "0.5rem",
                          }}
                        >
                          {[
                            ["fixed", "Fixed amount"],
                            ["average", "Average amount"],
                            ["remaining", "Remaining amount"],
                          ].map(([value, label]) => {
                            const selected = share.shareType === value;
                            const isAverageDisabled = value === "average" && form.shares.length < 2;

                            return (
                              <button
                                key={value}
                                type="button"
                                aria-pressed={selected}
                                disabled={isAverageDisabled}
                                title={
                                  isAverageDisabled
                                    ? "Add at least 2 survivors to use Average amount"
                                    : label
                                }
                                className={selected ? "primary" : "secondary"}
                                onClick={() => editShare(index, "shareType", value)}
                                style={{
                                  minHeight: "42px",
                                  justifyContent: "center",
                                }}
                              >
                                {label}
                              </button>
                            );
                          })}
                        </div>
                      </label>

                      <label>
                        <span>
                          Share price
                          <RequiredStar show={share.shareType === "fixed"} />
                        </span>
                        <input
                          type="number"
                          min={share.shareType === "fixed" ? "0.01" : "0"}
                          step="0.01"
                          required={share.shareType === "fixed"}
                          placeholder={
                            share.shareType === "fixed" ? "Enter amount (> 0)" : "Auto-calculated"
                          }
                          value={
                            share.shareType === "fixed"
                              ? share.amount
                              : shareCalculation.values[share.survivorId] !== undefined &&
                                  form.totalCost
                                ? shareCalculation.values[share.survivorId]
                                : ""
                          }
                          onChange={(e) => editShare(index, "amount", e.target.value)}
                          readOnly={
                            share.shareType === "average" || share.shareType === "remaining"
                          }
                        />
                      </label>

                      <button
                        className="icon-button danger-soft"
                        type="button"
                        title="Remove survivor share"
                        onClick={() => removeShare(index)}
                      >
                        <Trash2 size={17} />
                      </button>
                    </div>
                  ))}

                  {!form.shares.length ? (
                    <div className="notice">
                      <X size={16} /> Add at least one survivor share.
                    </div>
                  ) : null}

                  {form.shares.length && (form.totalCost || !shareCalculation.valid) ? (
                    <div className={`share-result ${shareCalculation.valid ? "valid" : "invalid"}`}>
                      <span>{shareCalculation.valid ? <Check size={16} /> : <X size={16} />}</span>

                      {shareCalculation.valid
                        ? "Share allocation matches total cost."
                        : shareCalculation.reason}
                    </div>
                  ) : null}
                </div>

                {formError ? (
                  <div className="notice error-notice">
                    <X size={16} /> {formError}
                  </div>
                ) : null}

                {!editingId && getLinkedMarketingItemIdsFromStorage().length === 0 ? (
                  <div
                    className="notice"
                    style={{
                      marginBottom: "8px",
                      fontSize: "0.84rem",
                      lineHeight: 1.45,
                      textAlign: "left",
                    }}
                  >
                    <span>
                      New expenses must be linked to a Marketing List item. Open{" "}
                      <strong>Marketing List</strong> and use <strong>Purchase</strong> to add
                      an expense.
                    </span>
                  </div>
                ) : null}
                <div className="form-actions">
                  {(() => {
                    const hasLinkedMarketing =
                      Boolean(editingId) || getLinkedMarketingItemIdsFromStorage().length > 0;
                    const hasValidShares = Boolean(shareCalculation.valid);
                    const isAddDisabled =
                      isSelectedDateLocked || !hasLinkedMarketing || !hasValidShares;

                    return (
                      <button
                        className="primary"
                        type="submit"
                        disabled={isAddDisabled}
                        title={
                          isSelectedDateLocked
                            ? "Expenses that are 1 week old or older cannot be edited"
                            : !hasLinkedMarketing
                              ? "New expenses must be linked from the Marketing List"
                              : !hasValidShares
                                ? shareCalculation.reason || "Add valid survivor share details"
                                : undefined
                        }
                      >
                        <UploadCloud size={18} />

                        {editingId ? "Update expense" : "Add expense"}
                      </button>
                    );
                  })()}

                  <button
                    className="secondary"
                    type="button"
                    onClick={() => {
                      const currentLoc =
                        form.locationId || filterLocationId || defaultLocationIdRef.current || "";
                      try {
                        localStorage.removeItem("marketing-purchase-prefill");
                      } catch {
                        // ignore storage errors
                      }
                      setHasLinkedMarketingList(false);
                      setEditingId(null);
                      setForm(emptyForm(date, currentLoc));
                      setFormError("");
                      resetProofInput();
                    }}
                  >
                    <RotateCcw size={17} /> Reset
                  </button>
                </div>
                {isSelectedDateLocked && (
                  <div className="error-banner" style={{ marginTop: "8px" }}>
                    This date is 1 week old or older and is read-only. Adding, editing, uploading
                    proof, or removing expenses is disabled.
                  </div>
                )}
              </>
            ) : (
              <div
                className="notice"
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: "10px",
                }}
              >
                <span>
                  No linked <strong>Marketing List</strong> item found. Open{" "}
                  <strong>Marketing List</strong> and mark an item as purchased to add an expense.
                </span>
                <button
                  type="button"
                  className="primary"
                  onClick={() => {
                    window.history.pushState({}, "", "/marketing-list");
                    window.dispatchEvent(new PopStateEvent("popstate"));
                  }}
                >
                  Go to Marketing List
                </button>
              </div>
            )}
          </>
        ) : null}
      </form>

      <div className="subheading" style={{ flexWrap: "wrap" }}>
        <div>
          <h2>Expenses for {date}</h2>
          <p>
            {filterLocationId || filterCategoryId
              ? "Filtered expenses recorded for the selected date."
              : "All expenses recorded for the selected date."}
          </p>
        </div>

        <div
          className="dashboard-summary-card"
          style={{
            padding: "10px 16px",
            minWidth: "190px",
          }}
        >
          <span style={{ display: "block", color: "var(--muted)", fontSize: "11px" }}>
            {filterLocationId || filterCategoryId
              ? `Filtered total (${formatExpenseDate(date)})`
              : `Total expense for ${formatExpenseDate(date)}`}
          </span>
          <strong style={{ display: "block", fontSize: "18px", marginTop: "4px" }}>
            ₹
            {Number(
              filterLocationId || filterCategoryId ? filteredTotalAmount : dateTotalAmount || 0,
            ).toFixed(2)}
          </strong>
          {filterLocationId || filterCategoryId ? (
            <span
              style={{
                display: "block",
                color: "var(--muted)",
                fontSize: "11px",
                marginTop: "2px",
              }}
            >
              Day total: ₹{Number(dateTotalAmount || 0).toFixed(2)}
            </span>
          ) : null}
        </div>
      </div>

      <div
        style={listSwipeProps.style}
        onTouchStart={listSwipeProps.onTouchStart}
        onTouchEnd={listSwipeProps.onTouchEnd}
        ref={expenseListRef}
      >
        <Pagination
          page={page}
          setPage={setPage}
          total={total}
          {...pagination}
          sortOptions={[
            {
              value: "expense_date",
              label: "Date",
            },
            {
              value: "category",
              label: "Category",
            },
            {
              value: "item",
              label: "Item",
            },
            {
              value: "total_cost",
              label: "Cost",
            },
            {
              value: "expense_type",
              label: "Type",
            },
          ]}
        />

        <div className="list-stack" ref={listSwipeProps.rowsRef}>
          {displayExpenseRows.map((row) => (
            <article
              className={`list-card expense-card${row.isOffline ? " is-offline-item" : ""}`}
              key={row.id}
            >
              <div className="list-main">
                <strong style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "6px" }}>
                  <span>
                    {formatExpenseDate(row.expense_date)} · ₹{Number(row.total_cost || 0).toFixed(2)} ·{" "}
                    {row.category} · {row.item || row.other_item || "Total"}
                    {row.location_name ? ` · ${row.location_name}` : ""}
                  </span>
                  {row.isOffline ? (
                    <span
                      className={`offline-data-badge status-${row.offlineStatus || "pending"}`}
                      title={
                        row.offlineStatus === "failed"
                          ? `Sync failed: ${row.offlineError || "Unknown error"}`
                          : row.offlineStatus === "syncing"
                            ? "Syncing to server…"
                            : "Added offline — will sync automatically when back online"
                      }
                    >
                      <CloudOff size={12} />
                      {row.offlineStatus === "failed"
                        ? "Offline · Failed"
                        : row.offlineStatus === "syncing"
                          ? "Syncing…"
                          : "Offline"}
                    </span>
                  ) : null}
                  {row.hasOfflineProof ? (
                    <span
                      className="offline-data-badge status-syncing"
                      title="Proof attachment queued — will upload when back online"
                    >
                      Proof queued
                    </span>
                  ) : null}
                </strong>

                {row.quantity !== null && row.quantity !== undefined && row.quantity !== "" ? (
                  <span>
                    {row.quantity}
                    {row.unit ? ` ${row.unit}` : ""}
                  </span>
                ) : null}

                <span style={{ whiteSpace: "pre-line" }}>
                  Shares:
                  {(Array.isArray(row.shares) ? row.shares : []).length
                    ? (Array.isArray(row.shares) ? row.shares : []).map((share, idx) => (
                        <span key={share.survivorId || idx}>
                          <br />
                          {`${share.survivorName} ₹${Number(share.amount).toFixed(
                            2,
                          )} (${share.shareType})`}
                        </span>
                      ))
                    : " —"}
                </span>
              </div>

              <div className="row-actions">
                <button
                  className="icon-button soft"
                  type="button"
                  style={{ position: "relative" }}
                  title={
                    Array.isArray(row.marketing_items) && row.marketing_items.length > 0
                      ? `View related marketing list items (${row.marketing_items.length})`
                      : "View related marketing list items"
                  }
                  aria-label="View related marketing list items"
                  onClick={() => setMarketingItemsModalExpense(row)}
                >
                  <ShoppingCart size={17} />
                  {Array.isArray(row.marketing_items) && row.marketing_items.length > 0 ? (
                    <span
                      style={{
                        position: "absolute",
                        top: "-4px",
                        right: "-4px",
                        minWidth: "16px",
                        height: "16px",
                        padding: "0 4px",
                        borderRadius: "999px",
                        fontSize: "10px",
                        fontWeight: 700,
                        lineHeight: "16px",
                        textAlign: "center",
                        background: "var(--primary, #1769aa)",
                        color: "#fff",
                      }}
                    >
                      {row.marketing_items.length}
                    </span>
                  ) : null}
                </button>

                {String(row.comment || "").trim() ? (
                  <button
                    className="icon-button soft"
                    type="button"
                    title="View comment"
                    aria-label="View comment"
                    onClick={() => setCommentModalExpense(row)}
                  >
                    <MessageSquareText size={17} />
                  </button>
                ) : null}

                <button
                  className="icon-button soft"
                  title={
                    row.isOffline
                      ? "Available to edit after syncing"
                      : isOneWeekOldOrOlder(row.expense_date)
                        ? "Locked: 1 week old or older"
                        : "Update expense"
                  }
                  disabled={row.isOffline || isOneWeekOldOrOlder(row.expense_date)}
                  onClick={() => beginEdit(row)}
                >
                  <Edit3Icon />
                </button>

                <button
                  className="icon-button soft"
                  title={
                    isOneWeekOldOrOlder(row.expense_date)
                      ? "Locked: 1 week old or older"
                      : "Upload proof"
                  }
                  disabled={isOneWeekOldOrOlder(row.expense_date)}
                  onClick={() => {
                    setProofExpense(row);
                    setProofFile(null);
                  }}
                >
                  <FileUp size={17} />
                </button>

                {row.proof_key ? (
                  <button
                    className="icon-button soft"
                    title="Open proof"
                    onClick={() => openProof(row)}
                  >
                    <Eye size={17} />
                  </button>
                ) : null}

                <button
                  className="icon-button danger-soft"
                  title={
                    isOneWeekOldOrOlder(row.expense_date)
                      ? "Locked: 1 week old or older"
                      : isProtectedForEditor(row)
                        ? "Editors cannot remove entries created by an Admin or Manager"
                        : "Remove expense"
                  }
                  disabled={isOneWeekOldOrOlder(row.expense_date) || isProtectedForEditor(row)}
                  onClick={() => setDeleteId(row.id)}
                >
                  <Trash2 size={17} />
                </button>
              </div>
            </article>
          ))}

          {!displayExpenseRows.length ? (
            <div className="empty-card">No expenses recorded for this date.</div>
          ) : null}
        </div>

        <Pagination
          page={page}
          setPage={setPage}
          total={total}
          {...pagination}
          sortOptions={[
            {
              value: "expense_date",
              label: "Date",
            },
            {
              value: "category",
              label: "Category",
            },
            {
              value: "item",
              label: "Item",
            },
            {
              value: "total_cost",
              label: "Cost",
            },
            {
              value: "expense_type",
              label: "Type",
            },
          ]}
        />
      </div>

      <Modal
        open={Boolean(proofExpense)}
        title={`Upload proof for expense #${proofExpense?.id || ""}`}
        onClose={() => setProofExpense(null)}
        footer={
          <>
            <button className="secondary" onClick={() => setProofExpense(null)}>
              Cancel
            </button>

            <button className="primary" form="proof-form">
              Submit
            </button>
          </>
        }
      >
        <form id="proof-form" className="form-stack" onSubmit={submitProof}>
          <label>
            <span>
              Proof file <RequiredStar />
            </span>
            <input
              key={proofExpense?.id || "proof-modal-input"}
              ref={modalProofInputRef}
              required
              type="file"
              accept="application/pdf,image/png,image/jpeg"
              onChange={(e) => setProofFile(e.target.files?.[0] || null)}
            />
          </label>
        </form>
      </Modal>

      <Modal
        open={dedupeModalOpen}
        title="Duplicate Proof PDFs"
        onClose={() => !dedupeSaving && setDedupeModalOpen(false)}
        footer={
          <>
            <button
              type="button"
              className="secondary"
              disabled={dedupeSaving}
              onClick={() => setDedupeModalOpen(false)}
            >
              Close
            </button>
            {dedupeData?.groups?.length ? (
              <button
                type="button"
                className="primary"
                disabled={dedupeLoading || dedupeSaving}
                onClick={() => void handleConfirmDeduplicatePdfs()}
              >
                {dedupeSaving
                  ? "Removing…"
                  : `Remove ${dedupeData.totalDuplicateFiles || 0} Duplicate(s)`}
              </button>
            ) : null}
          </>
        }
      >
        {dedupeLoading ? (
          <p className="muted" style={{ margin: 0 }}>
            Scanning proof PDFs by content…
          </p>
        ) : dedupeError ? (
          <div className="error-banner" style={{ margin: 0 }}>
            {dedupeError}
          </div>
        ) : !dedupeData?.groups?.length && !dedupeData?.sharedProofs?.length ? (
          <p className="muted" style={{ margin: 0 }}>
            No duplicate or multi-expense PDF proofs found across {dedupeData?.scannedPdfs || 0}{" "}
            scanned PDF(s).
          </p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
            {dedupeData?.groups?.length ? (
              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                <p className="muted" style={{ margin: 0, fontSize: "0.86rem" }}>
                  Found <strong>{dedupeData.totalDuplicateFiles}</strong> duplicate PDF file(s)
                  across <strong>{dedupeData.groups.length}</strong> group(s) (
                  {Math.round((dedupeData.totalBytesSaved || 0) / 1024)} KB recoverable). Accepting
                  keeps one PDF per group, remaps all listed expenses to it, and deletes the extra
                  proof files.
                </p>
                <div className="table-scroll">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Group</th>
                        <th>Date</th>
                        <th>Amount</th>
                        <th>PDF Amount</th>
                        <th>Item</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dedupeData.groups.flatMap((g, gIdx) => {
                        const groupTotal = (g.expenses || []).reduce(
                          (sum, ex) => sum + Number(ex.amount || 0),
                          0,
                        );
                        const pdfAmtEntry = dedupePdfAmounts[g.sha256];
                        const pdfAmtVal = pdfAmtEntry?.amount;
                        const pdfAmtLoading = pdfAmtEntry?.status === "loading";
                        const pdfAmtMismatch =
                          pdfAmtVal != null && Math.abs(Number(pdfAmtVal) - groupTotal) >= 0.01;
                        return [
                          ...(g.expenses || []).map((ex, exIdx) => (
                            <tr key={`${g.sha256}-${ex.id}`}>
                              <td>#{gIdx + 1}</td>
                              <td>{formatDateKolkata(ex.expenseDate)}</td>
                              <td>
                                <strong>₹{Number(ex.amount || 0).toFixed(2)}</strong>
                              </td>
                              <td>
                                {exIdx === 0 ? (
                                  pdfAmtLoading ? (
                                    <span className="muted" style={{ fontSize: "0.8rem" }}>
                                      Reading…
                                    </span>
                                  ) : pdfAmtVal != null ? (
                                    <strong
                                      style={{
                                        color: pdfAmtMismatch
                                          ? "var(--warning, #d97706)"
                                          : "var(--success, #16a34a)",
                                      }}
                                    >
                                      ₹{Number(pdfAmtVal).toFixed(2)}
                                    </strong>
                                  ) : (
                                    <span className="muted">—</span>
                                  )
                                ) : (
                                  <span className="muted">↳</span>
                                )}
                              </td>
                              <td>{ex.itemName || ex.categoryName || "Expense"}</td>
                              <td>
                                {ex.willKeep ? (
                                  <span
                                    style={{ color: "var(--success, #16a34a)", fontWeight: 600 }}
                                  >
                                    Keep PDF
                                  </span>
                                ) : (
                                  <span
                                    style={{ color: "var(--danger, #dc2626)", fontWeight: 600 }}
                                  >
                                    Remap &amp; Remove
                                  </span>
                                )}
                              </td>
                            </tr>
                          )),
                          <tr
                            key={`${g.sha256}-total`}
                            style={{ background: "var(--soft, rgba(148, 163, 184, 0.08))" }}
                          >
                            <td colSpan={2}>
                              <strong>Group #{gIdx + 1} Total</strong>
                            </td>
                            <td>
                              <strong>₹{groupTotal.toFixed(2)}</strong>
                            </td>
                            <td>
                              {pdfAmtLoading ? (
                                <span className="muted" style={{ fontSize: "0.8rem" }}>
                                  Reading…
                                </span>
                              ) : pdfAmtVal != null ? (
                                <strong
                                  style={{
                                    color: pdfAmtMismatch
                                      ? "var(--warning, #d97706)"
                                      : "var(--success, #16a34a)",
                                  }}
                                >
                                  ₹{Number(pdfAmtVal).toFixed(2)}
                                </strong>
                              ) : (
                                <span className="muted">—</span>
                              )}
                            </td>
                            <td colSpan={2} className="muted">
                              {(g.expenses || []).length} expense(s)
                            </td>
                          </tr>,
                        ];
                      })}
                    </tbody>
                    <tfoot>
                      {(() => {
                        const allGroupsExpTotal = dedupeData.groups.reduce(
                          (sum, g) =>
                            sum +
                            (g.expenses || []).reduce((s, ex) => s + Number(ex.amount || 0), 0),
                          0,
                        );
                        const anyLoading = dedupeData.groups.some(
                          (g) => dedupePdfAmounts[g.sha256]?.status === "loading",
                        );
                        const scannedVals = dedupeData.groups
                          .map((g) => dedupePdfAmounts[g.sha256]?.amount)
                          .filter((v) => v != null && Number.isFinite(Number(v)));
                        const allGroupsPdfTotal = scannedVals.reduce((s, v) => s + Number(v), 0);
                        const hasAnyPdf = scannedVals.length > 0;
                        const totalMismatch =
                          hasAnyPdf && Math.abs(allGroupsPdfTotal - allGroupsExpTotal) >= 0.01;
                        return (
                          <tr>
                            <th colSpan={2}>All Groups Total</th>
                            <th>₹{allGroupsExpTotal.toFixed(2)}</th>
                            <th>
                              {anyLoading ? (
                                <span className="muted" style={{ fontSize: "0.8rem" }}>
                                  Reading…
                                </span>
                              ) : hasAnyPdf ? (
                                <span
                                  style={{
                                    color: totalMismatch
                                      ? "var(--warning, #d97706)"
                                      : "var(--success, #16a34a)",
                                  }}
                                >
                                  ₹{allGroupsPdfTotal.toFixed(2)}
                                </span>
                              ) : (
                                <span className="muted">—</span>
                              )}
                            </th>
                            <th colSpan={2} />
                          </tr>
                        );
                      })()}
                    </tfoot>
                  </table>
                </div>
              </div>
            ) : (
              <p className="muted" style={{ margin: 0, fontSize: "0.86rem" }}>
                No duplicate proof PDF files found across {dedupeData?.scannedPdfs || 0} scanned
                PDF(s).
              </p>
            )}

            {dedupeData?.sharedProofs?.length ? (
              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                <div style={{ fontWeight: 700, fontSize: "0.95rem" }}>
                  Proof PDFs Holding Multiple Expenses ({dedupeData.sharedProofs.length})
                </div>
                <div className="table-scroll">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>PDF</th>
                        <th>Date</th>
                        <th>Amount</th>
                        <th>PDF Amount</th>
                        <th>Item</th>
                        <th>Expense</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dedupeData.sharedProofs.flatMap((sp, spIdx) => {
                        const pdfTotal = (sp.expenses || []).reduce(
                          (sum, ex) => sum + Number(ex.amount || 0),
                          0,
                        );
                        const pdfAmtEntry = dedupePdfAmounts[sp.proofKey];
                        const pdfAmtVal = pdfAmtEntry?.amount;
                        const pdfAmtLoading = pdfAmtEntry?.status === "loading";
                        const pdfAmtMismatch =
                          pdfAmtVal != null && Math.abs(Number(pdfAmtVal) - pdfTotal) >= 0.01;
                        return [
                          ...(sp.expenses || []).map((ex, exIdx) => (
                            <tr key={`${sp.proofKey}-${ex.id}`}>
                              <td>
                                {exIdx === 0 ? (
                                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                    <span className="chip">
                                      PDF #{spIdx + 1} · {sp.expenseCount} expenses
                                    </span>
                                    <button
                                      type="button"
                                      className="table-link-button"
                                      onClick={() => setProofViewerExpenseId(ex.id)}
                                    >
                                      View
                                    </button>
                                  </div>
                                ) : (
                                  <span className="muted">↳ PDF #{spIdx + 1}</span>
                                )}
                              </td>
                              <td>{formatDateKolkata(ex.expenseDate)}</td>
                              <td>
                                <strong>₹{Number(ex.amount || 0).toFixed(2)}</strong>
                              </td>
                              <td>
                                {exIdx === 0 ? (
                                  pdfAmtLoading ? (
                                    <span className="muted" style={{ fontSize: "0.8rem" }}>
                                      Reading…
                                    </span>
                                  ) : pdfAmtVal != null ? (
                                    <strong
                                      style={{
                                        color: pdfAmtMismatch
                                          ? "var(--warning, #d97706)"
                                          : "var(--success, #16a34a)",
                                      }}
                                    >
                                      ₹{Number(pdfAmtVal).toFixed(2)}
                                    </strong>
                                  ) : (
                                    <span className="muted">—</span>
                                  )
                                ) : (
                                  <span className="muted">↳</span>
                                )}
                              </td>
                              <td>{ex.itemName || ex.categoryName || "Expense"}</td>
                              <td>#{ex.id}</td>
                            </tr>
                          )),
                          <tr
                            key={`${sp.proofKey}-total`}
                            style={{ background: "var(--soft, rgba(148, 163, 184, 0.08))" }}
                          >
                            <td colSpan={2}>
                              <strong>PDF #{spIdx + 1} Total</strong>
                            </td>
                            <td>
                              <strong>₹{pdfTotal.toFixed(2)}</strong>
                            </td>
                            <td>
                              {pdfAmtLoading ? (
                                <span className="muted" style={{ fontSize: "0.8rem" }}>
                                  Reading…
                                </span>
                              ) : pdfAmtVal != null ? (
                                <strong
                                  style={{
                                    color: pdfAmtMismatch
                                      ? "var(--warning, #d97706)"
                                      : "var(--success, #16a34a)",
                                  }}
                                >
                                  ₹{Number(pdfAmtVal).toFixed(2)}
                                </strong>
                              ) : (
                                <span className="muted">—</span>
                              )}
                            </td>
                            <td colSpan={2} className="muted">
                              {(sp.expenses || []).length} expense(s)
                            </td>
                          </tr>,
                        ];
                      })}
                    </tbody>
                    <tfoot>
                      {(() => {
                        const allSharedExpTotal = dedupeData.sharedProofs.reduce(
                          (sum, sp) =>
                            sum +
                            (sp.expenses || []).reduce((s, ex) => s + Number(ex.amount || 0), 0),
                          0,
                        );
                        const anyLoading = dedupeData.sharedProofs.some(
                          (sp) => dedupePdfAmounts[sp.proofKey]?.status === "loading",
                        );
                        const scannedVals = dedupeData.sharedProofs
                          .map((sp) => dedupePdfAmounts[sp.proofKey]?.amount)
                          .filter((v) => v != null && Number.isFinite(Number(v)));
                        const allSharedPdfTotal = scannedVals.reduce((s, v) => s + Number(v), 0);
                        const hasAnyPdf = scannedVals.length > 0;
                        const totalMismatch =
                          hasAnyPdf && Math.abs(allSharedPdfTotal - allSharedExpTotal) >= 0.01;
                        return (
                          <tr>
                            <th colSpan={2}>All Shared PDFs Total</th>
                            <th>₹{allSharedExpTotal.toFixed(2)}</th>
                            <th>
                              {anyLoading ? (
                                <span className="muted" style={{ fontSize: "0.8rem" }}>
                                  Reading…
                                </span>
                              ) : hasAnyPdf ? (
                                <span
                                  style={{
                                    color: totalMismatch
                                      ? "var(--warning, #d97706)"
                                      : "var(--success, #16a34a)",
                                  }}
                                >
                                  ₹{allSharedPdfTotal.toFixed(2)}
                                </span>
                              ) : (
                                <span className="muted">—</span>
                              )}
                            </th>
                            <th colSpan={2} />
                          </tr>
                        );
                      })()}
                    </tfoot>
                  </table>
                </div>
              </div>
            ) : null}
          </div>
        )}
      </Modal>

      <Modal
        open={unlinkedModalOpen}
        title="Unlinked Proof PDFs"
        onClose={() =>
          !unlinkedDeleting &&
          !unlinkedRemapping &&
          !unlinkedScanningOcr &&
          setUnlinkedModalOpen(false)
        }
        footer={
          <>
            <button
              type="button"
              className="secondary"
              disabled={unlinkedDeleting || unlinkedRemapping || unlinkedScanningOcr}
              onClick={() => setUnlinkedModalOpen(false)}
            >
              Close
            </button>
            {unlinkedData?.files?.some((f) => !f.canRemap) ? (
              <button
                type="button"
                className="secondary"
                disabled={
                  unlinkedLoading || unlinkedDeleting || unlinkedRemapping || unlinkedScanningOcr
                }
                onClick={() => void handleAutoMatchGpayPdfs()}
              >
                {unlinkedScanningOcr
                  ? unlinkedScanProgress || "Scanning GPay PDFs…"
                  : "Auto-Match GPay PDFs"}
              </button>
            ) : null}
            {Number(unlinkedData?.remappableCount || 0) > 0 ? (
              <button
                type="button"
                className="primary"
                disabled={
                  unlinkedLoading ||
                  unlinkedDeleting ||
                  unlinkedRemapping ||
                  unlinkedScanningOcr ||
                  !(unlinkedData?.files || []).some(
                    (f) => f.canRemap && f.remapExpense?.id && selectedUnlinkedKeys.includes(f.key),
                  )
                }
                onClick={() => void handleRemapUnlinkedPdfs()}
              >
                {unlinkedRemapping
                  ? "Remapping…"
                  : `Remap (${
                      (unlinkedData?.files || []).filter(
                        (f) =>
                          f.canRemap && f.remapExpense?.id && selectedUnlinkedKeys.includes(f.key),
                      ).length
                    })`}
              </button>
            ) : null}
            {unlinkedData?.files?.length ? (
              <button
                type="button"
                className="danger"
                disabled={
                  unlinkedLoading || unlinkedDeleting || unlinkedRemapping || unlinkedScanningOcr
                }
                onClick={() => void handleConfirmDeleteUnlinkedPdfs()}
              >
                {unlinkedDeleting
                  ? "Deleting…"
                  : `Delete All (${unlinkedData.totalUnlinkedFiles || unlinkedData.files.length})`}
              </button>
            ) : null}
          </>
        }
      >
        {unlinkedLoading ? (
          <p className="muted" style={{ margin: 0 }}>
            Scanning for unlinked proof PDFs…
          </p>
        ) : unlinkedError ? (
          <div className="error-banner" style={{ margin: 0 }}>
            {unlinkedError}
          </div>
        ) : !unlinkedData?.files?.length ? (
          <p className="muted" style={{ margin: 0 }}>
            No unlinked proofs found across {unlinkedData?.scannedPdfs || 0} proof PDF(s).
          </p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            <p className="muted" style={{ margin: 0, fontSize: "0.86rem" }}>
              Found <strong>{unlinkedData.totalUnlinkedFiles}</strong> unlinked PDF file(s) out of{" "}
              <strong>{unlinkedData.scannedPdfs}</strong> proof PDF(s) (
              {Math.round((unlinkedData.totalBytesRecoverable || 0) / 1024)} KB recoverable).
              {Number(unlinkedData.remappableCount || 0) > 0
                ? ` ${unlinkedData.remappableCount} PDF(s) match expenses missing a proof and can be remapped.`
                : " None of these keys are referenced by any expense."}
            </p>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th style={{ width: "34px", textAlign: "center" }}>
                      <input
                        type="checkbox"
                        aria-label="Select all remappable PDFs"
                        disabled={!Number(unlinkedData?.remappableCount || 0)}
                        checked={
                          Number(unlinkedData?.remappableCount || 0) > 0 &&
                          (unlinkedData?.files || [])
                            .filter((f) => f.canRemap && f.remapExpense?.id)
                            .every((f) => selectedUnlinkedKeys.includes(f.key))
                        }
                        onChange={toggleSelectAllRemappable}
                      />
                    </th>
                    <th>#</th>
                    <th>Proof Key</th>
                    <th>Match / Status</th>
                    <th>Size</th>
                    <th>Last Modified</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {unlinkedData.files.map((f, idx) => {
                    const isRemappable = Boolean(f.canRemap && f.remapExpense?.id);
                    const isSelected = isRemappable && selectedUnlinkedKeys.includes(f.key);
                    return (
                      <tr key={f.key}>
                        <td style={{ textAlign: "center" }}>
                          <input
                            type="checkbox"
                            aria-label={`Select ${f.key} for remapping`}
                            disabled={!isRemappable}
                            checked={isSelected}
                            onChange={() => toggleSelectUnlinkedKey(f.key)}
                          />
                        </td>
                        <td>{idx + 1}</td>
                        <td style={{ wordBreak: "break-all", fontSize: "0.82rem" }}>{f.key}</td>
                        <td style={{ fontSize: "0.82rem" }}>
                          {(() => {
                            const mappedList = getFileRemapExpenses(f);
                            if (!mappedList.length) {
                              return <span className="muted">{f.statusNote || "Orphaned"}</span>;
                            }
                            return (
                              <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                                <span style={{ color: "var(--success, #16a34a)", fontWeight: 600 }}>
                                  {mappedList.length === 1
                                    ? `Remap → Expense #${mappedList[0].id}`
                                    : `Remap → ${mappedList.length} Expenses (${mappedList
                                        .map((e) => `#${e.id}`)
                                        .join(", ")})`}
                                </span>
                                {mappedList.map((exp) => (
                                  <span key={exp.id} className="muted">
                                    #{exp.id} · {formatDateKolkata(exp.expenseDate)} · ₹
                                    {Number(exp.amount || 0).toFixed(2)} · {exp.itemName}
                                  </span>
                                ))}
                              </div>
                            );
                          })()}
                        </td>
                        <td style={{ whiteSpace: "nowrap" }}>
                          {Math.max(1, Math.round(Number(f.sizeBytes || 0) / 1024))} KB
                        </td>
                        <td style={{ whiteSpace: "nowrap" }}>
                          {f.lastModified ? formatDateKolkata(f.lastModified) : "—"}
                        </td>
                        <td style={{ whiteSpace: "nowrap" }}>
                          <div style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                            <button
                              type="button"
                              className="icon-button"
                              title={`View ${f.key}`}
                              aria-label={`View ${f.key}`}
                              onClick={() => openUnlinkedPdfPreview(f)}
                            >
                              <Eye size={15} />
                            </button>
                            {f.ocrDate ? (
                              <button
                                type="button"
                                className="secondary"
                                style={{
                                  padding: "4px 8px",
                                  fontSize: "0.76rem",
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: "4px",
                                }}
                                title={`Show all expenses on ${formatDateKolkata(f.ocrDate)}`}
                                onClick={() => void openDateExpensesModal(f)}
                              >
                                <Calendar size={13} />
                                <span>Expenses</span>
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={dateExpensesModal.open}
        title={
          dateExpensesModal.date
            ? `Expenses on ${formatDateKolkata(dateExpensesModal.date)}`
            : "Expenses on Proof Date"
        }
        onClose={() => setDateExpensesModal((prev) => ({ ...prev, open: false }))}
        footer={
          <>
            <button
              type="button"
              className="secondary"
              onClick={() => setDateExpensesModal((prev) => ({ ...prev, open: false }))}
            >
              Cancel
            </button>
            <button
              type="button"
              className="primary"
              disabled={dateExpensesModal.loading || !dateExpensesModal.selectedExpenseIds.length}
              onClick={applyDateExpenseMapping}
            >
              Map to PDF ({dateExpensesModal.selectedExpenseIds.length})
            </button>
          </>
        }
      >
        <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          {dateExpensesModal.pdfFile ? (
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "8px",
                flexWrap: "wrap",
                padding: "8px 10px",
                borderRadius: "8px",
                background: "var(--surface-alt, rgba(148,163,184,0.12))",
                fontSize: "0.82rem",
              }}
            >
              <div style={{ wordBreak: "break-all" }}>
                <strong>PDF:</strong> {dateExpensesModal.pdfFile.key}
                {dateExpensesModal.pdfFile.ocrAmount != null ? (
                  <span style={{ marginLeft: "8px", fontWeight: 600 }}>
                    · Detected Amount: ₹{Number(dateExpensesModal.pdfFile.ocrAmount).toFixed(2)}
                  </span>
                ) : null}
              </div>
              <button
                type="button"
                className="secondary"
                style={{
                  padding: "4px 8px",
                  fontSize: "0.76rem",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "4px",
                }}
                onClick={() => openUnlinkedPdfPreview(dateExpensesModal.pdfFile)}
              >
                <Eye size={13} />
                <span>View PDF</span>
              </button>
            </div>
          ) : null}

          {dateExpensesModal.loading ? (
            <p className="muted" style={{ margin: 0 }}>
              Loading expenses for {formatDateKolkata(dateExpensesModal.date)}…
            </p>
          ) : dateExpensesModal.error ? (
            <div className="error-banner" style={{ margin: 0 }}>
              {dateExpensesModal.error}
            </div>
          ) : !dateExpensesModal.expenses.length ? (
            <p className="muted" style={{ margin: 0 }}>
              No expenses found on {formatDateKolkata(dateExpensesModal.date)}.
            </p>
          ) : (
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th style={{ width: "36px" }}>Pick</th>
                    <th>#ID</th>
                    <th>Expense Details</th>
                    <th>Amount</th>
                    <th>Type</th>
                    <th>Proof Status</th>
                  </tr>
                </thead>
                <tbody>
                  {dateExpensesModal.expenses.map((exp) => {
                    const isSelected = dateExpensesModal.selectedExpenseIds.includes(
                      Number(exp.id),
                    );
                    const isExactAmount =
                      dateExpensesModal.pdfFile?.ocrAmount != null &&
                      Math.abs(
                        Number(exp.amount || 0) - Number(dateExpensesModal.pdfFile.ocrAmount),
                      ) < 0.01;
                    const assignedElsewhere = (unlinkedData?.files || []).find(
                      (other) =>
                        other.key !== dateExpensesModal.pdfFile?.key &&
                        getFileRemapExpenses(other).some((e) => Number(e.id) === Number(exp.id)),
                    );
                    return (
                      <tr
                        key={exp.id}
                        style={{
                          opacity: exp.hasProof ? 0.52 : 1,
                          cursor: exp.hasProof ? "not-allowed" : "pointer",
                        }}
                        onClick={() => {
                          if (!exp.hasProof) {
                            toggleDateExpenseSelection(exp.id);
                          }
                        }}
                      >
                        <td style={{ textAlign: "center" }} onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            disabled={exp.hasProof}
                            checked={isSelected}
                            onChange={() => toggleDateExpenseSelection(exp.id)}
                          />
                        </td>
                        <td style={{ whiteSpace: "nowrap" }}>#{exp.id}</td>
                        <td style={{ fontSize: "0.82rem" }}>
                          <div style={{ fontWeight: 600 }}>{exp.itemName}</div>
                          <div className="muted">
                            {[
                              exp.categoryName,
                              exp.quantity
                                ? `${exp.quantity}${exp.unitName ? ` ${exp.unitName}` : ""}`
                                : "",
                              exp.locationName,
                              exp.comment,
                            ]
                              .filter(Boolean)
                              .join(" · ") || "—"}
                          </div>
                        </td>
                        <td style={{ whiteSpace: "nowrap", fontWeight: isExactAmount ? 700 : 500 }}>
                          ₹{Number(exp.amount || 0).toFixed(2)}
                          {isExactAmount ? (
                            <span
                              style={{
                                marginLeft: "6px",
                                fontSize: "0.72rem",
                                color: "var(--success, #16a34a)",
                              }}
                            >
                              (Match)
                            </span>
                          ) : null}
                        </td>
                        <td style={{ whiteSpace: "nowrap", fontSize: "0.82rem" }}>
                          {exp.expenseType || "—"}
                        </td>
                        <td style={{ whiteSpace: "nowrap", fontSize: "0.8rem" }}>
                          {exp.hasProof ? (
                            <span className="muted">Proof attached</span>
                          ) : assignedElsewhere ? (
                            <span style={{ color: "var(--warning, #d97706)" }}>
                              Picked for another PDF
                            </span>
                          ) : (
                            <span style={{ color: "var(--success, #16a34a)" }}>Unmapped</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Modal>

      <Modal
        open={anomalyWarnModalOpen}
        onClose={() => {
          setAnomalyWarnModalOpen(false);
          setAnomalyPendingSave(null);
        }}
        title="Duplicate & Anomaly Warning"
        cardClassName="modal-card-wide"
        footer={
          <div
            className="form-actions"
            style={{ width: "100%", justifyContent: "flex-end", margin: 0 }}
          >
            <button
              type="button"
              className="secondary"
              onClick={() => {
                setAnomalyWarnModalOpen(false);
                setAnomalyPendingSave(null);
              }}
            >
              Back &amp; Edit
            </button>
            <button
              type="button"
              className="primary"
              onClick={() => void handleConfirmSaveDespiteAnomaly()}
            >
              Save Anyway
            </button>
          </div>
        }
      >
        <div style={{ display: "grid", gap: "1rem" }}>
          <p style={{ margin: 0, fontSize: "0.9rem" }}>
            Please review these warnings before saving this expense:
          </p>
          {anomalyWarnData?.headcountMismatch ? (
            <div
              className="card"
              style={{
                padding: "0.85rem",
                borderLeft: "4px solid var(--warning, #d97706)",
                display: "grid",
                gap: "0.5rem",
              }}
            >
              <strong style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
                <AlertTriangle size={16} /> Survivor Allocation Deviation
              </strong>
              <span className="muted" style={{ fontSize: "0.86rem" }}>
                Allocated to <strong>{anomalyWarnData.allocatedCount}</strong> survivor(s), but{" "}
                {anomalyWarnData.headcountScope === "location"
                  ? "expected headcount for this location"
                  : "current active headcount"}{" "}
                is{" "}
                <strong>
                  {anomalyWarnData.expectedHeadcount ?? anomalyWarnData.activeHeadcount}
                </strong>
                .
              </span>
              {anomalyPendingSave?.editingIdSnapshot ? (
                <div className="form-actions" style={{ justifyContent: "flex-end" }}>
                  <button
                    type="button"
                    className="secondary"
                    disabled={Boolean(anomalyActionBusyKey)}
                    onClick={() =>
                      void handleAcceptHeadcountAnomaly(anomalyPendingSave.editingIdSnapshot, true)
                    }
                  >
                    <Check size={15} /> Accept
                  </button>
                  <button
                    type="button"
                    className="danger"
                    disabled={Boolean(anomalyActionBusyKey)}
                    onClick={() =>
                      void handleRejectHeadcountAnomaly(
                        { id: anomalyPendingSave.editingIdSnapshot },
                        true,
                      )
                    }
                  >
                    <Trash2 size={15} /> Reject
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}
          {Array.isArray(anomalyWarnData?.duplicates) && anomalyWarnData.duplicates.length > 0 ? (
            <div style={{ display: "grid", gap: "0.5rem" }}>
              <strong style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
                <AlertTriangle size={16} /> Potential Duplicate Expense(s) Found (
                {anomalyWarnData.duplicates.length})
              </strong>
              <span className="muted" style={{ fontSize: "0.84rem" }}>
                Matching date, amount, and location already exist:
              </span>
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>ID</th>
                      <th>Date</th>
                      <th>Amount</th>
                      <th>Location</th>
                      <th>Category / Item</th>
                      <th>Survivors</th>
                      <th>Type</th>
                    </tr>
                  </thead>
                  <tbody>
                    {anomalyWarnData.duplicates.map((d) => (
                      <tr key={d.id}>
                        <td>#{d.id}</td>
                        <td style={{ whiteSpace: "nowrap" }}>{formatDateKolkata(d.expenseDate)}</td>
                        <td style={{ whiteSpace: "nowrap" }}>
                          <strong>₹{Number(d.totalCost || 0).toFixed(2)}</strong>
                        </td>
                        <td>{d.locationName || "No Location"}</td>
                        <td>
                          {d.category} — {d.item}
                        </td>
                        <td style={{ fontSize: "0.82rem", minWidth: "160px" }}>
                          {Array.isArray(d.shares) && d.shares.length > 0
                            ? d.shares
                                .map(
                                  (s) => `${s.survivorName} ₹${Number(s.amount || 0).toFixed(2)}`,
                                )
                                .join(", ")
                            : "—"}
                        </td>
                        <td style={{ whiteSpace: "nowrap" }}>{d.expenseType || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="form-actions" style={{ justifyContent: "flex-end" }}>
                <button
                  type="button"
                  className="secondary"
                  disabled={Boolean(anomalyActionBusyKey) || !anomalyWarnData?.duplicateKey}
                  onClick={() =>
                    void handleAcceptDuplicateGroup(anomalyWarnData.duplicateKey, true)
                  }
                >
                  <Check size={15} /> Accept
                </button>
                <button
                  type="button"
                  className="danger"
                  disabled={Boolean(anomalyActionBusyKey)}
                  onClick={() =>
                    void handleRejectDuplicateGroup(
                      {
                        key: anomalyWarnData.duplicateKey,
                        expenses: anomalyWarnData.duplicates,
                      },
                      true,
                    )
                  }
                >
                  <Trash2 size={15} /> Reject
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </Modal>

      <Modal
        open={anomalyScanModalOpen}
        onClose={() => setAnomalyScanModalOpen(false)}
        title="Expense Anomaly Scan"
        cardClassName="modal-card-wide"
        footer={
          <div
            className="form-actions"
            style={{ width: "100%", justifyContent: "flex-end", margin: 0 }}
          >
            <button
              type="button"
              className="secondary"
              onClick={() => void handleAcceptAllAnomalies()}
              disabled={
                anomalyScanLoading ||
                Boolean(anomalyActionBusyKey) ||
                (!anomalyScanData?.duplicateGroups?.length &&
                  !anomalyScanData?.headcountAnomalies?.length)
              }
              title="Accept all currently listed anomalies and hide them permanently"
            >
              <Check size={15} /> Accept All
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => openAnomalyScanModal()}
              disabled={anomalyScanLoading || Boolean(anomalyActionBusyKey)}
            >
              <RotateCcw size={15} /> Rescan
            </button>
            <button
              type="button"
              className="primary"
              onClick={() => setAnomalyScanModalOpen(false)}
            >
              Done
            </button>
          </div>
        }
      >
        <div style={{ display: "grid", gap: "1rem" }}>
          {anomalyScanError ? <div className="alert error">{anomalyScanError}</div> : null}
          {anomalyScanLoading ? (
            <p className="muted" style={{ margin: 0 }}>
              Scanning past expenses for duplicates and headcount deviations…
            </p>
          ) : anomalyScanData ? (
            <>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
                  gap: "0.75rem",
                }}
              >
                <div className="card" style={{ padding: "0.75rem" }}>
                  <div className="muted" style={{ fontSize: "0.78rem" }}>
                    Scanned Expenses
                  </div>
                  <div style={{ fontSize: "1.25rem", fontWeight: 700 }}>
                    {anomalyScanData.scannedExpenses}
                  </div>
                </div>
                <div className="card" style={{ padding: "0.75rem" }}>
                  <div className="muted" style={{ fontSize: "0.78rem" }}>
                    Active Headcount
                  </div>
                  <div style={{ fontSize: "1.25rem", fontWeight: 700 }}>
                    {anomalyScanData.activeHeadcount}
                  </div>
                </div>
                <div className="card" style={{ padding: "0.75rem" }}>
                  <div className="muted" style={{ fontSize: "0.78rem" }}>
                    Duplicate Groups
                  </div>
                  <div style={{ fontSize: "1.25rem", fontWeight: 700 }}>
                    {anomalyScanData.duplicateGroups?.length || 0} (
                    {anomalyScanData.totalDuplicateExpenses || 0})
                  </div>
                </div>
                <div className="card" style={{ padding: "0.75rem" }}>
                  <div className="muted" style={{ fontSize: "0.78rem" }}>
                    Headcount Deviations
                  </div>
                  <div style={{ fontSize: "1.25rem", fontWeight: 700 }}>
                    {anomalyScanData.headcountAnomalies?.length || 0}
                  </div>
                </div>
              </div>

              <div style={{ display: "grid", gap: "0.5rem" }}>
                <h3 style={{ margin: 0, fontSize: "1rem" }}>Potential Duplicate Expenses</h3>
                {!anomalyScanData.duplicateGroups?.length ? (
                  <p className="muted" style={{ margin: 0, fontSize: "0.86rem" }}>
                    No duplicate date, amount, and location groups found.
                  </p>
                ) : (
                  <div style={{ display: "grid", gap: "0.75rem" }}>
                    {anomalyScanData.duplicateGroups.map((group) => (
                      <div
                        key={group.key}
                        className="card"
                        style={{ padding: "0.75rem", display: "grid", gap: "0.6rem" }}
                      >
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            flexWrap: "wrap",
                            gap: "0.5rem",
                            fontSize: "0.88rem",
                          }}
                        >
                          <strong>
                            {formatDateKolkata(group.expenseDate)} · ₹
                            {Number(group.totalCost || 0).toFixed(2)} · {group.locationName}
                          </strong>
                          <span className="muted">{group.expenses.length} matching records</span>
                        </div>
                        <div className="table-scroll">
                          <table className="data-table">
                            <thead>
                              <tr>
                                <th>ID</th>
                                <th>Category / Item</th>
                                <th>Survivors</th>
                                <th>Type</th>
                                <th>Comment</th>
                              </tr>
                            </thead>
                            <tbody>
                              {group.expenses.map((ex) => (
                                <tr key={ex.id}>
                                  <td>#{ex.id}</td>
                                  <td>
                                    {ex.category} — {ex.item}
                                  </td>
                                  <td style={{ fontSize: "0.82rem", minWidth: "160px" }}>
                                    {Array.isArray(ex.shares) && ex.shares.length > 0
                                      ? ex.shares
                                          .map(
                                            (s) =>
                                              `${s.survivorName} ₹${Number(s.amount || 0).toFixed(2)}`,
                                          )
                                          .join(", ")
                                      : "—"}
                                  </td>
                                  <td style={{ whiteSpace: "nowrap" }}>{ex.expenseType || "—"}</td>
                                  <td>{ex.comment || "—"}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                        <div className="form-actions" style={{ justifyContent: "flex-end" }}>
                          <button
                            type="button"
                            className="secondary"
                            disabled={Boolean(anomalyActionBusyKey)}
                            onClick={() => void handleAcceptDuplicateGroup(group.key, false)}
                            title="Accept this duplicate group and hide it permanently"
                          >
                            <Check size={15} /> Accept
                          </button>
                          <button
                            type="button"
                            className="danger"
                            disabled={Boolean(anomalyActionBusyKey)}
                            onClick={() => void handleRejectDuplicateGroup(group, false)}
                            title="Delete one duplicate expense from this group"
                          >
                            <Trash2 size={15} /> Reject
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div style={{ display: "grid", gap: "0.5rem" }}>
                <h3 style={{ margin: 0, fontSize: "1rem" }}>Survivor Allocation Deviations</h3>
                {!anomalyScanData.headcountAnomalies?.length ? (
                  <p className="muted" style={{ margin: 0, fontSize: "0.86rem" }}>
                    All past expenses match their expected headcount (location-scoped where
                    available; global headcount: {anomalyScanData.activeHeadcount}).
                  </p>
                ) : (
                  <div style={{ display: "grid", gap: "0.65rem" }}>
                    {anomalyScanData.headcountAnomalies.map((row) => (
                      <div
                        key={row.id}
                        className="card"
                        style={{ padding: "0.75rem", display: "grid", gap: "0.5rem" }}
                      >
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            flexWrap: "wrap",
                            gap: "0.5rem",
                            fontSize: "0.88rem",
                          }}
                        >
                          <strong>
                            #{row.id} · {formatDateKolkata(row.expenseDate)} · ₹
                            {Number(row.totalCost || 0).toFixed(2)} · {row.locationName}
                          </strong>
                          <span
                            style={{
                              fontWeight: 600,
                              color:
                                row.delta > 0
                                  ? "var(--warning, #d97706)"
                                  : "var(--danger, #dc2626)",
                            }}
                          >
                            {row.allocatedCount} / {row.expectedHeadcount} (
                            {row.delta > 0 ? `+${row.delta}` : row.delta})
                          </span>
                        </div>
                        <div className="muted" style={{ fontSize: "0.84rem" }}>
                          {row.category} — {row.item}
                        </div>
                        <div style={{ fontSize: "0.82rem", display: "grid", gap: "0.2rem" }}>
                          <div>
                            <strong>Survivors ({row.shares?.length || 0}):</strong>{" "}
                            {Array.isArray(row.shares) && row.shares.length > 0
                              ? row.shares
                                  .map(
                                    (s) => `${s.survivorName} ₹${Number(s.amount || 0).toFixed(2)}`,
                                  )
                                  .join(", ")
                              : "None allocated"}
                          </div>
                          {Array.isArray(row.missingSurvivors) &&
                          row.missingSurvivors.length > 0 ? (
                            <div style={{ color: "var(--danger, #dc2626)" }}>
                              <strong>Missing ({row.missingSurvivors.length}):</strong>{" "}
                              {row.missingSurvivors.join(", ")}
                            </div>
                          ) : null}
                        </div>
                        <div className="form-actions" style={{ justifyContent: "flex-end" }}>
                          <button
                            type="button"
                            className="secondary"
                            disabled={Boolean(anomalyActionBusyKey)}
                            onClick={() => void handleAcceptHeadcountAnomaly(row.id, false)}
                            title="Accept this allocation deviation and hide it permanently"
                          >
                            <Check size={15} /> Accept
                          </button>
                          <button
                            type="button"
                            className="danger"
                            disabled={Boolean(anomalyActionBusyKey)}
                            onClick={() => void handleRejectHeadcountAnomaly(row, false)}
                            title="Delete this expense"
                          >
                            <Trash2 size={15} /> Reject
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : null}
        </div>
      </Modal>

      <Modal
        open={Boolean(marketingItemsModalExpense)}
        title="Related Marketing List Items"
        onClose={() => setMarketingItemsModalExpense(null)}
        footer={
          <button
            type="button"
            className="primary"
            onClick={() => setMarketingItemsModalExpense(null)}
          >
            Close
          </button>
        }
      >
        {marketingItemsModalExpense
          ? (() => {
              const items = Array.isArray(marketingItemsModalExpense.marketing_items)
                ? marketingItemsModalExpense.marketing_items
                : [];
              const expenseLabel =
                marketingItemsModalExpense.item ||
                marketingItemsModalExpense.other_item ||
                marketingItemsModalExpense.category ||
                `Expense #${marketingItemsModalExpense.id}`;
              return (
                <div style={{ display: "grid", gap: "12px" }}>
                  <div
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      gap: "6px 12px",
                      fontSize: "0.85rem",
                      padding: "10px 12px",
                      borderRadius: "10px",
                      background: "rgba(23, 105, 170, 0.08)",
                      border: "1px solid var(--border, rgba(127,127,127,0.18))",
                    }}
                  >
                    <strong>{expenseLabel}</strong>
                    {marketingItemsModalExpense.expense_date ? (
                      <span style={{ opacity: 0.8 }}>
                        {marketingItemsModalExpense.expense_date}
                      </span>
                    ) : null}
                    {marketingItemsModalExpense.location_name ? (
                      <span style={{ opacity: 0.8 }}>
                        {marketingItemsModalExpense.location_name}
                      </span>
                    ) : null}
                    {marketingItemsModalExpense.total_cost != null ? (
                      <strong style={{ marginLeft: "auto" }}>
                        ₹{Number(marketingItemsModalExpense.total_cost).toFixed(2)}
                      </strong>
                    ) : null}
                  </div>

                  {items.length === 0 ? (
                    <div
                      style={{
                        padding: "20px 14px",
                        textAlign: "center",
                        fontSize: "0.9rem",
                        opacity: 0.75,
                        border: "1px dashed var(--border, rgba(127,127,127,0.3))",
                        borderRadius: "10px",
                      }}
                    >
                      No marketing list items are linked to this expense.
                    </div>
                  ) : (
                    <div style={{ display: "grid", gap: "8px" }}>
                      {items.map((it, idx) => {
                        const qty =
                          it.quantity != null && it.quantity !== ""
                            ? `${Number(it.quantity)}${it.unitName ? ` ${it.unitName}` : ""}`
                            : "";
                        const purchasedQty =
                          it.purchasedQuantity != null && it.purchasedQuantity !== ""
                            ? `${Number(it.purchasedQuantity)}${it.purchasedUnitName ? ` ${it.purchasedUnitName}` : ""}`
                            : "";
                        return (
                          <div
                            key={it.id || `${it.itemName}-${idx}`}
                            style={{
                              padding: "10px 12px",
                              borderRadius: "10px",
                              border: "1px solid var(--border, rgba(127,127,127,0.2))",
                              display: "grid",
                              gap: "4px",
                            }}
                          >
                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "space-between",
                                gap: "8px",
                              }}
                            >
                              <strong style={{ fontSize: "0.94rem" }}>
                                {it.itemName || "Unnamed item"}
                              </strong>
                              {it.status ? (
                                <span
                                  style={{
                                    fontSize: "0.72rem",
                                    fontWeight: 700,
                                    textTransform: "capitalize",
                                    padding: "2px 8px",
                                    borderRadius: "999px",
                                    background:
                                      it.status === "purchased"
                                        ? "rgba(22, 163, 74, 0.14)"
                                        : "rgba(245, 158, 11, 0.16)",
                                    color: it.status === "purchased" ? "#15803d" : "#b45309",
                                    whiteSpace: "nowrap",
                                  }}
                                >
                                  {it.status}
                                </span>
                              ) : null}
                            </div>
                            <div
                              style={{
                                display: "flex",
                                flexWrap: "wrap",
                                gap: "4px 12px",
                                fontSize: "0.82rem",
                                opacity: 0.85,
                              }}
                            >
                              {it.categoryName ? <span>{it.categoryName}</span> : null}
                              {qty ? <span>Planned: {qty}</span> : null}
                              {purchasedQty ? <span>Purchased: {purchasedQty}</span> : null}
                              {it.approximateCost != null && it.approximateCost !== "" ? (
                                <span>Est: ₹{Number(it.approximateCost).toFixed(2)}</span>
                              ) : null}
                              {items.length === 1 &&
                              it.expensePrice != null &&
                              it.expensePrice !== "" ? (
                                <span>Actual: ₹{Number(it.expensePrice).toFixed(2)}</span>
                              ) : null}
                              {it.purchaseDate ? <span>Date: {it.purchaseDate}</span> : null}
                              {it.locationName ? <span>{it.locationName}</span> : null}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })()
          : null}
      </Modal>

      <Modal
        open={Boolean(commentModalExpense)}
        title="Comment"
        onClose={() => setCommentModalExpense(null)}
        footer={
          <button type="button" className="primary" onClick={() => setCommentModalExpense(null)}>
            Close
          </button>
        }
      >
        {commentModalExpense ? (
          <div style={{ display: "grid", gap: "10px" }}>
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: "6px 12px",
                fontSize: "0.84rem",
                opacity: 0.8,
              }}
            >
              <strong>
                {commentModalExpense.item ||
                  commentModalExpense.other_item ||
                  commentModalExpense.category ||
                  `Expense #${commentModalExpense.id}`}
              </strong>
              {commentModalExpense.expense_date ? (
                <span>{formatExpenseDate(commentModalExpense.expense_date)}</span>
              ) : null}
            </div>
            <div
              style={{
                padding: "12px 14px",
                borderRadius: "10px",
                background: "rgba(23, 105, 170, 0.08)",
                border: "1px solid var(--border, rgba(127,127,127,0.2))",
                whiteSpace: "pre-wrap",
                lineHeight: 1.55,
                fontSize: "0.93rem",
                overflowWrap: "anywhere",
              }}
            >
              {String(commentModalExpense.comment || "").trim()}
            </div>
          </div>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteId)}
        message="This will permanently remove the expense and its survivor shares."
        onCancel={() => setDeleteId(null)}
        onConfirm={remove}
      />

      <ProofViewer
        expenseId={proofViewerExpenseId}
        url={proofViewerUrl}
        title={
          proofViewerExpenseId
            ? `Expense #${proofViewerExpenseId} Proof`
            : proofViewerTitle || "Expense proof"
        }
        fileName={
          proofViewerExpenseId
            ? `expense-proof-${proofViewerExpenseId}.pdf`
            : proofViewerTitle || "expense-proof.pdf"
        }
        onClose={() => {
          setProofViewerExpenseId(null);
          setProofViewerTitle("");
          setProofViewerUrl("");
        }}
      />
    </section>
  );
}

function Edit3Icon() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z" />
    </svg>
  );
}
