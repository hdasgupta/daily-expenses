/**
 * @file frontend/src/pages/JobStatus/ExecutionHistorySection.jsx
 * @description Job execution history filter bar, pagination, and execution log table.
 */

import React from "react";
import Pagination from "../../components/Pagination/Pagination";
import {
  formatDate,
  formatDuration,
  renderExecutionDetailCell,
  statusIcon,
} from "./jobStatusHelpers";

export default function ExecutionHistorySection({
  historySwipeProps,
  page,
  pagination,
  rows,
  scheduleLabels,
  selectedJobName,
  setPage,
  setSelectedJobName,
  total,
}) {
  return (
    <>
      {selectedJobName ? (
        <div className="job-history-filter-bar">
          <span>
            Showing execution history for:{" "}
            <strong>{scheduleLabels[selectedJobName] || selectedJobName}</strong>
          </span>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              setSelectedJobName("");
              setPage(1);
            }}
          >
            Reset
          </button>
        </div>
      ) : null}

      <div
        style={historySwipeProps.style}
        onTouchStart={historySwipeProps.onTouchStart}
        onTouchEnd={historySwipeProps.onTouchEnd}
      >
        <Pagination page={page} setPage={setPage} total={total} {...pagination} sortOptions={[]} />

        <div className="card">
          <div className="card-title">
            <strong>Execution history</strong>

            <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
              <span>{total} recorded execution(s)</span>
              {selectedJobName ? (
                <button
                  type="button"
                  className="secondary"
                  style={{ padding: "4px 10px", fontSize: "12px" }}
                  onClick={() => {
                    setSelectedJobName("");
                    setPage(1);
                  }}
                >
                  Reset
                </button>
              ) : null}
            </div>
          </div>

          <div className="table-scroll">
            <table className="data-table job-status-table">
              <thead>
                <tr>
                  <th>Job</th>
                  {user?.role === "admin" ? <th>Owner / manager</th> : null}
                  <th>Scheduled key</th>
                  <th>Started</th>
                  <th>Finished</th>
                  <th>Running since</th>
                  <th>Duration</th>
                  <th>Error / details</th>
                </tr>
              </thead>

              <tbody ref={historySwipeProps.rowsRef}>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <span className="job-name-with-status">
                        <span>
                          {String(
                            scheduleLabels[row.job_name] ||
                              row.scheduled_report_name ||
                              row.job_name ||
                              "",
                          ).replace(/\s*\(next day\)/gi, "")}
                        </span>
                        <span
                          className={`job-status-badge job-status-icon-badge ${row.status}`}
                          title={row.status}
                          aria-label={`Status: ${row.status}`}
                        >
                          {statusIcon(row.status)}
                        </span>
                      </span>
                    </td>

                    {user?.role === "admin" ? (
                      <td>
                        {row.owner_name || row.owner_email
                          ? `${row.owner_name || "Unknown"} · ${row.owner_email || "—"}`
                          : row.job_name?.startsWith("scheduled-report:")
                            ? "Owner unavailable (job removed)"
                            : "All managers / system"}
                      </td>
                    ) : null}

                    <td>{row.scheduled_key || "—"}</td>

                    <td>{formatDate(row.started_at)}</td>

                    <td>{formatDate(row.completed_at)}</td>

                    <td>{row.status === "running" ? formatDate(row.started_at) : "—"}</td>

                    <td>
                      {row.status === "running"
                        ? formatDuration(now - new Date(row.started_at).getTime())
                        : row.duration_ms == null
                          ? "—"
                          : `${row.duration_ms} ms`}
                    </td>

                    <td className="job-error-cell">{renderExecutionDetailCell(row)}</td>
                  </tr>
                ))}

                {!rows.length ? (
                  <tr>
                    <td colSpan={user?.role === "admin" ? 8 : 7}>
                      <div className="empty-card">
                        No scheduler executions have been recorded yet.
                      </div>
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </div>

        <Pagination page={page} setPage={setPage} total={total} {...pagination} sortOptions={[]} />
      </div>
    </>
  );
}
