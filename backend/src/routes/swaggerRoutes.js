/**
 * @file backend/src/routes/swaggerRoutes.js
 * @description Serves the live OpenAPI 3.0 JSON spec (/api/openapi.json) and interactive
 * Swagger UI (/api/docs) with zero additional npm dependencies.
 * @exports createSwaggerRouter
 */

import { Router } from "express";
import { buildOpenApiSpec } from "../config/openapiSpec.js";

function renderSwaggerHtml() {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Daily Expenses API — Swagger UI</title>
    <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css" />
    <style>
      body { margin: 0; background: #fafafa; }
    </style>
  </head>
  <body>
    <div id="swagger-ui"></div>
    <script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
    <script>
      window.ui = SwaggerUIBundle({
        url: "/api/openapi.json",
        dom_id: "#swagger-ui",
        deepLinking: true,
        filter: true,
        persistAuthorization: true,
        docExpansion: "none",
        presets: [SwaggerUIBundle.presets.apis],
      });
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
