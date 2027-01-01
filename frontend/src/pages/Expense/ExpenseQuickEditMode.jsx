/**
 * @file frontend/src/pages/Expense/ExpenseQuickEditMode.jsx
 * @description Thumb-friendly Quick Edit Mode for Edit Expenses on the Add Expenses page.
 *              Supports inline Amount/Qty/Comment editing, Missing Proof triage chips,
 *              auto-saved drafts, and a sticky Save All bar with live rupee delta.
 * @exports ExpenseQuickEditMode
 */

import React, { useEffect, useMemo, useRef, useState } from "react";
import { RotateCcw, Save, Search } from "lucide-react";
import { api, showToast } from "../../lib/api";
import { triggerHaptic } from "../../lib/haptics";
import Modal from "../../components/Modal/Modal";
import { ExpenseQuickEditCard } from "./ExpenseQuickEditCard";
import {
  buildQuickEditPayload,
  computeQuickEditStats,
  formatRupee,
  formatSignedRupee,
  getOriginalDraft,
  getQuickEditDraftKey,
  hasQuickEditChanges,
  isRowQuickEditable,
  round2,
  round3,
} from "./expenseQuickEditHelpers";
import "./expenseQuickEditMode.css";

export function ExpenseQuickEditMode({
  date,
  locationId,
  categoryId,
  fallbackRows,
  isOffline,
  onOpenProof,
  onUploadProof,
  onFullEdit,
  onSaved,
}) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [filterMode, setFilterMode] = useState("all");
  const [drafts, setDrafts] = useState({});
  const [reviewOpen, setReviewOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const unitRatesRef = useRef({});

  const storageKey = getQuickEditDraftKey(date, locationId, categoryId);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      const parsed = raw ? JSON.parse(raw) : {};
      setDrafts(parsed && typeof parsed === "object" ? parsed : {});
    } catch {
      setDrafts({});
    }
  }, [storageKey]);

  const persistDrafts = (next) => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  };

  useEffect(() => {
    let cancelled = false;
    if (isOffline) {
      setRows(Array.isArray(fallbackRows) ? fallbackRows : []);
      setLoading(false);
      return undefined;
    }
    setLoading(true);
    const qs = new URLSearchParams({
      date: String(date || "").slice(0, 10),
      page: "1",
      pageSize: "1000",
      sortColumn: "expense_date",
      sortDirection: "desc",
    });
    if (locationId) qs.set("locationId", String(locationId));
    if (categoryId) qs.set("categoryId", String(categoryId));

    api(`/expenses?${qs.toString()}`, { silent: true })
      .then((res) => {
        if (!cancelled) setRows(Array.isArray(res?.rows) ? res.rows : []);
      })
      .catch(() => {
        if (!cancelled) setRows(Array.isArray(fallbackRows) ? fallbackRows : []);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [date, locationId, categoryId, isOffline, fallbackRows]);

  const updateField = (row, field, value) => {
    const idKey = String(row.id);
    setDrafts((prev) => {
      const base = prev[idKey] || getOriginalDraft(row);
      const nextDraft = { ...base, [field]: value };

      if (field === "totalCost") {
        const nextPrice = Number(value);
        const curQty = Number(base.quantity !== "" ? base.quantity : row.quantity);
        if (Number.isFinite(nextPrice) && nextPrice > 0 && Number.isFinite(curQty) && curQty > 0) {
          unitRatesRef.current[idKey] = nextPrice / curQty;
        }
      } else if (field === "quantity") {
        const nextQty = Number(value);
        if (Number.isFinite(nextQty) && nextQty > 0) {
          let rate = unitRatesRef.current[idKey];
          if (!(rate > 0)) {
            const origQty = Number(row.quantity);
            const origCost = Number(row.total_cost);
            if (Number.isFinite(origQty) && origQty > 0 && Number.isFinite(origCost) && origCost > 0) {
              rate = origCost / origQty;
              unitRatesRef.current[idKey] = rate;
            }
          }
          if (rate > 0) {
            nextDraft.totalCost = String(round2(rate * nextQty));
          }
        }
      }

      const nextAll = { ...prev };
      if (hasQuickEditChanges(row, nextDraft)) nextAll[idKey] = nextDraft;
      else delete nextAll[idKey];
      persistDrafts(nextAll);
      return nextAll;
    });
  };

  const stepAmount = (row, delta) => {
    triggerHaptic("light");
    const current = drafts[String(row.id)] || getOriginalDraft(row);
    const base = Number(current.totalCost);
    updateField(row, "totalCost", String(Math.max(0, round2((Number.isFinite(base) ? base : 0) + delta))));
  };

  const stepQty = (row, delta) => {
    triggerHaptic("light");
    const current = drafts[String(row.id)] || getOriginalDraft(row);
    const base = current.quantity === "" ? 0 : Number(current.quantity);
    updateField(row, "quantity", String(Math.max(0, round3((Number.isFinite(base) ? base : 0) + delta))));
  };

  const resetRow = (row) => {
    triggerHaptic("light");
    delete unitRatesRef.current[String(row.id)];
    setDrafts((prev) => {
      const next = { ...prev };
      delete next[String(row.id)];
      persistDrafts(next);
      return next;
    });
  };

  const discardAll = () => {
    triggerHaptic("light");
    unitRatesRef.current = {};
    setDrafts({});
    persistDrafts({});
  };

  const stats = useMemo(() => computeQuickEditStats(rows, drafts), [rows, drafts]);

  const changedEntries = useMemo(() => {
    return rows
      .filter((row) => isRowQuickEditable(row) && hasQuickEditChanges(row, drafts[String(row.id)]))
      .map((row) => {
        const draft = drafts[String(row.id)];
        const origCost = round2(row.total_cost || 0);
        const nextCost = draft.totalCost === "" ? origCost : round2(draft.totalCost);
        return { row, draft, origCost, nextCost, costDelta: round2(nextCost - origCost) };
      });
  }, [rows, drafts]);

  const visibleRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((row) => {
      const missingProof = !row.proof_key && !row.hasOfflineProof;
      const noComment = !String(row.comment || "").trim();
      const isChanged =
        isRowQuickEditable(row) && hasQuickEditChanges(row, drafts[String(row.id)]);
      if (filterMode === "missing_proof" && !missingProof) return false;
      if (filterMode === "no_comment" && !noComment) return false;
      if (filterMode === "changed" && !isChanged) return false;
      if (filterMode === "editable" && !isRowQuickEditable(row)) return false;
      if (!q) return true;
      const hay = [
        row.item,
        row.other_item,
        row.category,
        row.location_name,
        row.comment,
        row.expense_type,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [rows, drafts, search, filterMode]);

  const saveAllChanges = async () => {
    if (!changedEntries.length || saving) return;
    setSaving(true);
    let okCount = 0;
    let queuedCount = 0;
    const failed = [];
    const savedIds = new Set();

    try {
      for (const entry of changedEntries) {
        const { row, draft } = entry;
        const payload = buildQuickEditPayload(row, draft);
        try {
          const res = await api(`/expenses/${row.id}`, {
            method: "PUT",
            baseRecord: row,
            baseUpdatedAt: row.updated_at || null,
            body: JSON.stringify(payload),
            silent: true,
          });
          if (res?.offlineQueued) queuedCount += 1;
          else okCount += 1;
          savedIds.add(String(row.id));
        } catch (err) {
          failed.push(`${row.item || row.other_item || row.category}: ${err?.message || "Failed"}`);
        }
      }

      if (savedIds.size > 0) {
        setDrafts((prev) => {
          const next = { ...prev };
          for (const id of savedIds) delete next[id];
          persistDrafts(next);
          return next;
        });
      }

      setReviewOpen(false);
      if (failed.length === 0) {
        triggerHaptic("success");
        const msg =
          queuedCount > 0
            ? `Queued ${queuedCount} expense edit${queuedCount === 1 ? "" : "s"} offline.`
            : `Saved ${okCount} expense edit${okCount === 1 ? "" : "s"}.`;
        showToast("success", msg);
      } else {
        showToast("error", `Saved ${okCount + queuedCount}, failed ${failed.length}: ${failed[0]}`);
      }
      await onSaved?.();
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="exp-qe-wrap" aria-label="Quick Edit Expenses Mode">
      <div className="card exp-qe-header-card">
        <div className="exp-qe-toolbar-top">
          <label className="exp-qe-search">
            <Search size={15} />
            <input
              type="search"
              placeholder="Search item, category, location, note…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          {stats.changed > 0 && (
            <button
              type="button"
              className="secondary exp-qe-discard-btn"
              onClick={discardAll}
              title="Discard all unsaved inline edits"
            >
              <RotateCcw size={14} />
              <span>Discard</span>
            </button>
          )}
        </div>

        <div className="exp-qe-chips" role="tablist" aria-label="Quick edit triage filters">
          {[
            ["all", `All (${stats.total})`],
            ["missing_proof", `Missing Proof (${stats.missingProof})`],
            ["no_comment", `No Comment (${stats.noComment})`],
            ["changed", `Unsaved (${stats.changed})`],
            ["editable", `Editable (${stats.editable})`],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={filterMode === key}
              className={`exp-qe-chip${filterMode === key ? " active" : ""}${
                key === "missing_proof" && stats.missingProof > 0 ? " is-warn" : ""
              }`}
              onClick={() => setFilterMode(key)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="card exp-qe-empty">Loading expenses for Quick Edit…</div>
      ) : visibleRows.length === 0 ? (
        <div className="card exp-qe-empty">No expenses match this triage filter.</div>
      ) : (
        <div className="exp-qe-list">
          {visibleRows.map((row) => (
            <ExpenseQuickEditCard
              key={String(row.id)}
              row={row}
              draft={drafts[String(row.id)]}
              onUpdateField={updateField}
              onStepAmount={stepAmount}
              onStepQty={stepQty}
              onResetRow={resetRow}
              onOpenProof={onOpenProof}
              onUploadProof={onUploadProof}
              onFullEdit={onFullEdit}
            />
          ))}
        </div>
      )}

      <div className="exp-qe-sticky-bar">
        <div className="exp-qe-sticky-info">
          <strong>
            {stats.changed} change{stats.changed === 1 ? "" : "s"} ready
          </strong>
          <span>
            {stats.changed > 0
              ? `${formatRupee(stats.origChangedSum)} → ${formatRupee(stats.nextChangedSum)} · ${formatSignedRupee(stats.netDelta)}`
              : `${stats.missingProof} missing proof · ${stats.editable} editable`}
          </span>
        </div>
        <button
          type="button"
          className="primary exp-qe-save-btn"
          disabled={stats.changed === 0 || saving}
          onClick={() => {
            triggerHaptic("light");
            setReviewOpen(true);
          }}
        >
          <Save size={16} />
          <span>Save All ({stats.changed})</span>
        </button>
      </div>

      <Modal
        open={reviewOpen}
        title={`Save ${changedEntries.length} Expense Edit${changedEntries.length === 1 ? "" : "s"}`}
        onClose={() => !saving && setReviewOpen(false)}
      >
        <div className="exp-qe-review">
          <div className="exp-qe-review-list">
            {changedEntries.map(({ row, draft, origCost, nextCost, costDelta }) => (
              <div key={row.id} className="exp-qe-review-row">
                <div>
                  <strong>{row.item || row.other_item || row.category}</strong>
                  <small>
                    {formatRupee(origCost)} → {formatRupee(nextCost)}
                    {draft.quantity !== ""
                      ? ` · Qty: ${draft.quantity}${row.unit ? ` ${row.unit}` : ""}`
                      : ""}
                  </small>
                </div>
                <strong
                  className={`exp-qe-delta${
                    costDelta > 0 ? " is-up" : costDelta < 0 ? " is-down" : ""
                  }`}
                >
                  {formatSignedRupee(costDelta)}
                </strong>
              </div>
            ))}
          </div>
          <div className="form-actions" style={{ justifyContent: "flex-end", marginTop: 12 }}>
            <button
              type="button"
              className="secondary"
              disabled={saving}
              onClick={() => setReviewOpen(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="primary"
              disabled={saving || changedEntries.length === 0}
              onClick={() => void saveAllChanges()}
            >
              {saving ? "Saving…" : `Confirm & Save (${changedEntries.length})`}
            </button>
          </div>
        </div>
      </Modal>
    </section>
  );
}
