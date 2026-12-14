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
    .replace(/\b0ec\b/gi, "Dec")
    .replace(/\b0ct\b/gi, "Oct")
    .replace(/\s+/g, " ");

  // 1. "14 Dec 2026", "14 Dec, 2026", "14 December 2026" (standard Google Pay format)
  const dmyWord = /\b(\d{1,2})\s+(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s*,?\s*(\d{2,4})\b/i.exec(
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

  // 2. "Dec 14, 2026" or "December 14 2026"
  const mdyWord = /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{1,2})\s*,?\s*(\d{2,4})\b/i.exec(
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

function releaseCanvas(canvas) {
  if (!canvas) return;
  try {
    canvas.width = 0;
    canvas.height = 0;
  } catch {}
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
    // Keep canvas <= 900px max dimension so mobile browsers stay well below OOM limits
    const scale = Math.min(1.25, 900 / maxDim);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    await page.render({ canvasContext: ctx, viewport }).promise;
    return canvas;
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
  recognizeCanvas,
  extractAmountFromImage,
  resetOcrWorker,
  onProgress,
  onFileScanned,
}) {
  const usedExpenseIds = new Set(
    files.filter((f) => f.canRemap && f.remapExpense?.id).map((f) => Number(f.remapExpense.id)),
  );
  const updatedFiles = [...files];

  const toScanIndices = [];
  for (let i = 0; i < updatedFiles.length; i += 1) {
    if (!updatedFiles[i].canRemap) {
      toScanIndices.push(i);
    }
  }

  for (let step = 0; step < toScanIndices.length; step += 1) {
    const idx = toScanIndices[step];
    const file = updatedFiles[idx];
    if (typeof onProgress === "function") {
      onProgress({ current: step + 1, total: toScanIndices.length, key: file.key });
    }

    let pageCanvas = null;
    let arrayBuffer = null;
    try {
      arrayBuffer = await fetchApiArrayBuffer(
        `/expenses/proofs/unlinked-pdf-file?key=${encodeURIComponent(file.key)}`,
      );
      pageCanvas = await renderPdfPage1ToCanvas(arrayBuffer);
      arrayBuffer = null;

      // Run OCR sequentially and reuse fullText so we never run full-page OCR twice
      const ocrRes = await recognizeCanvas(pageCanvas);
      const fullText = ocrRes?.data?.text || "";
      const ocrDate = extractPaymentDateFromText(fullText);
      const ocrAmount = await extractAmountFromImage(pageCanvas, fullText);

      if (ocrDate && ocrAmount != null) {
        const match = missingExpenses.find(
          (exp) =>
            !usedExpenseIds.has(Number(exp.id)) &&
            String(exp.expenseDate || "").slice(0, 10) === ocrDate &&
            Math.abs(Number(exp.amount || 0) - Number(ocrAmount)) < 0.01,
        );
        if (match) {
          usedExpenseIds.add(Number(match.id));
          updatedFiles[idx] = {
            ...file,
            canRemap: true,
            ocrDate,
            ocrAmount,
            statusNote: `Matched by GPay (${ocrDate} · ₹${Number(ocrAmount).toFixed(2)})`,
            remapExpense: {
              id: Number(match.id),
              expenseDate: match.expenseDate,
              amount: Number(match.amount || 0),
              itemName: match.itemName || "Expense",
            },
          };
        } else {
          updatedFiles[idx] = {
            ...file,
            ocrDate,
            ocrAmount,
            statusNote: `GPay OCR: ${ocrDate} · ₹${Number(ocrAmount).toFixed(2)} (no missing-proof match)`,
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
      releaseCanvas(pageCanvas);
      pageCanvas = null;

      const currentRemappable = updatedFiles.filter(
        (f) => f.canRemap && f.remapExpense?.id,
      ).length;
      if (typeof onFileScanned === "function") {
        onFileScanned({
          index: idx,
          file: updatedFiles[idx],
          remappableCount: currentRemappable,
        });
      }

      // Periodically terminate Tesseract worker to free WASM heap on mobile browsers
      if ((step + 1) % 4 === 0 && typeof resetOcrWorker === "function") {
        await resetOcrWorker();
      }
      await yieldToGc(60);
    }
  }

  if (typeof resetOcrWorker === "function") {
    await resetOcrWorker();
  }

  const remappableCount = updatedFiles.filter((f) => f.canRemap && f.remapExpense?.id).length;
  return { files: updatedFiles, remappableCount };
}
