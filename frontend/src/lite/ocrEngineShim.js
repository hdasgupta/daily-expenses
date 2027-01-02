/**
 * @file frontend/src/lite/ocrEngineShim.js
 * @description Lightweight no-MLKit / no-Tesseract OCR shim for Lite Mode APK.
 */

export async function loadTesseractScript() {
  throw new Error("OCR is disabled in Lite Mode.");
}

export async function getWarmOcrWorker() {
  return { worker: null, Tesseract: null, nativeMlKit: false, disabled: true };
}

export async function terminateWarmOcrWorker() {}

export async function recognizeCanvasFast() {
  return { data: { text: "", blocks: [] } };
}

export async function createOcrWorkerPool() {
  return {
    size: 0,
    nativeMlKit: false,
    recognizeWith: async () => ({ data: { text: "", blocks: [] } }),
    terminateAll: async () => {},
  };
}
