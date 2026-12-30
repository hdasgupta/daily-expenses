
let _pdfjsPromise = null;
async function loadPdfjs() {
  if (typeof window === "undefined") return null;
  if (!_pdfjsPromise) {
    _pdfjsPromise = Promise.all([
      import("pdfjs-dist"),
      import("pdfjs-dist/build/pdf.worker.min.mjs?url").catch(() => null),
    ]).then(([lib, workerMod]) => {
      const workerUrl = (workerMod && workerMod.default) ||
        new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
      if (lib && lib.GlobalWorkerOptions && workerUrl) {
        lib.GlobalWorkerOptions.workerSrc = workerUrl;
      }
      return lib;
    });
  }
  return _pdfjsPromise;
}

/**
 * @file frontend/src/lib/proofScanner/pdfExtract.js
 * @description Extracts embedded proof images from page 1 of PDFs (with page-render fallback).
 */

import { cropPdfScreenshotContent, releaseCanvas } from "./canvasUtils";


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
  const loadingTask = (await loadPdfjs()).getDocument({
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
    const { OPS } = (await loadPdfjs()) || {};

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
  const loadingTask = (await loadPdfjs()).getDocument({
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

