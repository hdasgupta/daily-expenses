/**
 * @file backend/src/routes/swaggerRoutes.js
 * @description Express route definitions for Swagger UI and OpenAPI JSON spec.
 * @exports createSwaggerRouter
 */

import { Router } from "express";
import { buildOpenApiSpec } from "../config/openapiSpec.js";
import { SWAGGER_STYLES_PART_1 } from "./swagger/swaggerStylesPart1.js";
import { SWAGGER_STYLES_PART_2 } from "./swagger/swaggerStylesPart2.js";
import { SWAGGER_DYNAMIC_OPTIONS_SCRIPT } from "./swagger/swaggerDynamicOptionsScript.js";

function renderSwaggerHtml() {
  return `<!doctype html>
<html lang="en" data-theme="dark">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Daily Expenses API — Swagger UI</title>
    <link rel="icon" type="image/png" href="data:image/png;base64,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" />
    <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css" />
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link
      href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap"
      rel="stylesheet"
    />
    <style>
${SWAGGER_STYLES_PART_1}
${SWAGGER_STYLES_PART_2}
    </style>
  </head>
  <body>
    <header class="api-topbar">
      <div class="api-brand">
        <div class="api-brand-mark"><img src="data:image/png;base64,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" alt="Daily Expenses API logo" /></div>
        <div>
          <div class="api-brand-title">Daily Expenses API</div>
          <div class="api-brand-sub">West Bengal Forum for Mental Health · Interactive Explorer</div>
        </div>
      </div>
      <div class="api-topbar-actions">
        <span class="api-pill is-accent" id="auth-status-pill" style="display:none"></span>
        <button type="button" class="api-pill" id="refresh-options-btn" style="display:none" title="Reload dynamic dropdown options from API">Refresh Options</button>
        <span class="api-pill is-accent" id="endpoint-count">Loading endpoints…</span>
        <a class="api-pill" href="/api/openapi.json" target="_blank" rel="noopener">OpenAPI JSON</a>
        <button type="button" class="api-pill" id="theme-toggle" aria-label="Toggle theme">
          Light
        </button>
      </div>
    </header>
    <div id="swagger-ui"></div>
    <script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
    <script>
      (function () {
        var root = document.documentElement;
        var btn = document.getElementById("theme-toggle");
        var saved = localStorage.getItem("swagger-theme") || "dark";
        function applyTheme(t) {
          root.setAttribute("data-theme", t);
          btn.textContent = t === "dark" ? "Light" : "Dark";
          try {
            localStorage.setItem("swagger-theme", t);
          } catch (_) {}
        }
        applyTheme(saved);
        btn.addEventListener("click", function () {
          applyTheme(root.getAttribute("data-theme") === "dark" ? "light" : "dark");
        });

        var authPill = document.getElementById("auth-status-pill");
        function setAuthPill(text) {
          if (!authPill) return;
          if (text) {
            authPill.textContent = text;
            authPill.style.display = "inline-flex";
          } else {
            authPill.textContent = "";
            authPill.style.display = "none";
          }
        }

        function cleanJwtToken(raw) {
          var t = String(raw || "").trim();
          t = t.replace(/^['"]+|['"]+$/g, "").trim();
          if (/^Bearer\\s+/i.test(t)) {
            t = t.replace(/^Bearer\\s+/i, "").trim().replace(/^['"]+|['"]+$/g, "").trim();
          }
          return t;
        }

${SWAGGER_DYNAMIC_OPTIONS_SCRIPT}

        var refreshBtnEl = document.getElementById("refresh-options-btn");
        if (refreshBtnEl) {
          refreshBtnEl.addEventListener("click", function () {
            loadDynamicDropdowns(true);
          });
        }

        fetch("/api/openapi.json")
          .then(function (r) { return r.json(); })
          .then(function (spec) {
            baseSpec = spec;
            paramSourceIndex = buildParamSourceIndex(spec);
            var count = 0;
            Object.keys(spec.paths || {}).forEach(function (p) {
              count += Object.keys(spec.paths[p] || {}).length;
            });
            var el = document.getElementById("endpoint-count");
            if (el) el.textContent = count + " endpoints";
            if (getActiveSwaggerToken()) {
              setAuthPill("Authorized");
              loadDynamicDropdowns(false);
            }
          })
          .catch(function () {});

        window.ui = SwaggerUIBundle({
          url: "/api/openapi.json",
          dom_id: "#swagger-ui",
          deepLinking: true,
          filter: true,
          persistAuthorization: true,
          tryItOutEnabled: true,
          displayRequestDuration: true,
          docExpansion: "none",
          defaultModelsExpandDepth: 1,
          presets: [SwaggerUIBundle.presets.apis],
          onComplete: function () {
            if (getActiveSwaggerToken()) {
              setAuthPill("Authorized");
              loadDynamicDropdowns(false);
            }
          },
          requestInterceptor: function (req) {
            try {
              if (req && req.headers) {
                var headerKey = req.headers.Authorization
                  ? "Authorization"
                  : req.headers.authorization
                    ? "authorization"
                    : "";
                if (headerKey) {
                  var cleaned = cleanJwtToken(req.headers[headerKey]);
                  if (cleaned) {
                    req.headers[headerKey] = "Bearer " + cleaned;
                  }
                }
              }
            } catch (_) {}
            return req;
          },
          responseInterceptor: function (res) {
            try {
              var url = String((res && res.url) || "");
              var status = Number((res && res.status) || 0);
              if (status === 401 && url.indexOf("/auth/login") === -1) {
                setAuthPill("");
                return res;
              }
              if (status >= 200 && status < 300 && /\\/auth\\/login(\\?|$)/.test(url)) {
                var body = res.body;
                if ((!body || typeof body !== "object") && typeof res.text === "string") {
                  body = JSON.parse(res.text);
                }
                var token = cleanJwtToken(body && body.token);
                if (token && window.ui && typeof window.ui.preauthorizeApiKey === "function") {
                  window.ui.preauthorizeApiKey("bearerAuth", token);
                  var role = body && body.user && body.user.role ? String(body.user.role) : "";
                  setAuthPill(role ? "Authorized (" + role + ")" : "Authorized");
                  loadDynamicDropdowns(true);
                }
              }
            } catch (_) {}
            return res;
          },
        });
      })();
    </script>
  </body>
</html>`;
}

export function createSwaggerRouter(parentRouter) {
  const router = Router();

  router.get("/openapi.json", (req, res) => {
    const spec = buildOpenApiSpec(parentRouter, { serverUrl: "/api" });
    res.setHeader("Cache-Control", "no-store");
    return res.json(spec);
  });

  router.get("/docs", (req, res) => {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    return res.send(renderSwaggerHtml());
  });

  return router;
}
