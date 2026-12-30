/**
 * @file frontend/src/pages/DatabaseBackup/DatabaseBackupCards.jsx
 * @description Backup ZIP, Clean DB, Restore ZIP, Reset PIN, and Table Row Counts cards.
 */

import React from "react";
import { Database, Download, KeyRound, Trash2, Upload } from "lucide-react";

export default function DatabaseBackupCards({
  backingUp,
  cleaning,
  confirmNewPin,
  currentPin,
  fileInputRef,
  handleDownloadBackup,
  handleRestore,
  handleSaveResetPin,
  hasResetPin,
  isClean,
  newPin,
  nonEmptyTables,
  restoring,
  savingPin,
  selectedFile,
  setCleanModalOpen,
  setConfirmNewPin,
  setCurrentPin,
  setNewPin,
  setResetPinInput,
  setSelectedFile,
  status,
}) {
  return (
    <>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
          gap: 14,
          marginBottom: 14,
        }}
      >
        <section className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <h2 style={{ margin: 0, fontSize: 17, display: "flex", alignItems: "center", gap: 8 }}>
            <Download size={18} />
            1. Backup Database (ZIP)
          </h2>
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>
            Downloads a ZIP archive containing all database tables in JSON format, excluding admin
            user records from the <code>users</code> table.
          </p>
          <div style={{ marginTop: "auto", paddingTop: 6 }}>
            <button
              type="button"
              className="primary"
              onClick={handleDownloadBackup}
              disabled={backingUp}
            >
              <Download size={16} />
              {backingUp ? "Preparing ZIP…" : "Download Backup ZIP"}
            </button>
          </div>
        </section>

        <section className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <h2 style={{ margin: 0, fontSize: 17, display: "flex", alignItems: "center", gap: 8 }}>
            <Trash2 size={18} />
            2. Clean Database
          </h2>
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>
            Permanently deletes all data from all database tables and removes all non-admin users,
            keeping only admin user(s) in the <code>users</code> table (and system settings/roles).
          </p>
          {!hasResetPin && status ? (
            <div style={{ fontSize: 12, color: "#d97706" }}>
              Set a 4-digit reset PIN below before cleaning data.
            </div>
          ) : null}
          <div style={{ marginTop: "auto", paddingTop: 6 }}>
            <button
              type="button"
              className="secondary"
              style={{ borderColor: "#dc2626", color: "#dc2626" }}
              onClick={() => {
                setResetPinInput("");
                setCleanModalOpen(true);
              }}
              disabled={cleaning || isClean || !hasResetPin}
              title={
                isClean
                  ? "Database is already clean"
                  : !hasResetPin
                    ? "Set a 4-digit reset PIN first"
                    : "Clean all data except admin user"
              }
            >
              <Trash2 size={16} />
              {isClean ? "Already Clean" : "Clean All Data"}
            </button>
          </div>
        </section>

        <section className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <h2 style={{ margin: 0, fontSize: 17, display: "flex", alignItems: "center", gap: 8 }}>
            <Upload size={18} />
            3. Restore from Backup ZIP
          </h2>
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>
            Restores all backed-up tables from a ZIP file. Allowed <strong>only</strong> when every
            data table is empty (except admin user data in <code>users</code>).
          </p>
          {!isClean && status ? (
            <div style={{ fontSize: 12, color: "#d97706" }}>
              Blocked: {nonEmptyTables.length} table(s) still contain data. Clean database first.
            </div>
          ) : null}
          <input
            ref={fileInputRef}
            type="file"
            className="expense-proof-file-input"
            accept=".zip,application/zip"
            disabled={!isClean || restoring}
            onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
          />
          <div style={{ marginTop: "auto", paddingTop: 6 }}>
            <button
              type="button"
              className="primary"
              onClick={handleRestore}
              disabled={!isClean || !selectedFile || restoring}
            >
              <Upload size={16} />
              {restoring ? "Restoring…" : "Restore Backup"}
            </button>
          </div>
        </section>
      </div>

      <section className="card" style={{ marginBottom: 14 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 10,
            flexWrap: "wrap",
            marginBottom: 10,
          }}
        >
          <h2 style={{ margin: 0, fontSize: 17, display: "flex", alignItems: "center", gap: 8 }}>
            <KeyRound size={18} />
            {hasResetPin ? "Change 4-Digit Reset PIN" : "Set 4-Digit Reset PIN"}
          </h2>
          <span
            style={{
              fontSize: 12,
              color: hasResetPin ? "#16a34a" : "#d97706",
              fontWeight: 600,
            }}
          >
            {status ? (hasResetPin ? "PIN Configured (Encrypted)" : "Not Set") : "Loading…"}
          </span>
        </div>
        <p className="muted" style={{ margin: "0 0 12px", fontSize: 13 }}>
          Required before cleaning database data. Stored encrypted (bcrypt hash) in the database and
          preserved across clean operations.
        </p>
        <form onSubmit={handleSaveResetPin} className="form-grid">
          {hasResetPin ? (
            <label>
              Current PIN
              <input
                type="password"
                inputMode="numeric"
                pattern="\d{4}"
                maxLength={4}
                required
                autoComplete="off"
                placeholder="••••"
                value={currentPin}
                onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
              />
            </label>
          ) : null}
          <label>
            {hasResetPin ? "New 4-Digit PIN" : "4-Digit PIN"}
            <input
              type="password"
              inputMode="numeric"
              pattern="\d{4}"
              maxLength={4}
              required
              autoComplete="new-password"
              placeholder="••••"
              value={newPin}
              onChange={(e) => setNewPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
            />
          </label>
          <label>
            Confirm PIN
            <input
              type="password"
              inputMode="numeric"
              pattern="\d{4}"
              maxLength={4}
              required
              autoComplete="new-password"
              placeholder="••••"
              value={confirmNewPin}
              onChange={(e) => setConfirmNewPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
            />
          </label>
          <div style={{ display: "flex", alignItems: "flex-end" }}>
            <button
              type="submit"
              className="primary"
              disabled={
                savingPin ||
                !/^\d{4}$/.test(newPin) ||
                newPin !== confirmNewPin ||
                (hasResetPin && !/^\d{4}$/.test(currentPin))
              }
            >
              <KeyRound size={15} />
              {savingPin ? "Saving…" : hasResetPin ? "Change PIN" : "Set PIN"}
            </button>
          </div>
        </form>
      </section>

      {status?.tables?.length ? (
        <section className="card">
          <h2 style={{ margin: "0 0 10px", fontSize: 16 }}>Table Row Counts</h2>
          <div className="table-wrap" style={{ overflowX: "auto" }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Table</th>
                  <th style={{ textAlign: "right" }}>Data Rows</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {status.tables.map((t) => (
                  <tr key={t.table}>
                    <td>
                      <code>{t.table}</code>
                    </td>
                    <td style={{ textAlign: "right" }}>
                      {t.table === "users"
                        ? `${t.rowCount} non-admin (${t.adminUserCount} admin kept)`
                        : t.rowCount.toLocaleString("en-IN")}
                    </td>
                    <td>
                      {t.preservedRbac ? (
                        <span className="muted">System RBAC (kept)</span>
                      ) : t.rowCount === 0 ? (
                        <span style={{ color: "#16a34a" }}>Empty</span>
                      ) : (
                        <span style={{ color: "#d97706" }}>Has data</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </>
  );
}
