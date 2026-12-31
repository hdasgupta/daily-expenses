/**
 * @file frontend/src/pages/JobStatus/JobStatusModals.jsx
 * @description Edit scheduled job modal and delete confirmation dialogs for Job Status.
 */

import React from "react";
import Modal from "../../components/Modal/Modal";
import ConfirmDialog from "../../components/ConfirmDialog/ConfirmDialog";
import ScheduledReportForm from "../../components/ScheduledReportForm/ScheduledReportForm";

export default function JobStatusModals({
  deleteBusy,
  deletingJob,
  deletingOneTimeJob,
  editBusy,
  editingJob,
  oneTimeDeleteBusy,
  removeJob,
  removeOneTimeJob,
  reportForJob,
  saveEdit,
  setDeletingJob,
  setDeletingOneTimeJob,
  setEditingJob,
}) {
  return (
    <>
      <Modal
        open={Boolean(editingJob)}
        title={editingJob ? `Edit ${editingJob.name}` : "Edit scheduled report"}
        onClose={() => editBusy || setEditingJob(null)}
      >
        {editingJob ? (
          <ScheduledReportForm
            report={reportForJob(editingJob)}
            job={editingJob}
            recipient={editingJob.owner_email}
            onSubmit={saveEdit}
            busy={editBusy}
          />
        ) : null}
      </Modal>

      <ConfirmDialog
        open={Boolean(deletingOneTimeJob)}
        title="Remove one-time report email"
        message={
          deletingOneTimeJob
            ? `Remove “${deletingOneTimeJob.name}”? The one-time email will no longer be sent.`
            : ""
        }
        onCancel={() => oneTimeDeleteBusy || setDeletingOneTimeJob(null)}
        onConfirm={removeOneTimeJob}
        busy={oneTimeDeleteBusy}
      />

      <ConfirmDialog
        open={Boolean(deletingJob)}
        title="Remove scheduled report"
        message={
          deletingJob ? `Remove “${deletingJob.name}”? Future emails for this job will stop.` : ""
        }
        onCancel={() => deleteBusy || setDeletingJob(null)}
        onConfirm={removeJob}
        busy={deleteBusy}
      />
    </>
  );
}
