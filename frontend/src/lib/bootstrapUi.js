function syncBootstrapTheme() {
  const root = document.documentElement;
  const isDark = root.classList.contains("dark");
  root.setAttribute("data-bs-theme", isDark ? "dark" : "light");
}

function enhanceElement(el) {
  if (!(el instanceof Element)) return;

  if (el.tagName === "BUTTON") {
    if (!el.classList.contains("btn")) {
      el.classList.add("btn");
    }
    if (
      (el.classList.contains("primary") || el.classList.contains("diet-primary")) &&
      !el.classList.contains("btn-primary")
    ) {
      el.classList.add("btn-primary");
    } else if (
      (el.classList.contains("danger") || el.classList.contains("danger-soft")) &&
      !el.classList.contains("btn-danger")
    ) {
      el.classList.add("btn-danger");
    } else if (el.classList.contains("link-button") && !el.classList.contains("btn-link")) {
      el.classList.add("btn-link");
    } else if (
      (el.classList.contains("secondary") || el.classList.contains("diet-secondary")) &&
      !el.classList.contains("btn-secondary")
    ) {
      el.classList.add("btn-secondary");
    }
    if (
      (el.classList.contains("date-nav-btn") ||
        el.classList.contains("inventory-mini-btn") ||
        el.classList.contains("icon-button")) &&
      !el.classList.contains("btn-sm")
    ) {
      el.classList.add("btn-sm");
    }
    return;
  }

  if (el.tagName === "SELECT") {
    if (!el.classList.contains("form-select")) {
      el.classList.add("form-select");
    }
    return;
  }

  if (el.tagName === "TEXTAREA") {
    if (!el.classList.contains("form-control")) {
      el.classList.add("form-control");
    }
    return;
  }

  if (el.tagName === "INPUT") {
    const type = String(el.getAttribute("type") || "text").toLowerCase();
    if (type === "checkbox" || type === "radio") {
      if (!el.closest(".sliding-toggle") && !el.classList.contains("form-check-input")) {
        el.classList.add("form-check-input");
      }
      return;
    }
    if (type !== "hidden" && !el.classList.contains("form-control")) {
      el.classList.add("form-control");
    }
  }
}

function enhanceSubtree(rootNode) {
  if (!(rootNode instanceof Element)) return;
  enhanceElement(rootNode);
  const targets = rootNode.querySelectorAll("button, input, select, textarea");
  for (let i = 0; i < targets.length; i += 1) {
    enhanceElement(targets[i]);
  }
}

export function initBootstrapReactBridge() {
  if (typeof document === "undefined") return;

  syncBootstrapTheme();

  const htmlObserver = new MutationObserver(() => {
    syncBootstrapTheme();
  });
  htmlObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class"],
  });

  const rootEl = document.getElementById("root") || document.body;
  enhanceSubtree(rootEl);

  let rafId = 0;
  const pendingRoots = new Set();
  const domObserver = new MutationObserver((mutations) => {
    for (const m of mutations) {
      for (const node of m.addedNodes) {
        if (node instanceof Element) pendingRoots.add(node);
      }
    }
    if (!rafId && pendingRoots.size) {
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        const batch = [...pendingRoots];
        pendingRoots.clear();
        for (const node of batch) {
          enhanceSubtree(node);
        }
      });
    }
  });

  domObserver.observe(rootEl, { childList: true, subtree: true });
}
