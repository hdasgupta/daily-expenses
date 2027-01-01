/**
 * @file backend/src/services/dietChartRecipeHtml/styles.js
 * @description Stylesheet for Diet Chart Recipe interactive HTML export.
 */

export const DIET_CHART_RECIPE_STYLES = `
    :root {
      --bg: #f3f7fb;
      --card: #ffffff;
      --text: #102a43;
      --muted: #52677b;
      --line: #d4e0ec;
      --primary: #0f766e;
      --primary-soft: rgba(15, 118, 110, 0.12);
      --primary-date: rgba(15, 118, 110, 0.20);
      --danger: #b91c1c;
      --danger-soft: rgba(244, 63, 94, 0.10);
      --danger-date: rgba(244, 63, 94, 0.18);
      --band-a: #ffffff;
      --band-a-date: #dcebfa;
      --band-b: #ebf4fd;
      --band-b-date: #c5e0f7;
      --header-bg: #0e4f5c;
      --header-text: #ffffff;
      --footer-bg: #e2edf8;
      --chip-bg: #e6f2f1;
      --chip-text: #0f5c56;
      --badge-actual-bg: #dcfce7;
      --badge-actual-text: #166534;
      --badge-planned-bg: #fef3c7;
      --badge-planned-text: #92400e;
      --backdrop: rgba(8, 22, 33, 0.58);
      --shadow: 0 18px 42px rgba(10, 32, 50, 0.22);
    }
    html.dark {
      --bg: #0b1c26;
      --card: #122836;
      --text: #edf4f8;
      --muted: #9eb4c4;
      --line: #274457;
      --primary: #2dd4bf;
      --primary-soft: rgba(45, 212, 191, 0.14);
      --primary-date: rgba(45, 212, 191, 0.24);
      --danger: #fb7185;
      --danger-soft: rgba(244, 63, 94, 0.13);
      --danger-date: rgba(244, 63, 94, 0.22);
      --band-a: #122836;
      --band-a-date: #173446;
      --band-b: #163041;
      --band-b-date: #1c3d52;
      --header-bg: #0d3a45;
      --header-text: #f0f9ff;
      --footer-bg: #173446;
      --chip-bg: #1b3d4f;
      --chip-text: #a7f3d0;
      --badge-actual-bg: rgba(34, 197, 94, 0.2);
      --badge-actual-text: #86efac;
      --badge-planned-bg: rgba(245, 158, 11, 0.22);
      --badge-planned-text: #fcd34d;
      --backdrop: rgba(2, 8, 14, 0.72);
      --shadow: 0 22px 48px rgba(0, 0, 0, 0.45);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 14px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Oxygen, Ubuntu, sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.45;
    }
    .wrap { max-width: 1180px; margin: 0 auto; display: flex; flex-direction: column; gap: 14px; }
    .card {
      background: var(--card);
      border: 1px solid var(--line);
      border-radius: 14px;
      padding: 14px 16px;
      box-shadow: 0 4px 16px rgba(10, 32, 50, 0.06);
    }
    .top-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    h1 { margin: 0; font-size: 1.28rem; letter-spacing: -0.01em; }
    .meta { margin: 4px 0 0; font-size: 0.85rem; color: var(--muted); }
    .badges { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
    .badge {
      display: inline-flex;
      align-items: center;
      padding: 3px 10px;
      border-radius: 999px;
      font-size: 0.75rem;
      font-weight: 600;
      background: var(--chip-bg);
      color: var(--chip-text);
    }
    .toolbar {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: center;
    }
    .search-input {
      flex: 1 1 220px;
      min-width: 180px;
      height: 38px;
      padding: 0 12px;
      border-radius: 10px;
      border: 1px solid var(--line);
      background: var(--card);
      color: var(--text);
      font: inherit;
      font-size: 0.9rem;
    }
    .search-input:focus {
      outline: 2px solid var(--primary);
      outline-offset: 1px;
    }
    .btn {
      height: 38px;
      padding: 0 12px;
      border-radius: 10px;
      border: 1px solid var(--line);
      background: var(--card);
      color: var(--text);
      font: inherit;
      font-size: 0.84rem;
      font-weight: 600;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      white-space: nowrap;
    }
    .btn:hover { border-color: var(--primary); color: var(--primary); }
    .btn-primary {
      background: var(--primary);
      border-color: var(--primary);
      color: #ffffff;
    }
    html.dark .btn-primary { color: #052e2b; }
    .btn:disabled {
      opacity: 0.45;
      cursor: not-allowed;
      border-color: var(--line);
      color: var(--muted);
    }
    .table-wrap { overflow-x: auto; border-radius: 10px; border: 1px solid var(--line); }
    table { width: 100%; border-collapse: collapse; min-width: 640px; }
    thead th {
      position: sticky;
      top: 0;
      background: var(--header-bg);
      color: var(--header-text);
      text-align: left;
      padding: 10px 12px;
      font-size: 0.82rem;
      font-weight: 600;
      border: 1px solid rgba(255, 255, 255, 0.14);
      z-index: 2;
    }
    thead th.date-col { text-align: center; width: 140px; }
    tbody td {
      padding: 8px 11px;
      border: 1px solid var(--line);
      vertical-align: middle;
      font-size: 0.88rem;
    }
    tbody td.date-cell {
      text-align: center;
      font-weight: 600;
      white-space: nowrap;
      padding: 8px;
    }
    tbody td.date-cell.today-accent { box-shadow: inset 3px 0 0 var(--primary); color: var(--primary); }
    tbody td.date-cell.holiday-accent { box-shadow: inset 3px 0 0 var(--danger); color: var(--danger); }
    .day-sub { font-weight: 500; font-size: 0.8rem; color: var(--muted); }
    .today-pill {
      display: inline-block;
      margin-top: 4px;
      padding: 1px 8px;
      border-radius: 999px;
      font-size: 0.68rem;
      font-weight: 700;
      background: var(--primary);
      color: #ffffff;
    }
    html.dark .today-pill { color: #052e2b; }
    .holiday-name {
      margin-top: 3px;
      font-size: 0.74rem;
      font-weight: 600;
      white-space: normal;
      color: var(--danger);
    }
    .recipe-btn {
      background: none;
      border: none;
      padding: 0;
      margin: 0;
      color: inherit;
      font: inherit;
      font-weight: 500;
      text-align: left;
      cursor: pointer;
      display: inline-flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
      text-decoration: underline;
      text-decoration-color: rgba(15, 118, 110, 0.35);
      text-underline-offset: 2px;
    }
    html.dark .recipe-btn { text-decoration-color: rgba(45, 212, 191, 0.45); }
    .recipe-btn:hover { color: var(--primary); }
    .so-pill {
      display: inline-flex;
      align-items: center;
      padding: 1px 7px;
      border-radius: 999px;
      font-size: 0.68rem;
      font-weight: 700;
      text-decoration: none;
      letter-spacing: 0.01em;
    }
    .so-actual { background: var(--badge-actual-bg); color: var(--badge-actual-text); }
    .outside-food-badge {
      display: inline-flex;
      align-items: center;
      margin-left: 5px;
      padding: 1px 7px;
      border-radius: 999px;
      font-size: 0.66rem;
      font-weight: 700;
      letter-spacing: 0.02em;
      vertical-align: middle;
      white-space: nowrap;
      background: rgba(245, 158, 11, 0.16);
      color: #b45309;
      border: 1px solid rgba(217, 119, 6, 0.35);
    }
    html.dark .outside-food-badge {
      background: rgba(245, 158, 11, 0.22);
      color: #fcd34d;
      border-color: rgba(251, 191, 36, 0.45);
    }
    .so-planned { background: var(--badge-planned-bg); color: var(--badge-planned-text); }
    .empty-cell { color: var(--muted); }
    tfoot td {
      background: var(--footer-bg);
      font-weight: 700;
      font-size: 0.85rem;
      padding: 9px 12px;
      border: 1px solid var(--line);
    }
    tfoot td.date-col { text-align: center; }
    .empty-msg { text-align: center; padding: 24px 12px; color: var(--muted); font-size: 0.92rem; }
    .hint { font-size: 0.78rem; color: var(--muted); margin: 8px 0 0; }
    .charts-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(290px, 1fr)); gap: 12px; }
    .chart-box { background: var(--band-b); border: 1px solid var(--line); border-radius: 12px; padding: 11px 13px; display: flex; flex-direction: column; gap: 8px; }
    .chart-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
    .chart-head h2 { margin: 0; font-size: 0.92rem; }
    .chart-toggle { display: inline-flex; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; background: var(--card); }
    .chart-toggle button { border: 0; background: transparent; color: var(--muted); font: inherit; font-size: 0.72rem; font-weight: 600; padding: 3px 8px; cursor: pointer; }
    .chart-toggle button.active { background: var(--primary); color: #fff; }
    html.dark .chart-toggle button.active { color: #052e2b; }
    .chart-donut-wrap { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 12px; }
    .chart-legend { display: flex; flex-direction: column; gap: 4px; flex: 1 1 140px; }
    .legend-item { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 0.78rem; padding: 2px 5px; border-radius: 6px; cursor: pointer; }
    .legend-item:hover { background: var(--primary-soft); }
    .legend-left { display: inline-flex; align-items: center; gap: 6px; }
    .legend-dot { width: 9px; height: 9px; border-radius: 3px; flex-shrink: 0; }
    .chart-svg { display: block; width: 100%; height: auto; }
    .chart-hit { cursor: pointer; transition: opacity 0.14s ease; }
    .chart-hit:hover { opacity: 0.85; }
    .chart-tip {
      position: fixed; pointer-events: none; z-index: 2000; display: none;
      background: var(--card); color: var(--text); border: 1px solid var(--line);
      border-radius: 9px; padding: 6px 9px; font-size: 0.78rem;
      box-shadow: 0 10px 26px rgba(10, 32, 50, 0.22);
    }
    .chart-tip strong { display: block; }

    /* Modal popups */
    .modal-backdrop {
      position: fixed;
      inset: 0;
      background: var(--backdrop);
      display: none;
      align-items: center;
      justify-content: center;
      padding: 14px;
      z-index: 1000;
    }
    .modal-backdrop.open { display: flex; }
    .modal-backdrop.top-layer { z-index: 1100; }
    .modal {
      width: min(560px, 100%);
      max-height: 88vh;
      overflow-y: auto;
      background: var(--card);
      color: var(--text);
      border: 1px solid var(--line);
      border-radius: 16px;
      padding: 16px 18px 20px;
      box-shadow: var(--shadow);
    }
    .modal.compact { width: min(460px, 100%); }
    .modal-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 10px;
      padding-bottom: 10px;
      border-bottom: 1px solid var(--line);
      margin-bottom: 12px;
    }
    .modal-head h2 { margin: 0; font-size: 1.08rem; line-height: 1.3; }
    .modal-actions { display: inline-flex; align-items: center; gap: 6px; flex-shrink: 0; }
    .icon-btn {
      width: 34px;
      height: 34px;
      border-radius: 9px;
      border: 1px solid var(--line);
      background: var(--card);
      color: var(--text);
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 1rem;
      line-height: 1;
    }
    .icon-btn:hover:not(:disabled) { border-color: var(--primary); color: var(--primary); }
    .icon-btn:disabled { opacity: 0.4; cursor: not-allowed; }
    .modal-sub { margin: 0 0 12px; font-size: 0.84rem; color: var(--muted); }
    .modal h3 { margin: 14px 0 8px; font-size: 0.94rem; }
    .item-list { display: flex; flex-direction: column; gap: 6px; }
    .item-row {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 10px;
      padding: 7px 10px;
      border-radius: 8px;
      background: var(--band-b);
      font-size: 0.87rem;
    }
    .item-row strong { white-space: nowrap; }
    .cat-tag {
      display: inline-block;
      margin-left: 6px;
      padding: 1px 6px;
      border-radius: 6px;
      font-size: 0.7rem;
      font-weight: 600;
      background: var(--chip-bg);
      color: var(--chip-text);
    }
    .steps { margin: 0; padding-left: 20px; display: flex; flex-direction: column; gap: 10px; }
    .steps li { font-size: 0.87rem; }
    .step-head { display: flex; justify-content: space-between; gap: 8px; font-weight: 600; }
    .step-min { font-size: 0.78rem; color: var(--muted); white-space: nowrap; }
    .steps p { margin: 3px 0 0; }
    .notes-box {
      padding: 9px 11px;
      border-radius: 8px;
      background: var(--primary-soft);
      font-size: 0.86rem;
    }
    @media print {
      body { background: #ffffff; padding: 0; }
      .toolbar, .hint, .modal-backdrop, .chart-toggle, .chart-tip { display: none !important; }
      .card { box-shadow: none; border: none; padding: 0; }
      .table-wrap { border: none; overflow: visible; }
      table { min-width: 0; }
      thead th { position: static; }
    }
`;
