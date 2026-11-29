function syncBootstrapTheme() {
  const root = document.documentElement;
  const isDark = root.classList.contains("dark");
  root.setAttribute("data-bs-theme", isDark ? "dark" : "light");
}

function isActionButton(el) {
  const cls = el.classList;
  const type = String(el.getAttribute("type") || "").toLowerCase();
  if (type === "submit" || type === "reset") return true;
  return (
    cls.contains("primary") ||
    cls.contains("secondary") ||
    cls.contains("danger") ||
    cls.contains("diet-primary") ||
    cls.contains("diet-secondary") ||
    cls.contains("date-nav-btn") ||
    cls.contains("inventory-mini-btn") ||
    cls.contains("whatsapp-share-btn")
  );
}

function enhanceElement(el) {
  if (!(el instanceof Element)) return;

  if (el.tagName === "BUTTON") {
    if (isActionButton(el)) {
      if (!el.classList.contains("btn")) {
        el.classList.add("btn");
      }
      if (
        (el.classList.contains("date-nav-btn") || el.classList.contains("inventory-mini-btn")) &&
        !el.classList.contains("btn-sm")
      ) {
        el.classList.add("btn-sm");
      }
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
