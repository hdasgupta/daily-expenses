/**
 * @file frontend/src/lib/proofScanner.js
 * @description Barrel re-exporting the modularized proofScanner engine.
 */

export {
  loadTesseractScript,
  getWarmOcrWorker,
  terminateWarmOcrWorker,
  recognizeCanvasFast,
  createOcrWorkerPool,
} from "./proofScanner/ocrEngine";

export { releaseCanvas, loadImageElement } from "./proofScanner/canvasUtils";
export { extractProofCanvasFromPdf } from "./proofScanner/pdfExtract";
export {
  extractPaymentDateFromText,
  parseStrictCurrencyNumber,
  extractAmountFromFullText,
} from "./proofScanner/textParsers";
export {
  detectAmountFromImage,
  scanProofCanvas,
  scanProofPdfBuffer,
  scanProofFile,
  detectAmountFromProofFile,
  scanProofBatch,
} from "./proofScanner/scanners";
