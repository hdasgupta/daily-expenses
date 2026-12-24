/**
 * @file frontend/src/main.jsx
 * @description Source module for Main.
 */

if (typeof window !== "undefined") {
  try {
    if (window.localStorage.getItem("ui:animations_enabled") === "false") {
      document.documentElement.classList.add("no-animations");
    }
    if (window.localStorage.getItem("ui:collapsible_enabled") === "false") {
      document.documentElement.classList.add("no-collapsible");
    }
    const savedPreset = window.localStorage.getItem("ui:theme_preset");
    if (savedPreset) {
      document.documentElement.dataset.theme = savedPreset;
      const isDark = savedPreset.startsWith("dark-") || savedPreset === "holiday-night";
      const isHoliday = savedPreset.startsWith("holiday-");
      document.documentElement.classList.toggle("dark", isDark);
      document.documentElement.classList.toggle("holiday-theme", isHoliday);
    }
  } catch {
    // ignore storage errors
  }
}
if (typeof window !== "undefined" && window.__deBoot) window.__deBoot("main.jsx evaluated");
import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";
import { reportClientError } from "./lib/clientErrorReporter";
import { initBootstrapReactBridge } from "./lib/bootstrapUi";

class AppErrorBoundary extends React.Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, errorInfo) {
    console.error("Root rendering error", error, errorInfo);
    const msg = String(error?.message || error || "").toLowerCase();
    if (
      (msg.includes("dynamically imported module") ||
        msg.includes("importing a module script failed") ||
        msg.includes("loading chunk")) &&
      typeof window !== "undefined"
    ) {
      try {
        const key = "daily-expenses:root-chunk-reload-at";
        const last = Number(sessionStorage.getItem(key) || 0);
        if (!last || Date.now() - last > 10000) {
          sessionStorage.setItem(key, String(Date.now()));
          window.location.reload();
          return;
        }
      } catch {}
    }
    void reportClientError({
      category: "frontend-root-error",
      error,
      stack: `${error?.stack || ""}\n${errorInfo?.componentStack || ""}`,
      path: typeof window !== "undefined" ? window.location.pathname : "",
    });
  }

  render() {
    if (!this.state.error) return this.props.children;
    const msg = this.state.error?.message || String(this.state.error);
    return (
      <div
        style={{
          padding: "24px",
          maxWidth: "640px",
          margin: "40px auto",
          fontFamily: "system-ui, sans-serif",
        }}
      >
        <div className="card" style={{ padding: "20px" }}>
          <h2>Unable to load page</h2>
          <p>{msg}</p>
          <div className="form-actions" style={{ marginTop: "16px", display: "flex", gap: "10px" }}>
            <button className="primary" type="button" onClick={() => window.location.reload()}>
              Reload
            </button>
            <button
              className="secondary"
              type="button"
              onClick={() => {
                try {
                  sessionStorage.clear();
                } catch {}
                window.location.href = "/";
              }}
            >
              Reset &amp; Home
            </button>
          </div>
        </div>
      </div>
    );
  }
}

window.addEventListener(
  "error",
  (e) =>
    void reportClientError({
      category: "frontend-global-error",
      error: e.error,
      message: e.message,
      stack: e.error?.stack,
      path: window.location.pathname,
    }),
);
window.addEventListener("unhandledrejection", (e) => {
  const r =
    e.reason instanceof Error
      ? e.reason
      : new Error(String(e.reason ?? "Unhandled promise rejection"));
  void reportClientError({
    category: "frontend-unhandled-rejection",
    error: r,
    path: window.location.pathname,
  });
});
window.addEventListener("vite:preloadError", (event) => {
  try {
    const k = "daily-expenses:vite-preload-reload";
    const last = Number(sessionStorage.getItem(k) || 0);
    if (!last || Date.now() - last > 10000) {
      event.preventDefault();
      sessionStorage.setItem(k, String(Date.now()));
      const url = new URL(window.location.href);
      url.searchParams.set("_v", String(Date.now()));
      window.location.replace(url.toString());
    }
  } catch {
    // Let lazyWithRetry / RouteErrorBoundary handle it cleanly
  }
});
if (typeof window !== "undefined" && window.__deBoot) window.__deBoot("calling createRoot");
initBootstrapReactBridge();
createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </React.StrictMode>,
);
if (typeof window !== "undefined" && typeof window.__deHideSplash === "function") {
  window.requestAnimationFrame(() => {
    window.setTimeout(() => window.__deHideSplash(), 280);
  });
}
