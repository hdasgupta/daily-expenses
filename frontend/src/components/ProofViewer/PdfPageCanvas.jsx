/**
 * @file frontend/src/components/ProofViewer/PdfPageCanvas.jsx
 * @description Renders a single PDF.js page onto a HiDPI canvas.
 */

import React, { useEffect, useRef } from "react";

export default function PdfPageCanvas({ pdfDoc, pageNumber, scale, rotation, registerRef }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    let renderTask = null;

    const renderPage = async () => {
      if (!pdfDoc || typeof pdfDoc.getPage !== "function") return;
      const page = await pdfDoc.getPage(pageNumber);
      if (cancelled || !canvasRef.current) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      const viewport = page.getViewport({ scale, rotation });
      const canvas = canvasRef.current;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      canvas.width = Math.floor(viewport.width * dpr);
      canvas.height = Math.floor(viewport.height * dpr);
      canvas.style.width = `${Math.floor(viewport.width)}px`;
      canvas.style.height = `${Math.floor(viewport.height)}px`;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      renderTask = page.render({ canvasContext: ctx, viewport });
      await renderTask.promise;
    };

    renderPage().catch((err) => {
      if (err?.name !== "RenderingCancelledException") {
        // Ignore cancelled renders on zoom/rotate
      }
    });

    return () => {
      cancelled = true;
      if (renderTask && typeof renderTask.cancel === "function") {
        try {
          renderTask.cancel();
        } catch {
          // Ignore
        }
      }
    };
  }, [pdfDoc, pageNumber, scale, rotation]);

  return (
    <div
      className="pdf-viewer-page-wrap"
      ref={(el) => registerRef(pageNumber, el)}
      data-page={pageNumber}
    >
      <canvas ref={canvasRef} className="pdf-viewer-canvas" />
      <span className="pdf-viewer-page-badge">Page {pageNumber}</span>
    </div>
  );
}

