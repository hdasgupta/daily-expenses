/**
 * @file frontend/src/lib/proofScanner/heroDigits.js
 * @description Hero rupee-amount digit isolation (strips superscript and full-height ₹ glyphs).
 */

import { releaseCanvas } from "./canvasUtils";

/**
 * Isolates the giant hero amount digits directly from the top-center region of a UPI/GPay
 * screenshot and strips any leading superscript or full-height '₹' column before OCR so
 * '₹' is never misread as '2', '3', or '7' and bank codes like "0808" are excluded.
 */
export function buildPureHeroDigitsCanvas(img) {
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

