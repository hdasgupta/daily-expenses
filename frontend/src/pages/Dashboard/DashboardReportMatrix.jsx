/**
 * @file frontend/src/pages/Dashboard/DashboardReportMatrix.jsx
 * @description Matrix table of predefined dashboard reports by type and period.
 */

import React from "react";
import { ExternalLink } from "lucide-react";
import { MATRIX_COLS, MATRIX_ROWS } from "./dashboardConfig";

export default function DashboardReportMatrix({ reportByKey, navigate }) {
  return (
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
                  <td className="dashboard-matrix-type-col">
                    <span className="dashboard-matrix-type-inner">
                      <RowIcon size={15} style={{ color: "var(--primary)", flexShrink: 0 }} />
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
  );
}
