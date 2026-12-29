/**
 * @file frontend/src/components/RecipeRequestAckDietModal/RecipeRequestAckDietModal.jsx
 * @description Popup shown after Admin acknowledges a guest recipe request:
 *              - If already added to Diet Chart for the requested slot, informs the user.
 *              - Otherwise offers one-click "Add to Diet Chart".
 *              - If the recipe is already in the Diet Chart within the next 3 days (including today),
 *                lists each scheduled Date, Location, and Diet Timing.
 * @exports RecipeRequestAckDietModal
 */

import React, { useState } from "react";
import Modal from "../Modal/Modal";
import { api, showToast } from "../../lib/api";
import { formatDateKolkata } from "../../utils/dates";

export default function RecipeRequestAckDietModal({ open, data, onClose, onAdded }) {
  const [submitting, setSubmitting] = useState(false);

  const req = data?.request || null;
  const reqDate = String(req?.requestDate || req?.requestedDate || "").slice(0, 10);
  const check = data?.dietChartCheck || {};
  const alreadyAdded = Boolean(check.alreadyAdded);
  const upcomingMatches = Array.isArray(check.upcomingMatches) ? check.upcomingMatches : [];
  const slotRecipes = Array.isArray(check.slotRecipes) ? check.slotRecipes : [];

  const handleAddToDietChart = async () => {
    if (alreadyAdded) return;
    if (!req?.recipeId) {
      showToast(
        "warning",
        "This custom recipe is not in Recipe Master yet. Please add it to Recipe Master first.",
      );
      return;
    }
    setSubmitting(true);
    try {
      await api("/diet-chart", {
        method: "POST",
        body: JSON.stringify({
          date: reqDate,
          meal: req.dietTiming,
          locationId: req.locationId || "",
          recipeId: req.recipeId,
        }),
      });
      showToast(
        "success",
        `"${req.recipeName}" added to Diet Chart for ${formatDateKolkata(reqDate)} (${req.dietTiming}).`,
      );
      onAdded?.(req);
      onClose?.();
    } catch (err) {
      showToast("error", err?.message || "Failed to add recipe to Diet Chart.");
    } finally {
      setSubmitting(false);
    }
  };

  if (!open || !req) return null;

  return (
    <Modal
      open={open}
      title={alreadyAdded ? "Recipe Already Added" : "Add Recipe to Diet Chart"}
      onClose={submitting ? undefined : onClose}
      footer={
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", width: "100%" }}>
          <button type="button" className="secondary" disabled={submitting} onClick={onClose}>
            {alreadyAdded ? "Close" : "Cancel"}
          </button>
          <button
            type="button"
            className="primary"
            disabled={submitting || alreadyAdded || !req.recipeId}
            title={
              alreadyAdded
                ? "Already exists in Diet Chart for this date, location, and diet timing"
                : !req.recipeId
                  ? "Custom recipe not linked to Recipe Master"
                  : "Add recipe to Diet Chart"
            }
            onClick={() => void handleAddToDietChart()}
          >
            {submitting ? "Adding…" : "Add to Diet Chart"}
          </button>
        </div>
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {alreadyAdded ? (
          <div
            style={{
              padding: "10px 12px",
              borderRadius: 10,
              background: "var(--soft, #eef6fc)",
              border: "1px solid var(--line, #d6e4ef)",
            }}
          >
            <p style={{ margin: 0, lineHeight: 1.5 }}>
              <strong>{req.recipeName}</strong> already exists in the Diet Chart for{" "}
              <strong>{formatDateKolkata(reqDate)}</strong>
              {req.locationName ? (
                <>
                  {" "}
                  at <strong>{req.locationName}</strong>
                </>
              ) : null}{" "}
              (<strong>{req.dietTiming}</strong>). No need to add it again.
            </p>
          </div>
        ) : (
          <p style={{ margin: 0, lineHeight: 1.5 }}>
            Add <strong>{req.recipeName}</strong> to the Diet Chart for{" "}
            <strong>{formatDateKolkata(reqDate)}</strong>
            {req.locationName ? (
              <>
                {" "}
                at <strong>{req.locationName}</strong>
              </>
            ) : null}{" "}
            ({req.dietTiming})?
          </p>
        )}

        {!alreadyAdded && !req.recipeId ? (
          <p className="muted" style={{ margin: 0, fontSize: "0.86rem" }}>
            This was submitted as a custom recipe name (not linked to Recipe Master), so it cannot
            be auto-added directly.
          </p>
        ) : null}

        <div
          style={{
            padding: "10px 12px",
            borderRadius: 10,
            background: "var(--soft, #eef6fc)",
            border: "1px solid var(--line, #d6e4ef)",
          }}
        >
          <div style={{ fontWeight: 700, fontSize: "0.86rem", marginBottom: 6 }}>
            Already added recipes for {formatDateKolkata(reqDate)}
            {req.locationName ? ` · ${req.locationName}` : ""} · {req.dietTiming}:
          </div>
          {slotRecipes.length > 0 ? (
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: "0.85rem", lineHeight: 1.55 }}>
              {slotRecipes.map((sr, idx) => {
                const isSame =
                  Boolean(sr.isMatch) ||
                  (req.recipeId && sr.recipeId && String(sr.recipeId) === String(req.recipeId)) ||
                  (req.recipeName &&
                    sr.recipeName.trim().toLowerCase() === req.recipeName.trim().toLowerCase());
                return (
                  <li key={sr.id ?? `${sr.recipeName}-${idx}`}>
                    <strong>{sr.recipeName}</strong>
                    {sr.category ? <span className="muted"> ({sr.category})</span> : null}
                    {isSame ? (
                      <span style={{ marginLeft: 6, fontWeight: 600, color: "var(--primary, #1769aa)" }}>
                        (Requested)
                      </span>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="muted" style={{ fontSize: "0.84rem" }}>
              No recipes added yet for this date, location, and diet timing.
            </div>
          )}
        </div>

        {upcomingMatches.length > 0 ? (
          <div
            style={{
              padding: "10px 12px",
              borderRadius: 10,
              background: "var(--soft, #eef6fc)",
              border: "1px solid var(--line, #d6e4ef)",
            }}
          >
            <div style={{ fontWeight: 700, fontSize: "0.86rem", marginBottom: 6 }}>
              Already in Diet Chart within next 3 days (including today):
            </div>
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: "0.85rem", lineHeight: 1.55 }}>
              {upcomingMatches.map((m, idx) => (
                <li key={m.id ?? `${m.date}-${m.meal}-${idx}`}>
                  <strong>{formatDateKolkata(m.date)}</strong> &bull;{" "}
                  <span>{m.locationName || "Unspecified"}</span> &bull;{" "}
                  <strong>{m.meal}</strong>
                  {m.recipeName &&
                  m.recipeName.trim().toLowerCase() !== String(req.recipeName || "").trim().toLowerCase() ? (
                    <span className="muted"> — {m.recipeName}</span>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
