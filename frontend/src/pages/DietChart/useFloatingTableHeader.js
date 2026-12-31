/**
 * @file frontend/src/pages/RecipeList/useFloatingTableHeader.js
 * @description Hook synchronizing a sticky floating table header with horizontal scroll and viewport resize.
 */

import { useEffect, useRef, useState } from "react";

export function useFloatingTableHeader({
  stickyHeaderOffset,
  showFloatingBanner,
  filterBannerHeight,
  previewOpen,
  loading,
  entries,
}) {
  const tableWrapRef = useRef(null);
  const tableRef = useRef(null);
  const theadRef = useRef(null);
  const floatingHeadScrollRef = useRef(null);
  const [floatingHead, setFloatingHead] = useState({
    visible: false,
    left: 0,
    width: 0,
    top: 0,
    colWidths: [],
  });

  useEffect(() => {
    const updateFloatingHead = () => {
      const wrap = tableWrapRef.current;
      const thead = theadRef.current;
      const table = tableRef.current;
      if (!wrap || !thead || !table) {
        setFloatingHead((prev) => (prev.visible ? { ...prev, visible: false } : prev));
        return;
      }
      const stickyTop = stickyHeaderOffset + (showFloatingBanner ? filterBannerHeight : 0);
      const wrapRect = wrap.getBoundingClientRect();
      const theadRect = thead.getBoundingClientRect();
      const shouldShow =
        theadRect.top < stickyTop &&
        wrapRect.bottom > stickyTop + theadRect.height + 12;

      if (!shouldShow) {
        setFloatingHead((prev) => (prev.visible ? { ...prev, visible: false } : prev));
        return;
      }

      const ths = Array.from(thead.querySelectorAll("th"));
      const colWidths = ths.map((th) => th.getBoundingClientRect().width);
      setFloatingHead({
        visible: true,
        left: wrapRect.left,
        width: wrapRect.width,
        top: stickyTop,
        colWidths,
      });

      if (floatingHeadScrollRef.current) {
        floatingHeadScrollRef.current.scrollLeft = wrap.scrollLeft;
      }
    };

    updateFloatingHead();
    window.addEventListener("scroll", updateFloatingHead, { passive: true });
    window.addEventListener("resize", updateFloatingHead);
    const wrap = tableWrapRef.current;
    const onWrapScroll = () => {
      if (floatingHeadScrollRef.current && wrap) {
        floatingHeadScrollRef.current.scrollLeft = wrap.scrollLeft;
      }
    };
    if (wrap) wrap.addEventListener("scroll", onWrapScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", updateFloatingHead);
      window.removeEventListener("resize", updateFloatingHead);
      if (wrap) wrap.removeEventListener("scroll", onWrapScroll);
    };
  }, [stickyHeaderOffset, showFloatingBanner, filterBannerHeight, previewOpen, loading, entries]);

  return {
    tableWrapRef,
    tableRef,
    theadRef,
    floatingHeadScrollRef,
    floatingHead,
  };
}
