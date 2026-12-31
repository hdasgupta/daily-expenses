/**
 * @file frontend/src/pages/AuditPack/AuditPackPreview.jsx
 * @description Renders KPI summary cards and breakdown tables for the Monthly Audit Pack preview.
 */

import React from "react";
import { FileText } from "lucide-react";
import { formatDateKolkata } from "../../utils/dates";

export default function AuditPackPreview({ preview, summary, formatMoney }) {
  return (
        <>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
              gap: "0.75rem",
            }}
          >
            <div className="card" style={{ padding: "0.85rem" }}>
              <div className="muted" style={{ fontSize: "0.78rem" }}>
                Total Spend
              </div>
              <div style={{ fontSize: "1.2rem", fontWeight: 700 }}>{money(s.totalSpend)}</div>
            </div>
            <div className="card" style={{ padding: "0.85rem" }}>
              <div className="muted" style={{ fontSize: "0.78rem" }}>
                Cash / Online
              </div>
              <div style={{ fontSize: "0.95rem", fontWeight: 600 }}>
                {money(s.cashSpend)} / {money(s.onlineSpend)}
              </div>
            </div>
            <div className="card" style={{ padding: "0.85rem" }}>
              <div className="muted" style={{ fontSize: "0.78rem" }}>
                Expenses
              </div>
              <div style={{ fontSize: "1.2rem", fontWeight: 700 }}>{s.expenseCount || 0}</div>
            </div>
            <div className="card" style={{ padding: "0.85rem" }}>
              <div className="muted" style={{ fontSize: "0.78rem" }}>
                Indexed Proofs
              </div>
              <div style={{ fontSize: "1.2rem", fontWeight: 700 }}>
                {s.proofsAttached || 0} / {s.expenseCount || 0}
              </div>
            </div>
            <div className="card" style={{ padding: "0.85rem" }}>
              <div className="muted" style={{ fontSize: "0.78rem" }}>
                Survivors
              </div>
              <div style={{ fontSize: "1.2rem", fontWeight: 700 }}>{s.survivorCount || 0}</div>
            </div>
            <div className="card" style={{ padding: "0.85rem" }}>
              <div className="muted" style={{ fontSize: "0.78rem" }}>
                Diet Entries
              </div>
              <div style={{ fontSize: "1.2rem", fontWeight: 700 }}>{s.dietMealCount || 0}</div>
            </div>
          </div>

          <div className="card" style={{ display: "grid", gap: "0.5rem" }}>
            <strong style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
              <FileText size={16} /> Included in Audit Pack HTML
            </strong>
            <div className="muted" style={{ fontSize: "0.86rem" }}>
              Self-contained offline interactive HTML with <strong>tabbed navigation</strong>, live
              search &amp; filters, and clickable Expense Details popups covering:{" "}
              <em>Executive Summary &amp; KPIs</em>, <em>Category Spend Breakdown</em>,{" "}
              <em>Survivor-Wise Breakdown</em>, <em>Full Expense Ledger</em>,{" "}
              <em>Diet Plan Entries</em>, <em>Stock-Out Consumption Summary</em>, and{" "}
              <em>Proof Index</em> with clickable links to {s.proofsAttached || 0} attached proof
              PDF
              {s.proofsAttached === 1 ? "" : "s"}
              {preview.monthStart && preview.monthEnd
                ? ` (${formatDateKolkata(preview.monthStart)} to ${formatDateKolkata(preview.monthEnd)})`
                : ""}
              . Proof links remain valid for 7 days.
            </div>
            {!preview.storageConfigured && (s.proofsAttached || 0) > 0 ? (
              <div
                className="muted"
                style={{ fontSize: "0.82rem", color: "var(--warning, #d97706)" }}
              >
                Object storage is not configured in this environment, so proof links will be shown
                as unavailable in the HTML.
              </div>
            ) : null}
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
              gap: "0.75rem",
            }}
          >
            <div className="card" style={{ display: "grid", gap: "0.5rem" }}>
              <h3 style={{ margin: 0, fontSize: "1rem" }}>Category Breakdown</h3>
              {!preview.categoryBreakdown?.length ? (
                <p className="muted" style={{ margin: 0, fontSize: "0.86rem" }}>
                  No expenses for this month.
                </p>
              ) : (
                <div className="table-scroll">
                  <table className="data-table audit-pack-compact-table">
                    <thead>
                      <tr>
                        <th className="audit-pack-sticky-col">Category</th>
                        <th>Items</th>
                        <th>Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {preview.categoryBreakdown.map((c) => (
                        <tr key={c.category}>
                          <td className="audit-pack-sticky-col">{c.category}</td>
                          <td>{c.count}</td>
                          <td style={{ whiteSpace: "nowrap" }}>
                            <strong>{money(c.total)}</strong>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="card" style={{ display: "grid", gap: "0.5rem" }}>
              <h3 style={{ margin: 0, fontSize: "1rem" }}>Survivor-Wise Breakdown</h3>
              {!preview.survivorBreakdown?.length ? (
                <p className="muted" style={{ margin: 0, fontSize: "0.86rem" }}>
                  No survivor allocations for this month.
                </p>
              ) : (
                <div className="table-scroll">
                  <table className="data-table audit-pack-compact-table">
                    <thead>
                      <tr>
                        <th className="audit-pack-sticky-col">Survivor</th>
                        <th>Expenses</th>
                        <th>Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {preview.survivorBreakdown.map((sv) => (
                        <tr key={sv.survivorId || sv.survivorName}>
                          <td className="audit-pack-sticky-col">{sv.survivorName}</td>
                          <td>{sv.expenseCount}</td>
                          <td style={{ whiteSpace: "nowrap" }}>
                            <strong>{money(sv.totalAmount)}</strong>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {preview.stockOutSummary?.length ? (
            <div className="card" style={{ display: "grid", gap: "0.5rem" }}>
              <h3 style={{ margin: 0, fontSize: "1rem" }}>Top Stock-Out Items (Diet Summary)</h3>
              <div className="table-scroll">
                <table className="data-table audit-pack-compact-table">
                  <thead>
                    <tr>
                      <th className="audit-pack-sticky-col">Item</th>
                      <th>Txns</th>
                      <th>Total Stock-Out</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.stockOutSummary.map((st, idx) => (
                      <tr key={`${st.item}-${st.unit}-${idx}`}>
                        <td className="audit-pack-sticky-col">{st.item}</td>
                        <td>{st.txnCount}</td>
                        <td style={{ whiteSpace: "nowrap" }}>
                          {st.totalQty} {st.unit}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
        </>
  );
}
