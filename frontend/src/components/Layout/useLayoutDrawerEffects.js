/**
 * @file frontend/src/components/Layout/useLayoutDrawerEffects.js
 * @description Drawer slide/resize/auto-animate effects and live page-access rule sync listener.
 */

import { useEffect } from "react";
import autoAnimate from "@formkit/auto-animate";
import { animateSlideFromLeft, createSlideFromLeftPlugin } from "../../lib/autoAnimatePlugins";
import {
  PAGE_ACCESS_CHANGED_EVENT,
  getCachedPageAccessRules,
  getCachedUserPageAccessRules,
} from "../../lib/pageAccess";

const drawerSlidePlugin = createSlideFromLeftPlugin({ offsetX: -28, duration: 300 });

export function useLayoutDrawerEffects({
  animationsEnabled,
  collapsibleEnabled,
  drawerRef,
  headerRef,
  open,
  path,
  setAccountMenuOpen,
  setDrawerTop,
  setOpen,
  setPageAccessRules,
  setUserPageAccessRules,
}) {
  useEffect(() => {
    document.documentElement.classList.toggle("no-animations", !animationsEnabled);
    try {
      window.localStorage.setItem("ui:animations_enabled", animationsEnabled ? "true" : "false");
    } catch {
      // ignore storage errors
    }
    if (!animationsEnabled) {
      // Immediately complete/cancel any running Web Animations so stopping takes effect right away
      try {
        document.getAnimations?.({ subtree: true })?.forEach((anim) => {
          try {
            anim.finish();
          } catch {
            try {
              anim.cancel();
            } catch {
              // ignore
            }
          }
        });
      } catch {
        // ignore
      }
      document.querySelectorAll(".drawer-item-pending").forEach((el) => {
        el.classList.remove("drawer-item-pending");
        delete el.dataset.revealWaitScroll;
        delete el.dataset.revealDelay;
      });
    }
    try {
      window.dispatchEvent(new CustomEvent("ui:animations-changed", { detail: { enabled: animationsEnabled } }));
    } catch {
      // ignore
    }
  }, [animationsEnabled]);

  useEffect(() => {
    document.documentElement.classList.toggle("no-collapsible", !collapsibleEnabled);
    try {
      window.localStorage.setItem("ui:collapsible_enabled", collapsibleEnabled ? "true" : "false");
    } catch {
      // ignore storage errors
    }
    try {
      window.dispatchEvent(new CustomEvent("ui:collapsible-changed", { detail: { enabled: collapsibleEnabled } }));
    } catch {
      // ignore
    }
  }, [collapsibleEnabled]);

  useEffect(() => {
    setOpen(false);
    setAccountMenuOpen(false);
  }, [path]);

  useEffect(() => {
    const updateDrawerTop = () => {
      const headerEl = headerRef.current;
      if (!headerEl) return;
      const rect = headerEl.getBoundingClientRect();
      setDrawerTop(Math.max(0, Math.round(rect.bottom)));
    };
    updateDrawerTop();
    window.addEventListener("resize", updateDrawerTop);
    window.addEventListener("scroll", updateDrawerTop, { passive: true });
    let ro;
    if (typeof window.ResizeObserver === "function" && headerRef.current) {
      ro = new window.ResizeObserver(updateDrawerTop);
      ro.observe(headerRef.current);
    }
    return () => {
      window.removeEventListener("resize", updateDrawerTop);
      window.removeEventListener("scroll", updateDrawerTop);
      if (ro) ro.disconnect();
    };
  }, [open, path]);

  useEffect(() => {
    const drawerEl = drawerRef.current;
    if (!drawerEl) return undefined;

    if (animationsEnabled && !drawerEl.dataset.drawerAutoAnimated) {
      drawerEl.dataset.drawerAutoAnimated = "true";
      autoAnimate(drawerEl, drawerSlidePlugin);
    }

    const getDrawerItems = () =>
      Array.from(drawerEl.querySelectorAll(".drawer-group button, .drawer-foot"));

    if (!open) {
      getDrawerItems().forEach((el) => {
        el.classList.remove("drawer-item-pending");
        delete el.dataset.revealWaitScroll;
        delete el.dataset.revealDelay;
      });
      return undefined;
    }

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReducedMotion) return undefined;

    let cancelled = false;
    let observer = null;

    const revealDrawerItem = (el, delayMs = 0) => {
      if (!el || cancelled) return;
      delete el.dataset.revealWaitScroll;
      el.dataset.revealDelay = String(delayMs);
      el.classList.remove("drawer-item-pending");
      const anim = animateSlideFromLeft(el, {
        offsetX: -28,
        duration: 300,
        delay: delayMs,
      });
      const clearDelay = () => {
        delete el.dataset.revealDelay;
      };
      if (anim && typeof anim.finished?.then === "function") {
        anim.finished.then(clearDelay).catch(clearDelay);
      } else {
        setTimeout(clearDelay, delayMs + 340);
      }
    };

    const items = getDrawerItems();
    items.forEach((el) => {
      el.dataset.revealWaitScroll = "true";
      el.classList.add("drawer-item-pending");
    });

    const startTimer = setTimeout(() => {
      if (cancelled) return;
      const drawerRect = drawerEl.getBoundingClientRect();
      const visibleCutoff = drawerRect.bottom - 12;
      let visibleIdx = 0;

      if (typeof window.IntersectionObserver === "function") {
        observer = new window.IntersectionObserver(
          (entries) => {
            const entering = entries
              .filter((entry) => entry.isIntersecting)
              .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
            entering.forEach((entry, idx) => {
              observer?.unobserve(entry.target);
              revealDrawerItem(entry.target, idx * 35);
            });
          },
          { root: drawerEl, threshold: 0.15, rootMargin: "0px 0px -8% 0px" },
        );
      }

      for (const el of items) {
        const rect = el.getBoundingClientRect();
        if (rect.top < visibleCutoff && rect.bottom > drawerRect.top) {
          revealDrawerItem(el, visibleIdx * 35);
          visibleIdx += 1;
        } else if (observer) {
          observer.observe(el);
        } else {
          revealDrawerItem(el, 0);
        }
      }
    }, 45);

    return () => {
      cancelled = true;
      clearTimeout(startTimer);
      if (observer) observer.disconnect();
    };
  }, [open, animationsEnabled]);

  const [pageAccessRules, setPageAccessRules] = useState(() => getCachedPageAccessRules());
  const [userPageAccessRules, setUserPageAccessRules] = useState(() => getCachedUserPageAccessRules());
  useEffect(() => {
    const onChanged = (e) => {
      if (e?.detail?.rules) setPageAccessRules(e.detail.rules);
      else setPageAccessRules(getCachedPageAccessRules());
      if (e?.detail?.userRules) setUserPageAccessRules(e.detail.userRules);
      else setUserPageAccessRules(getCachedUserPageAccessRules());
    };
    window.addEventListener(PAGE_ACCESS_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(PAGE_ACCESS_CHANGED_EVENT, onChanged);
  }, []);

}
