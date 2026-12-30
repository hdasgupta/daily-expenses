/**
 * @file backend/src/routes/swagger/swaggerStylesPart1.js
 * @description Swagger UI custom theme styles (part 1).
 */

export const SWAGGER_STYLES_PART_1 = `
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

`;
