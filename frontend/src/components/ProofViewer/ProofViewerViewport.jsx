/**
 * @file frontend/src/components/ProofViewer/ProofViewerViewport.jsx
 * @description Scrollable, pinch-zoomable PDF/image viewport for ProofViewer.
 */

import React from "react";
import { ExternalLink } from "lucide-react";
import { openRemoteFile } from "../../lib/download";
import PdfPageCanvas from "./PdfPageCanvas";

export default function ProofViewerViewport({
  viewportRef,
  handleScroll,
  handleViewportTouchStart,
  handleViewportTouchMove,
  handleViewportTouchEnd,
  loading,
  error,
  url,
  fileName,
  pdfDoc,
  numPages,
  rotation,
  scale,
  registerPageRef,
  imageObjectUrl,
  title,
}) {
  return (
    <div
      className="pdf-viewer-viewport"
      ref={viewportRef}
      onScroll={handleScroll}
      onTouchStart={handleViewportTouchStart}
      onTouchMove={handleViewportTouchMove}
      onTouchEnd={handleViewportTouchEnd}
    >
      {loading ? <div className="empty-card">Loading proof PDF…</div> : null}

      {!loading && error ? (
        <div className="notice error-notice" style={{ width: "100%" }}>
          <p style={{ marginTop: 0 }}>{error}</p>
          {url ? (
            <button
              type="button"
              className="secondary"
              onClick={() => void openRemoteFile(url, fileName)}
            >
              <ExternalLink size={15} /> Open Externally
            </button>
          ) : null}
        </div>
      ) : null}

      {!loading && !error && pdfDoc
        ? Array.from({ length: numPages }, (_, idx) => idx + 1).map((pageNum) => (
            <PdfPageCanvas
              key={`${pageNum}-${rotation}`}
              pdfDoc={pdfDoc}
              pageNumber={pageNum}
              scale={scale}
              rotation={rotation}
              registerRef={registerPageRef}
            />
          ))
        : null}

      {!loading && !error && imageObjectUrl ? (
        <div className="pdf-viewer-image-wrap">
          <img
            src={imageObjectUrl}
            alt={title}
            style={{
              transform: `scale(${scale}) rotate(${rotation}deg)`,
              transformOrigin: "center center",
              maxWidth: "100%",
              borderRadius: 8,
            }}
          />
        </div>
      ) : null}
    </div>
  );
}
