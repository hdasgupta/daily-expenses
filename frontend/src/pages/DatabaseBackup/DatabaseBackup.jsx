/**
 * @file frontend/src/pages/DatabaseBackup/DatabaseBackup.jsx
 * @description Admin-only Backup & Restore page for exporting database ZIP archives, configuring the encrypted 4-digit reset PIN, cleaning non-admin data, and restoring from ZIP when empty.
 * @exports DatabaseBackup
 */

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  Fingerprint,
  FolderSync,
  KeyRound,
  RefreshCw,
  Server,
  ShieldCheck,
  Trash2,
  Upload,
  XCircle,
} from "lucide-react";
import Modal from "../../components/Modal/Modal";
import { api, downloadApiPostBlob, showToast } from "../../lib/api";
import { isNativeBiometricAvailable, requireBiometricGate } from "../../lib/biometricGate";

function formatLocalTimestamp() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}`;
}

export default function DatabaseBackup({ user }) {
  const isAdmin =
    String(user?.role || user?.role_name || "")
      .trim()
      .toLowerCase() === "admin";
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [cleanModalOpen, setCleanModalOpen] = useState(false);
  const [resetPinInput, setResetPinInput] = useState("");
  const [savingPin, setSavingPin] = useState(false);
  const [currentPin, setCurrentPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirmNewPin, setConfirmNewPin] = useState("");
  const [selectedFile, setSelectedFile] = useState(null);
  const [lastResult, setLastResult] = useState(null);
  const fileInputRef = useRef(null);
  const [targetDbUrl, setTargetDbUrl] = useState("");
  const [targetDbUser, setTargetDbUser] = useState("");
  const [targetDbPassword, setTargetDbPassword] = useState("");
  const [targetDbSsl, setTargetDbSsl] = useState("auto");
  const [cloneModalOpen, setCloneModalOpen] = useState(false);
  const [cloning, setCloning] = useState(false);
  const [cloneReport, setCloneReport] = useState(null);
  const [targetBucketName, setTargetBucketName] = useState("");
  const [targetBucketEndpoint, setTargetBucketEndpoint] = useState("");
  const [targetBucketRegion, setTargetBucketRegion] = useState("");
  const [targetBucketAccessKey, setTargetBucketAccessKey] = useState("");
  const [targetBucketSecretKey, setTargetBucketSecretKey] = useState("");
  const [deleteSourceProofs, setDeleteSourceProofs] = useState(true);
  const [moveProofsModalOpen, setMoveProofsModalOpen] = useState(false);
  const [movingProofs, setMovingProofs] = useState(false);
  const [moveProofsReport, setMoveProofsReport] = useState(null);
  const [biometricAvailable, setBiometricAvailable] = useState(false);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api("/admin/database/status", {
        silent: true,
      });
      setStatus(data);
    } catch (err) {
      showToast("error", err?.message || "Failed to load database status.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isAdmin) return;
    void loadStatus();
    let mounted = true;
    void isNativeBiometricAvailable().then((res) => {
      if (mounted) setBiometricAvailable(Boolean(res?.available));
    });
    return () => {
      mounted = false;
    };
  }, [isAdmin, loadStatus]);

  const handleOpenCloneModal = (event) => {
    event.preventDefault();
    if (!targetDbUrl.trim()) {
      showToast("error", "Please enter a target PostgreSQL connection URL.");
      return;
    }
    setCloneModalOpen(true);
  };

  const handleConfirmCloneToTarget = async () => {
    const gate = await requireBiometricGate({
      title: "Authorize Database Clone",
      subtitle: "Verify with fingerprint or face unlock",
      description: "This will drop all existing tables in the target PostgreSQL database and load all current tables.",
    });
    if (!gate.allowed) {
      showToast("error", gate.message || "Biometric authorization required.");
      return;
    }
    setCloning(true);
    setCloneReport(null);
    try {
      const result = await api("/admin/database/clone-to-target", {
        method: "POST",
        skipOfflineQueue: true,
        body: JSON.stringify({
          connectionUrl: targetDbUrl.trim(),
          username: targetDbUser.trim() || undefined,
          password: targetDbPassword || undefined,
          ssl: targetDbSsl,
        }),
        loadingMessage: "Dropping target tables & loading all database tables…",
      });
      setCloneModalOpen(false);
      setCloneReport(result);
      const msg =
        result.failedTables > 0
          ? `Cloned ${result.succeededTables}/${result.totalTables} tables (${result.failedTables} failed).`
          : `Cloned all ${result.succeededTables} tables (${Number(result.totalLoadedRows || 0).toLocaleString("en-IN")} rows) to ${result.target?.database || "target DB"}.`;
      setLastResult({
        type: result.failedTables > 0 ? "error" : "success",
        message: msg,
      });
      showToast(result.failedTables > 0 ? "warning" : "success", msg);
    } catch (err) {
      showToast("error", err?.message || "Failed to clone database to target.");
    } finally {
      setCloning(false);
    }
  };

  const formatBytesLabel = (bytes) => {
    const n = Number(bytes || 0);
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  };

  const handleOpenMoveProofsModal = (event) => {
    event.preventDefault();
    const clean = targetBucketName.trim();
    if (!clean) {
      showToast("error", "Please enter a target bucket name.");
      return;
    }
    if (clean.includes("/") || /^https?:/i.test(clean)) {
      showToast("error", "Enter only the plain bucket name (not the full endpoint URL).");
      return;
    }
    setMoveProofsModalOpen(true);
  };

  const handleConfirmMoveProofs = async () => {
    const gate = await requireBiometricGate({
      title: deleteSourceProofs ? "Authorize Move Proofs" : "Authorize Copy Proofs",
      subtitle: "Verify with fingerprint or face unlock",
      description: deleteSourceProofs
        ? `Transfer all proof files to "${targetBucketName.trim()}" and delete originals from the source bucket.`
        : `Copy all proof files to "${targetBucketName.trim()}".`,
    });
    if (!gate.allowed) {
      showToast("error", gate.message || "Biometric authorization required.");
      return;
    }
    setMovingProofs(true);
    setMoveProofsReport(null);
    try {
      const result = await api("/admin/database/move-proofs", {
        method: "POST",
        skipOfflineQueue: true,
        body: JSON.stringify({
          targetBucket: targetBucketName.trim(),
          targetEndpoint: targetBucketEndpoint.trim() || undefined,
          targetRegion: targetBucketRegion.trim() || undefined,
          targetAccessKeyId: targetBucketAccessKey.trim() || undefined,
          targetSecretAccessKey: targetBucketSecretKey.trim() || undefined,
          deleteFromSource: deleteSourceProofs,
        }),
        loadingMessage: deleteSourceProofs
          ? "Moving all proofs to the new bucket…"
          : "Copying all proofs to the new bucket…",
      });
      setMoveProofsModalOpen(false);
      setMoveProofsReport(result);
      const verb = deleteSourceProofs ? "Moved" : "Copied";
      const msg =
        result.totalObjects === 0
          ? `No proofs found in source bucket "${result.source?.bucket || ""}".`
          : result.failedCount > 0
            ? `${verb} ${result.succeededCount}/${result.totalObjects} proofs (${result.failedCount} failed).`
            : `${verb} all ${result.succeededCount} proofs (${formatBytesLabel(result.totalBytes)}) to "${result.target?.bucket}".`;
      setLastResult({
        type: result.failedCount > 0 ? "error" : "success",
        message: msg,
      });
      showToast(result.failedCount > 0 ? "warning" : "success", msg);
    } catch (err) {
      showToast("error", err?.message || "Failed to move proofs to the new bucket.");
    } finally {
      setMovingProofs(false);
    }
  };

  const handleDownloadBackup = async () => {
    setBackingUp(true);
    try {
      const blob = await downloadApiPostBlob("/admin/database/backup", {});
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `daily-expenses-backup-${formatLocalTimestamp()}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setLastResult({
        type: "success",
        message: "Backup ZIP downloaded (all tables exported except admin user data).",
      });
      showToast("success", "Database backup ZIP downloaded.");
    } catch (err) {
      showToast("error", err?.message || "Failed to generate backup ZIP.");
    } finally {
      setBackingUp(false);
    }
  };

  const handleSaveResetPin = async (e) => {
    e.preventDefault();
    const hasPin = Boolean(status?.hasResetPin);
    const cleanCurrent = currentPin.trim();
    const cleanNew = newPin.trim();
    const cleanConfirm = confirmNewPin.trim();

    if (hasPin && !/^\d{4}$/.test(cleanCurrent)) {
      showToast("error", "Enter your current 4-digit reset PIN.");
      return;
    }
    if (!/^\d{4}$/.test(cleanNew)) {
      showToast("error", "New reset PIN must be exactly 4 digits.");
      return;
    }
    if (cleanNew !== cleanConfirm) {
      showToast("error", "New PIN and confirmation PIN do not match.");
      return;
    }

    setSavingPin(true);
    try {
      await api("/admin/database/reset-pin", {
        method: "PUT",
        body: JSON.stringify({
          currentPin: hasPin ? cleanCurrent : undefined,
          newPin: cleanNew,
        }),
        loadingMessage: hasPin ? "Updating reset PIN…" : "Saving reset PIN…",
      });
      setCurrentPin("");
      setNewPin("");
      setConfirmNewPin("");
      showToast("success", hasPin ? "Reset PIN updated." : "4-digit reset PIN set.");
      setLastResult({
        type: "success",
        message: hasPin
          ? "4-digit reset PIN updated and stored encrypted in database."
          : "4-digit reset PIN created and stored encrypted in database.",
      });
      await loadStatus();
    } catch (err) {
      showToast("error", err?.message || "Failed to save reset PIN.");
    } finally {
      setSavingPin(false);
    }
  };

  const handleCleanDatabase = async (e) => {
    e.preventDefault();
    const cleanPin = resetPinInput.trim();
    if (!/^\d{4}$/.test(cleanPin)) {
      showToast("error", "Enter a valid 4-digit reset PIN.");
      return;
    }
    const gate = await requireBiometricGate({
      title: "Authorize Clean Database",
      subtitle: "Confirm with fingerprint or face unlock alongside your 4-digit PIN",
      description: "This will permanently delete all non-admin data across all tables.",
    });
    if (!gate.allowed) {
      showToast("error", gate.message || "Biometric authorization required.");
      return;
    }
    setCleaning(true);
    try {
      const res = await api("/admin/database/clean", {
        method: "POST",
        body: JSON.stringify({ resetPin: cleanPin }),
        loadingMessage: "Cleaning database…",
      });
      setCleanModalOpen(false);
      setResetPinInput("");
      setLastResult({
        type: "success",
        message: `Database cleaned: ${res.truncatedTables} table(s) emptied, ${res.deletedUsers} non-admin user(s) removed, ${res.remainingAdminUsers} admin user(s) kept.`,
      });
      showToast("success", "Database cleaned. Admin user preserved.");
      await loadStatus();
    } catch (err) {
      showToast("error", err?.message || "Failed to clean database.");
    } finally {
      setCleaning(false);
    }
  };

  const handleRestore = async () => {
    if (!status?.isCleanForRestore) {
      showToast("error", "Clean the database first before restoring from a backup ZIP.");
      return;
    }
    if (!selectedFile) {
      showToast("error", "Please select a backup ZIP file first.");
      return;
    }
    setRestoring(true);
    try {
      const formData = new FormData();
      formData.append("file", selectedFile);
      const res = await api("/admin/database/restore", {
        method: "POST",
        body: formData,
        loadingMessage: "Restoring database from ZIP…",
      });
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      setLastResult({
        type: "success",
        message: `Restore complete: ${res.totalRowsRestored} row(s) restored across ${res.restoredTables} table(s).`,
      });
      showToast("success", "Database restored successfully.");
      await loadStatus();
    } catch (err) {
      const msg = err?.message || "Failed to restore database.";
      setLastResult({ type: "error", message: msg });
      showToast("error", msg);
      await loadStatus();
    } finally {
      setRestoring(false);
    }
  };

  const isClean = Boolean(status?.isCleanForRestore);
  const hasResetPin = Boolean(status?.hasResetPin);
  const nonEmptyTables = status?.nonEmptyTables || [];

  if (!isAdmin) {
    return (
      <div className="page-container">
        <div className="card" style={{ maxWidth: 520, margin: "40px auto", textAlign: "center" }}>
          <h2 style={{ marginTop: 0 }}>Admin access required</h2>
          <p className="muted" style={{ marginBottom: 0 }}>
            Backup &amp; Restore is restricted to administrator accounts.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="page-container">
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

      <section className="card" style={{ display: "grid", gap: "14px" }}>
        <div className="section-title" style={{ marginBottom: 0 }}>
          <div>
            <h2 style={{ margin: 0, display: "flex", alignItems: "center", gap: "8px" }}>
              <FolderSync size={18} />
              Move Proofs to New Bucket
            </h2>
            <p className="muted" style={{ margin: "4px 0 0" }}>
              Transfer all stored expense proof files from the currently configured S3-compatible
              bucket into a new bucket and view a per-file status report.
            </p>
          </div>
        </div>

        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: "10px",
            alignItems: "center",
            padding: "8px 12px",
            borderRadius: "10px",
            background: "var(--soft)",
            border: "1px solid var(--line)",
            fontSize: "0.84rem",
          }}
        >
          <span>
            <strong>Current Source Bucket:</strong>{" "}
            {status?.storage?.configured ? (
              <code>{status.storage.bucket}</code>
            ) : (
              <span style={{ color: "#dc2626" }}>Not configured</span>
            )}
          </span>
          {status?.storage?.endpoint ? (
            <>
              <span>·</span>
              <span>
                <strong>Endpoint:</strong> <code>{status.storage.endpoint}</code>
              </span>
            </>
          ) : null}
          {status?.storage?.region ? (
            <>
              <span>·</span>
              <span>
                <strong>Region:</strong> <code>{status.storage.region}</code>
              </span>
            </>
          ) : null}
        </div>

        <form onSubmit={handleOpenMoveProofsModal} className="form-grid">
          <label>
            Target Bucket Name *
            <input
              type="text"
              required
              autoComplete="off"
              value={targetBucketName}
              onChange={(e) => setTargetBucketName(e.target.value)}
              placeholder="e.g. daily-expenses-proofs-v2"
              disabled={movingProofs || !status?.storage?.configured}
            />
          </label>
          <label>
            Target S3 Endpoint URL (optional)
            <input
              type="text"
              autoComplete="off"
              value={targetBucketEndpoint}
              onChange={(e) => setTargetBucketEndpoint(e.target.value)}
              placeholder="Leave blank to reuse current endpoint"
              disabled={movingProofs || !status?.storage?.configured}
            />
          </label>
          <label>
            Target Region (optional)
            <input
              type="text"
              autoComplete="off"
              value={targetBucketRegion}
              onChange={(e) => setTargetBucketRegion(e.target.value)}
              placeholder={status?.storage?.region || "us-east-2"}
              disabled={movingProofs || !status?.storage?.configured}
            />
          </label>
          <label>
            Target Access Key ID (optional)
            <input
              type="text"
              autoComplete="off"
              value={targetBucketAccessKey}
              onChange={(e) => setTargetBucketAccessKey(e.target.value)}
              placeholder="Leave blank to reuse current key"
              disabled={movingProofs || !status?.storage?.configured}
            />
          </label>
          <label>
            Target Secret Access Key (optional)
            <input
              type="password"
              autoComplete="new-password"
              value={targetBucketSecretKey}
              onChange={(e) => setTargetBucketSecretKey(e.target.value)}
              placeholder="Leave blank to reuse current secret"
              disabled={movingProofs || !status?.storage?.configured}
            />
          </label>
          <label
            style={{
              gridColumn: "1 / -1",
              display: "flex",
              flexDirection: "row",
              alignItems: "center",
              gap: "8px",
              cursor: "pointer",
            }}
          >
            <input
              type="checkbox"
              checked={deleteSourceProofs}
              onChange={(e) => setDeleteSourceProofs(e.target.checked)}
              disabled={movingProofs}
              style={{ width: "auto", margin: 0 }}
            />
            <span>Delete proofs from source bucket after successful upload (Move)</span>
          </label>
          <div style={{ display: "flex", alignItems: "flex-end", gridColumn: "1 / -1" }}>
            <button
              type="submit"
              className="primary"
              disabled={movingProofs || !status?.storage?.configured || !targetBucketName.trim()}
            >
              <FolderSync size={16} />
              <span>
                {movingProofs
                  ? deleteSourceProofs
                    ? "Moving Proofs…"
                    : "Copying Proofs…"
                  : deleteSourceProofs
                    ? "Move All Proofs to New Bucket"
                    : "Copy All Proofs to New Bucket"}
              </span>
            </button>
          </div>
        </form>

        {moveProofsReport ? (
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
                <strong>Transfer:</strong> <code>{moveProofsReport.source?.bucket}</code> →{" "}
                <code>{moveProofsReport.target?.bucket}</code>
              </span>
              <span>·</span>
              <span style={{ color: "#16a34a" }}>
                <strong>Succeeded:</strong> {moveProofsReport.succeededCount}/
                {moveProofsReport.totalObjects}
              </span>
              {moveProofsReport.failedCount > 0 ? (
                <>
                  <span>·</span>
                  <span style={{ color: "#dc2626" }}>
                    <strong>Failed:</strong> {moveProofsReport.failedCount}
                  </span>
                </>
              ) : null}
              {moveProofsReport.deleteFromSource ? (
                <>
                  <span>·</span>
                  <span>
                    <strong>Deleted from Source:</strong> {moveProofsReport.deletedCount}
                  </span>
                </>
              ) : null}
              <span>·</span>
              <span>
                <strong>Total Size:</strong> {formatBytesLabel(moveProofsReport.totalBytes)}
              </span>
              <span>·</span>
              <span>
                <strong>Time:</strong>{" "}
                {(Number(moveProofsReport.durationMs || 0) / 1000).toFixed(2)}s
              </span>
            </div>

            <div
              style={{
                padding: "8px 12px",
                borderRadius: "10px",
                border: "1px solid rgba(23, 105, 170, 0.3)",
                background: "rgba(23, 105, 170, 0.08)",
                fontSize: "0.82rem",
              }}
            >
              <strong>Next step:</strong> Update <code>AWS_S3_BUCKET</code> (and endpoint/keys if
              changed) in your backend environment variables to{" "}
              <code>{moveProofsReport.target?.bucket}</code> and redeploy so the app serves proofs
              from the new bucket.
            </div>

            {Array.isArray(moveProofsReport.objects) && moveProofsReport.objects.length > 0 ? (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Proof Key</th>
                      <th style={{ textAlign: "right" }}>Size</th>
                      <th style={{ textAlign: "right" }}>Duration</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {moveProofsReport.objects.map((obj, idx) => (
                      <tr key={obj.key}>
                        <td>{idx + 1}</td>
                        <td>
                          <code>{obj.key}</code>
                        </td>
                        <td style={{ textAlign: "right" }}>{formatBytesLabel(obj.size)}</td>
                        <td style={{ textAlign: "right" }}>{obj.durationMs} ms</td>
                        <td>
                          {obj.status === "moved" || obj.status === "copied" ? (
                            <span
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: "4px",
                                color: "#16a34a",
                                fontWeight: 600,
                              }}
                            >
                              <CheckCircle2 size={14} />{" "}
                              {obj.status === "moved" ? "Moved" : "Copied"}
                            </span>
                          ) : obj.status === "copied_warn" ? (
                            <span
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: "4px",
                                color: "#d97706",
                                fontWeight: 600,
                              }}
                              title={obj.error || "Copied with warning"}
                            >
                              <AlertTriangle size={14} /> Copied (source delete failed)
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
                              title={obj.error || "Failed"}
                            >
                              <XCircle size={14} /> Failed{obj.error ? `: ${obj.error}` : ""}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      <Modal
        open={moveProofsModalOpen}
        title={
          deleteSourceProofs
            ? "Confirm Move Proofs to New Bucket"
            : "Confirm Copy Proofs to New Bucket"
        }
        onClose={() => !movingProofs && setMoveProofsModalOpen(false)}
        footer={
          <>
            <button
              type="button"
              className="secondary"
              onClick={() => setMoveProofsModalOpen(false)}
              disabled={movingProofs}
            >
              Cancel
            </button>
            <button
              type="button"
              className="primary"
              onClick={() => void handleConfirmMoveProofs()}
              disabled={movingProofs}
            >
              {movingProofs
                ? deleteSourceProofs
                  ? "Moving…"
                  : "Copying…"
                : deleteSourceProofs
                  ? "Confirm Move"
                  : "Confirm Copy"}
            </button>
          </>
        }
      >
        <p style={{ margin: 0 }}>
          {deleteSourceProofs ? (
            <>
              This will upload every proof from{" "}
              <code>{status?.storage?.bucket || "source bucket"}</code> into{" "}
              <code>{targetBucketName.trim()}</code> and then{" "}
              <strong>delete each transferred proof from the source bucket</strong>. Remember to
              update <code>AWS_S3_BUCKET</code> and redeploy afterward.
            </>
          ) : (
            <>
              This will copy every proof from{" "}
              <code>{status?.storage?.bucket || "source bucket"}</code> into{" "}
              <code>{targetBucketName.trim()}</code> while keeping the originals in the source
              bucket.
            </>
          )}
        </p>
      </Modal>

      <Modal
        open={cleanModalOpen}
        title="Confirm Clean Database"
        onClose={() => setCleanModalOpen(false)}
        footer={
          <>
            <button
              type="button"
              className="secondary"
              onClick={() => setCleanModalOpen(false)}
              disabled={cleaning}
            >
              Cancel
            </button>
            <button
              type="submit"
              form="clean-db-form"
              className="primary"
              style={{ background: "#dc2626", borderColor: "#dc2626" }}
              disabled={cleaning || !/^\d{4}$/.test(resetPinInput.trim())}
            >
              {cleaning ? "Cleaning…" : "Confirm Clean"}
            </button>
          </>
        }
      >
        <form id="clean-db-form" onSubmit={handleCleanDatabase} className="form-grid">
          <p style={{ margin: 0, gridColumn: "1 / -1" }}>
            This will permanently delete <strong>all data across all tables</strong> and remove all
            non-admin users. Only admin user(s) in the <code>users</code> table and system
            settings/roles will remain. Make sure you have downloaded a backup ZIP first.
          </p>
          <label style={{ gridColumn: "1 / -1" }}>
            Enter 4-digit Reset PIN
            <input
              type="password"
              inputMode="numeric"
              pattern="\d{4}"
              maxLength={4}
              autoFocus
              autoComplete="off"
              value={resetPinInput}
              onChange={(e) => setResetPinInput(e.target.value.replace(/\D/g, "").slice(0, 4))}
              placeholder="••••"
            />
          </label>
        </form>
      </Modal>
    </div>
  );
}
