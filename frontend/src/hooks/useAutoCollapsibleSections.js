import { useEffect } from "react";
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

    const enhance = () => {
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

    const toggleHeader = (header) => {
      const container = header.closest("[data-auto-collapsible='true']");
      if (!container) return;
      const isCollapsed = container.dataset.sectionCollapsed === "true";
      const next = !isCollapsed;
      container.dataset.sectionCollapsed = next ? "true" : "false";
      header.setAttribute("aria-expanded", next ? "false" : "true");
      const key = container.dataset.collapseKey;
      if (key) {
        setCollapsiblePref(key, next);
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
      observer.disconnect();
      root.removeEventListener("click", onClick);
      root.removeEventListener("keydown", onKeyDown);
    };
  }, [mainRef, path]);
}
