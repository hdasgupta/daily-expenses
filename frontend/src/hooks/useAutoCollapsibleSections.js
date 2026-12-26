/**
 * @file frontend/src/hooks/useAutoCollapsibleSections.js
 * @description Custom React hook for Use Auto Collapsible Sections.
 * @exports useAutoCollapsibleSections
 */

import { useEffect } from "react";
import autoAnimate from "@formkit/auto-animate";
import { isAnimationsEnabled } from "../lib/autoAnimatePlugins";
import { isCollapsibilityEnabled } from "./useCollapsiblePreference";
import { getCollapsiblePref, setCollapsiblePref } from "./useCollapsiblePreference";

const SECTION_SELECTOR = [
  ".card",
  "section.marketing-items-section",
  "section.mvr-panel",
  ".sors-card",
].join(", ");

const SKIP_CONTAINER_SELECTOR = [
  ".modal-backdrop",
  "[role='dialog']",
  ".pagination-bar",
  ".empty-card",
  ".notice",
  ".summary-card",
  ".auth-card",
  ".sticky-filter-banner",
].join(", ");

const HEADER_SELECTORS = [
  ":scope > .section-title",
  ":scope > .card-header",
  ":scope > .panel-header",
  ":scope > .mvr-panel-header",
  ":scope > .marketing-items-heading",
  ":scope > .sors-card-header",
  ":scope > .dashboard-detail-filter-head",
  ":scope > .row-between",
  ":scope > h2",
  ":scope > h3",
  ":scope > h4",
];

function slugifyHeaderText(el) {
  const raw = String(el?.textContent || "")
    .replace(/\(\s*\d+\s*\)/g, "")
    .replace(/\d+/g, "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return raw.slice(0, 48) || "section";
}

function findSectionHeader(container) {
  for (const sel of HEADER_SELECTORS) {
    const match = container.querySelector(sel);
    if (match && match === container.firstElementChild) {
      return match;
    }
  }
  const first = container.firstElementChild;
  if (
    first &&
    first.tagName === "DIV" &&
    !first.matches("form, table, .table-wrap, .pagination-bar, .two-col, .three-col") &&
    first.querySelector("h2, h3, h4, .section-title")
  ) {
    return first;
  }
  return null;
}

const STICKY_BANNER_SELECTOR =
  ".expense-sticky-date-banner, .report-sticky-filter-banner, .marketing-sticky-date-banner, .diet-sticky-date-banner, .recipe-sticky-filter-banner";

function expandAndScrollToForm(root) {
  if (!root) return;
  const customToggle = root.querySelector(".collapsible-form-toggle");
  let targetEl = null;
  let didExpand = false;

  if (customToggle) {
    targetEl =
      customToggle.closest(".card, form, section") || customToggle.parentElement || customToggle;
    if (customToggle.getAttribute("aria-expanded") === "false") {
      customToggle.click();
      didExpand = true;
    }
  } else {
    const autoSection =
      root.querySelector(".mvr-filter-card") ||
      root.querySelector('[data-auto-collapsible="true"]') ||
      root.querySelector("form, .card, .page-heading");
    if (autoSection) {
      targetEl = autoSection;
      const expandTrigger =
        autoSection.querySelector(':scope > [data-section-header="true"][aria-expanded="false"]') ||
        autoSection.querySelector('button[aria-expanded="false"]');
      if (expandTrigger) {
        expandTrigger.click();
        didExpand = true;
      }
    }
  }

  if (!targetEl) return;

  const scrollToTarget = () => {
    const headerEl = document.querySelector(".site-header");
    const headerHeight = headerEl ? headerEl.getBoundingClientRect().height : 0;
    const rect = targetEl.getBoundingClientRect();
    const top = Math.max(0, window.scrollY + rect.top - headerHeight - 10);
    window.scrollTo({ top, behavior: "smooth" });
  };

  if (didExpand) {
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(scrollToTarget);
    });
  } else {
    scrollToTarget();
  }
}

