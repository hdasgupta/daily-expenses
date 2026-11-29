import React, { useCallback, useEffect, useState } from "react";
import { Download, Share2, Users, Utensils, Wallet } from "lucide-react";
import { api, showToast } from "../lib/api";
import { downloadPdf } from "../lib/download";
import { shareOnWhatsApp } from "../lib/whatsappShare";
import { todayKolkata } from "../utils/dates";

function money(val) {
  return `₹${Number(val || 0).toFixed(2)}`;
}

function shiftMonth(ym, delta) {
  const [y, m] = String(ym || todayKolkata().slice(0, 7))
    .split("-")
    .map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`;
}

export default function SurvivorMonthlyReport() {
  const [month, setMonth] = useState(() => todayKolkata().slice(0, 7));
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api(`/survivor-monthly-report?month=${encodeURIComponent(month)}`, {
        silent: true,
      });
      setReport(data);
    } catch (e) {
      showToast(e.message || "Unable to load survivor monthly report.", "error");
    } finally {
      setLoading(false);
    }
  }, [month]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleShareWhatsApp = () => {
    if (!report) return;
    const lines = [
      `*Per-Survivor Monthly Cost & Meal Report — ${report.monthLabel}*`,
      `Period: ${report.monthStart} to ${report.monthEnd}`,
      "",
      `*Total Monthly Spend:* ${money(report.totalSpend)}`,
      `*Active Survivors:* ${report.survivorCount}`,
      `*Planned Meal Days:* ${report.meals?.plannedDays || 0} (${report.meals?.totalEntries || 0} recipes)`,
    ];

    if ((report.survivors || []).length) {
      lines.push("", "*Per-Survivor Cost:*");
      report.survivors.forEach((s, idx) => {
        lines.push(
          `${idx + 1}. ${s.survivorName}: ${money(s.totalAmount)} (${s.sharePct}% · Top: ${s.topCategory})`,
        );
      });
    }

    const mealEntries = Object.entries(report.meals?.byMeal || {});
    if (mealEntries.length) {
      lines.push("", "*Monthly Meal Counts:*");
      mealEntries.forEach(([m, cnt]) => {
        lines.push(`• ${m}: ${cnt} recipes`);
      });
    }

    void shareOnWhatsApp(lines.join("\n"));
  };

  return (
    <section className="inventory-page">
      <div className="page-heading">
        <div>
          <h1>Per-Survivor Monthly Cost &amp; Meal Report</h1>
          <p>Monthly expense share breakdown per survivor combined with Food Chart meal activity.</p>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
          <button
            type="button"
            className="secondary whatsapp-share-btn"
            disabled={loading || !report}
            onClick={handleShareWhatsApp}
          >
            <Share2 size={15} />
            Share WhatsApp
          </button>
          <button
            type="button"
            className="primary"
            disabled={loading || !report}
            onClick={() =>
              void downloadPdf(
                "/survivor-monthly-report/pdf",
                { month },
                "Generating survivor monthly report PDF…",
              )
            }
          >
            <Download size={15} />
            Export PDF
          </button>
        </div>
      </div>

      <div className="card" style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-end", gap: "10px" }}>
        <label style={{ minWidth: "190px" }}>
          Select Month
          <input
            type="month"
            value={month}
            max={todayKolkata().slice(0, 7)}
            onChange={(e) => setMonth(e.target.value || todayKolkata().slice(0, 7))}
          />
        </label>
        <div className="date-nav-row" style={{ marginTop: 0 }}>
          <button
            type="button"
            className="secondary date-nav-btn"
            onClick={() => setMonth((m) => shiftMonth(m, -1))}
          >
            Previous month
          </button>
          <button
            type="button"
            className="secondary date-nav-btn"
            disabled={month === todayKolkata().slice(0, 7)}
            onClick={() => setMonth(todayKolkata().slice(0, 7))}
          >
            This month
          </button>
        </div>
      </div>

      <div className="inventory-kpis">
        <div className="inventory-kpi-card">
          <Wallet size={22} />
          <div>
            <strong>{money(report?.totalSpend || 0)}</strong>
            <span>Total monthly spend</span>
          </div>
        </div>
        <div className="inventory-kpi-card">
          <Users size={22} />
          <div>
            <strong>{report?.survivorCount || 0}</strong>
            <span>Survivors with expenses</span>
          </div>
        </div>
        <div className="inventory-kpi-card">
          <Utensils size={22} />
          <div>
            <strong>{report?.meals?.plannedDays || 0} days</strong>
            <span>{report?.meals?.totalEntries || 0} planned recipes</span>
          </div>
        </div>
      </div>

      <section className="card">
        <h2 style={{ marginTop: 0 }}>Per-Survivor Cost Breakdown ({report?.monthLabel || month})</h2>
        {report?.survivors?.length ? (
          <div className="inventory-table-wrap">
            <table className="inventory-table">
              <thead>
                <tr>
                  <th>Survivor</th>
                  <th>Total Share</th>
                  <th>% Share</th>
                  <th>Expenses</th>
                  <th>Top Category</th>
                  <th>Category Breakdown</th>
                </tr>
              </thead>
              <tbody>
                {report.survivors.map((s) => (
                  <tr key={s.survivorId}>
                    <td>
                      <strong>{s.survivorName}</strong>
                    </td>
                    <td>
                      <strong>{money(s.totalAmount)}</strong>
                    </td>
                    <td>{s.sharePct}%</td>
                    <td>{s.expenseCount}</td>
                    <td>{s.topCategory}</td>
                    <td>
                      {s.categories.map((c) => `${c.categoryName}: ${money(c.amount)}`).join(" · ")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p style={{ color: "var(--muted)", margin: 0 }}>
            {loading ? "Loading…" : "No survivor expenses recorded for this month."}
          </p>
        )}
      </section>

      <section className="card">
        <h2 style={{ marginTop: 0 }}>Monthly Meal Summary</h2>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", marginBottom: "14px" }}>
          {Object.entries(report?.meals?.byMeal || {}).map(([meal, cnt]) => (
            <div
              key={meal}
              style={{
                padding: "8px 14px",
                border: "1px solid var(--line)",
                borderRadius: "9px",
                fontSize: "0.88rem",
              }}
            >
              <span>{meal}: </span>
              <strong>{cnt} recipes</strong>
            </div>
          ))}
        </div>
        {report?.meals?.topRecipes?.length ? (
          <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
            {report.meals.topRecipes.map((r) => (
              <span
                key={r.name}
                style={{
                  padding: "4px 10px",
                  borderRadius: "999px",
                  background: "color-mix(in srgb, var(--primary, #2563eb) 10%, transparent)",
                  fontSize: "0.82rem",
                }}
              >
                {r.name} ({r.count}x)
              </span>
            ))}
          </div>
        ) : (
          <p style={{ color: "var(--muted)", margin: 0 }}>No meals planned in Food Chart for this month.</p>
        )}
      </section>
    </section>
  );
}
