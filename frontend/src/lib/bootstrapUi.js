function syncBootstrapTheme() {
  const root = document.documentElement;
  const isDark = root.classList.contains("dark");
  root.setAttribute("data-bs-theme", isDark ? "dark" : "light");
}

function enhanceWithBootstrapJs(rootNode) {
  if (!(rootNode instanceof Element)) return;
  const bs = typeof window !== "undefined" ? window.bootstrap : null;
  if (!bs || !bs.Tooltip) return;

  const tooltipEls = rootNode.querySelectorAll('[data-bs-toggle="tooltip"]');
  for (let i = 0; i < tooltipEls.length; i += 1) {
    const el = tooltipEls[i];
    if (!bs.Tooltip.getInstance(el)) {
      new bs.Tooltip(el);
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
          enhanceWithBootstrapJs(node);
        }
      });
    }
  });

  domObserver.observe(rootEl, { childList: true, subtree: true });
}
