/**
 * @file frontend/src/lib/proofScanner/canvasUtils.js
 * @description Canvas creation, dark-mode normalization, binarization, and A4 margin cropping.
 */

export function releaseCanvas(canvas) {
  if (!canvas) return;
  try {
    canvas.width = 0;
    canvas.height = 0;
  } catch {}
}

export function yieldToGc(ms = 40) {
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

export function imageElementToCanvas(img) {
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
export function cropPdfScreenshotContent(srcCanvas) {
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
export function buildOcrPreparedCanvas(srcCanvas) {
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
export function buildBinarizedBandCanvas(ocrCanvas, yStartRatio, yEndRatio) {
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

export function buildNormalizedCanvas(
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

