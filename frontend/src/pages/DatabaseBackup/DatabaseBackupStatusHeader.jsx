/**
 * @file frontend/src/pages/DatabaseBackup/DatabaseBackupStatusHeader.jsx
 * @description Page heading, biometric gate badge, last action result banner, and DB status KPIs.
 */

import React from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Fingerprint,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";

export default function DatabaseBackupStatusHeader({
  biometricAvailable,
  isClean,
  lastResult,
  loadStatus,
  loading,
  status,
}) {
  return (
    <>
      <div className="page-heading">
        <div>
          <h1 style={{ display: "flex", alignItems: "center", gap: 8, margin: 0, flexWrap: "wrap" }}>
            <Database size={22} />
            Backup &amp; Restore
            {biometricAvailable ? (
              <span
                className="chip"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 4,
                  fontSize: "0.75rem",
                  fontWeight: 600,
                }}
                title="High-impact actions require Android fingerprint or face unlock"
              >
                <Fingerprint size={13} />
                Biometric Gate Active
              </span>
            ) : null}
          </h1>
          <p className="muted" style={{ margin: "4px 0 0" }}>
            Admin-only tool to export data as ZIP, clean the database keeping only admin user(s),
            and restore from a backup ZIP when the database is empty.
          </p>
        </div>
        <button
          type="button"
          className="secondary"
          onClick={loadStatus}
          disabled={loading}
          style={{ whiteSpace: "nowrap" }}
        >
          <RefreshCw size={15} />
          {loading ? "Refreshing…" : "Refresh Status"}
        </button>
      </div>

      {lastResult ? (
        <div
          className="card"
          style={{
            marginBottom: 14,
            display: "flex",
            alignItems: "center",
            gap: 10,
            borderColor:
              lastResult.type === "error" ? "var(--danger, #dc2626)" : "var(--success, #16a34a)",
          }}
        >
          {lastResult.type === "error" ? (
            <AlertTriangle size={18} style={{ color: "var(--danger, #dc2626)", flexShrink: 0 }} />
          ) : (
            <CheckCircle2 size={18} style={{ color: "var(--success, #16a34a)", flexShrink: 0 }} />
          )}
          <span>{lastResult.message}</span>
        </div>
      ) : null}

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
          gap: 12,
          marginBottom: 14,
        }}
      >
        <div className="card">
          <div className="muted" style={{ fontSize: 12 }}>
            Database State
          </div>
          <div
            style={{
              marginTop: 6,
              fontSize: 18,
              fontWeight: 700,
              display: "flex",
              alignItems: "center",
              gap: 6,
            }}
          >
            {status ? (
              isClean ? (
                <>
                  <CheckCircle2 size={18} style={{ color: "#16a34a" }} />
                  Empty (Ready to Restore)
                </>
              ) : (
                <>
                  <AlertTriangle size={18} style={{ color: "#f59e0b" }} />
                  Contains Data
                </>
              )
            ) : (
              "Loading…"
            )}
          </div>
        </div>
        <div className="card">
          <div className="muted" style={{ fontSize: 12 }}>
            Data Rows (Excl. Admin &amp; RBAC)
          </div>
          <div style={{ marginTop: 6, fontSize: 22, fontWeight: 700 }}>
            {status ? status.totalDataRows.toLocaleString("en-IN") : "—"}
          </div>
        </div>
        <div className="card">
          <div className="muted" style={{ fontSize: 12 }}>
            Admin Users Preserved
          </div>
          <div
            style={{
              marginTop: 6,
              fontSize: 22,
              fontWeight: 700,
              display: "flex",
              alignItems: "center",
              gap: 6,
            }}
          >
            <ShieldCheck size={18} style={{ color: "#16a34a" }} />
            {status ? status.adminUserCount : "—"}
          </div>
        </div>
        <div className="card">
          <div className="muted" style={{ fontSize: 12 }}>
            Non-Admin Users
          </div>
          <div style={{ marginTop: 6, fontSize: 22, fontWeight: 700 }}>
            {status ? status.nonAdminUserCount : "—"}
          </div>
        </div>
      </div>
    </>
  );
}
