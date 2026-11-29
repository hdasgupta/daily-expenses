function syncBootstrapTheme() {
  const root = document.documentElement;
  const isDark = root.classList.contains("dark");
  root.setAttribute("data-bs-theme", isDark ? "dark" : "light");
}

function safeGetOrCreate(Ctor, el, options) {
  if (!Ctor || !(el instanceof Element)) return null;
  try {
    return options !== undefined
      ? Ctor.getOrCreateInstance(el, options)
      : Ctor.getOrCreateInstance(el);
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
  const hasBsToggle = el.getAttribute("data-bs-toggle") === "tooltip";
  const title = el.getAttribute("title");
  if (!hasBsToggle && !title) return;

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
      { passive: true }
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
    for (const el of collect('[data-bs-toggle="tab"], [data-bs-toggle="pill"], [role="tab"], .inventory-tabs > button')) {
      safeGetOrCreate(bs.Tab, el);
    }
  }

  if (bs.Dropdown) {
    for (const el of collect('[data-bs-toggle="dropdown"], .dropdown-toggle')) {
      safeGetOrCreate(bs.Dropdown, el);
    }
  }

  if (bs.Collapse) {
    for (const el of collect('[data-bs-toggle="collapse"], .collapse')) {
      safeGetOrCreate(bs.Collapse, el, { toggle: false });
    }
  }

  if (bs.Modal) {
    for (const el of collect('.modal, [role="dialog"]')) {
      safeGetOrCreate(bs.Modal, el, { backdrop: false, keyboard: true });
    }
  }

  if (bs.Offcanvas) {
    for (const el of collect(".offcanvas")) {
      safeGetOrCreate(bs.Offcanvas, el, { backdrop: false });
    }
  }

  if (bs.Toast) {
    for (const el of collect(".toast, .toast-stack > *")) {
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
    for (const el of collect('[data-bs-toggle="tooltip"], [title]')) {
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

  const nodes = [rootNode, ...rootNode.querySelectorAll("*")];
  for (let i = 0; i < nodes.length; i += 1) {
    const el = nodes[i];
    for (let j = 0; j < ctors.length; j += 1) {
      safeDispose(ctors[j], el);
    }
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
  enhanceWithBootstrapJs(rootEl);

  let rafId = 0;
  const pendingRoots = new Set();
  const domObserver = new MutationObserver((mutations) => {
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
  });

  domObserver.observe(rootEl, { childList: true, subtree: true });
}
