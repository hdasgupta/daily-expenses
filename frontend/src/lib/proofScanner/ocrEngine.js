/**
 * @file frontend/src/lib/proofScanner/ocrEngine.js
 * @description OCR engine lifecycle: Native Android ML Kit bridge + Tesseract.js warm worker & pool.
 */

import { Capacitor, registerPlugin } from "@capacitor/core";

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