export function useAutoCollapsibleSections(mainRef, path) {
  useEffect(() => {
    const root = mainRef?.current;
    if (!root) return undefined;

    const cleanPath = String(path || "/").split("?")[0] || "/";
    let rafId = null;
    const animatedContainers = new WeakSet();
    const animControllers = [];
    const collapseTimers = new WeakMap();

    const attachAutoAnimate = (el) => {
      if (!el || animatedContainers.has(el)) return;
      animatedContainers.add(el);
      const ctrl = autoAnimate(el);
      if (ctrl) {
        animControllers.push(ctrl);
        if (!isAnimationsEnabled()) ctrl.disable();
      }
    };

    const syncAutoAnimateState = () => {
      const enabled = isAnimationsEnabled();
      animControllers.forEach((ctrl) => {
        try {
          if (enabled) ctrl.enable();
          else ctrl.disable();
        } catch {
          // ignore
        }
      });
    };
    window.addEventListener("ui:animations-changed", syncAutoAnimateState);

    let bypassingGuard = false;
    const isCollapsibleToggleEl = (el) => {
      if (!el || typeof el.matches !== "function") return false;
      if (el.closest(".raja-widget, .drawer-tree-root, [role='dialog'], .modal, .modal-card")) {
        return false;
      }
      if (el.hasAttribute("aria-haspopup")) return false;
      return (
        el.classList.contains("collapsible-form-toggle") ||
        el.dataset?.sectionHeader === "true" ||
        el.dataset?.autoCollapsibleHeader === "true" ||
        (el.tagName === "BUTTON" && el.hasAttribute("aria-expanded"))
      );
    };

    const syncCollapsibilityState = () => {
      if (!isCollapsibilityEnabled()) {
        root.querySelectorAll(".auto-section-collapsed, .auto-collapsible-collapsed").forEach((el) => {
          el.classList.remove("auto-section-collapsed", "auto-collapsible-collapsed");
        });
        root.querySelectorAll("[data-section-collapsed='true']").forEach((el) => {
          el.removeAttribute("data-section-collapsed");
        });
        root.querySelectorAll("[data-section-header='true']").forEach((hdr) => {
          if (hdr.getAttribute("role") === "button") {
            hdr.dataset.prevRole = "button";
            hdr.removeAttribute("role");
          }
          if (hdr.getAttribute("tabindex") === "0") {
            hdr.dataset.prevTabindex = "0";
            hdr.removeAttribute("tabindex");
          }
        });
        root.querySelectorAll(".auto-collapsible-body, .collapsible-form-body").forEach((body) => {
          body.style.display = "";
          body.hidden = false;
        });
        root.querySelectorAll("[data-auto-collapsed='true']").forEach((el) => {
          delete el.dataset.autoCollapsed;
          el.hidden = false;
          if (el.style.display === "none") el.style.display = "";
        });
        // Expand any React-state-controlled collapsed sections that use button[aria-expanded="false"]
        const collapsedBtns = Array.from(root.querySelectorAll('button[aria-expanded="false"]')).filter(
          (btn) => isCollapsibleToggleEl(btn),
        );
        if (collapsedBtns.length > 0) {
          bypassingGuard = true;
          try {
            collapsedBtns.forEach((btn) => {
              if (btn.classList.contains("collapsible-form-toggle") || btn.dataset?.autoCollapsibleHeader === "true") {
                btn.setAttribute("aria-expanded", "true");
              } else {
                btn.click();
              }
            });
          } finally {
            bypassingGuard = false;
          }
        }
      } else {
        root.querySelectorAll("[data-section-header='true']").forEach((hdr) => {
          if (hdr.dataset.prevRole === "button") {
            hdr.setAttribute("role", "button");
            delete hdr.dataset.prevRole;
          }
          if (hdr.dataset.prevTabindex === "0") {
            hdr.setAttribute("tabindex", "0");
            delete hdr.dataset.prevTabindex;
          }
        });
      }
    };
    window.addEventListener("ui:collapsible-changed", syncCollapsibilityState);
    syncCollapsibilityState();

    const guardCollapsibleClick = (e) => {
      if (bypassingGuard || isCollapsibilityEnabled()) return;
      const hit = e.target?.closest?.(
        ".collapsible-form-toggle, [data-section-header='true'], [data-auto-collapsible-header='true'], button[aria-expanded]",
      );
      if (hit && isCollapsibleToggleEl(hit)) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation?.();
      }
    };
    const guardCollapsibleKeydown = (e) => {
      if (bypassingGuard || isCollapsibilityEnabled()) return;
      if (e.key !== "Enter" && e.key !== " ") return;
      const hit = e.target?.closest?.(
        ".collapsible-form-toggle, [data-section-header='true'], [data-auto-collapsible-header='true'], button[aria-expanded]",
      );
      if (hit && isCollapsibleToggleEl(hit)) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation?.();
      }
    };
    root.addEventListener("click", guardCollapsibleClick, true);
    root.addEventListener("keydown", guardCollapsibleKeydown, true);

    const enhance = () => {
      if (!isCollapsibilityEnabled()) {
        syncCollapsibilityState();
        return;
      }
      root.querySelectorAll(".collapsible-form-toggle").forEach((toggle) => {
        if (toggle.parentElement && !toggle.closest(SKIP_CONTAINER_SELECTOR)) {
          attachAutoAnimate(toggle.parentElement);
        }
      });
      root.querySelectorAll(".diet-meal-card, .mvr-filter-card").forEach((el) => {
        attachAutoAnimate(el);
      });

      const containers = root.querySelectorAll(SECTION_SELECTOR);
      const seenKeys = new Map();

      containers.forEach((container) => {
        if (container.closest(SKIP_CONTAINER_SELECTOR)) return;
        if (container.querySelector(":scope > .collapsible-form-toggle")) return;
        if (container.children.length < 2) return;

        const header = findSectionHeader(container);
        if (!header) return;
        if (header.classList.contains("collapsible-form-toggle")) return;

        const baseSlug = slugifyHeaderText(header);
        const count = (seenKeys.get(baseSlug) || 0) + 1;
        seenKeys.set(baseSlug, count);
        const key = `auto-sec:${cleanPath}:${count > 1 ? `${baseSlug}-${count}` : baseSlug}`;

        if (container.dataset.autoCollapsible !== "true" || container.dataset.collapseKey !== key) {
          container.dataset.autoCollapsible = "true";
          container.dataset.collapseKey = key;
          header.dataset.sectionHeader = "true";
          if (!header.hasAttribute("role")) {
            header.setAttribute("role", "button");
          }
          if (!header.hasAttribute("tabindex")) {
            header.setAttribute("tabindex", "0");
          }
          const collapsed = getCollapsiblePref(key, false);
          container.dataset.sectionCollapsed = collapsed ? "true" : "false";
          header.setAttribute("aria-expanded", collapsed ? "false" : "true");
        }
      });
    };

    const scheduleEnhance = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        enhance();
      });
    };

    enhance();

    const observer = new MutationObserver(() => {
      scheduleEnhance();
    });
    observer.observe(root, { childList: true, subtree: true });

    const isReducedMotion = () =>
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const toggleHeader = (header) => {
      const container = header.closest("[data-auto-collapsible='true']");
      if (!container) return;
      const pending = collapseTimers.get(container);
      if (pending) {
        clearTimeout(pending);
        collapseTimers.delete(container);
      }

      const isCollapsed = container.dataset.sectionCollapsed === "true";
      const next = !isCollapsed;
      header.setAttribute("aria-expanded", next ? "false" : "true");
      const key = container.dataset.collapseKey;
      if (key) {
        setCollapsiblePref(key, next);
      }

      const bodyChildren = Array.from(container.children).filter(
        (child) => child !== header && child.dataset?.sectionHeader !== "true",
      );

      if (isReducedMotion() || !bodyChildren.length) {
        container.dataset.sectionCollapsed = next ? "true" : "false";
        return;
      }

      for (const child of bodyChildren) {
        try {
          child.getAnimations?.().forEach((a) => a.cancel());
        } catch {
          // ignore
        }
      }

      if (!next) {
        container.dataset.sectionCollapsed = "false";
        for (const child of bodyChildren) {
          if (typeof child.animate !== "function") continue;
          const targetHeight = child.scrollHeight;
          child.animate(
            [
              { opacity: 0, maxHeight: "0px", overflow: "hidden" },
              { opacity: 1, maxHeight: `${Math.max(targetHeight, 40)}px`, overflow: "hidden" },
            ],
            { duration: 240, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
          );
        }
      } else {
        for (const child of bodyChildren) {
          if (typeof child.animate !== "function") continue;
          const startHeight = child.scrollHeight;
          child.animate(
            [
              { opacity: 1, maxHeight: `${Math.max(startHeight, 40)}px`, overflow: "hidden" },
              { opacity: 0, maxHeight: "0px", overflow: "hidden" },
            ],
            { duration: 190, easing: "cubic-bezier(0.4, 0, 1, 1)", fill: "forwards" },
          );
        }
        const timer = window.setTimeout(() => {
          collapseTimers.delete(container);
          container.dataset.sectionCollapsed = "true";
          for (const child of bodyChildren) {
            try {
              child.getAnimations?.().forEach((a) => a.cancel());
            } catch {
              // ignore
            }
          }
        }, 190);
        collapseTimers.set(container, timer);
      }
    };

    const onClick = (e) => {
      const stickyBanner = e.target?.closest?.(STICKY_BANNER_SELECTOR);
      if (stickyBanner && root.contains(stickyBanner)) {
        if (e.target.closest("button, a, input, select, textarea")) return;
        expandAndScrollToForm(root);
        return;
      }

      const header = e.target?.closest?.("[data-section-header='true']");
      if (!header || !root.contains(header)) return;
      const interactive = e.target.closest("button, a, input, select, textarea, label");
      if (interactive && interactive !== header && header.contains(interactive)) {
        return;
      }
      toggleHeader(header);
    };

    const onKeyDown = (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      const header = e.target?.closest?.("[data-section-header='true']");
      if (!header || e.target !== header || !root.contains(header)) return;
      e.preventDefault();
      toggleHeader(header);
    };

    root.addEventListener("click", onClick);
    root.addEventListener("keydown", onKeyDown);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener("ui:animations-changed", syncAutoAnimateState);
      root.removeEventListener("click", guardCollapsibleClick, true);
      root.removeEventListener("keydown", guardCollapsibleKeydown, true);
      window.removeEventListener("ui:collapsible-changed", syncCollapsibilityState);
      observer.disconnect();
      root.removeEventListener("click", onClick);
      root.removeEventListener("keydown", onKeyDown);
    };
  }, [mainRef, path]);
}
