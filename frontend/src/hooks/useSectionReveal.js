import { useEffect } from "react";

const REVEAL_SELECTOR = [
  ".page-heading",
  ".card",
  "section.marketing-items-section",
  "section.mvr-panel",
  ".sors-card",
  ".summary-grid",
  ".kpi-grid",
  ".table-wrap",
  ".empty-card",
  ".auth-card",
].join(", ");

const SKIP_SELECTOR = [
  ".modal-backdrop",
  "[role='dialog']",
  ".expense-sticky-date-banner",
  ".report-sticky-filter-banner",
  ".marketing-sticky-date-banner",
  ".diet-sticky-date-banner",
  ".recipe-sticky-filter-banner",
].join(", ");

function sortByVisualOrder(elementsWithRects) {
  return [...elementsWithRects].sort((a, b) => {
    const rowDiff = Math.round(a.rect.top / 16) - Math.round(b.rect.top / 16);
    if (rowDiff !== 0) return rowDiff;
    return a.rect.left - b.rect.left;
  });
}

function isTopLevelSection(el, root) {
  if (!el || el === root) return false;
  if (el.closest(SKIP_SELECTOR)) return false;
  let parent = el.parentElement;
  while (parent && parent !== root) {
    if (parent.matches(REVEAL_SELECTOR)) return false;
    parent = parent.parentElement;
  }
  return true;
}

/**
 * Keeps the page blank behind the global Loader during initial route loading,
 * then slides visible sections in sequentially and reveals below-the-fold sections
 * on manual scroll via IntersectionObserver.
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

    root.classList.add("page-loading-blank");

    const revealElement = (el, delayMs = 0) => {
      if (!el || cancelled) return;
      if (delayMs > 0) {
        el.style.transitionDelay = `${delayMs}ms`;
      } else {
        el.style.transitionDelay = "";
      }
      el.classList.add("section-reveal-pending");
      window.requestAnimationFrame(() => {
        if (cancelled) return;
        window.requestAnimationFrame(() => {
          if (cancelled) return;
          el.classList.remove("section-reveal-pending");
          el.classList.add("section-reveal-visible");
          const clearDelay = () => {
            el.style.transitionDelay = "";
          };
          el.addEventListener("transitionend", clearDelay, { once: true });
          setTimeout(clearDelay, delayMs + 780);
        });
      });
    };

    const scanAndObserveSections = () => {
      if (cancelled) return;
      const candidates = Array.from(root.querySelectorAll(REVEAL_SELECTOR)).filter(
        (el) => !processed.has(el) && isTopLevelSection(el, root),
      );
      if (!candidates.length) return;

      const viewportHeight = window.innerHeight || document.documentElement.clientHeight || 800;
      const visibleEntries = [];
      const hiddenEntries = [];

      for (const el of candidates) {
        processed.add(el);
        const rect = el.getBoundingClientRect();
        const isInOrAboveViewport = rect.top < viewportHeight * 0.88 && rect.bottom > 0;
        if (isInOrAboveViewport) {
          visibleEntries.push({ el, rect });
        } else {
          hiddenEntries.push({ el, rect });
        }
      }

      const orderedVisible = sortByVisualOrder(visibleEntries);
      const stepMs =
        orderedVisible.length <= 4
          ? 220
          : Math.max(130, Math.round(950 / orderedVisible.length));

      orderedVisible.forEach(({ el }, idx) => {
        revealElement(el, idx * stepMs);
      });

      const orderedHidden = sortByVisualOrder(hiddenEntries);
      for (const { el } of orderedHidden) {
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
          { threshold: 0.18, rootMargin: "0px 0px -12% 0px" },
        );
      }

      root.classList.remove("page-loading-blank");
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
      root.querySelectorAll(".section-reveal-pending, .section-reveal-visible").forEach((el) => {
        el.classList.remove("section-reveal-pending", "section-reveal-visible");
        el.style.transitionDelay = "";
      });
    };
  }, [mainRef, path]);
}
