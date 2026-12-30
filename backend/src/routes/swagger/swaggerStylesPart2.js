/**
 * @file backend/src/routes/swagger/swaggerStylesPart2.js
 * @description Swagger UI custom theme styles (part 2).
 */

export const SWAGGER_STYLES_PART_2 = `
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
`;
