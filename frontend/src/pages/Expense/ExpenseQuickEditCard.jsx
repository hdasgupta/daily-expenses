/**
 * @file frontend/src/pages/Expense/ExpenseQuickEditCard.jsx
 * @description Single thumb-friendly expense card for Quick Edit Mode with inline
 *              Amount/Qty steppers, comment input, and 1-tap Proof view/upload action.
 * @exports ExpenseQuickEditCard
 */

import React from "react";
import {
  CheckCircle2,
  Edit3,
  Eye,
  FileWarning,
  Lock,
  Minus,
  Plus,
  RotateCcw,
  Upload,
} from "lucide-react";
import { formatDateKolkata } from "../../utils/dates";
import {
  formatSignedRupee,
  getOriginalDraft,
  getQtyStep,
  hasQuickEditChanges,
  isRowQuickEditable,
  round2,
} from "./expenseQuickEditHelpers";

export function ExpenseQuickEditCard({
  row,
  draft,
  onUpdateField,
  onStepAmount,
  onStepQty,
  onResetRow,
  onOpenProof,
  onUploadProof,
  onFullEdit,
}) {
  const editable = isRowQuickEditable(row);
  const current = draft || getOriginalDraft(row);
  const isChanged = editable && hasQuickEditChanges(row, current);
  const missingProof = !row.proof_key && !row.hasOfflineProof;
  const origCost = round2(row.total_cost || 0);
  const nextCost = current.totalCost === "" ? origCost : round2(current.totalCost);
  const costDelta = round2(nextCost - origCost);
  const qtyStep = getQtyStep(row.unit);

  return (
    <article
      className={`exp-qe-card${isChanged ? " is-changed" : ""}${!editable ? " is-locked" : ""}`}
    >
      <div className="exp-qe-card-head">
        <div className="exp-qe-card-title">
          <strong>{row.item || row.other_item || row.category || "Expense"}</strong>
          <span className="exp-qe-card-meta">
            {formatDateKolkata(row.expense_date)} · {row.category}
            {row.location_name ? ` · ${row.location_name}` : ""}
            {row.expense_type ? ` · ${row.expense_type}` : ""}
          </span>
        </div>

        {row.proof_key ? (
          <button
            type="button"
            className="exp-qe-proof-pill has-proof"
            onClick={() => onOpenProof?.(row)}
            title="View attached receipt proof"
          >
            <Eye size={14} />
            <span>Proof</span>
          </button>
        ) : (
          <button
            type="button"
            className="exp-qe-proof-pill is-missing"
            disabled={!editable}
            onClick={() => onUploadProof?.(row)}
            title={editable ? "Attach missing receipt proof" : "Locked"}
          >
            {editable ? <Upload size={14} /> : <FileWarning size={14} />}
            <span>{missingProof ? "Add Proof" : "Queued"}</span>
          </button>
        )}
      </div>

      {!editable ? (
        <div className="exp-qe-locked-note">
          <Lock size={13} />
          <span>
            {row.isOffline
              ? "Offline pending — editable after sync"
              : "Locked (1 week old or older)"}
          </span>
        </div>
      ) : (
        <>
          <div className="exp-qe-field-block">
            <div className="exp-qe-field-label">
              <span>Amount (₹)</span>
              {Math.abs(costDelta) >= 0.005 && (
                <strong className={`exp-qe-delta${costDelta > 0 ? " is-up" : " is-down"}`}>
                  {formatSignedRupee(costDelta)}
                </strong>
              )}
            </div>
            <div className="exp-qe-stepper">
              <button
                type="button"
                className="exp-qe-step-btn"
                aria-label="Decrease amount by ₹10"
                onClick={() => onStepAmount(row, -10)}
              >
                <Minus size={18} />
              </button>
              <div className="exp-qe-num-wrap">
                <span className="exp-qe-prefix">₹</span>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  value={current.totalCost}
                  onChange={(e) => onUpdateField(row, "totalCost", e.target.value)}
                  aria-label={`Amount for ${row.item || row.category}`}
                />
              </div>
              <button
                type="button"
                className="exp-qe-step-btn"
                aria-label="Increase amount by ₹10"
                onClick={() => onStepAmount(row, 10)}
              >
                <Plus size={18} />
              </button>
            </div>
          </div>

          <div className="exp-qe-field-block">
            <div className="exp-qe-field-label">
              <span>Quantity {row.unit ? `(${row.unit})` : ""}</span>
            </div>
            <div className="exp-qe-stepper">
              <button
                type="button"
                className="exp-qe-step-btn"
                aria-label="Decrease quantity"
                onClick={() => onStepQty(row, -qtyStep)}
              >
                <Minus size={18} />
              </button>
              <div className="exp-qe-num-wrap">
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  placeholder="—"
                  value={current.quantity}
                  onChange={(e) => onUpdateField(row, "quantity", e.target.value)}
                  aria-label={`Quantity for ${row.item || row.category}`}
                />
                {row.unit ? <span className="exp-qe-unit">{row.unit}</span> : null}
              </div>
              <button
                type="button"
                className="exp-qe-step-btn"
                aria-label="Increase quantity"
                onClick={() => onStepQty(row, qtyStep)}
              >
                <Plus size={18} />
              </button>
            </div>
          </div>

          <div className="exp-qe-field-block">
            <div className="exp-qe-field-label">
              <span>Comment / Note</span>
            </div>
            <input
              type="text"
              className="exp-qe-comment-input"
              placeholder="Add quick note…"
              value={current.comment}
              onChange={(e) => onUpdateField(row, "comment", e.target.value)}
            />
          </div>

          <div className="exp-qe-card-foot">
            {isChanged ? (
              <button
                type="button"
                className="secondary exp-qe-mini-btn"
                onClick={() => onResetRow(row)}
              >
                <RotateCcw size={13} />
                <span>Reset</span>
              </button>
            ) : (
              <span className="exp-qe-ok-hint">
                <CheckCircle2 size={13} /> Unchanged
              </span>
            )}
            <button
              type="button"
              className="secondary exp-qe-mini-btn"
              onClick={() => onFullEdit?.(row)}
            >
              <Edit3 size={13} />
              <span>Full Edit</span>
            </button>
          </div>
        </>
      )}
    </article>
  );
}
