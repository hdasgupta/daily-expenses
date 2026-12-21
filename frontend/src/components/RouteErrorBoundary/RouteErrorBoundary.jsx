/**
 * @file frontend/src/components/RouteErrorBoundary/RouteErrorBoundary.jsx
 * @description Shared React UI component for Route Error Boundary.
 * @exports RouteErrorBoundary
 */

import React from "react";
import { reportClientError } from "../../lib/clientErrorReporter";

function isChunkError(error) {
  const msg = String(error?.message || error || "").toLowerCase();
  return (
    msg.includes("failed to fetch dynamically imported module") ||
    msg.includes("importing a module script failed") ||
    msg.includes("error loading dynamically imported module") ||
    msg.includes("loading chunk")
  );
}

export default class RouteErrorBoundary extends React.Component {
  state = { error: null, errorInfo: null };
  static getDerivedStateFromError(error) {
    return { error };
  }
  componentDidCatch(error, errorInfo) {
    console.error("Route rendering error", error, errorInfo);
    if (isChunkError(error)) {
      try {
        const k = "daily-expenses:chunk-reload-at";
        const last = Number(sessionStorage.getItem(k) || 0);
        if (!last || Date.now() - last > 60000) {
          sessionStorage.setItem(k, String(Date.now()));
          this.handleReload();
          return;
        }
      } catch {
        // fall through to show Reload button
      }
      this.setState({ errorInfo });
      return;
    }
    this.setState({ errorInfo });
    void reportClientError({
      category: "frontend-render-error",
      error,
      stack: `${error?.stack || ""}
${errorInfo?.componentStack || ""}`,
    });
  }
  handleReload = () => {
    try {
      try {
        sessionStorage.removeItem("daily-expenses:chunk-reload-at");
        sessionStorage.removeItem("daily-expenses:reb-chunk-reload");
      } catch {
        // Ignore storage errors
      }
      if (typeof caches !== "undefined" && caches?.keys) {
        void caches
          .keys()
          .then((keys) => Promise.all(keys.map((k) => caches.delete(k).catch(() => {}))))
          .catch(() => {});
      }
      const url = new URL(window.location.href);
      url.searchParams.set("_v", String(Date.now()));
      window.location.replace(url.toString());
    } catch {
      window.location.reload();
    }
  };
  handleReturnHome = () => {
    window.history.replaceState({}, "", "/");
    window.dispatchEvent(new PopStateEvent("popstate"));
  };
  render() {
    if (!this.state.error) return this.props.children;
    const chunkErr = isChunkError(this.state.error);
    const msg = chunkErr
      ? "A new version of the app was deployed. Tap Reload to load the latest page."
      : this.state.error?.message || String(this.state.error);
    const stack = chunkErr
      ? this.state.error?.message || String(this.state.error || "")
      : this.state.errorInfo?.componentStack || "";
    return (
      <div className="card">
        <h2>{chunkErr ? "App updated" : "Page error"}</h2>
        <p>{msg}</p>
        {stack ? (
          <details>
            <summary>Technical details</summary>
            <pre
              style={{
                whiteSpace: "pre-wrap",
                overflowWrap: "anywhere",
                fontSize: "12px",
                marginTop: "12px",
              }}
            >
              {stack}
            </pre>
          </details>
        ) : null}
        <div className="form-actions">
          <button className="primary" type="button" onClick={this.handleReload}>
            Reload
          </button>
          <button className="secondary" type="button" onClick={this.handleReturnHome}>
            Return home
          </button>
        </div>
      </div>
    );
  }
}
