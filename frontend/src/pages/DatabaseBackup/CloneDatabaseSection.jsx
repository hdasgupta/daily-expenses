/**
 * @file frontend/src/pages/DatabaseBackup/CloneDatabaseSection.jsx
 * @description Clone Database to Target PostgreSQL card and confirmation modal.
 */

import React from "react";
import { CheckCircle2, Database, Server, XCircle } from "lucide-react";
import Modal from "../../components/Modal/Modal";

export default function CloneDatabaseSection({
  cloneModalOpen,
  cloneReport,
  cloning,
  handleConfirmCloneToTarget,
  handleOpenCloneModal,
  setCloneModalOpen,
  setTargetDbPassword,
  setTargetDbSsl,
  setTargetDbUrl,
  setTargetDbUser,
  targetDbPassword,
  targetDbSsl,
  targetDbUrl,
  targetDbUser,
}) {
  return (
    <>
      <section className="card" style={{ display: "grid", gap: "14px" }}>
        <div className="section-title" style={{ marginBottom: 0 }}>
          <div>
            <h2 style={{ margin: 0, display: "flex", alignItems: "center", gap: "8px" }}>
              <Server size={18} />
              Clone Database to Target PostgreSQL
            </h2>
            <p className="muted" style={{ margin: "4px 0 0" }}>
              Connect to a target PostgreSQL database, drop all existing tables in its{" "}
              <code>public</code> schema, recreate all current tables, and load all rows with a
              per-table status report.
            </p>
          </div>
        </div>

        <form onSubmit={handleOpenCloneModal} className="form-grid">
          <label style={{ gridColumn: "1 / -1" }}>
            Target PostgreSQL Connection URL *
            <input
              type="text"
              required
              autoComplete="off"
              value={targetDbUrl}
              onChange={(e) => setTargetDbUrl(e.target.value)}
              placeholder="postgresql://user:password@host:5432/database?sslmode=require"
              disabled={cloning}
            />
          </label>
          <label>
            Username (optional override)
            <input
              type="text"
              autoComplete="off"
              value={targetDbUser}
              onChange={(e) => setTargetDbUser(e.target.value)}
              placeholder="Overrides username in URL"
              disabled={cloning}
            />
          </label>
          <label>
            Password (optional override)
            <input
              type="password"
              autoComplete="new-password"
              value={targetDbPassword}
              onChange={(e) => setTargetDbPassword(e.target.value)}
              placeholder="Overrides password in URL"
              disabled={cloning}
            />
          </label>
          <label>
            SSL Mode
            <select
              value={targetDbSsl}
              onChange={(e) => setTargetDbSsl(e.target.value)}
              disabled={cloning}
            >
              <option value="auto">Auto (SSL for remote hosts)</option>
              <option value="require">Require SSL</option>
              <option value="disable">Disable SSL</option>
            </select>
          </label>
          <div style={{ display: "flex", alignItems: "flex-end" }}>
            <button
              type="submit"
              className="primary"
              style={{ background: "#dc2626", borderColor: "#dc2626" }}
              disabled={cloning || !targetDbUrl.trim()}
            >
              <Database size={16} />
              <span>{cloning ? "Cloning Database…" : "Drop Target & Load All Tables"}</span>
            </button>
          </div>
        </form>

        {cloneReport ? (
          <div style={{ display: "grid", gap: "12px", marginTop: "4px" }}>
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: "10px",
                alignItems: "center",
                padding: "10px 12px",
                borderRadius: "10px",
                background: "var(--soft)",
                border: "1px solid var(--line)",
                fontSize: "0.86rem",
              }}
            >
              <span>
                <strong>Target:</strong> {cloneReport.target?.host}:{cloneReport.target?.port}/
                {cloneReport.target?.database}
              </span>
              <span>·</span>
              <span>
                <strong>Dropped:</strong> {cloneReport.droppedTablesCount} table(s)
              </span>
              <span>·</span>
              <span style={{ color: "#16a34a" }}>
                <strong>Succeeded:</strong> {cloneReport.succeededTables}/{cloneReport.totalTables}
              </span>
              {cloneReport.failedTables > 0 ? (
                <>
                  <span>·</span>
                  <span style={{ color: "#dc2626" }}>
                    <strong>Failed:</strong> {cloneReport.failedTables}
                  </span>
                </>
              ) : null}
              <span>·</span>
              <span>
                <strong>Rows Loaded:</strong>{" "}
                {Number(cloneReport.totalLoadedRows || 0).toLocaleString("en-IN")} /{" "}
                {Number(cloneReport.totalSourceRows || 0).toLocaleString("en-IN")}
              </span>
              <span>·</span>
              <span>
                <strong>Time:</strong> {(Number(cloneReport.durationMs || 0) / 1000).toFixed(2)}s
              </span>
            </div>

            {Array.isArray(cloneReport.constraintWarnings) &&
            cloneReport.constraintWarnings.length > 0 ? (
              <div
                style={{
                  padding: "10px 12px",
                  borderRadius: "10px",
                  border: "1px solid rgba(217, 119, 6, 0.35)",
                  background: "rgba(217, 119, 6, 0.08)",
                  fontSize: "0.82rem",
                }}
              >
                <strong>Constraint / Index Warnings ({cloneReport.constraintWarnings.length}):</strong>
                <ul style={{ margin: "6px 0 0", paddingLeft: "18px" }}>
                  {cloneReport.constraintWarnings.slice(0, 10).map((w, idx) => (
                    <li key={idx}>{w}</li>
                  ))}
                </ul>
              </div>
            ) : null}

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Table Name</th>
                    <th style={{ textAlign: "right" }}>Source Rows</th>
                    <th style={{ textAlign: "right" }}>Loaded Rows</th>
                    <th style={{ textAlign: "right" }}>Duration</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {(cloneReport.tables || []).map((row, idx) => (
                    <tr key={row.table}>
                      <td>{idx + 1}</td>
                      <td>
                        <code>{row.table}</code>
                      </td>
                      <td style={{ textAlign: "right" }}>
                        {Number(row.sourceRows || 0).toLocaleString("en-IN")}
                      </td>
                      <td style={{ textAlign: "right" }}>
                        {Number(row.loadedRows || 0).toLocaleString("en-IN")}
                      </td>
                      <td style={{ textAlign: "right" }}>{row.durationMs} ms</td>
                      <td>
                        {row.status === "success" ? (
                          <span
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "4px",
                              color: "#16a34a",
                              fontWeight: 600,
                            }}
                          >
                            <CheckCircle2 size={14} /> Loaded
                          </span>
                        ) : (
                          <span
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "4px",
                              color: "#dc2626",
                              fontWeight: 600,
                            }}
                            title={row.error || "Failed"}
                          >
                            <XCircle size={14} /> Failed{row.error ? `: ${row.error}` : ""}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </section>

      <Modal
        open={cloneModalOpen}
        title="Confirm Drop & Load to Target Database"
        onClose={() => !cloning && setCloneModalOpen(false)}
        footer={
          <>
            <button
              type="button"
              className="secondary"
              onClick={() => setCloneModalOpen(false)}
              disabled={cloning}
            >
              Cancel
            </button>
            <button
              type="button"
              className="primary"
              style={{ background: "#dc2626", borderColor: "#dc2626" }}
              onClick={() => void handleConfirmCloneToTarget()}
              disabled={cloning}
            >
              {cloning ? "Cloning…" : "Confirm Drop & Load"}
            </button>
          </>
        }
      >
        <p style={{ margin: 0 }}>
          This will <strong>DROP all existing tables</strong> in the target PostgreSQL database and
          load all tables and data currently in this database into it. This action cannot be undone
          on the target database.
        </p>
      </Modal>
    </>
  );
}
