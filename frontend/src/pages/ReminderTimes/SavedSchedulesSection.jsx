/**
 * @file frontend/src/pages/ReminderTimes/SavedSchedulesSection.jsx
 * @description Configured location reminder schedules list and removal confirmation modal.
 */

import React from "react";
import { Clock, Edit3, Pencil, Trash2 } from "lucide-react";
import Modal from "../../components/Modal/Modal";
import { DEFAULT_TIMES, MEALS, REMINDER_LABELS, formatHm12h } from "./reminderTimesHelpers";

export default function SavedSchedulesSection({
  confirmRemove,
  confirmRemoveSchedule,
  groupedSavedRows,
  handleLocationChange,
  handleRemoveSchedule,
  loading,
  saving,
  setConfirmRemove,
}) {
  return (
    <>
      <section className="card">
        <div className="sors-section-header">
          <Clock size={18} />
          <h2>Configured Location Schedules</h2>
        </div>
        {loading ? (
          <p className="muted">Loading schedules…</p>
        ) : groupedSavedRows.length === 0 ? (
          <p className="muted">
            No custom location schedules saved yet. Defaults apply (Breakfast &amp; Lunch at 11:00
            AM; Evening Snacks, Dinner, Marketing List, Stock Coverage Shortfall &amp; No Recipes at 9:00
            PM).
          </p>
        ) : (
          <div className="table-wrap sors-schedules-wrap">
            <table className="data-table sors-schedules-table">
              <thead>
                <tr>
                  <th>Reminder</th>
                  {groupedSavedRows.map((grp) => (
                    <th key={grp.locKey}>{grp.locName}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {MEALS.map((meal) => (
                  <tr key={meal}>
                    <td className="sors-timing-cell">
                      <strong>{REMINDER_LABELS[meal] || meal}</strong>
                    </td>
                    {groupedSavedRows.map((grp) => {
                      const s = grp.byMeal[meal];
                      if (!s) {
                        return (
                          <td key={grp.locKey} className="sors-schedule-cell muted">
                            <span className="sors-cell-time">
                              {formatHm12h(DEFAULT_TIMES[meal])}
                            </span>
                            <span className="sors-cell-badge is-default">Default</span>
                          </td>
                        );
                      }
                      const isPaused = s.enabled === false;
                      return (
                        <td key={grp.locKey} className="sors-schedule-cell">
                          <span className="sors-cell-time">{formatHm12h(s.reminderTime)}</span>
                          {isPaused ? (
                            <span className="sors-cell-badge is-paused">Paused</span>
                          ) : null}
                        </td>
                      );
                    })}
                  </tr>
                ))}
                <tr>
                  <td className="sors-timing-cell">
                    <strong>Action</strong>
                  </td>
                  {groupedSavedRows.map((grp) => (
                    <td key={grp.locKey} className="sors-schedule-cell">
                      <div className="sors-action-group">
                        <button
                          type="button"
                          className="icon-button sors-icon-btn"
                          title={`Edit ${grp.locName}`}
                          aria-label={`Edit ${grp.locName}`}
                          disabled={saving}
                          onClick={() => handleLocationChange(grp.locKey, true)}
                        >
                          <Pencil size={15} />
                        </button>
                        <button
                          type="button"
                          className="icon-button danger sors-icon-btn"
                          title={`Remove ${grp.locName}`}
                          aria-label={`Remove ${grp.locName}`}
                          disabled={saving}
                          onClick={() => handleRemoveSchedule(grp.locKey, grp.locName)}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Modal
        open={Boolean(confirmRemove)}
        title="Remove Custom Reminder Times"
        onClose={() => !saving && setConfirmRemove(null)}
        footer={
          <>
            <button
              type="button"
              className="secondary"
              disabled={saving}
              onClick={() => setConfirmRemove(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="danger"
              disabled={saving}
              onClick={() => void confirmRemoveSchedule()}
            >
              {saving ? "Removing…" : "Remove"}
            </button>
          </>
        }
      >
        <p style={{ margin: 0 }}>
          Remove custom reminder times for{" "}
          <strong>{confirmRemove?.locName || "this location"}</strong>? Default times (11:00 AM /
          9:00 PM) will apply.
        </p>
      </Modal>
    </>
  );
}
