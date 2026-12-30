import { isGesturesEnabled } from "../../hooks/useGesturesPreference";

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
 * @file frontend/src/components/ProofViewer/ProofViewer.jsx
 * @description Shared React UI component for Proof Viewer.
 * @exports ProofViewer
 */

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Maximize2,
  RotateCw,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { Capacitor } from "@capacitor/core";
import { Directory, Filesystem } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import Modal from "../Modal/Modal";
import { openRemoteFile } from "../../lib/download";


import {
  blobToBase64,
  getApiBaseUrl,
  isCapacitorNative,
  isPdfBytes,
} from "./proofViewerHelpers";
import ProofViewerViewport from "./ProofViewerViewport";

export default function ProofViewer({
  url = "",
  expenseId = null,
  title = "Proof",
  fileName = "expense-proof.pdf",
  onClose,
}) {
  const open = Boolean(expenseId || url);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [pdfDoc, setPdfDoc] = useState(null);
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [imageObjectUrl, setImageObjectUrl] = useState("");
  const [blobCache, setBlobCache] = useState(null);
  const [scale, setScale] = useState(1);
  const [fitWidthMode, setFitWidthMode] = useState(true);
  const [rotation, setRotation] = useState(0);
  const [basePageWidth, setBasePageWidth] = useState(595);

  const viewportRef = useRef(null);
  const pageRefs = useRef(new Map());
  const pinchStateRef = useRef(null);

  const registerPageRef = useCallback((pageNum, el) => {
    if (el) {
      pageRefs.current.set(pageNum, el);
    } else {
      pageRefs.current.delete(pageNum);
    }
  }, []);

  const computeFitScale = useCallback((pageW, containerEl) => {
    if (!containerEl || !pageW) return 1;
    const avail = Math.max(240, containerEl.clientWidth - 28);
    return Math.min(2.2, Math.max(0.4, avail / pageW));
  }, []);

  useEffect(() => {
    if (!open) {
      setPdfDoc(null);
      setNumPages(0);
      setCurrentPage(1);
      setError("");
      setLoading(false);
      setRotation(0);
      setFitWidthMode(true);
      setBlobCache(null);
      setImageObjectUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return "";
      });
      return undefined;
    }

    let cancelled = false;
    let loadingTask = null;
    let loadedDoc = null;
    let createdObjUrl = "";

    const loadProof = async () => {
      setLoading(true);
      setError("");
      setPdfDoc(null);
      setNumPages(0);
      setCurrentPage(1);
      setRotation(0);
      setFitWidthMode(true);
      setBlobCache(null);
      setImageObjectUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return "";
      });

      try {
        let arrayBuffer;
        let contentType = "";

        if (expenseId) {
          const token = localStorage.getItem("token");
          const headers = {};
          if (token) headers.Authorization = `Bearer ${token}`;
          const res = await fetch(`${getApiBaseUrl()}/expenses/${expenseId}/proof-file`, {
            headers,
          });
          if (!res.ok) {
            let msg = `Unable to load proof (${res.status})`;
            try {
              const j = await res.json();
              if (j?.error) msg = j.error;
            } catch {
              // Ignore
            }
            throw new Error(msg);
          }
          contentType = (res.headers.get("content-type") || "").toLowerCase();
          arrayBuffer = await res.arrayBuffer();
        } else if (url) {
          const token = localStorage.getItem("token");
          const headers = {};
          if (token && (url.startsWith(getApiBaseUrl()) || url.startsWith("/"))) {
            headers.Authorization = `Bearer ${token}`;
          }
          const res = await fetch(url, { headers });
          if (!res.ok) {
            throw new Error(`Unable to fetch proof (${res.status})`);
          }
          contentType = (res.headers.get("content-type") || "").toLowerCase();
          arrayBuffer = await res.arrayBuffer();
        } else {
          return;
        }

        if (cancelled) return;

        const bytes = new Uint8Array(arrayBuffer);
        const looksLikePdf = contentType.includes("pdf") || isPdfBytes(bytes);
        const blob = new Blob([bytes], {
          type: looksLikePdf ? "application/pdf" : contentType || "application/octet-stream",
        });
        setBlobCache(blob);

        if (looksLikePdf) {
          loadingTask = (await loadPdfjs()).getDocument({ data: bytes });
          const doc = await loadingTask.promise;
          if (cancelled) {
            if (typeof doc?.destroy === "function") {
              await Promise.resolve(doc.destroy()).catch(() => {});
            }
            return;
          }
          loadedDoc = doc;
          const firstPage = await doc.getPage(1);
          const vp = firstPage.getViewport({ scale: 1 });
          if (cancelled) {
            if (typeof doc?.destroy === "function") {
              await Promise.resolve(doc.destroy()).catch(() => {});
            }
            return;
          }
          setBasePageWidth(vp.width || 595);
          setScale(computeFitScale(vp.width || 595, viewportRef.current));
          setPdfDoc(doc);
          setNumPages(doc.numPages);
          setCurrentPage(1);
        } else if (contentType.startsWith("image/")) {
          createdObjUrl = URL.createObjectURL(blob);
          setImageObjectUrl(createdObjUrl);
          setScale(1);
        } else {
          throw new Error("Unsupported proof file format.");
        }
      } catch (err) {
        if (!cancelled) {
          setError(err?.message || "Unable to preview this proof.");
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void loadProof();

    return () => {
      cancelled = true;
      if (loadedDoc && typeof loadedDoc.destroy === "function") {
        Promise.resolve(loadedDoc.destroy()).catch(() => {});
      } else if (loadingTask && typeof loadingTask.destroy === "function") {
        Promise.resolve(loadingTask.destroy()).catch(() => {});
      }
      if (createdObjUrl) {
        URL.revokeObjectURL(createdObjUrl);
      }
    };
  }, [open, expenseId, url, computeFitScale]);

  // Re-fit width when container resizes and fitWidthMode is active
  useEffect(() => {
    if (!open || !fitWidthMode || !pdfDoc || !viewportRef.current) return undefined;
    const el = viewportRef.current;
    const updateFit = async () => {
      try {
        const page = await pdfDoc.getPage(1);
        const vp = page.getViewport({ scale: 1, rotation });
        setBasePageWidth(vp.width || 595);
        setScale(computeFitScale(vp.width || 595, el));
      } catch {
        // Ignore
      }
    };
    void updateFit();
    if (typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(() => {
      void updateFit();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [open, fitWidthMode, pdfDoc, rotation, computeFitScale]);

  const handleViewportTouchStart = (e) => {
    if (!isGesturesEnabled()) return;
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchStateRef.current = {
        dist: Math.hypot(dx, dy) || 1,
        baseScale: scale,
      };
    }
  };

  const handleViewportTouchMove = (e) => {
    if (e.touches.length === 2 && pinchStateRef.current) {
      e.preventDefault();
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy) || 1;
      const nextScale = Math.min(
        3,
        Math.max(
          0.4,
          Number(
            (pinchStateRef.current.baseScale * (dist / pinchStateRef.current.dist)).toFixed(2),
          ),
        ),
      );
      setFitWidthMode(false);
      setScale(nextScale);
    }
  };

  const handleViewportTouchEnd = (e) => {
    if (e.touches.length < 2) {
      pinchStateRef.current = null;
    }
  };

  const handleScroll = () => {
    const container = viewportRef.current;
    if (!container || numPages <= 1) return;
    const containerTop = container.getBoundingClientRect().top;
    let bestPage = 1;
    let bestDist = Infinity;
    for (let p = 1; p <= numPages; p += 1) {
      const el = pageRefs.current.get(p);
      if (!el) continue;
      const dist = Math.abs(el.getBoundingClientRect().top - containerTop);
      if (dist < bestDist) {
        bestDist = dist;
        bestPage = p;
      }
    }
    setCurrentPage(bestPage);
  };

  const scrollToPage = (targetPage) => {
    const clamped = Math.max(1, Math.min(numPages, targetPage));
    setCurrentPage(clamped);
    const el = pageRefs.current.get(clamped);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const handleDownload = async () => {
    const safeName =
      fileName || (expenseId ? `expense-proof-${expenseId}.pdf` : "expense-proof.pdf");
    if (blobCache) {
      if (isCapacitorNative()) {
        try {
          const base64 = await blobToBase64(blobCache);
          await Filesystem.writeFile({
            path: safeName,
            data: base64,
            directory: Directory.Cache,
            recursive: true,
          });
          const { uri } = await Filesystem.getUri({
            path: safeName,
            directory: Directory.Cache,
          });
          await Share.share({
            title: safeName,
            text: safeName,
            files: [uri],
            dialogTitle: "Open or save proof",
          });
          return;
        } catch {
          // Fall through to openRemoteFile if url exists
        }
      } else {
        const objUrl = URL.createObjectURL(blobCache);
        const a = document.createElement("a");
        a.href = objUrl;
        a.download = safeName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(objUrl), 2000);
        return;
      }
    }
    if (url) {
      await openRemoteFile(url, safeName);
    }
  };

  return (
    <Modal
      open={open}
      title={title}
      onClose={onClose}
      cardClassName="modal-card--wide"
      footer={
        <div
          style={{
            display: "flex",
            gap: 8,
            width: "100%",
            justifyContent: "space-between",
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {blobCache || url ? (
              <button className="secondary" type="button" onClick={() => void handleDownload()}>
                <Download size={15} />
                Download
              </button>
            ) : null}
            {url ? (
              <button
                className="secondary"
                type="button"
                onClick={() => void openRemoteFile(url, fileName)}
              >
                <ExternalLink size={15} />
                Open External
              </button>
            ) : null}
          </div>
          <button className="secondary" type="button" onClick={onClose}>
            Close
          </button>
        </div>
      }
    >
      <div className="pdf-viewer-shell">
        {(pdfDoc || imageObjectUrl) && !loading && !error ? (
          <div className="pdf-viewer-toolbar">
            {pdfDoc ? (
              <div className="pdf-viewer-toolbar-group">
                <button
                  type="button"
                  className="secondary pdf-viewer-btn"
                  disabled={currentPage <= 1}
                  onClick={() => scrollToPage(currentPage - 1)}
                  title="Previous page"
                >
                  <ChevronLeft size={15} />
                </button>
                <span className="pdf-viewer-meta">
                  Page {currentPage} / {numPages}
                </span>
                <button
                  type="button"
                  className="secondary pdf-viewer-btn"
                  disabled={currentPage >= numPages}
                  onClick={() => scrollToPage(currentPage + 1)}
                  title="Next page"
                >
                  <ChevronRight size={15} />
                </button>
              </div>
            ) : null}

            <div className="pdf-viewer-toolbar-group">
              <button
                type="button"
                className="secondary pdf-viewer-btn"
                onClick={() => {
                  setFitWidthMode(false);
                  setScale((s) => Math.max(0.4, Number((s - 0.2).toFixed(2))));
                }}
                title="Zoom out"
              >
                <ZoomOut size={15} />
              </button>
              <span className="pdf-viewer-meta">{Math.round(scale * 100)}%</span>
              <button
                type="button"
                className="secondary pdf-viewer-btn"
                onClick={() => {
                  setFitWidthMode(false);
                  setScale((s) => Math.min(3, Number((s + 0.2).toFixed(2))));
                }}
                title="Zoom in"
              >
                <ZoomIn size={15} />
              </button>
              {pdfDoc ? (
                <button
                  type="button"
                  className={`secondary pdf-viewer-btn${fitWidthMode ? " active" : ""}`}
                  onClick={() => {
                    setFitWidthMode(true);
                    setScale(computeFitScale(basePageWidth, viewportRef.current));
                  }}
                  title="Fit width"
                >
                  <Maximize2 size={14} />
                  <span>Fit</span>
                </button>
              ) : null}
              <button
                type="button"
                className="secondary pdf-viewer-btn"
                onClick={() => setRotation((r) => (r + 90) % 360)}
                title="Rotate 90°"
              >
                <RotateCw size={15} />
              </button>
            </div>
          </div>
        ) : null}

        <ProofViewerViewport
          viewportRef={viewportRef}
          handleScroll={handleScroll}
          handleViewportTouchStart={handleViewportTouchStart}
          handleViewportTouchMove={handleViewportTouchMove}
          handleViewportTouchEnd={handleViewportTouchEnd}
          loading={loading}
          error={error}
          url={url}
          fileName={fileName}
          pdfDoc={pdfDoc}
          numPages={numPages}
          rotation={rotation}
          scale={scale}
          registerPageRef={registerPageRef}
          imageObjectUrl={imageObjectUrl}
          title={title}
        />
      </div>
    </Modal>
  );
}
