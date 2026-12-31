/**
 * @file frontend/src/pages/MarketingVsRecipe/useMvrGesturesAndExport.js
 * @description Touch swipe handlers, double-tap jump-to-week, and standalone HTML export for Marketing vs Recipe.
 */

import { useMemo } from "react";
import { showToast } from "../../lib/api";
import { buildDietAndStockHtml } from "../../lib/dietAndStockHtml";
import { saveOrOpenBlob } from "../../lib/download";
import { todayKolkata } from "../../utils/dates";
import { useSwipePagination } from "../../hooks/useSwipePagination";
import { getSundayToSaturdayBounds } from "./mvrHelpers";

export function useMvrGesturesAndExport({
  days,
  dietByDate,
  dietSwipeRef,
  dietTableWrapRef,
  lastTapRef,
  marketingItems,
  mktPagination,
  mktTableWrapRef,
  mktWeekSwipeRef,
  pageTapStartRef,
  safeMktPage,
  setAnchorDate,
  setMktPage,
  sortedFilteredMarketingItems,
  stockVsPlannedComparison,
  triggerWeekSwipe,
  weekEnd,
  weekStart,
  selectedLocationName,
}) {
  const mktSwipe = useSwipePagination({
    page: safeMktPage,
    total: sortedFilteredMarketingItems.length,
    pageSize: mktPagination.pageSize,
    setPage: setMktPage,
  });

  const handleMktTouchStart = (e) => {
    mktSwipe.onTouchStart(e);
    if (!e.touches || e.touches.length !== 1) {
      mktWeekSwipeRef.current = { x: 0, y: 0, t: 0, scrollLeft: 0, ignore: true };
      return;
    }
    const target = e.target;
    if (
      target &&
      typeof target.closest === "function" &&
      target.closest("input, select, textarea, .modal-backdrop")
    ) {
      mktWeekSwipeRef.current = { x: 0, y: 0, t: 0, scrollLeft: 0, ignore: true };
      return;
    }
    const touch = e.touches[0];
    mktWeekSwipeRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      t: Date.now(),
      scrollLeft: mktTableWrapRef.current ? mktTableWrapRef.current.scrollLeft : 0,
      ignore: false,
    };
  };

  const handleMktTouchEnd = (e) => {
    const start = mktWeekSwipeRef.current;
    mktWeekSwipeRef.current = { x: 0, y: 0, t: 0, scrollLeft: 0, ignore: true };

    if (!start || start.ignore || !e.changedTouches || !e.changedTouches.length) {
      mktSwipe.onTouchEnd(e);
      return;
    }

    const touch = e.changedTouches[0];
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    const dt = Date.now() - start.t;
    const longSwipeThreshold = Math.min(
      180,
      Math.max(135, Math.round((typeof window !== "undefined" ? window.innerWidth : 390) * 0.35)),
    );

    if (Math.abs(dx) >= longSwipeThreshold) {
      mktSwipe.onTouchEnd(e);
      return;
    }

    if (dt > 650 || Math.abs(dx) < 50 || Math.abs(dx) <= Math.abs(dy) * 1.5) {
      return;
    }

    const wrapEl = mktTableWrapRef.current;
    if (wrapEl && Math.abs(wrapEl.scrollLeft - start.scrollLeft) > 8) {
      return;
    }

    // Fixed to next 7 days including today
  };

  const pagedMarketingItems = useMemo(() => {
    const size = Math.max(1, Number(mktPagination.pageSize) || 10);
    const start = (safeMktPage - 1) * size;
    return sortedFilteredMarketingItems.slice(start, start + size);
  }, [sortedFilteredMarketingItems, safeMktPage, mktPagination.pageSize]);

  const handleDietTouchStart = (e) => {
    if (!e.touches || e.touches.length !== 1) {
      dietSwipeRef.current = { x: 0, y: 0, t: 0, scrollLeft: 0, ignore: true };
      return;
    }
    const target = e.target;
    if (
      target &&
      typeof target.closest === "function" &&
      target.closest("input, select, textarea, .modal-backdrop")
    ) {
      dietSwipeRef.current = { x: 0, y: 0, t: 0, scrollLeft: 0, ignore: true };
      return;
    }
    const touch = e.touches[0];
    dietSwipeRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      t: Date.now(),
      scrollLeft: dietTableWrapRef.current ? dietTableWrapRef.current.scrollLeft : 0,
      ignore: false,
    };
  };

  const handleDietTouchEnd = (e) => {
    const start = dietSwipeRef.current;
    if (!start || start.ignore || !e.changedTouches || !e.changedTouches.length) return;
    dietSwipeRef.current.ignore = true;

    const touch = e.changedTouches[0];
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    const dt = Date.now() - start.t;
    const longSwipeThreshold = Math.min(
      180,
      Math.max(135, Math.round((typeof window !== "undefined" ? window.innerWidth : 390) * 0.35)),
    );

    if (dt > 900 || Math.abs(dx) < longSwipeThreshold || Math.abs(dx) <= Math.abs(dy) * 1.6) {
      return;
    }

    const wrapEl = dietTableWrapRef.current;
    if (wrapEl) {
      const endScrollLeft = wrapEl.scrollLeft;
      const consumedByScroll = Math.abs(endScrollLeft - start.scrollLeft);
      const effectiveDx = Math.abs(dx) - consumedByScroll;
      if (effectiveDx < longSwipeThreshold * 0.65) {
        return;
      }
    }

    // Fixed to next 7 days including today
  };

  const isInteractiveTapTarget = (target) =>
    Boolean(
      target &&
      typeof target.closest === "function" &&
      target.closest(
        "button, a, input, select, textarea, label, .modal-backdrop, .diet-modal-backdrop",
      ),
    );

  const jumpToThisWeek = () => {
    const target = todayKolkata();
    const targetWeekStart = getSundayToSaturdayBounds(target).weekStart;
    if (weekStart !== targetWeekStart) {
      triggerWeekSwipe(targetWeekStart > weekStart ? "next" : "prev", () => setAnchorDate(target));
    }
  };

  const handleDownloadHtml = async () => {
    try {
      const html = buildDietAndStockHtml({
        weekStart,
        weekEnd,
        locationName: selectedLocationName,
        days,
        dietByDate,
        marketingItems: sortedFilteredMarketingItems,
        stockRows: stockVsPlannedComparison.rows,
        stockSummary: stockVsPlannedComparison.summary,
      });
      const blob = new Blob([html], { type: "text/html;charset=utf-8" });
      const fileName = `diet-and-stock-${weekStart || todayKolkata()}.html`;
      await saveOrOpenBlob(blob, fileName);
      showToast("success", "Interactive Diet & Stock HTML downloaded");
    } catch (err) {
      showToast("error", err?.message || "Could not export Diet & Stock HTML");
    }
  };

  const handlePageDoubleClick = (e) => {
    if (isInteractiveTapTarget(e.target)) return;
    jumpToThisWeek();
  };

  const handlePageTouchStart = (e) => {
    if (!e.touches || e.touches.length !== 1 || isInteractiveTapTarget(e.target)) {
      pageTapStartRef.current = { x: 0, y: 0, t: 0, ignore: true };
      return;
    }
    const touch = e.touches[0];
    pageTapStartRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      t: Date.now(),
      ignore: false,
    };
  };

  const handlePageTouchEnd = (e) => {
    const start = pageTapStartRef.current;
    pageTapStartRef.current = { x: 0, y: 0, t: 0, ignore: true };
    if (!start || start.ignore || !e.changedTouches || !e.changedTouches.length) return;
    if (isInteractiveTapTarget(e.target)) return;
    const touch = e.changedTouches[0];
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    const dt = Date.now() - start.t;
    if (dt < 300 && Math.abs(dx) < 12 && Math.abs(dy) < 12) {
      const now = Date.now();
      const prev = lastTapRef.current;
      if (now - prev.t < 320 && Math.hypot(touch.clientX - prev.x, touch.clientY - prev.y) < 40) {
        lastTapRef.current = { t: 0, x: 0, y: 0 };
        jumpToThisWeek();
        return;
      }
      lastTapRef.current = { t: now, x: touch.clientX, y: touch.clientY };
    }
  };

  return {
    mktSwipe,
    handleMktTouchStart,
    handleMktTouchEnd,
    pagedMarketingItems,
    handleDietTouchStart,
    handleDietTouchEnd,
    jumpToThisWeek,
    handleDownloadHtml,
    handlePageDoubleClick,
    handlePageTouchStart,
    handlePageTouchEnd,
  };
}
