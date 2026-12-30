/**
 * @file frontend/src/components/ReminderModal/RecipeRequestAlertModal.jsx
 * @description Admin/manager alert modal for newly submitted guest recipe requests.
 */

import React from "react";
import { Bell, Check, UtensilsCrossed, X } from "lucide-react";
import Modal from "../Modal/Modal";
import { formatReadableDate } from "./reminderModalHelpers";

export default function RecipeRequestAlertModal({
  isManagerOrAdmin,
  recipeAlertOpen,
  recipeRequestAlerts,
  dismissRecipeAlerts,
  notifPerm,
  handleEnableNotifications,
  acknowledgeRecipeAlert,
  rejectRecipeAlert,
}) {
  return (
    <Modal
      open={Boolean(isManagerOrAdmin && recipeAlertOpen && recipeRequestAlerts.length > 0)}
      title={`New Recipe Request${recipeRequestAlerts.length > 1 ? `s (${recipeRequestAlerts.length})` : ""}`}
      onClose={dismissRecipeAlerts}
      footer={
        <div
          style={{
            display: "flex",
            gap: "8px",
            alignItems: "center",
            flexWrap: "wrap",
            justifyContent: "flex-end",
            width: "100%",
          }}
        >
          {notifPerm === "default" ? (
            <button
              type="button"
              className="secondary"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                whiteSpace: "nowrap",
              }}
              onClick={handleEnableNotifications}
            >
              <Bell size={14} />
              <span>Enable alerts</span>
            </button>
          ) : null}
          <button type="button" className="primary sorm-close-btn" onClick={dismissRecipeAlerts}>
            Got it
          </button>
        </div>
      }
    >
      <div className="sorm-container">
        {recipeRequestAlerts.map((item) => (
          <section key={item.id} className="sorm-section is-diet" style={{ marginBottom: 8 }}>
            <header className="sorm-section-head">
              <div className="sorm-section-title">
                <span className="sorm-icon-badge is-diet">
                  <UtensilsCrossed size={15} />
                </span>
                <div>
                  <h3>{item.recipeName}</h3>
                  <p>
                    {item.dietTiming} · {formatReadableDate(item.requestDate)}
                    {item.locationName ? ` · ${item.locationName}` : ""}
                  </p>
                </div>
              </div>
              <div className="sorm-section-actions">
                <button
                  type="button"
                  className="sorm-open-btn is-diet"
                  onClick={() => acknowledgeRecipeAlert(item.id)}
                >
                  <Check size={13} />
                  <span>Ack</span>
                </button>
                <button
                  type="button"
                  className="sorm-open-btn is-diet danger"
                  style={{
                    color: "var(--danger, #dc2626)",
                    borderColor: "color-mix(in srgb, var(--danger, #dc2626) 45%, transparent)",
                  }}
                  onClick={() => rejectRecipeAlert(item.id)}
                >
                  <X size={13} />
                  <span>Reject</span>
                </button>
              </div>
            </header>
            <div style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 4 }}>
              Requested by <strong>{item.requestedByName || "Guest"}</strong>
              {item.notes ? ` — “${item.notes}”` : ""}
            </div>
          </section>
        ))}
      </div>
    </Modal>
  );
}
