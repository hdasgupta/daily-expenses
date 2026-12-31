/**
 * @file frontend/src/pages/DatabaseBackup/DatabaseBackupModals.jsx
 * @description Clean-database PIN modal and Move-proofs confirmation modal.
 */

import React from "react";
import { Database } from "lucide-react";
import Modal from "../../components/Modal/Modal";

export default function DatabaseBackupModals({
  cleanModalOpen,
  cleaning,
  deleteSourceProofs,
  handleCleanDatabase,
  handleConfirmMoveProofs,
  moveProofsModalOpen,
  movingProofs,
  resetPinInput,
  setCleanModalOpen,
  setMoveProofsModalOpen,
  setResetPinInput,
  targetBucketName,
}) {
  return (
    <>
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
    </>
  );
}
