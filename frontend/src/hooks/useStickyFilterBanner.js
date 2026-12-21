/**
 * @file frontend/src/hooks/useStickyFilterBanner.js
 * @description Custom React hook for Use Sticky Filter Banner.
 * @exports useStickyFilterBanner
 */

import { useEffect, useState } from "react";

export function useStickyFilterBanner(anchorRef, deps = []) {
  const [stickyHeaderOffset, setStickyHeaderOffset] = useState(64);
  const [showFloatingBanner, setShowFloatingBanner] = useState(false);

  useEffect(() => {
    const headerEl = document.querySelector(".site-header");
    const updateOffset = () => {
      const h = headerEl ? Math.round(headerEl.getBoundingClientRect().height || 0) : 64;
      const offset = h > 0 ? h : 64;
      setStickyHeaderOffset(offset);
      if (anchorRef.current) {
        const rect = anchorRef.current.getBoundingClientRect();
        setShowFloatingBanner(rect.bottom <= offset + 2);
      } else {
        setShowFloatingBanner(false);
      }
    };

    updateOffset();
    let ro = null;
    if (headerEl && typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(updateOffset);
      ro.observe(headerEl);
    }
    window.addEventListener("scroll", updateOffset, { capture: true, passive: true });
    window.addEventListener("resize", updateOffset);
    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener("scroll", updateOffset, { capture: true });
      window.removeEventListener("resize", updateOffset);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anchorRef, ...deps]);

  return { stickyHeaderOffset, showFloatingBanner };
}
