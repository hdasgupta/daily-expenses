/**
 * @file backend/src/config/openapiSpec.js
 * @description Dynamically builds an OpenAPI 3.0.3 specification from the Express router stack
 * with bearer JWT authentication, logical grouping tags, and request schemas for key endpoints.
 * @exports buildOpenApiSpec
 */

import { DYNAMIC_OPTION_SOURCES, REQUEST_BODY_SCHEMAS } from "./openapiEnumsAndSources.js";
import { buildPathParamSpec, getRouteQueryParams } from "./openapiParamsCatalog.js";

const TAG_RULES = [
  { prefix: "/health", tag: "Health & Scheduler" },
  { prefix: "/scheduler", tag: "Health & Scheduler" },
  { prefix: "/auth", tag: "Auth & Account" },
  { prefix: "/me", tag: "Auth & Account" },
  { prefix: "/pagination", tag: "Auth & Account" },
  { prefix: "/admin/database", tag: "Admin Database Backup & Restore" },
  { prefix: "/users", tag: "Users & Roles" },
  { prefix: "/roles", tag: "Users & Roles" },
  { prefix: "/expenses", tag: "Expenses" },
  { prefix: "/inventory", tag: "Inventory" },
  { prefix: "/marketing-list", tag: "Marketing List" },
  { prefix: "/marketing-locations", tag: "Marketing Locations" },
  { prefix: "/diet-chart", tag: "Diet Chart & Recipes" },
  { prefix: "/food-chart", tag: "Diet Chart & Recipes" },
  { prefix: "/recipes", tag: "Diet Chart & Recipes" },
  { prefix: "/recipe-master", tag: "Diet Chart & Recipes" },
  { prefix: "/reports", tag: "Reports & Analytics" },
  { prefix: "/report-selections", tag: "Reports & Analytics" },
  { prefix: "/dashboard", tag: "Reports & Analytics" },
  { prefix: "/price-trend", tag: "Reports & Analytics" },
  { prefix: "/order-frequency", tag: "Reports & Analytics" },
  { prefix: "/recipe-frequency", tag: "Reports & Analytics" },
  { prefix: "/weekly-recipe-cost", tag: "Reports & Analytics" },
  { prefix: "/job-status", tag: "Jobs & Scheduled Reports" },
  { prefix: "/scheduled-reports", tag: "Jobs & Scheduled Reports" },
  { prefix: "/survivors", tag: "Master Data" },
  { prefix: "/categories", tag: "Master Data" },
  { prefix: "/items", tag: "Master Data" },
  { prefix: "/units", tag: "Master Data" },
  { prefix: "/holidays", tag: "Master Data" },
  { prefix: "/meta", tag: "Master Data" },
  { prefix: "/pincode", tag: "Master Data" },
  { prefix: "/ingredient-mappings", tag: "Master Data" },
  { prefix: "/item-equivalences", tag: "Master Data" },
];

const PUBLIC_PATHS = new Set([
  "/health",
  "/health/ready",
  "/scheduler/tick",
  "/auth/login",
  "/auth/request-reset",
  "/auth/reset-password",
  "/marketing-list/send-email",
  "/openapi.json",
  "/docs",
]);

const REQUEST_BODY_OVERRIDES = {
  "POST /auth/login": {
    required: true,
    content: {
      "application/json": {
        schema: {
          type: "object",
          required: ["email", "password"],
          properties: {
            email: { type: "string", format: "email", example: "admin@example.com" },
            password: { type: "string", format: "password", example: "your-password" },
          },
        },
      },
    },
  },
  "PUT /admin/database/reset-pin": {
    required: true,
    content: {
      "application/json": {
        schema: {
          type: "object",
          required: ["newPin"],
          properties: {
            currentPin: {
              type: "string",
              pattern: "^\\d{4}$",
              description: "Required when changing an existing PIN",
            },
            newPin: { type: "string", pattern: "^\\d{4}$" },
          },
        },
      },
    },
  },
  "POST /admin/database/clean": {
    required: true,
    content: {
      "application/json": {
        schema: {
          type: "object",
          required: ["resetPin"],
          properties: {
            resetPin: { type: "string", pattern: "^\\d{4}$" },
          },
        },
      },
    },
  },
  "POST /admin/database/restore": {
    required: true,
    content: {
      "multipart/form-data": {
        schema: {
          type: "object",
          required: ["file"],
          properties: {
            file: { type: "string", format: "binary", description: "Backup ZIP archive" },
          },
        },
      },
    },
  },
};

function resolveTag(apiPath) {
  for (const rule of TAG_RULES) {
    if (apiPath === rule.prefix || apiPath.startsWith(`${rule.prefix}/`)) {
      return rule.tag;
    }
  }
  return "General";
}

function toOpenApiPath(expressPath) {
  return String(expressPath || "/").replace(/:([A-Za-z0-9_]+)/g, "{$1}");
}

