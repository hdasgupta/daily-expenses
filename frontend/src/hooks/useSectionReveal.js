/**
 * @file frontend/src/hooks/useSectionReveal.js
 * @description Custom React hook for Use Section Reveal.
 * @exports useSectionReveal
 */

import { useEffect } from "react";
import autoAnimate from "@formkit/auto-animate";
import {
  STICKY_TOP_BANNER_SELECTOR,
  animateSlideFromLeft,
  createSlideFromLeftPlugin,
} from "../lib/autoAnimatePlugins";

const SECTION_OFFSET_X = -36;
const SECTION_DURATION_MS = 620;
const sectionSlidePlugin = createSlideFromLeftPlugin({
  offsetX: SECTION_OFFSET_X,
  duration: SECTION_DURATION_MS,
});

const FORM_OR_FILTER_SELECTOR = [
  "form",
  ".filter-card",
  ".filter-bar",
  ".report-filter-card",
  ".mvr-filter-card",
  ".dashboard-detail-filter-bar",
  ".toolbar",
].join(", ");

const ATOMIC_SECTION_SELECTOR = [
  ".page-heading",
  ".card",
  ".auth-card",
  ".sors-card",
  ".summary-grid",
  ".kpi-grid",
  ".table-wrap",
  ".empty-card",
  ".notice",
  ".pagination-bar",
  FORM_OR_FILTER_SELECTOR,
  "table",
].join(", ");

const SKIP_SELECTOR = [
  ".modal-backdrop",
  "[role='dialog']",
  ".proof-viewer-backdrop",
  STICKY_TOP_BANNER_SELECTOR,
].join(", ");

function sortByVisualOrder(elementsWithRects) {
  return [...elementsWithRects].sort((a, b) => {
    const rowDiff = Math.round(a.rect.top / 16) - Math.round(b.rect.top / 16);
    if (rowDiff !== 0) return rowDiff;
    return a.rect.left - b.rect.left;
  });
}

function isVisualElement(el) {
  if (!el || el.nodeType !== 1) return false;
  if (el.tagName === "STYLE" || el.tagName === "SCRIPT" || el.tagName === "NOSCRIPT") return false;
  if (el.matches(SKIP_SELECTOR) || el.closest(SKIP_SELECTOR)) return false;
  const style = window.getComputedStyle(el);
  if (style.display === "none") return false;
  return true;
}

function expandSectionNode(el, depth = 0) {
  if (!isVisualElement(el)) return [];
  if (el.matches(ATOMIC_SECTION_SELECTOR) || depth >= 3) {
    return [el];
  }
  const children = Array.from(el.children).filter(isVisualElement);
  if (!children.length) return [el];
  const hasNestedSectionOrForm = children.some(
    (child) =>
      child.matches(ATOMIC_SECTION_SELECTOR) ||
      Boolean(child.querySelector(FORM_OR_FILTER_SELECTOR)),
  );
  if (children.length === 1 || hasNestedSectionOrForm) {
    return children.flatMap((child) => expandSectionNode(child, depth + 1));
  }
  return [el];
}

function collectPageSections(root) {
  const topChildren = Array.from(root.children).filter(isVisualElement);
  return topChildren.flatMap((child) => expandSectionNode(child, 0));
}

/**
 * Keeps the page blank behind the global Loader during initial route loading,
 * then slides visible sections in sequentially via @formkit/auto-animate's custom
 * slide-from-left plugin and reveals below-the-fold sections on scroll.
 */
