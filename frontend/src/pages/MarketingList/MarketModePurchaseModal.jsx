/**
 * @file frontend/src/pages/MarketingList/MarketModePurchaseModal.jsx
 * @description Thumb-friendly purchase checkout popup for Market Mode with proof uploader
 *              (auto-scanning UPI/GPay amounts), auto-calculated total price, Online/Cash payment mode,
 *              survivor share holders (matching Add Expenses), and Submit / Reset actions.
 */
import React, { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, Plus, RotateCcw, Trash2, Upload, Users, Wallet, X } from "lucide-react";
import { api } from "../../lib/api";
import { triggerHaptic } from "../../lib/haptics";
import { detectAmountFromProofFile } from "../../lib/proofScanner";
import "./marketModePurchaseModal.css";
const TOTAL_ITEM = "__total__";
function resolveShares(totalCost, shares) {
  if (!Array.isArray(shares) || shares.length === 0) {
    return { values: {}, valid: false, reason: "Add at least one survivor share." };
  }
  const total = Number(totalCost || 0);
  if (!Number.isFinite(total) || total <= 0) {
    return { values: {}, valid: false, reason: "Enter a valid total price greater than 0." };
  }
  const seen = new Set();
  for (const s of shares) {
    if (!s.survivorId) return { values: {}, valid: false, reason: "Select a survivor for every share." };
    if (seen.has(String(s.survivorId))) {
      return { values: {}, valid: false, reason: "Each survivor can only be added once." };
    }
    seen.add(String(s.survivorId));
  }
  const values = {};
  let customSum = 0;
  const autoShares = [];
  for (const s of shares) {
    if (s.shareType === "fixed") {
      const amt = Number(s.amount || 0);
      if (!Number.isFinite(amt) || amt <= 0) {
        return { values: {}, valid: false, reason: "Enter a valid fixed amount for each fixed share." };
      }
      values[s.survivorId] = Number(amt.toFixed(2));
      customSum += amt;
    } else {
      autoShares.push(s);
    }
  }
  const remaining = Number((total - customSum).toFixed(2));
  if (autoShares.length === 0) {
    if (Math.abs(remaining) > 0.01) {
      return {
        values,
        valid: false,
        reason: `Fixed shares (₹${customSum.toFixed(2)}) must equal Total Price (₹${total.toFixed(2)}).`,
      };
    }
    return { values, valid: true, reason: "" };
  }
  if (remaining <= 0) {
    return { values, valid: false, reason: "Fixed shares exceed or equal the total price." };
  }
  const each = Number((remaining / autoShares.length).toFixed(2));
  let distributed = 0;
  autoShares.forEach((s, idx) => {
    const val =
      idx === autoShares.length - 1
        ? Number((remaining - distributed).toFixed(2))
        : each;
    distributed += val;
    values[s.survivorId] = val;
  });
  return { values, valid: true, reason: "" };
}
export default function MarketModePurchaseModal({
  open,
  targetRows,
  allRows,
  units,
  defaultLocationId,
  defaultPurchaseDate,
  getEffectiveCost,
  onClose,
  onSuccess,
}) {
  const [survivors, setSurvivors] = useState([]);
  const [totalCost, setTotalCost] = useState("");
  const [expenseType, setExpenseType] = useState("cash");
  const [shares, setShares] = useState([]);
  const [proofFile, setProofFile] = useState(null);
  const [proofInputKey, setProofInputKey] = useState(0);
  const [scanningProof, setScanningProof] = useState(false);
  const [scanFeedback, setScanFeedback] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const proofInputRef = useRef(null);
  const scanSeqRef = useRef(0);
  const firstRow = (targetRows || [])[0] || null;
  const locationId = String(firstRow?.location_id || defaultLocationId || "");
  const categoryId = String(firstRow?.category_id || "");
  const expenseDate = String(firstRow?.purchase_date || defaultPurchaseDate || "").slice(0, 10);
  const { initialTotalCost, autoComment } = useMemo(() => {
    let sum = 0;
    const lines = (targetRows || []).map((row) => {
      const unitLabel =
        row.unit_name ||
        (units || []).find((u) => String(u.id) === String(row.unit_id || ""))?.name ||
        "";
      const qtyText =
        row.quantity === null || row.quantity === undefined || row.quantity === ""
          ? ""
          : ` — ${row.quantity}${unitLabel ? ` ${unitLabel}` : ""}`;
      const approx = getEffectiveCost(row, allRows, units);
      if (approx !== null && Number.isFinite(approx) && approx > 0) {
        sum += approx;
      }
      const approxText = approx !== null && approx > 0 ? ` (₹${approx.toFixed(2)})` : "";
      return `• ${row.item_name}${qtyText}${approxText}`;
    });
    const isSingle = (targetRows || []).length === 1;
    return {
      initialTotalCost: sum > 0 ? sum.toFixed(2) : "",
      autoComment: `${isSingle ? "Marketing list item" : "Marketing list items"}:\n${lines.join("\n")}`,
    };
  }, [targetRows, allRows, units, getEffectiveCost]);
  const buildDefaultShares = (list) => (Array.isArray(list) && list.length ? [{ survivorId: String(list[0].id), shareType: "remaining", amount: "" }] : []);
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const qs = locationId ? `?locationId=${encodeURIComponent(locationId)}` : "";
    api(`/meta/survivors${qs}`, { silent: true })
      .then((res) => {
        if (cancelled) return;
        const list = Array.isArray(res) ? res : Array.isArray(res?.data) ? res.data : [];
        setSurvivors(list);
        setShares((prev) => (prev.length ? prev : buildDefaultShares(list)));
      })
      .catch(() => {
        if (!cancelled) setSurvivors([]);
      });
    return () => {
      cancelled = true;
    };
  }, [open, locationId]);
  useEffect(() => {
    if (!open) return;
    setTotalCost(initialTotalCost);
    setExpenseType("cash");
    setProofFile(null);
    setScanFeedback("");
    setScanningProof(false);
    setError("");
    setProofInputKey((k) => k + 1);
    setShares(buildDefaultShares(survivors));
  }, [open, initialTotalCost]);
  const shareCalc = useMemo(() => resolveShares(totalCost, shares), [totalCost, shares]);
  if (!open || !firstRow) return null;
  const handleReset = () => {
    triggerHaptic("light");
    setTotalCost(initialTotalCost);
    setExpenseType("cash");
    setProofFile(null);
    setScanFeedback("");
    setScanningProof(false);
    setError("");
    if (proofInputRef.current) proofInputRef.current.value = "";
    setProofInputKey((k) => k + 1);
    setShares(buildDefaultShares(survivors));
  };
  const handleProofChange = async (file) => {
    setProofFile(file || null);
    setScanFeedback("");
    if (!file) return;
    setExpenseType("online");
    const seq = ++scanSeqRef.current;
    setScanningProof(true);
    try {
      const detected = await detectAmountFromProofFile(file);
      if (seq !== scanSeqRef.current) return;
      if (detected?.amount && Number(detected.amount) > 0) {
        setTotalCost(Number(detected.amount).toFixed(2));
        setExpenseType("online");
        setScanFeedback(`Detected ₹${Number(detected.amount).toFixed(2)} · switched to Online`);
      } else {
        setScanFeedback("Proof attached (enter total price if needed).");
      }
    } catch {
      if (seq === scanSeqRef.current) {
        setScanFeedback("Proof attached.");
      }
    } finally {
      if (seq === scanSeqRef.current) setScanningProof(false);
    }
  };
  const addShare = () => {
    const used = new Set(shares.map((s) => String(s.survivorId)));
    const next = survivors.find((s) => !used.has(String(s.id)));
    if (!next) return;
    setShares((prev) => [
      ...prev,
      { survivorId: String(next.id), shareType: "remaining", amount: "" },
    ]);
  };
  const updateShare = (idx, key, val) => {
    setShares((prev) => prev.map((s, i) => (i === idx ? { ...s, [key]: val } : s)));
  };
  const removeShare = (idx) => {
    setShares((prev) => {
      const next = prev.filter((_, i) => i !== idx);
      if (next.length === 1 && next[0].shareType === "average") {
        next[0] = { ...next[0], shareType: "remaining", amount: "" };
      }
      return next;
    });
  };
  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    const parsedCost = Number(totalCost);
    if (!Number.isFinite(parsedCost) || parsedCost <= 0) {
      setError("Enter a valid total price greater than 0.");
      return;
    }
    if (!shareCalc.valid) {
      setError(shareCalc.reason);
      return;
    }
    const isSingle = targetRows.length === 1;
    const marketingItemIds = targetRows.map((r) => String(r.id));
    const payload = {
      expenseDate,
      locationId,
      categoryId,
      itemId: isSingle ? String(firstRow.item_id || TOTAL_ITEM) : TOTAL_ITEM,
      otherItem: "",
      quantity: isSingle && firstRow.quantity != null ? String(firstRow.quantity) : "",
      unitId: isSingle ? String(firstRow.unit_id || "") : "",
      totalCost: parsedCost.toFixed(2),
      expenseType,
      comment: autoComment,
      shares,
      fromMarketingList: true,
      marketingItemIds,
    };
    setSubmitting(true);
    try {
      const result = await api("/expenses", {
        method: "POST",
        body: JSON.stringify(payload),
        loadingMessage: "Logging purchase expense…",
      });
      const expenseId = result?.id;
      if (expenseId) {
        if (isSingle) {
          await api(`/marketing-list/${marketingItemIds[0]}/purchased`, {
            method: "POST",
            body: JSON.stringify({ expenseId, price: payload.totalCost }),
          });
        } else {
          await api("/marketing-list/purchased-bulk", {
            method: "POST",
            body: JSON.stringify({ itemIds: marketingItemIds, expenseId, price: payload.totalCost }),
          });
        }
        if (proofFile) {
          const fd = new FormData();
          fd.append("proof", proofFile);
          await api(`/expenses/${expenseId}/proof`, { method: "POST", body: fd });
        }
      }
      triggerHaptic("success");
      onSuccess?.(targetRows.length, parsedCost);
    } catch (err) {
      setError(err?.message || "Failed to log purchase expense.");
    } finally {
      setSubmitting(false);
    }
  };
  return (
    <div
      className="mm-purchase-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Purchase Checkout"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose?.(); }}
    >
      <form className="mm-purchase-sheet" onSubmit={handleSubmit}>
        <div className="mm-purchase-head">
          <div>
            <h3>
              <Wallet size={18} />
              <span>Purchase Checkout ({targetRows.length})</span>
            </h3>
            <small>{firstRow.category_name || "Selected items"}</small>
          </div>
          <button
            type="button"
            className="mm-purchase-close"
            aria-label="Close purchase popup"
            disabled={submitting}
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </div>
        <div className="mm-purchase-body">
          <div className="mm-purchase-field">
            <label className="mm-purchase-label">
              <Upload size={15} />
              <span>Proof Uploader (optional · auto-fills UPI/GPay)</span>
            </label>
            <input
              key={proofInputKey}
              ref={proofInputRef}
              type="file"
              className="expense-proof-file-input"
              accept="application/pdf,image/png,image/jpeg"
              disabled={submitting}
              onChange={(e) => void handleProofChange(e.target.files?.[0] || null)}
            />
            {scanningProof ? (
              <small className="mm-purchase-hint">Scanning receipt amount…</small>
            ) : scanFeedback ? (
              <small className="mm-purchase-hint is-ok">{scanFeedback}</small>
            ) : null}
          </div>
          <div className="mm-purchase-field">
            <label className="mm-purchase-label" htmlFor="mm-purchase-total">
              Total Price (₹)
            </label>
            <input
              id="mm-purchase-total"
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0.01"
              required
              className="mm-purchase-input"
              placeholder="0.00"
              value={totalCost}
              disabled={submitting}
              onChange={(e) => setTotalCost(e.target.value)}
            />
          </div>
          <div className="mm-purchase-field">
            <span className="mm-purchase-label">Payment Mode</span>
            <div className="mm-purchase-segmented" role="group" aria-label="Payment Mode">
              <button
                type="button"
                className={expenseType === "cash" ? "primary is-active" : "secondary"}
                aria-pressed={expenseType === "cash"}
                disabled={submitting}
                onClick={() => {
                  triggerHaptic("light");
                  setExpenseType("cash");
                }}
              >
                Cash
              </button>
              <button
                type="button"
                className={expenseType === "online" ? "primary is-active" : "secondary"}
                aria-pressed={expenseType === "online"}
                disabled={submitting}
                onClick={() => {
                  triggerHaptic("light");
                  setExpenseType("online");
                }}
              >
                Online
              </button>
            </div>
          </div>
          <div className="mm-purchase-field">
            <div className="mm-purchase-shares-head">
              <span className="mm-purchase-label">
                <Users size={15} />
                <span>Survivor Share Holders</span>
              </span>
              <button
                type="button"
                className="mm-purchase-add-share"
                disabled={submitting || shares.length >= survivors.length}
                onClick={addShare}
              >
                <Plus size={15} /> Add
              </button>
            </div>
            <div className="mm-purchase-shares-list">
              {shares.map((share, idx) => {
                const computed = shareCalc.values[share.survivorId];
                return (
                  <div key={`${share.survivorId}-${idx}`} className="mm-purchase-share-row">
                    <select
                      className="mm-purchase-select"
                      value={share.survivorId}
                      disabled={submitting}
                      onChange={(e) => updateShare(idx, "survivorId", e.target.value)}
                    >
                      {survivors.map((s) => (
                        <option key={s.id} value={String(s.id)}>
                          {s.full_name || s.name || `Survivor #${s.id}`}
                        </option>
                      ))}
                    </select>
                    <select
                      className="mm-purchase-select is-type"
                      value={share.shareType}
                      disabled={submitting}
                      onChange={(e) => {
                        const nextType = e.target.value;
                        updateShare(idx, "shareType", nextType);
                        if (nextType !== "fixed") updateShare(idx, "amount", "");
                      }}
                    >
                      <option value="fixed">Fixed</option>
                      <option value="average">Average</option>
                      <option value="remaining">Remaining</option>
                    </select>
                    <input
                      type="number"
                      inputMode="decimal"
                      step="0.01"
                      min={share.shareType === "fixed" ? "0.01" : "0"}
                      required={share.shareType === "fixed"}
                      className="mm-purchase-share-amt"
                      placeholder={share.shareType === "fixed" ? "₹" : "Auto"}
                      value={
                        share.shareType === "fixed"
                          ? share.amount
                          : computed != null
                            ? computed.toFixed(2)
                            : ""
                      }
                      disabled={submitting || share.shareType !== "fixed"}
                      onChange={(e) => updateShare(idx, "amount", e.target.value)}
                    />
                    {shares.length > 1 ? (
                      <button
                        type="button"
                        className="mm-purchase-remove-share"
                        aria-label="Remove survivor share"
                        disabled={submitting}
                        onClick={() => removeShare(idx)}
                      >
                        <Trash2 size={15} />
                      </button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
          {error ? <div className="error-banner">{error}</div> : null}
        </div>
        <div className="mm-purchase-foot">
          <button
            type="button"
            className="mm-purchase-reset-btn"
            disabled={submitting}
            onClick={handleReset}
          >
            <RotateCcw size={16} />
            <span>Reset</span>
          </button>
          <button
            type="submit"
            className="primary mm-purchase-submit-btn"
            disabled={submitting || scanningProof}
          >
            <CheckCircle2 size={16} />
            <span>{submitting ? "Saving…" : "Submit"}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
