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

import DatabaseBackupStatusHeader from "./DatabaseBackupStatusHeader";
import DatabaseBackupCards from "./DatabaseBackupCards";
import CloneDatabaseSection from "./CloneDatabaseSection";
import MoveProofsSection from "./MoveProofsSection";
import DatabaseBackupModals from "./DatabaseBackupModals";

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
      <DatabaseBackupStatusHeader
        biometricAvailable={biometricAvailable}
        isClean={isClean}
        lastResult={lastResult}
        loadStatus={loadStatus}
        loading={loading}
        status={status}
      />

      <DatabaseBackupCards
        backingUp={backingUp}
        cleaning={cleaning}
        confirmNewPin={confirmNewPin}
        currentPin={currentPin}
        fileInputRef={fileInputRef}
        handleDownloadBackup={handleDownloadBackup}
        handleRestore={handleRestore}
        handleSaveResetPin={handleSaveResetPin}
        hasResetPin={hasResetPin}
        isClean={isClean}
        newPin={newPin}
        nonEmptyTables={nonEmptyTables}
        restoring={restoring}
        savingPin={savingPin}
        selectedFile={selectedFile}
        setCleanModalOpen={setCleanModalOpen}
        setConfirmNewPin={setConfirmNewPin}
        setCurrentPin={setCurrentPin}
        setNewPin={setNewPin}
        setResetPinInput={setResetPinInput}
        setSelectedFile={setSelectedFile}
        status={status}
      />

      <CloneDatabaseSection
        cloneModalOpen={cloneModalOpen}
        cloneReport={cloneReport}
        cloning={cloning}
        handleConfirmCloneToTarget={handleConfirmCloneToTarget}
        handleOpenCloneModal={handleOpenCloneModal}
        setCloneModalOpen={setCloneModalOpen}
        setTargetDbPassword={setTargetDbPassword}
        setTargetDbSsl={setTargetDbSsl}
        setTargetDbUrl={setTargetDbUrl}
        setTargetDbUser={setTargetDbUser}
        targetDbPassword={targetDbPassword}
        targetDbSsl={targetDbSsl}
        targetDbUrl={targetDbUrl}
        targetDbUser={targetDbUser}
      />

      <MoveProofsSection
        deleteSourceProofs={deleteSourceProofs}
        formatBytesLabel={formatBytesLabel}
        handleOpenMoveProofsModal={handleOpenMoveProofsModal}
        moveProofsReport={moveProofsReport}
        movingProofs={movingProofs}
        setDeleteSourceProofs={setDeleteSourceProofs}
        setTargetBucketAccessKey={setTargetBucketAccessKey}
        setTargetBucketEndpoint={setTargetBucketEndpoint}
        setTargetBucketName={setTargetBucketName}
        setTargetBucketRegion={setTargetBucketRegion}
        setTargetBucketSecretKey={setTargetBucketSecretKey}
        targetBucketAccessKey={targetBucketAccessKey}
        targetBucketEndpoint={targetBucketEndpoint}
        targetBucketName={targetBucketName}
        targetBucketRegion={targetBucketRegion}
        targetBucketSecretKey={targetBucketSecretKey}
      />

      <DatabaseBackupModals
        cleanModalOpen={cleanModalOpen}
        cleaning={cleaning}
        deleteSourceProofs={deleteSourceProofs}
        handleCleanDatabase={handleCleanDatabase}
        handleConfirmMoveProofs={handleConfirmMoveProofs}
        moveProofsModalOpen={moveProofsModalOpen}
        movingProofs={movingProofs}
        resetPinInput={resetPinInput}
        setCleanModalOpen={setCleanModalOpen}
        setMoveProofsModalOpen={setMoveProofsModalOpen}
        setResetPinInput={setResetPinInput}
        targetBucketName={targetBucketName}
      />
    </div>
  );
}
