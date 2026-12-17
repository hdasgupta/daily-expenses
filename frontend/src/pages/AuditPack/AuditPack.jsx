import React, { useEffect, useState } from "react";
import { Download, FileArchive, RefreshCw } from "lucide-react";
import { api, fetchApiArrayBuffer, showToast } from "../../lib/api";
import { formatDateKolkata, todayKolkata } from "../../utils/dates.js";

function money(val) {
  return `₹${Number(val || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export default function AuditPack() {
  const [month, setMonth] = useState(() => todayKolkata().slice(0, 7));
  const [locationId, setLocationId] = useState("");
  const [locations, setLocations] = useState([]);
  const [preview, setPreview] = useState(null);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api("/marketing-locations", { silent: true })
      .then((res) => setLocations(Array.isArray(res) ? res : res?.locations || []))
      .catch(() => setLocations([]));
  }, []);

  const loadPreview = async (targetMonth = month, targetLoc = locationId) => {
    setLoading(true);
    setError("");
    try {
      const qs = new URLSearchParams({ month: targetMonth });
      if (targetLoc) qs.set("locationId", targetLoc);
      const data = await api(`/reports/audit-pack/preview?${qs.toString()}`, { silent: true });
      setPreview(data || null);
    } catch (err) {
      setError(err?.message || "Failed to load audit pack preview.");
      setPreview(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadPreview(month, locationId);
  }, [month, locationId]);

  const handleDownload = async () => {
    setDownloading(true);
    setError("");
    try {
      const qs = new URLSearchParams({ month });
      if (locationId) qs.set("locationId", locationId);
      const buffer = await fetchApiArrayBuffer(`/reports/audit-pack/download?${qs.toString()}`);
      const blob = new Blob([buffer], { type: "application/zip" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `audit-pack-${month}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast("success", `Audit pack downloaded for ${preview?.monthLabel || month}.`);
    } catch (err) {
      setError(err?.message || "Failed to download audit pack ZIP.");
      showToast("error", err?.message || "Failed to download audit pack ZIP.");
    } finally {
      setDownloading(false);
    }
  };

  const s = preview?.summary || {};

  return (
    <section className="page">
      <div className="page-heading">
        <div>
          <h1>Monthly Closing / Audit Pack</h1>
          <p>
            Download a single ZIP bundle with the monthly expense ledger, survivor-wise breakdown,
            diet &amp; stock-out summary, and indexed proof PDFs.
          </p>
        </div>
        <div className="form-actions">
          <button
            type="button"
            className="secondary"
            disabled={loading || downloading}
            onClick={() => void loadPreview(month, locationId)}
          >
            <RefreshCw size={15} /> Refresh
          </button>
          <button
            type="button"
            className="primary"
            disabled={loading || downloading || !preview}
            onClick={() => void handleDownload()}
          >
            <Download size={15} /> {downloading ? "Building ZIP…" : "Download Audit Pack"}
          </button>
        </div>
      </div>

      <div className="card" style={{ display: "grid", gap: "0.75rem" }}>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
            gap: "0.75rem",
            alignItems: "end",
          }}
        >
          <label>
            <span>Closing Month</span>
            <input
              type="month"
              value={month}
              max={todayKolkata().slice(0, 7)}
              onChange={(e) => setMonth(e.target.value)}
            />
          </label>
          <label>
            <span>Location</span>
            <select value={locationId} onChange={(e) => setLocationId(e.target.value)}>
              <option value="">All Locations</option>
              {locations.map((loc) => (
                <option key={loc.id} value={String(loc.id)}>
                  {loc.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {error ? <div className="alert error">{error}</div> : null}

      {loading ? (
        <div className="card">
          <p className="muted" style={{ margin: 0 }}>
            Loading monthly closing summary…
          </p>
        </div>
      ) : preview ? (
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
              <FileArchive size={16} /> Included in ZIP Bundle
            </strong>
            <div className="muted" style={{ fontSize: "0.86rem" }}>
              <code>01_audit_summary.pdf</code>, <code>02_monthly_expense_ledger.csv</code>,{" "}
              <code>03_survivor_breakdown.csv</code>, <code>04_diet_cost_summary.csv</code>,{" "}
              <code>05_proof_index.csv</code>, and <code>proofs/</code> ({s.proofsAttached || 0}{" "}
              attached PDF{s.proofsAttached === 1 ? "" : "s"}
              {preview.monthStart && preview.monthEnd
                ? ` from ${formatDateKolkata(preview.monthStart)} to ${formatDateKolkata(preview.monthEnd)}`
                : ""}
              ).
            </div>
            {!preview.storageConfigured && (s.proofsAttached || 0) > 0 ? (
              <div className="muted" style={{ fontSize: "0.82rem", color: "var(--warning, #d97706)" }}>
                Object storage is not configured in this environment, so proof files will be listed in
                the index CSV without embedded PDF binaries.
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
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Category</th>
                        <th>Items</th>
                        <th>Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {preview.categoryBreakdown.map((c) => (
                        <tr key={c.category}>
                          <td>{c.category}</td>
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
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Survivor</th>
                        <th>Expenses</th>
                        <th>Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {preview.survivorBreakdown.map((sv) => (
                        <tr key={sv.survivorId || sv.survivorName}>
                          <td>{sv.survivorName}</td>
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
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Item</th>
                      <th>Txns</th>
                      <th>Total Stock-Out</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.stockOutSummary.map((st, idx) => (
                      <tr key={`${st.item}-${st.unit}-${idx}`}>
                        <td>{st.item}</td>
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
      ) : null}
    </section>
  );
}
