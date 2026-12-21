/**
 * @file backend/src/routes/swaggerRoutes.js
 * @description Serves the live OpenAPI 3.0 JSON spec (/api/openapi.json) and a custom-themed,
 * mobile-friendly Swagger UI (/api/docs) with Dark/Light mode toggle matching Daily Expenses.
 * @exports createSwaggerRouter
 */

import { Router } from "express";
import { buildOpenApiSpec } from "../config/openapiSpec.js";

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
      :root {
        --bg: #081a21;
        --bg-elevated: #0d2630;
        --bg-card: #102e3a;
        --bg-input: #0a2028;
        --border: rgba(148, 210, 224, 0.16);
        --border-strong: rgba(56, 189, 248, 0.42);
        --text: #e6f4f7;
        --muted: #8fb4bf;
        --primary: #2dd4bf;
        --primary-soft: rgba(45, 212, 191, 0.14);
        --shadow: 0 12px 32px rgba(0, 0, 0, 0.35);
      }

      html[data-theme="light"] {
        --bg: #f4f8fa;
        --bg-elevated: #ffffff;
        --bg-card: #ffffff;
        --bg-input: #f8fbfc;
        --border: rgba(15, 52, 67, 0.14);
        --border-strong: rgba(13, 148, 136, 0.42);
        --text: #0f2e39;
        --muted: #4b6d78;
        --primary: #0d9488;
        --primary-soft: rgba(13, 148, 136, 0.1);
        --shadow: 0 8px 24px rgba(15, 46, 57, 0.08);
      }

      * {
        box-sizing: border-box;
      }

      body {
        margin: 0;
        background:
          radial-gradient(circle at 12% 0%, rgba(45, 212, 191, 0.12), transparent 36%),
          radial-gradient(circle at 88% 8%, rgba(56, 189, 248, 0.1), transparent 32%),
          var(--bg);
        color: var(--text);
        font-family: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        min-height: 100vh;
      }

      .api-topbar {
        position: sticky;
        top: 0;
        z-index: 50;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        flex-wrap: wrap;
        padding: 12px 20px;
        background: color-mix(in srgb, var(--bg-elevated) 88%, transparent);
        backdrop-filter: blur(12px);
        -webkit-backdrop-filter: blur(12px);
        border-bottom: 1px solid var(--border);
      }

      .api-brand {
        display: flex;
        align-items: center;
        gap: 10px;
      }

      .api-brand-mark {
        width: 36px;
        height: 36px;
        border-radius: 10px;
        background: #000000;
        border: 1px solid var(--border);
        display: grid;
        place-items: center;
        overflow: hidden;
        padding: 3px;
        box-shadow: 0 4px 14px rgba(45, 212, 191, 0.2);
      }

      .api-brand-mark img {
        width: 100%;
        height: 100%;
        object-fit: contain;
        display: block;
      }

      .api-brand-title {
        font-size: 15px;
        font-weight: 700;
        letter-spacing: -0.01em;
        color: var(--text);
        line-height: 1.2;
      }

      .api-brand-sub {
        font-size: 11px;
        color: var(--muted);
      }

      .api-topbar-actions {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
      }

      .api-pill {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 5px 11px;
        border-radius: 999px;
        font-size: 12px;
        font-weight: 600;
        border: 1px solid var(--border);
        background: var(--bg-card);
        color: var(--muted);
        text-decoration: none;
        cursor: pointer;
        transition: border-color 0.15s ease, color 0.15s ease, background 0.15s ease;
      }

      .api-pill:hover {
        border-color: var(--border-strong);
        color: var(--text);
      }

      .api-pill.is-accent {
        color: var(--primary);
        background: var(--primary-soft);
        border-color: rgba(45, 212, 191, 0.32);
      }

      #swagger-ui {
        max-width: 1180px;
        margin: 0 auto;
        padding: 18px 16px 64px;
      }

      /* Core typography & background resets */
      .swagger-ui,
      .swagger-ui .info .title,
      .swagger-ui .info p,
      .swagger-ui .info li,
      .swagger-ui .opblock-tag,
      .swagger-ui .opblock .opblock-summary-path,
      .swagger-ui .opblock .opblock-summary-description,
      .swagger-ui label,
      .swagger-ui table thead tr th,
      .swagger-ui table thead tr td,
      .swagger-ui .parameter__name,
      .swagger-ui .parameter__type,
      .swagger-ui .response-col_status,
      .swagger-ui .response-col_description,
      .swagger-ui .responses-inner h4,
      .swagger-ui .responses-inner h5,
      .swagger-ui .tab li button.tablinks,
      .swagger-ui .model-title,
      .swagger-ui .model,
      .swagger-ui .dialog-ux .modal-ux-header h3,
      .swagger-ui .dialog-ux .modal-ux-content p,
      .swagger-ui .dialog-ux .modal-ux-content label {
        color: var(--text) !important;
        font-family: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif !important;
      }

      .swagger-ui .info {
        margin: 14px 0 22px;
        padding: 20px 22px;
        border-radius: 16px;
        background: var(--bg-card);
        border: 1px solid var(--border);
        box-shadow: var(--shadow);
      }

      .swagger-ui .info .title {
        font-size: 24px;
        font-weight: 700;
        display: flex;
        align-items: center;
        gap: 10px;
        flex-wrap: wrap;
      }

      .swagger-ui .info .title small {
        background: var(--primary-soft) !important;
        color: var(--primary) !important;
        border: 1px solid rgba(45, 212, 191, 0.35);
        border-radius: 999px;
        padding: 3px 10px;
        font-size: 11px;
        top: 0;
      }

      .swagger-ui .info .title small.version-stamp {
        background: rgba(56, 189, 248, 0.14) !important;
        color: #38bdf8 !important;
        border-color: rgba(56, 189, 248, 0.35);
      }

      .swagger-ui .info p {
        color: var(--muted) !important;
        font-size: 13.5px;
        line-height: 1.55;
        margin: 10px 0 0;
      }

      /* Scheme + Authorize bar */
      .swagger-ui .scheme-container {
        background: var(--bg-card);
        border: 1px solid var(--border);
        border-radius: 14px;
        padding: 14px 18px;
        margin-bottom: 18px;
        box-shadow: none;
      }

      .swagger-ui .servers > label select {
        background: var(--bg-input);
        color: var(--text);
        border: 1px solid var(--border);
        border-radius: 10px;
        padding: 7px 12px;
      }

      .swagger-ui .btn.authorize {
        border-radius: 10px;
        border-color: var(--primary);
        color: var(--primary);
        background: var(--primary-soft);
        font-weight: 600;
        padding: 7px 16px;
        box-shadow: none;
      }

      .swagger-ui .btn.authorize svg {
        fill: var(--primary);
      }

      /* Search / Filter box */
      .swagger-ui .filter .operation-filter-input {
        background: var(--bg-card);
        color: var(--text);
        border: 1px solid var(--border);
        border-radius: 12px;
        padding: 10px 14px;
        font-size: 13.5px;
        margin: 6px 0 18px;
        transition: border-color 0.15s ease;
      }

      .swagger-ui .filter .operation-filter-input:focus {
        outline: none;
        border-color: var(--primary);
      }

      /* Tag section headers */
      .swagger-ui .opblock-tag-section {
        margin-bottom: 14px;
      }

      .swagger-ui .opblock-tag {
        border-bottom: 1px solid var(--border);
        padding: 12px 14px;
        font-size: 16px;
        font-weight: 700;
        border-radius: 12px;
        transition: background 0.15s ease;
      }

      .swagger-ui .opblock-tag:hover {
        background: var(--bg-elevated);
      }

      .swagger-ui .opblock-tag small {
        color: var(--muted) !important;
        font-size: 12px;
        font-weight: 400;
      }

      .swagger-ui svg.arrow,
      .swagger-ui .expand-operation svg,
      .swagger-ui .authorization__btn svg {
        fill: var(--muted) !important;
      }

      /* Operation cards */
      .swagger-ui .opblock {
        border-radius: 12px;
        border: 1px solid var(--border);
        background: var(--bg-card);
        box-shadow: none;
        margin: 0 0 10px;
        overflow: hidden;
      }

      .swagger-ui .opblock .opblock-summary {
        border: none;
        padding: 8px 12px;
      }

      .swagger-ui .opblock .opblock-summary-method {
        border-radius: 8px;
        min-width: 70px;
        font-size: 11.5px;
        font-weight: 700;
        letter-spacing: 0.03em;
        text-shadow: none;
      }

      .swagger-ui .opblock .opblock-summary-path {
        font-family: "JetBrains Mono", monospace !important;
        font-size: 13px;
        font-weight: 500;
      }

      .swagger-ui .opblock .opblock-summary-description {
        color: var(--muted) !important;
        font-size: 12px;
      }

      .swagger-ui .opblock.opblock-get { border-color: rgba(56, 189, 248, 0.32); background: rgba(56, 189, 248, 0.06); }
      .swagger-ui .opblock.opblock-get .opblock-summary-method { background: #0284c7; }
      .swagger-ui .opblock.opblock-post { border-color: rgba(16, 185, 129, 0.34); background: rgba(16, 185, 129, 0.06); }
      .swagger-ui .opblock.opblock-post .opblock-summary-method { background: #059669; }
      .swagger-ui .opblock.opblock-put { border-color: rgba(245, 158, 11, 0.36); background: rgba(245, 158, 11, 0.06); }
      .swagger-ui .opblock.opblock-put .opblock-summary-method { background: #d97706; }
      .swagger-ui .opblock.opblock-patch { border-color: rgba(167, 139, 250, 0.36); background: rgba(167, 139, 250, 0.06); }
      .swagger-ui .opblock.opblock-patch .opblock-summary-method { background: #7c3aed; }
      .swagger-ui .opblock.opblock-delete { border-color: rgba(244, 63, 94, 0.36); background: rgba(244, 63, 94, 0.06); }
      .swagger-ui .opblock.opblock-delete .opblock-summary-method { background: #e11d48; }

      .swagger-ui .opblock-body {
        background: var(--bg-elevated);
        border-top: 1px solid var(--border);
      }

      .swagger-ui .opblock .opblock-section-header,
      .swagger-ui .opblock-section-header {
        background: var(--bg-card) !important;
        box-shadow: none !important;
        border-bottom: 1px solid var(--border) !important;
      }

      .swagger-ui .opblock .opblock-section-header h4,
      .swagger-ui .opblock-section-header h4,
      .swagger-ui .opblock .opblock-section-header .tab-header .tab-item h4 span {
        color: var(--text) !important;
      }

      .swagger-ui .opblock .opblock-summary .authorization__btn svg,
      .swagger-ui .opblock .opblock-summary .authorization__btn.unlocked svg {
        fill: var(--muted) !important;
        opacity: 0.9 !important;
      }

      .swagger-ui .opblock .opblock-summary .authorization__btn.locked svg {
        fill: var(--primary) !important;
        opacity: 1 !important;
      }

      /* Inputs & code blocks */
      .swagger-ui input[type="text"],
      .swagger-ui input[type="password"],
      .swagger-ui input[type="search"],
      .swagger-ui input[type="email"],
      .swagger-ui input[type="file"],
      .swagger-ui textarea,
      .swagger-ui select {
        background: var(--bg-input) !important;
        color: var(--text) !important;
        border: 1px solid var(--border) !important;
        border-radius: 9px !important;
      }

      .swagger-ui .body-param__text,
      .swagger-ui .microlight {
        background: #06141a !important;
        color: #d8eef4 !important;
        border: 1px solid var(--border);
        border-radius: 10px !important;
        font-family: "JetBrains Mono", monospace !important;
        font-size: 12.5px !important;
        padding: 12px !important;
      }

      .swagger-ui .btn {
        border-radius: 9px;
        box-shadow: none;
        font-weight: 600;
      }

      .swagger-ui .btn.execute {
        background: linear-gradient(135deg, #2dd4bf, #0284c7);
        border: none;
        color: #042029;
      }

      .swagger-ui .btn.try-out__btn {
        border-color: var(--border-strong);
        color: var(--text);
      }

      .swagger-ui .btn.cancel {
        border-color: rgba(244, 63, 94, 0.5);
        color: #fb7185;
      }

      /* Authorize modal */
      .swagger-ui .dialog-ux .modal-ux {
        background: var(--bg-elevated);
        border: 1px solid var(--border);
        border-radius: 16px;
        box-shadow: var(--shadow);
      }

      .swagger-ui .dialog-ux .modal-ux-header {
        border-bottom: 1px solid var(--border);
      }

      .swagger-ui .dialog-ux .modal-ux-content .auth-btn-wrapper .btn-done {
        border-color: var(--border);
        color: var(--text);
      }

      .swagger-ui .copy-to-clipboard {
        background: var(--bg-card);
        border: 1px solid var(--border);
        border-radius: 6px;
      }

      /* Comprehensive contrast overrides for dark & light modes */
      .swagger-ui .info .base-url,
      .swagger-ui .info a,
      .swagger-ui .servers-title,
      .swagger-ui .computed-url,
      .swagger-ui .opblock-description-wrapper p,
      .swagger-ui .opblock-external-docs-wrapper p,
      .swagger-ui .opblock-title_normal p,
      .swagger-ui .opblock-description-wrapper h4,
      .swagger-ui .opblock-body h4,
      .swagger-ui .opblock-body h5,
      .swagger-ui .renderedMarkdown,
      .swagger-ui .renderedMarkdown p,
      .swagger-ui .renderedMarkdown li,
      .swagger-ui .markdown p,
      .swagger-ui .markdown li,
      .swagger-ui .parameter__name,
      .swagger-ui .parameter__type,
      .swagger-ui .parameter__in,
      .swagger-ui .parameter__deprecated,
      .swagger-ui .parameter__extension,
      .swagger-ui .parameter__empty_value_tip,
      .swagger-ui .response-col_status,
      .swagger-ui .response-col_description,
      .swagger-ui .response-col_description__inner p,
      .swagger-ui .response-col_links,
      .swagger-ui .response-col_links i,
      .swagger-ui .opblock-summary-operation-id,
      .swagger-ui .opblock-summary-path__deprecated,
      .swagger-ui .responses-header td,
      .swagger-ui .responses-table td,
      .swagger-ui .responses-table th,
      .swagger-ui .responses-inner td,
      .swagger-ui .responses-inner th,
      .swagger-ui table.parameters td,
      .swagger-ui table.parameters th,
      .swagger-ui table.headers td,
      .swagger-ui table.headers th,
      .swagger-ui table.responses-table .response-col_status,
      .swagger-ui table.model td,
      .swagger-ui .prop-name,
      .swagger-ui .prop-type,
      .swagger-ui .prop-format,
      .swagger-ui .brace-open,
      .swagger-ui .brace-close,
      .swagger-ui .star,
      .swagger-ui .tab li button.tablinks,
      .swagger-ui .dialog-ux .modal-ux-content,
      .swagger-ui .dialog-ux .modal-ux-content h4,
      .swagger-ui .dialog-ux .modal-ux-content p,
      .swagger-ui .dialog-ux .modal-ux-content label,
      .swagger-ui .dialog-ux .modal-ux-content li,
      .swagger-ui .auth-container h4,
      .swagger-ui .auth-container label,
      .swagger-ui .auth-container p,
      .swagger-ui .btn,
      .swagger-ui .btn-clear,
      .swagger-ui .opblock-control-arrow svg,
      .swagger-ui .model-title__text,
      .swagger-ui .loading-container .loading::after {
        color: var(--text) !important;
      }

      .swagger-ui .parameter__in,
      .swagger-ui .parameter__empty_value_tip,
      .swagger-ui .response-col_links i,
      .swagger-ui .opblock-summary-operation-id,
      .swagger-ui .opblock-tag small,
      .swagger-ui .prop-format,
      .swagger-ui .info .base-url,
      .swagger-ui .info .title small.version-stamp {
        color: var(--muted) !important;
      }

      .swagger-ui .info a,
      .swagger-ui .renderedMarkdown a,
      .swagger-ui .markdown a {
        color: var(--primary) !important;
      }

      .swagger-ui .markdown code,
      .swagger-ui .renderedMarkdown code,
      .swagger-ui .auth-container code,
      .swagger-ui .parameter__name code,
      .swagger-ui .response-col_description code {
        background: var(--bg-input) !important;
        color: var(--primary) !important;
        border: 1px solid var(--border);
        border-radius: 5px;
        padding: 1px 6px;
        font-family: "JetBrains Mono", monospace !important;
        font-size: 12px;
      }

      .swagger-ui .parameter__name.required span,
      .swagger-ui .parameter__name.required::after {
        color: #fb7185 !important;
      }

      .swagger-ui .prop-type {
        color: #38bdf8 !important;
      }

      html[data-theme="light"] .swagger-ui .prop-type {
        color: #0369a1 !important;
      }

      .swagger-ui table tbody tr td,
      .swagger-ui .responses-inner,
      .swagger-ui .opblock-description-wrapper,
      .swagger-ui .parameters-container,
      .swagger-ui .model-box,
      .swagger-ui .model-box-control,
      .swagger-ui .models-control,
      .swagger-ui section.models,
      .swagger-ui section.models .model-container,
      .swagger-ui .tab li:first-of-type::after {
        background: transparent !important;
        border-color: var(--border) !important;
      }

      .swagger-ui section.models,
      .swagger-ui .model-box {
        background: var(--bg-card) !important;
        border: 1px solid var(--border) !important;
        border-radius: 12px;
      }

      .swagger-ui .model-container {
        background: var(--bg-elevated) !important;
        border-radius: 10px;
      }

      .swagger-ui .btn {
        background: var(--bg-card);
        border-color: var(--border);
        color: var(--text) !important;
      }

      .swagger-ui .btn:hover {
        border-color: var(--border-strong);
      }

      .swagger-ui .btn.authorize {
        background: var(--primary-soft) !important;
        border-color: var(--primary) !important;
        color: var(--primary) !important;
      }

      .swagger-ui .btn.execute {
        background: linear-gradient(135deg, #2dd4bf, #0284c7) !important;
        border: none !important;
        color: #042029 !important;
      }

      .swagger-ui .btn.cancel {
        background: rgba(244, 63, 94, 0.14) !important;
        border-color: rgba(244, 63, 94, 0.5) !important;
        color: #fb7185 !important;
      }

      .swagger-ui .dialog-ux .modal-ux-header .close-modal svg,
      .swagger-ui .model-toggle::after {
        filter: invert(0.82);
      }

      html[data-theme="light"] .swagger-ui .dialog-ux .modal-ux-header .close-modal svg,
      html[data-theme="light"] .swagger-ui .model-toggle::after {
        filter: none;
      }

      .swagger-ui select option {
        background: var(--bg-elevated);
        color: var(--text);
      }

      .swagger-ui ::placeholder {
        color: var(--muted) !important;
        opacity: 0.78;
      }

      .swagger-ui .curl-command h4,
      .swagger-ui .request-url h4,
      .swagger-ui .live-responses-table h4 {
        color: var(--text) !important;
      }

      @media (max-width: 640px) {
        .api-topbar {
          padding: 10px 14px;
        }
        #swagger-ui {
          padding: 12px 10px 48px;
        }
        .swagger-ui .info {
          padding: 16px;
        }
        .swagger-ui .opblock .opblock-summary-path {
          font-size: 12px;
        }
      }
    </style>
  </head>
  <body>
    <header class="api-topbar">
      <div class="api-brand">
        <div class="api-brand-mark"><img src="data:image/png;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/4gHYSUNDX1BST0ZJTEUAAQEAAAHIAAAAAAQwAABtbnRyUkdCIFhZWiAH4AABAAEAAAAAAABhY3NwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAA9tYAAQAAAADTLQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAlkZXNjAAAA8AAAACRyWFlaAAABFAAAABRnWFlaAAABKAAAABRiWFlaAAABPAAAABR3dHB0AAABUAAAABRyVFJDAAABZAAAAChnVFJDAAABZAAAAChiVFJDAAABZAAAAChjcHJ0AAABjAAAADxtbHVjAAAAAAAAAAEAAAAMZW5VUwAAAAgAAAAcAHMAUgBHAEJYWVogAAAAAAAAb6IAADj1AAADkFhZWiAAAAAAAABimQAAt4UAABjaWFlaIAAAAAAAACSgAAAPhAAAts9YWVogAAAAAAAA9tYAAQAAAADTLXBhcmEAAAAAAAQAAAACZmYAAPKnAAANWQAAE9AAAApbAAAAAAAAAABtbHVjAAAAAAAAAAEAAAAMZW5VUwAAACAAAAAcAEcAbwBvAGcAbABlACAASQBuAGMALgAgADIAMAAxADb/2wBDAAIBAQEBAQIBAQECAgICAgQDAgICAgUEBAMEBgUGBgYFBgYGBwkIBgcJBwYGCAsICQoKCgoKBggLDAsKDAkKCgr/2wBDAQICAgICAgUDAwUKBwYHCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgr/wAARCABIAEgDASIAAhEBAxEB/8QAHAABAAMAAwEBAAAAAAAAAAAAAAUICQYHCgIE/8QANBAAAQIFAgUCBAUEAwAAAAAAAQIDAAQFBhEHCAkSITFBE1EiQlJhFjNicYIUFSRDc4Gh/8QAGwEAAgMBAQEAAAAAAAAAAAAAAAYBBAUCBwP/xAAuEQABAwIEBQMDBQEAAAAAAAABAAIRAwQFBiFBEjFRYXEigZETMqFSscHR4fD/2gAMAwEAAhEDEQA/APP/AAhCBCRM2Fp9eWp9ys2jYlAfqNQfSpSWGAPhSkZUtSjgISB3USAIhgMnEXz2xWhYezTaI3uG1gZdl5685lr0ktS/PMKlSFLl5dtOR1WEKeOSBgpyfhEUr27FpTECXOMAdSsHMWMPwawD6LOOq8hrG9XHxrAEk/EiZVdqzsB3KUijKq7NrSk8pCOZUlT6ihx/HkBHTnP2SST4Bjpd5h6WeVLzDSkLQopWhacFJHQgg9jF86LxS9CJirok6jp3cknKlYCZ4qYdKOvRSm0qBwO/Qk/YxwXibbdqLTk0Xdbpq227QbxQ0qfdlmyG1Put+qzMAYGA63nPQfGgk9VRToYjcNuG0bpnCXzwnqRtusTAcdx43YtsZoCmX/Y4CAT+k6uE9NQdo1VRIQhGynlIQhAhIQhAhfuthmnTFxyDFYViUXOtJmiTjDZWkK/8zGuPFU0BevDZBVZ206Zzfg+elauwwwnp/SNBTDmB9KGnef8AZs+0ZAjvG+XDy1Roe7PZ/a11T6WKg+qj/wBkumUfSFhU0w2GHm3E+ziOVzB7pehOzXUr2b7a8YJDHajzH7gEJIzcytQubO+YJ+m46eYP5DSFgeww6++mXZbUtazyoQhOSonoAAO/WN094GzOn29wkqhZF1soTP2fpLIzLzpGC1OyMsy6R+/OhSP5GOg7Z4MVP24745PV6uTTU/pVTJ1FWtmUmF87yp4LKmpCYH0MqAXzno6lCB3KwntfjX71Jaxtj8zo9TqmFVvUqdbkUoCxzop7K0PzTp+yiGmvv6qvYx8b/ErbF8QtaNsZgh09OR+QAZXd/iVrimI21C3MkEO8cj8gAkrE44ycCECSoknzCHdOiQhCBCQhCBCRofwB9Rta9ONSrlnm6K5M6WzLDaLpfeKuWWnwP8dyWH+x4JKudA7tHJOQ2DS7bBt4vfdXrvbegunyEpqNw1BLBmnUktSbIBU9MuY+RttKln35cDqRHoMtfaBpltu0PpOjumkiiVoNAkCDNzBSlcyvHM9Nvq7c6yCtauwGAMJSAFbNN9To2Jtw0Oc/boJ5+enfXZLGaL4UbE0GAF7uU7d/6VhPwTZ2o1irlJxEvUaVU5QKStteUuoUMpWhQ89iFDqCIwB45OjGvGkO8FxjU9xc1bE1TUp08qTQPoO05B+Js+BMJcUr1U/UtKh8CkRc7YpxtLEe3g1HaxVUtS+nFanxI2Ncb7xCkVHmKeZzPREvMqOEDpyK5CfzF4tZxDds2n29vQSqaOXmGpadGZq26ytvK6VUEpIQ8PPIeqHE/MhR8hJCrYVamXMRY66ZAePcAxqO43H+LEs6zMKuaVe7pcLy2D2Bjl8eeYXm1hE5qXp1d2kd/VfTO/aO5IVih1ByTqMo53bdQrBwfmSe4UOhBBHQxBx6k1zXtDmmQV6C1zXtDmmQUhCESpSEIQIWjXArs+QsFdx7hKpJpM5Ouii0p1aerbCeV2YUk/qUWk/wIi0/GY32PaW7IJjTm0ap6de1FmTR0ONrHqMU8J55xY8jmSUM59nlRnnw0d1q7EuAaDXhUQimVWaLlBmHVYEvOK7sk+Eu4GPZYH1mI3ivanVC9NfKdZzr5MtbdAabQ0flefUXnD/2ktD+MJb8Nua2aPqVdW/d2gDT8xPuvPBQv62c3Urgeg+sdOEAAR7wCOsqr7Mw9LvpmWHVNrQoKQtCsFJHYgjsRG8fD03dze6vaVb18XFUg/X6Yg0i5lFQKlzjCUgOq/5Gy24fupXtGDMXu4H2sc1bd83xpPMzhErU6M1VmELWAlDsu4G1q69soeGT+ge0Xc22AvMKLwPUwyPHI/jX2WrnS0FbBnVx91PX2OhH8+y5lx1NulOml0XdTa8gEzK3UUa6S0j8z4SZWYVjyAlTJJ7gNDxGb8W64ne/V/cJcytGtM6wpVm0ab5puaZV8NYm0ZHqfdlHUIHzHK/pxUWLmXqF3b4TTp3HMcuoGwP/AGg0V3K1O/pYJSbdiHbDcN2B79thA5pCEI20wpCEIEL6ZedYdS8y4pC0KBSpJwQR2IPgxP6n6l3Hq1dar1u54PVJ6TlmJqY8vKZZS0HD+pQQCfuSfMIRHC3i4o1XBp0zUDyNRIB7GJ+YHwuPRMWff12WCuovWjWXZFyq0p2nTjrJwpcs6U+o2D4CgkA48EjzCEBAcIKl7GVGlrxIOxUOTnvCEIldJCEIEL//2Q==" alt="Daily Expenses API logo" /></div>
        <div>
          <div class="api-brand-title">Daily Expenses API</div>
          <div class="api-brand-sub">West Bengal Forum for Mental Health · Interactive Explorer</div>
        </div>
      </div>
      <div class="api-topbar-actions">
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

        fetch("/api/openapi.json")
          .then(function (r) { return r.json(); })
          .then(function (spec) {
            var count = 0;
            Object.keys(spec.paths || {}).forEach(function (p) {
              count += Object.keys(spec.paths[p] || {}).length;
            });
            var el = document.getElementById("endpoint-count");
            if (el) el.textContent = count + " endpoints";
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