export function useSectionReveal(mainRef, path) {
  useEffect(() => {
    const root = mainRef?.current;
    if (!root) return undefined;

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (prefersReducedMotion) {
      root.classList.remove("page-loading-blank");
      return undefined;
    }

    let cancelled = false;
    let initialLoadDone = false;
    let activeRequests = 0;
    let sawApiStart = false;
    let observer = null;
    let mutationObserver = null;
    let noApiTimer = null;
    let safetyTimer = null;
    const processed = new WeakSet();
    const animatedParents = new WeakSet();

    root.classList.add("page-loading-blank");

    const attachAutoAnimateToParent = (parent) => {
      if (!parent || animatedParents.has(parent)) return;
      animatedParents.add(parent);
      if (!parent.dataset.sectionAutoAnimated) {
        parent.dataset.sectionAutoAnimated = "true";
        autoAnimate(parent, sectionSlidePlugin);
      }
    };

    const revealElement = (el, delayMs = 0) => {
      if (!el || cancelled) return;
      delete el.dataset.revealWaitScroll;
      el.dataset.revealDelay = String(delayMs);
      el.classList.remove("section-reveal-pending");
      const anim = animateSlideFromLeft(el, {
        offsetX: SECTION_OFFSET_X,
        duration: SECTION_DURATION_MS,
        delay: delayMs,
      });
      const clearDelayAttr = () => {
        delete el.dataset.revealDelay;
      };
      if (anim && typeof anim.finished?.then === "function") {
        anim.finished.then(clearDelayAttr).catch(clearDelayAttr);
      } else {
        setTimeout(clearDelayAttr, delayMs + SECTION_DURATION_MS + 50);
      }
    };

    const scanAndObserveSections = () => {
      if (cancelled) return;
      attachAutoAnimateToParent(root);
      const candidates = collectPageSections(root).filter((el) => !processed.has(el));
      if (!candidates.length) return;

      const viewportHeight = window.innerHeight || document.documentElement.clientHeight || 800;
      const visibleEntries = [];
      const hiddenEntries = [];

      for (const el of candidates) {
        attachAutoAnimateToParent(el.parentElement);
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) continue;
        processed.add(el);
        const isInOrAboveViewport = rect.top < viewportHeight * 0.98 && rect.bottom > 0;
        if (isInOrAboveViewport) {
          visibleEntries.push({ el, rect });
        } else {
          hiddenEntries.push({ el, rect });
        }
      }

      const orderedVisible = sortByVisualOrder(visibleEntries);
      const stepMs =
        orderedVisible.length <= 4 ? 220 : Math.max(130, Math.round(950 / orderedVisible.length));

      orderedVisible.forEach(({ el }, idx) => {
        revealElement(el, idx * stepMs);
      });

      const orderedHidden = sortByVisualOrder(hiddenEntries);
      for (const { el } of orderedHidden) {
        el.dataset.revealWaitScroll = "true";
        el.classList.add("section-reveal-pending");
        if (observer) {
          observer.observe(el);
        } else {
          revealElement(el, 0);
        }
      }
    };

    const finishInitialLoad = () => {
      if (initialLoadDone || cancelled) return;
      initialLoadDone = true;
      if (noApiTimer) clearTimeout(noApiTimer);
      if (safetyTimer) clearTimeout(safetyTimer);

      if (typeof window.IntersectionObserver === "function") {
        observer = new window.IntersectionObserver(
          (entries) => {
            const intersecting = entries
              .filter((entry) => entry.isIntersecting)
              .map((entry) => ({
                el: entry.target,
                rect: entry.boundingClientRect || entry.target.getBoundingClientRect(),
              }));
            if (!intersecting.length) return;
            const ordered = sortByVisualOrder(intersecting);
            const batchStepMs = ordered.length <= 3 ? 190 : 140;
            ordered.forEach(({ el }, idx) => {
              observer?.unobserve(el);
              revealElement(el, idx * batchStepMs);
            });
          },
          { threshold: 0.01, rootMargin: "0px 0px -2% 0px" },
        );
      }

      root.classList.remove("page-loading-blank");
      attachAutoAnimateToParent(root);
      scanAndObserveSections();

      mutationObserver = new MutationObserver(() => {
        if (!cancelled && initialLoadDone) {
          scanAndObserveSections();
        }
      });
      mutationObserver.observe(root, { childList: true, subtree: true });
    };

    const onApiStart = () => {
      if (initialLoadDone || cancelled) return;
      sawApiStart = true;
      activeRequests += 1;
      if (noApiTimer) {
        clearTimeout(noApiTimer);
        noApiTimer = null;
      }
    };

    const tryFinishAfterLoaderGone = () => {
      if (initialLoadDone || cancelled) return;
      if (document.querySelector(".loader-overlay")) return;
      window.requestAnimationFrame(() => {
        if (!initialLoadDone && !cancelled && !document.querySelector(".loader-overlay")) {
          finishInitialLoad();
        }
      });
    };

    const onApiEnd = () => {
      if (initialLoadDone || cancelled) return;
      activeRequests = Math.max(0, activeRequests - 1);
      if (sawApiStart && activeRequests === 0 && !document.querySelector(".loader-overlay")) {
        tryFinishAfterLoaderGone();
      }
    };

    const onLoaderHidden = () => {
      if (initialLoadDone || cancelled) return;
      if (!sawApiStart || activeRequests === 0) {
        tryFinishAfterLoaderGone();
      }
    };

    window.addEventListener("app:api:start", onApiStart);
    window.addEventListener("app:api:end", onApiEnd);
    window.addEventListener("app:loader:hidden", onLoaderHidden);

    // If the route makes no blocking API calls on mount, reveal after initial render settles
    noApiTimer = setTimeout(() => {
      if (!sawApiStart && !initialLoadDone && !document.querySelector(".loader-overlay")) {
        finishInitialLoad();
      }
    }, 140);

    // Hard safety guard so the page can never remain blank indefinitely
    safetyTimer = setTimeout(() => {
      if (!initialLoadDone) {
        finishInitialLoad();
      }
    }, 15000);

    return () => {
      cancelled = true;
      if (noApiTimer) clearTimeout(noApiTimer);
      if (safetyTimer) clearTimeout(safetyTimer);
      window.removeEventListener("app:api:start", onApiStart);
      window.removeEventListener("app:api:end", onApiEnd);
      window.removeEventListener("app:loader:hidden", onLoaderHidden);
      if (observer) observer.disconnect();
      if (mutationObserver) mutationObserver.disconnect();
      root.classList.remove("page-loading-blank");
      root.querySelectorAll(".section-reveal-pending").forEach((el) => {
        el.classList.remove("section-reveal-pending");
        delete el.dataset.revealWaitScroll;
        delete el.dataset.revealDelay;
      });
    };
  }, [mainRef, path]);
}
