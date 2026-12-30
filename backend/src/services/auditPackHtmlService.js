/**
 * @file backend/src/services/auditPackHtmlService.js
 * @description Generates standalone interactive HTML Monthly Audit Pack.
 * @exports buildAuditPackHtml
 */

import { AUDIT_PACK_STYLES } from "./auditPackHtml/styles.js";
import { AUDIT_PACK_SCRIPT } from "./auditPackHtml/script.js";

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeJsonForScript(obj) {
  return JSON.stringify(obj)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function formatGeneratedTimestampKolkata() {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(new Date());
}

export function buildAuditPackHtml(data, proofIndex = [], proofUrlByExpenseId = new Map()) {
  const s = data?.summary || {};
  const totalSpend = Number(s.totalSpend || 0);
  const generatedAt = formatGeneratedTimestampKolkata();

  const expenses = (Array.isArray(data?.expenses) ? data.expenses : []).map((e) => {
    const url =
      proofUrlByExpenseId instanceof Map
        ? proofUrlByExpenseId.get(String(e.id)) || null
        : proofUrlByExpenseId?.[String(e.id)] || null;
    return {
      id: e.id,
      expenseDate: e.expenseDate || "",
      category: e.category || "",
      item: e.item || "",
      quantity: e.quantity ?? "",
      unit: e.unit || "",
      totalCost: Number(e.totalCost || 0),
      expenseType: e.expenseType || "",
      locationName: e.locationName || "",
      comment: e.comment || "",
      createdBy: e.createdBy || "",
      proofKey: e.proofKey || "",
      proofUrl: url,
      survivorShares: Array.isArray(e.survivorShares)
        ? e.survivorShares.map((sh) => ({
            survivorName: sh.survivorName || "",
            amount: Number(sh.amount || 0),
          }))
        : [],
    };
  });

  const proofRows = (Array.isArray(proofIndex) ? proofIndex : [])
    .filter((p) => p.status !== "no_proof")
    .map((p) => {
      const expId = p.expenseId ?? p.id ?? "";
      const fallbackUrl =
        proofUrlByExpenseId instanceof Map
          ? proofUrlByExpenseId.get(String(expId)) || null
          : proofUrlByExpenseId?.[String(expId)] || null;
      return {
        expenseId: expId,
        expenseDate: p.expenseDate || p.date || "",
        item: p.item || "",
        category: p.category || "",
        totalCost: Number(p.totalCost || p.amount || 0),
        status: p.status || "linked",
        url: p.proofUrl || p.url || fallbackUrl || null,
      };
    });

  const payload = {
    meta: {
      month: data?.month || "",
      monthLabel: data?.monthLabel || data?.month || "",
      monthStart: data?.monthStart || "",
      monthEnd: data?.monthEnd || "",
      locationName: data?.locationName || "All Locations",
      storageConfigured: Boolean(data?.storageConfigured),
      generatedAt,
    },
    summary: {
      ...s,
      totalSpend,
      expenseCount: Number(s.expenseCount ?? expenses.length),
      linkedProofs: proofRows.filter((p) => p.status === "linked").length,
      attachedProofs: proofRows.length,
    },
    categoryBreakdown: (Array.isArray(data?.categoryBreakdown) ? data.categoryBreakdown : []).map(
      (c) => ({
        category: c.category || "",
        count: Number(c.count || 0),
        total: Number(c.total || 0),
      }),
    ),
    survivorBreakdown: (Array.isArray(data?.survivorBreakdown) ? data.survivorBreakdown : []).map(
      (sv) => ({
        survivorId: sv.survivorId ?? "",
        survivorName: sv.survivorName || "",
        expenseCount: Number(sv.expenseCount || 0),
        totalAmount: Number(sv.totalAmount || 0),
      }),
    ),
    expenses,
    dietEntries: (Array.isArray(data?.dietEntries) ? data.dietEntries : []).map((d) => ({
      chartDate: d.chartDate || "",
      meal: d.meal || "",
      recipeName: d.recipeName || "",
      servings: Number(d.servings || 0),
    })),
    stockOutSummary: (Array.isArray(data?.stockOutSummary) ? data.stockOutSummary : []).map(
      (st) => ({
        item: st.item || "",
        unit: st.unit || "",
        totalQty: Number(st.totalQty || 0),
        txnCount: Number(st.txnCount || 0),
      }),
    ),
    proofRows,
  };

  const title = `Audit Pack – ${payload.meta.monthLabel} (${payload.meta.locationName})`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <style>
${AUDIT_PACK_STYLES}
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card">
      <div class="top-bar">
        <div>
          <h1>Monthly Closing / Audit Pack</h1>
          <p class="meta">
            ${escapeHtml(payload.meta.monthLabel)} · ${escapeHtml(payload.meta.locationName)} · Generated ${escapeHtml(generatedAt)}
          </p>
        </div>
        <div class="toolbar">
          <button id="themeBtn" class="btn" type="button">Theme</button>
          <button id="printBtn" class="btn" type="button">Print</button>
        </div>
      </div>
      <div id="tabBar" class="tabs" style="margin-top:12px;"></div>
    </div>

    <div id="sec-overview" class="card section active"></div>
    <div id="sec-categories" class="card section"></div>
    <div id="sec-survivors" class="card section"></div>
    <div id="sec-ledger" class="card section"></div>
    <div id="sec-diet" class="card section"></div>
    <div id="sec-stockout" class="card section"></div>
    <div id="sec-proofs" class="card section"></div>
  </div>

  <!-- Expense Details Modal -->
  <div id="expModalBackdrop" class="modal-backdrop" role="dialog" aria-modal="true" aria-label="Expense Details">
    <section class="modal">
      <div class="modal-head">
        <div>
          <h2 id="emTitle">Expense</h2>
          <p id="emSub" class="meta"></p>
        </div>
        <button id="emCloseBtn" class="icon-btn" type="button" aria-label="Close">×</button>
      </div>
      <div id="emBody"></div>
    </section>
  </div>

  <div id="chartTip" class="chart-tip" role="status" aria-live="polite"></div>
  <script id="audit-data" type="application/json">${safeJsonForScript(payload)}</script>
  <script>
${AUDIT_PACK_SCRIPT}
  </script>
</body>
</html>
`;
}
