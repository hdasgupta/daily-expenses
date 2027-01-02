/**
 * @file frontend/src/lite/pdfjsShim.js
 * @description Lightweight replacement for pdfjs-dist in Lite Mode APK.
 *              ProofViewer catches this cleanly and offers Download / Open External.
 */

export const GlobalWorkerOptions = { workerSrc: "" };

export function getDocument() {
  return {
    promise: Promise.reject(
      new Error("Inline PDF preview is disabled in Lite Mode. Tap Download or Open to view."),
    ),
    destroy: async () => {},
  };
}

export default "";