function extractPathParams(openApiPath) {
  const params = [];
  const re = /\{([A-Za-z0-9_]+)\}/g;
  let match;
  while ((match = re.exec(openApiPath)) !== null) {
    params.push(buildPathParamSpec(match[1], openApiPath));
  }
  return params;
}

function collectRoutesFromStack(stack, prefix = "", out = []) {
  if (!Array.isArray(stack)) return out;
  for (const layer of stack) {
    if (layer?.route?.path) {
      const routePaths = Array.isArray(layer.route.path) ? layer.route.path : [layer.route.path];
      const methods = Object.keys(layer.route.methods || {}).filter((m) => layer.route.methods[m]);
      for (const rp of routePaths) {
        const full = `${prefix}${rp === "/" ? "" : rp}` || "/";
        for (const method of methods) {
          out.push({ method: method.toLowerCase(), path: full });
        }
      }
    } else if (Array.isArray(layer?.handle?.stack)) {
      collectRoutesFromStack(layer.handle.stack, prefix, out);
    }
  }
  return out;
}

export function buildOpenApiSpec(router, { serverUrl = "/api" } = {}) {
  const rawRoutes = collectRoutesFromStack(router?.stack);
  const paths = {};
  const seen = new Set();

  for (const route of rawRoutes) {
    if (route.path === "/docs" || route.path === "/openapi.json") continue;
    const openApiPath = toOpenApiPath(route.path);
    const key = `${route.method.toUpperCase()} ${openApiPath}`;
    if (seen.has(key)) continue;
    seen.add(key);

    if (!paths[openApiPath]) paths[openApiPath] = {};

    const op = {
      tags: [resolveTag(openApiPath)],
      summary: `${route.method.toUpperCase()} ${openApiPath}`,
      responses: {
        200: { description: "Successful response" },
        400: { description: "Bad request / validation error" },
        401: { description: "Authentication required" },
        403: { description: "Forbidden / insufficient role or permission" },
        500: { description: "Internal server error" },
      },
    };

    const params = [
      ...extractPathParams(openApiPath),
      ...getRouteQueryParams(route.method, openApiPath),
    ];
    if (params.length > 0) {
      op.parameters = params;
    }

    if (!PUBLIC_PATHS.has(openApiPath)) {
      op.security = [{ bearerAuth: [] }];
    }

    if (REQUEST_BODY_OVERRIDES[key]) {
      op.requestBody = REQUEST_BODY_OVERRIDES[key];
    } else if (REQUEST_BODY_SCHEMAS[key]) {
      op.requestBody = REQUEST_BODY_SCHEMAS[key];
    } else if (["post", "put", "patch"].includes(route.method)) {
      op.requestBody = {
        content: {
          "application/json": {
            schema: { type: "object", additionalProperties: true },
          },
        },
      };
    }

    paths[openApiPath][route.method] = op;
  }

  const guaranteedRoutes = [
    { method: "post", path: "/auth/login" },
    { method: "post", path: "/auth/request-reset" },
    { method: "post", path: "/auth/reset-password" },
    { method: "get", path: "/me" },
    { method: "get", path: "/health" },
    { method: "get", path: "/health/ready" },
  ];
  for (const route of guaranteedRoutes) {
    const key = `${route.method.toUpperCase()} ${route.path}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (!paths[route.path]) paths[route.path] = {};
    const op = {
      tags: [resolveTag(route.path)],
      summary: `${route.method.toUpperCase()} ${route.path}`,
      responses: {
        200: { description: "Successful response" },
        400: { description: "Bad request / validation error" },
        401: { description: "Invalid credentials or token" },
      },
    };
    if (!PUBLIC_PATHS.has(route.path)) {
      op.security = [{ bearerAuth: [] }];
    }
    if (REQUEST_BODY_OVERRIDES[key]) {
      op.requestBody = REQUEST_BODY_OVERRIDES[key];
    } else if (["post", "put", "patch"].includes(route.method)) {
      op.requestBody = {
        content: {
          "application/json": {
            schema: { type: "object", additionalProperties: true },
          },
        },
      };
    }
    paths[route.path][route.method] = op;
  }

  return {
    openapi: "3.0.3",
    info: {
      title: "Daily Expenses API",
      version: "2.0.0",
      description:
        "Interactive OpenAPI specification dynamically generated from all registered Express routes. Use Authorize to attach a JWT Bearer token from POST /auth/login.",
    },
    servers: [{ url: serverUrl, description: "API Base Path" }],
    tags: [
      { name: "Auth & Account", description: "Login, password reset, and current user session" },
      { name: "Health & Scheduler", description: "Server readiness and scheduler tick endpoints" },
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: "http",
          scheme: "bearer",
          bearerFormat: "JWT",
          description:
            "Paste the raw JWT token from POST /auth/login (no quotes or 'Bearer ' prefix required).",
        },
      },
    },
    "x-dynamic-option-sources": DYNAMIC_OPTION_SOURCES,
    paths,
  };
}
