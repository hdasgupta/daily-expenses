/**
 * @file frontend/src/lib/bootstrapUi.js
 * @description Frontend helper library for Bootstrap Ui.
 * @exports initBootstrapReactBridge
 */

function syncBootstrapTheme() {
  try {
    const root = document.documentElement;
    if (!root) return;
    const isDark = root.classList.contains("dark");
    root.setAttribute("data-bs-theme", isDark ? "dark" : "light");
  } catch {
    // ignore theme sync errors
  }
}

function safeGetOrCreate(Ctor, el, options) {
  if (!Ctor || !(el instanceof Element) || el.dataset.bsBound === "1") return null;
  try {
    const inst =
      options !== undefined ? Ctor.getOrCreateInstance(el, options) : Ctor.getOrCreateInstance(el);
    if (inst) {
      el.dataset.bsBound = "1";
    }
    return inst;
  } catch {
    return null;
  }
}

function safeDispose(Ctor, el) {
  if (!Ctor || !(el instanceof Element)) return;
  try {
    const inst = Ctor.getInstance(el);
    if (inst && typeof inst.dispose === "function") {
      inst.dispose();
    }
  } catch {
    // ignore cleanup errors on detached nodes
  }
}

function bindTooltip(bs, el) {
  if (!bs.Tooltip || !(el instanceof Element)) return;
  if (el.hasAttribute("data-bs-no-tooltip")) return;
  if (el.getAttribute("data-bs-toggle") !== "tooltip") return;

  const inst = safeGetOrCreate(bs.Tooltip, el, {
    trigger: "hover",
    container: "body",
  });
  if (inst && !el.dataset.bsTooltipBound) {
    el.dataset.bsTooltipBound = "1";
    el.addEventListener(
      "pointerdown",
      () => {
        try {
          bs.Tooltip.getInstance(el)?.hide();
        } catch {
          // ignore
        }
      },
      { passive: true },
    );
  }
}

function enhanceWithBootstrapJs(rootNode) {
  if (!(rootNode instanceof Element)) return;
  const bs = typeof window !== "undefined" ? window.bootstrap : null;
  if (!bs) return;

  const collect = (selector) => {
    const list = [];
    if (rootNode.matches && rootNode.matches(selector)) {
      list.push(rootNode);
    }
    const found = rootNode.querySelectorAll(selector);
    for (let i = 0; i < found.length; i += 1) {
      list.push(found[i]);
    }
    return list;
  };

  if (bs.Button) {
    for (const el of collect('button, [role="button"], .btn')) {
      safeGetOrCreate(bs.Button, el);
    }
  }

  if (bs.Tab) {
    for (const el of collect('[data-bs-toggle="tab"], [data-bs-toggle="pill"], [role="tab"]')) {
      safeGetOrCreate(bs.Tab, el);
    }
  }

  if (bs.Dropdown) {
    for (const el of collect('[data-bs-toggle="dropdown"], .dropdown-toggle')) {
      safeGetOrCreate(bs.Dropdown, el);
    }
  }

  if (bs.Collapse) {
    for (const el of collect('[data-bs-toggle="collapse"]')) {
      safeGetOrCreate(bs.Collapse, el, { toggle: false });
    }
  }

  if (bs.Modal) {
    for (const el of collect(".modal[data-bs-backdrop]")) {
      safeGetOrCreate(bs.Modal, el, { backdrop: false, keyboard: true });
    }
  }

  if (bs.Offcanvas) {
    for (const el of collect(".offcanvas")) {
      safeGetOrCreate(bs.Offcanvas, el, { backdrop: false });
    }
  }

  if (bs.Toast) {
    for (const el of collect(".toast")) {
      safeGetOrCreate(bs.Toast, el, { autohide: false });
    }
  }

  if (bs.Alert) {
    for (const el of collect(".alert")) {
      safeGetOrCreate(bs.Alert, el);
    }
  }

  if (bs.Popover) {
    for (const el of collect('[data-bs-toggle="popover"]')) {
      safeGetOrCreate(bs.Popover, el, { container: "body" });
    }
  }

  if (bs.Tooltip) {
    for (const el of collect('[data-bs-toggle="tooltip"]')) {
      bindTooltip(bs, el);
    }
  }
}

function disposeBootstrapJs(rootNode) {
  if (!(rootNode instanceof Element)) return;
  const bs = typeof window !== "undefined" ? window.bootstrap : null;
  if (!bs) return;

  const ctors = [
    bs.Tooltip,
    bs.Popover,
    bs.Button,
    bs.Tab,
    bs.Dropdown,
    bs.Collapse,
    bs.Modal,
    bs.Offcanvas,
    bs.Toast,
    bs.Alert,
  ].filter(Boolean);

  const boundNodes = [];
  if (rootNode.dataset?.bsBound === "1") {
    boundNodes.push(rootNode);
  }
  const found = rootNode.querySelectorAll('[data-bs-bound="1"]');
  for (let i = 0; i < found.length; i += 1) {
    boundNodes.push(found[i]);
  }

  for (let i = 0; i < boundNodes.length; i += 1) {
    const el = boundNodes[i];
    for (let j = 0; j < ctors.length; j += 1) {
      safeDispose(ctors[j], el);
    }
  }
}

export function initBootstrapReactBridge() {
  try {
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
    if (!rootEl) return;

    enhanceWithBootstrapJs(rootEl);

    let rafId = 0;
    const pendingRoots = new Set();
    const domObserver = new MutationObserver((mutations) => {
      try {
        for (const m of mutations) {
          for (const node of m.removedNodes) {
            if (node instanceof Element) disposeBootstrapJs(node);
          }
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
              if (node.isConnected) enhanceWithBootstrapJs(node);
            }
          });
        }
      } catch {
        // never let observer errors interrupt React rendering
      }
    });

    domObserver.observe(rootEl, { childList: true, subtree: true });
  } catch {
    // never block React root mount
  }
}
