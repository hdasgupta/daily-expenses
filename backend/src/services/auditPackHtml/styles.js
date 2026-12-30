/**
 * @file backend/src/services/auditPackHtml/styles.js
 * @description Stylesheet for Monthly Audit Pack interactive HTML export.
 */

export const AUDIT_PACK_STYLES = `
    :root {
      --bg: #f3f7fb;
      --card: #ffffff;
      --text: #102a43;
      --muted: #52677b;
      --line: #d4e0ec;
      --primary: #0f766e;
      --primary-soft: rgba(15, 118, 110, 0.11);
      --header-bg: #0e4f5c;
      --header-text: #ffffff;
      --band: #f0f6fc;
      --chip-bg: #e6f2f1;
      --chip-text: #0f5c56;
      --ok-bg: #dcfce7;
      --ok-text: #166534;
      --warn-bg: #fef3c7;
      --warn-text: #92400e;
      --err-bg: #fee2e2;
      --err-text: #991b1b;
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
      --header-bg: #0d3a45;
      --header-text: #f0f9ff;
      --band: #163041;
      --chip-bg: #1b3d4f;
      --chip-text: #a7f3d0;
      --ok-bg: rgba(34, 197, 94, 0.2);
      --ok-text: #86efac;
      --warn-bg: rgba(245, 158, 11, 0.22);
      --warn-text: #fcd34d;
      --err-bg: rgba(244, 63, 94, 0.2);
      --err-text: #fda4af;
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
    .wrap { max-width: 1240px; margin: 0 auto; display: flex; flex-direction: column; gap: 12px; }
    .card {
      background: var(--card);
      border: 1px solid var(--line);
      border-radius: 14px;
      padding: 14px 16px;
      box-shadow: 0 4px 16px rgba(10, 32, 50, 0.06);
    }
    .top-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; }
    h1 { margin: 0; font-size: 1.25rem; letter-spacing: -0.01em; }
    h2 { margin: 0 0 10px; font-size: 1.02rem; }
    .meta { margin: 3px 0 0; font-size: 0.84rem; color: var(--muted); }
    .toolbar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
    .btn {
      height: 36px; padding: 0 12px; border-radius: 9px; border: 1px solid var(--line);
      background: var(--card); color: var(--text); font: inherit; font-size: 0.83rem; font-weight: 600;
      cursor: pointer; display: inline-flex; align-items: center; gap: 6px; white-space: nowrap;
    }
    .btn:hover { border-color: var(--primary); color: var(--primary); }
    .tabs { display: flex; flex-wrap: wrap; gap: 6px; }
    .tab {
      padding: 7px 12px; border-radius: 999px; border: 1px solid var(--line);
      background: var(--card); color: var(--text); font: inherit; font-size: 0.82rem; font-weight: 600;
      cursor: pointer; display: inline-flex; align-items: center; gap: 6px;
    }
    .tab.active { background: var(--primary); border-color: var(--primary); color: #ffffff; }
    html.dark .tab.active { color: #052e2b; }
    .tab-count {
      font-size: 0.72rem; padding: 1px 6px; border-radius: 999px;
      background: rgba(0, 0, 0, 0.08);
    }
    .tab.active .tab-count { background: rgba(255, 255, 255, 0.25); }
    .kpi-grid {
      display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px;
    }
    .kpi {
      background: var(--band); border: 1px solid var(--line); border-radius: 11px; padding: 10px 12px;
    }
    .kpi-label { font-size: 0.75rem; color: var(--muted); font-weight: 600; }
    .kpi-value { font-size: 1.15rem; font-weight: 700; margin-top: 3px; }
    .filters { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 10px; }
    .input, .select {
      height: 36px; padding: 0 10px; border-radius: 9px; border: 1px solid var(--line);
      background: var(--card); color: var(--text); font: inherit; font-size: 0.86rem;
    }
    .input { flex: 1 1 210px; min-width: 170px; }
    .table-wrap { overflow-x: auto; border: 1px solid var(--line); border-radius: 10px; }
    table { width: 100%; border-collapse: collapse; min-width: 560px; }
    thead th {
      position: sticky; top: 0; background: var(--header-bg); color: var(--header-text);
      padding: 9px 10px; font-size: 0.79rem; font-weight: 600; text-align: left; white-space: nowrap;
    }
    th.num, td.num { text-align: right; font-variant-numeric: tabular-nums; }
    tbody td { padding: 8px 10px; border-top: 1px solid var(--line); font-size: 0.85rem; vertical-align: top; }
    tbody tr:nth-child(even) { background: var(--band); }
    tbody tr.clickable { cursor: pointer; }
    tbody tr.clickable:hover { background: var(--primary-soft); }
    .bar-track { height: 8px; border-radius: 999px; background: var(--line); overflow: hidden; margin-top: 4px; min-width: 90px; }
    .bar-fill { height: 100%; background: var(--primary); border-radius: 999px; }
    .pill {
      display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 0.72rem; font-weight: 700;
    }
    .pill-ok { background: var(--ok-bg); color: var(--ok-text); }
    .pill-warn { background: var(--warn-bg); color: var(--warn-text); }
    .pill-err { background: var(--err-bg); color: var(--err-text); }
    .proof-link { color: var(--primary); font-weight: 600; text-decoration: underline; }
    .two-col { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 14px; margin-top: 12px; }
    .chart-box {
      background: var(--band); border: 1px solid var(--line); border-radius: 12px; padding: 12px 14px;
      display: flex; flex-direction: column; gap: 9px; margin-top: 12px;
    }
    .two-col .chart-box { margin-top: 0; }
    .chart-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
    .chart-head h2 { margin: 0; font-size: 0.96rem; }
    .chart-toggle { display: inline-flex; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; background: var(--card); }
    .chart-toggle button {
      border: 0; background: transparent; color: var(--muted); font: inherit; font-size: 0.74rem;
      font-weight: 600; padding: 4px 9px; cursor: pointer;
    }
    .chart-toggle button.active { background: var(--primary); color: #fff; }
    html.dark .chart-toggle button.active { color: #052e2b; }
    .chart-svg-wrap { width: 100%; overflow-x: auto; }
    .chart-svg { display: block; width: 100%; height: auto; }
    .chart-donut-wrap { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 14px; }
    .chart-legend { display: flex; flex-direction: column; gap: 5px; flex: 1 1 155px; max-height: 210px; overflow-y: auto; }
    .legend-item {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      font-size: 0.79rem; padding: 3px 6px; border-radius: 6px; cursor: pointer;
    }
    .legend-item:hover { background: var(--primary-soft); }
    .legend-left { display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
    .legend-dot { width: 10px; height: 10px; border-radius: 3px; flex-shrink: 0; }
    .legend-lbl { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 140px; }
    .chart-hit { cursor: pointer; transition: opacity 0.14s ease; }
    .chart-hit:hover { opacity: 0.85; }
    .chart-note { font-size: 0.74rem; color: var(--muted); }
    .chart-tip {
      position: fixed; pointer-events: none; z-index: 2000; display: none;
      background: var(--card); color: var(--text); border: 1px solid var(--line);
      border-radius: 9px; padding: 7px 10px; font-size: 0.79rem;
      box-shadow: 0 10px 26px rgba(10, 32, 50, 0.22); max-width: 240px;
    }
    .chart-tip strong { display: block; font-size: 0.82rem; margin-bottom: 1px; }
    .chart-tip span { color: var(--muted); font-variant-numeric: tabular-nums; }
    .empty { text-align: center; padding: 24px 12px; color: var(--muted); font-size: 0.9rem; }
    .section { display: none; }
    .section.active { display: block; }
    .subtotal-line { font-size: 0.83rem; color: var(--muted); margin-bottom: 8px; }

    /* Modal */
    .modal-backdrop {
      position: fixed; inset: 0; background: var(--backdrop); display: none;
      align-items: center; justify-content: center; padding: 14px; z-index: 1000;
    }
    .modal-backdrop.open { display: flex; }
    .modal {
      width: min(540px, 100%); max-height: 88vh; overflow-y: auto;
      background: var(--card); color: var(--text); border: 1px solid var(--line);
      border-radius: 16px; padding: 16px 18px 20px; box-shadow: var(--shadow);
    }
    .modal-head {
      display: flex; align-items: flex-start; justify-content: space-between; gap: 10px;
      padding-bottom: 10px; border-bottom: 1px solid var(--line); margin-bottom: 12px;
    }
    .modal-head h2 { margin: 0; font-size: 1.06rem; }
    .icon-btn {
      width: 34px; height: 34px; border-radius: 9px; border: 1px solid var(--line);
      background: var(--card); color: var(--text); cursor: pointer; font-size: 1.05rem;
    }
    .kv-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; margin-bottom: 12px; }
    .kv { background: var(--band); border-radius: 9px; padding: 8px 10px; font-size: 0.83rem; }
    .kv span { display: block; font-size: 0.72rem; color: var(--muted); font-weight: 600; }
    .share-row {
      display: flex; justify-content: space-between; padding: 7px 10px;
      border-radius: 8px; background: var(--band); font-size: 0.85rem; margin-bottom: 5px;
    }
    @media print {
      body { background: #fff; padding: 0; }
      .toolbar, .tabs, .filters, .modal-backdrop, .chart-toggle, .chart-tip { display: none !important; }
      .section { display: block !important; page-break-inside: avoid; }
      .card { box-shadow: none; border: none; padding: 8px 0; }
      .table-wrap { border: none; overflow: visible; }
      thead th { position: static; }
    }
`;
