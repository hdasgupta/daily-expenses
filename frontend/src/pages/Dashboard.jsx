import React from "react";
import {
  BarChart3,
  Calendar,
  CalendarDays,
  CalendarRange,
  ChartNoAxesColumn,
  ExternalLink,
  Layers3,
  RefreshCw,
  Users,
} from "lucide-react";

const reports = [
  { key: "daily", label: "Daily report", icon: Calendar, help: "7 days · grouped by date" },
  { key: "weekly", label: "Weekly Report", icon: CalendarRange, help: "4 weeks · grouped by week" },
  {
    key: "monthly",
    label: "Monthly Report",
    icon: CalendarDays,
    help: "3 months · grouped by month",
  },
  {
    key: "yearly",
    label: "Yearly Report",
    icon: ChartNoAxesColumn,
    help: "2 years · grouped by year",
  },
  {
    key: "daily-category",
    label: "Daily report by Category",
    icon: Layers3,
    help: "7 days · date + category",
  },
  {
    key: "weekly-category",
    label: "Weekly report by Category",
    icon: Layers3,
    help: "4 weeks · week + category",
  },
  {
    key: "monthly-category",
    label: "Monthly report by Category",
    icon: Layers3,
    help: "3 months · month + category",
  },
  {
    key: "yearly-category",
    label: "Yearly report by Category",
    icon: Layers3,
    help: "2 years · year + category",
  },
  {
    key: "daily-survivor",
    label: "Daily report by Survivor",
    icon: Users,
    help: "7 days · date + survivor",
  },
  {
    key: "weekly-survivor",
    label: "Weekly report by Survivor",
    icon: Users,
    help: "4 weeks · week + survivor",
  },
  {
    key: "monthly-survivor",
    label: "Monthly report by Survivor",
    icon: Users,
    help: "3 months · month + survivor",
  },
  {
    key: "yearly-survivor",
    label: "Yearly report by Survivor",
    icon: Users,
    help: "2 years · year + survivor",
  },
  {
    key: "daily-survivor-category",
    label: "Daily report Survivor vs Category",
    icon: BarChart3,
    help: "7 days · date + survivor + category",
  },
  {
    key: "weekly-survivor-category",
    label: "Weekly report Survivor vs Category",
    icon: BarChart3,
    help: "4 weeks · week + survivor + category",
  },
  {
    key: "monthly-survivor-category",
    label: "Monthly report Survivor vs Category",
    icon: BarChart3,
    help: "3 months · month + survivor + category",
  },
  {
    key: "yearly-survivor-category",
    label: "Yearly report Survivor vs Category",
    icon: BarChart3,
    help: "2 years · year + survivor + category",
  },
];

const MATRIX_ROWS = [
  { id: "general", label: "General", suffix: "", icon: Calendar },
  { id: "category", label: "by Category", suffix: "-category", icon: Layers3 },
  { id: "survivor", label: "by Survivor", suffix: "-survivor", icon: Users },
  {
    id: "survivor-category",
    label: "Survivor vs Category",
    suffix: "-survivor-category",
    icon: BarChart3,
  },
];

const MATRIX_COLS = [
  { id: "daily", label: "Daily", sub: "7 days" },
  { id: "weekly", label: "Weekly", sub: "4 weeks" },
  { id: "monthly", label: "Monthly", sub: "3 months" },
  { id: "yearly", label: "Yearly", sub: "2 years" },
];

export function getDashboardReports() {
  return reports;
}

export default function Dashboard({ navigate }) {
  const reportByKey = new Map(reports.map((r) => [r.key, r]));

  return (
    <section className="dashboard-home-section">
      <div className="page-heading">
        <div>
          <h1>Dashboard</h1>
          <p>Select a predefined report to open its detailed dashboard.</p>
        </div>
        <button className="secondary" type="button" onClick={() => window.location.reload()}>
          <RefreshCw size={17} /> Refresh
        </button>
      </div>

      <div className="card dashboard-home-card">
        <div className="table-scroll">
          <table className="data-table dashboard-matrix-table">
            <thead>
              <tr>
                <th>Report Type</th>
                {MATRIX_COLS.map((col) => (
                  <th key={col.id} style={{ textAlign: "center" }}>
                    <div>{col.label}</div>
                    <small style={{ fontWeight: 500, color: "var(--muted)" }}>{col.sub}</small>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {MATRIX_ROWS.map((row) => {
                const RowIcon = row.icon;
                return (
                  <tr key={row.id}>
                    <td>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                        <RowIcon size={16} style={{ color: "var(--primary)", flexShrink: 0 }} />
                        <strong>{row.label}</strong>
                      </span>
                    </td>
                    {MATRIX_COLS.map((col) => {
                      const key = `${col.id}${row.suffix}`;
                      const report = reportByKey.get(key);
                      if (!report) return <td key={col.id} />;
                      return (
                        <td key={col.id} style={{ textAlign: "center" }}>
                          <button
                            type="button"
                            className="icon-button soft dashboard-matrix-link-btn"
                            title={report.label}
                            aria-label={`Open ${report.label}`}
                            onClick={() => navigate(`/dashboard/report/${report.key}`)}
                          >
                            <ExternalLink size={16} />
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
