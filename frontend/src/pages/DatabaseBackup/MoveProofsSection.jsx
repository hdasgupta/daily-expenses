/**
 * @file frontend/src/pages/DatabaseBackup/MoveProofsSection.jsx
 * @description Move Proofs to New S3/Neon Bucket card and transfer report.
 */

import React from "react";
import { AlertTriangle, CheckCircle2, FolderSync, XCircle } from "lucide-react";

export default function MoveProofsSection({
  deleteSourceProofs,
  formatBytesLabel,
  handleOpenMoveProofsModal,
  moveProofsReport,
  movingProofs,
  setDeleteSourceProofs,
  setTargetBucketAccessKey,
  setTargetBucketEndpoint,
  setTargetBucketName,
  setTargetBucketRegion,
  setTargetBucketSecretKey,
  targetBucketAccessKey,
  targetBucketEndpoint,
  targetBucketName,
  targetBucketRegion,
  targetBucketSecretKey,
}) {
  return (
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
  );
}
