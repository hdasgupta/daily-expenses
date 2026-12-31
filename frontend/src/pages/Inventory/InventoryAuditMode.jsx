/**
 * @file frontend/src/pages/Inventory/InventoryAuditMode.jsx
 * @description Thumb-friendly Physical Audit Mode (Stock Reconciliation) for Inventory.
 *              Walk the storeroom, enter actual physical shelf counts, inspect live variance
 *              (System · Actual · ±Diff), and post all adjustments in one batch.
 * @exports InventoryAuditMode
 */

import React, { useEffect, useMemo, useState } from "react";
import {
  Check,
  ClipboardCheck,
  Minus,
  Plus,
  RotateCcw,
  Search,
  Send,
  X,
} from "lucide-react";
import { api, showToast } from "../../lib/api";
import { triggerHaptic } from "../../lib/haptics";
import { todayKolkata } from "../../utils/dates";
import Modal from "../../components/Modal/Modal";
import {
  computeAuditStats,
  enrichAuditRows,
  formatAuditDiff,
  formatAuditQty,
  getAuditDraftKey,
  getAuditRowKey,
  getAuditStepForUnit,
  roundAuditQty,
} from "./inventoryAuditHelpers";
import "./inventoryAuditMode.css";

export function InventoryAuditMode({
  locationId,
  categoryId,
  locations,
  isOffline,
  onExit,
  onReconciled,
}) {
  const [auditRows, setAuditRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [filterMode, setFilterMode] = useState("all");
  const [counts, setCounts] = useState({});
  const [reviewOpen, setReviewOpen] = useState(false);
  const [auditNote, setAuditNote] = useState("Physical shelf audit reconciliation");
  const [posting, setPosting] = useState(false);

  const storageKey = getAuditDraftKey(locationId, categoryId);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      const parsed = raw ? JSON.parse(raw) : {};
      setCounts(parsed && typeof parsed === "object" ? parsed : {});
    } catch {
      setCounts({});
    }
  }, [storageKey]);

  const persistCounts = (nextCounts) => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(nextCounts));
    } catch {
      // ignore storage errors
    }
  };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const qs = new URLSearchParams({
      statusTab: "all",
      page: "1",
      pageSize: "10000",
      sortColumn: "item_name",
      sortDirection: "asc",
      _t: String(Date.now()),
    });
    if (locationId) qs.set("locationId", String(locationId));
    if (categoryId) qs.set("categoryId", String(categoryId));

    api(`/inventory?${qs.toString()}`, { silent: true })
      .then((res) => {
        if (!cancelled) setAuditRows(Array.isArray(res?.rows) ? res.rows : []);
      })
      .catch(() => {
        if (!cancelled) setAuditRows([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [locationId, categoryId]);

  const updateCount = (key, rawVal) => {
    setCounts((prev) => {
      const next = { ...prev };
      if (rawVal === "" || rawVal == null) delete next[key];
      else next[key] = String(rawVal);
      persistCounts(next);
      return next;
    });
  };

  const stepCount = (row, delta) => {
    triggerHaptic("light");
    const key = getAuditRowKey(row);
    const existing = counts[key];
    const base =
      existing !== undefined && existing !== ""
        ? Number(existing)
        : Number(row.quantity_on_hand || 0);
    const nextVal = Math.max(0, roundAuditQty((Number.isFinite(base) ? base : 0) + delta));
    updateCount(key, String(nextVal));
  };

  const markMatched = (row) => {
    triggerHaptic("light");
    const key = getAuditRowKey(row);
    updateCount(key, String(Math.max(0, roundAuditQty(row.quantity_on_hand || 0))));
  };

  const clearDraft = () => {
    triggerHaptic("light");
    setCounts({});
    persistCounts({});
  };

  const enrichedRows = useMemo(() => enrichAuditRows(auditRows, counts), [auditRows, counts]);
  const stats = useMemo(() => computeAuditStats(enrichedRows), [enrichedRows]);
  const changedItems = useMemo(
    () => enrichedRows.filter((it) => it.status === "shortage" || it.status === "surplus"),
    [enrichedRows],
  );

  const visibleItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enrichedRows.filter((it) => {
      if (filterMode === "pending" && it.status !== "pending") return false;
      if (filterMode === "changed" && it.status !== "shortage" && it.status !== "surplus")
        return false;
      if (filterMode === "shortage" && it.status !== "shortage") return false;
      if (filterMode === "surplus" && it.status !== "surplus") return false;
      if (filterMode === "matched" && it.status !== "matched") return false;
      if (!q) return true;
      const hay = [it.row.item_name, it.row.category_name, it.row.location_name, it.row.unit_name]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [enrichedRows, search, filterMode]);

  const postAllAdjustments = async () => {
    if (!changedItems.length || posting) return;
    setPosting(true);
    let successCount = 0;
    let queuedCount = 0;
    const failedNames = [];
    const postedKeys = new Set();
    const notePrefix = String(auditNote || "").trim() || "Physical shelf audit reconciliation";
    const today = todayKolkata();

    try {
      for (const item of changedItems) {
        const unit = item.row.unit_name || "";
        const varianceStr = formatAuditDiff(item.diff, unit);
        const fullNote = `${notePrefix} (System: ${formatAuditQty(item.sysQty, unit)} → Actual: ${formatAuditQty(item.actualQty, unit)} · ${varianceStr})`;
        try {
          const res = await api("/inventory", {
            method: "POST",
            body: JSON.stringify({
              action: "transaction",
              locationId: item.row.location_id ?? (locationId || null),
              itemId: item.row.item_id,
              txnType: "adjustment",
              quantity: item.actualQty,
              unitId: item.row.unit_id || null,
              txnDate: today,
              notes: fullNote,
            }),
            silent: true,
          });
          if (res?.offlineQueued) queuedCount += 1;
          else successCount += 1;
          postedKeys.add(item.key);
        } catch {
          failedNames.push(item.row.item_name || `Item #${item.row.item_id}`);
        }
      }

      if (postedKeys.size > 0) {
        setCounts((prev) => {
          const next = { ...prev };
          for (const k of postedKeys) delete next[k];
          persistCounts(next);
          return next;
        });
      }

      setReviewOpen(false);
      if (failedNames.length === 0) {
        triggerHaptic("success");
        const msg =
          queuedCount > 0
            ? `Queued ${queuedCount} stock reconciliation adjustment${queuedCount === 1 ? "" : "s"} offline.`
            : `Posted ${successCount} physical audit adjustment${successCount === 1 ? "" : "s"}.`;
        showToast("success", msg);
        await onReconciled?.();
        onExit?.();
      } else {
        showToast(
          "error",
          `Posted ${successCount + queuedCount}, failed ${failedNames.length}: ${failedNames.slice(0, 3).join(", ")}`,
        );
        await onReconciled?.();
      }
    } finally {
      setPosting(false);
    }
  };

  const activeLocName = locationId
    ? locations.find((l) => String(l.id) === String(locationId))?.name || "Selected Location"
    : "All Locations";

  return (
    <section className="audit-mode-wrap" aria-label="Physical Audit Mode">
      <div className="card audit-mode-header-card">
        <div className="audit-mode-top">
          <div className="audit-mode-title">
            <ClipboardCheck size={18} />
            <div>
              <strong>Physical Audit Mode · {activeLocName}</strong>
              <small>
                Walk the storeroom, enter actual shelf counts, and post all variance adjustments in
                one batch.
              </small>
            </div>
          </div>
          {stats.audited > 0 && (
            <button
              type="button"
              className="secondary audit-clear-btn"
              onClick={clearDraft}
              title="Clear unsaved audit counts"
            >
              <RotateCcw size={14} />
              <span>Clear</span>
            </button>
          )}
        </div>

        <div className="audit-stats-grid">
          <div className="audit-stat-box">
            <span>Audited</span>
            <strong>
              {stats.audited} / {stats.total}
            </strong>
          </div>
          <div className="audit-stat-box is-matched">
            <span>Matched</span>
            <strong>{stats.matched}</strong>
          </div>
          <div className="audit-stat-box is-shortage">
            <span>Shortages</span>
            <strong>{stats.shortages}</strong>
          </div>
          <div className="audit-stat-box is-surplus">
            <span>Surpluses</span>
            <strong>{stats.surpluses}</strong>
          </div>
        </div>

        <div className="audit-controls-row">
          <label className="audit-search-box">
            <Search size={15} />
            <input
              type="search"
              placeholder="Search shelf item, category…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <div className="audit-filter-chips" role="tablist" aria-label="Audit filter">
            {[
              ["all", `All (${stats.total})`],
              ["pending", `Left (${stats.total - stats.audited})`],
              ["changed", `Changed (${stats.changed})`],
              ["shortage", `Short (${stats.shortages})`],
              ["surplus", `Surplus (${stats.surpluses})`],
              ["matched", `OK (${stats.matched})`],
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={filterMode === key}
                className={`audit-filter-chip${filterMode === key ? " active" : ""}`}
                onClick={() => setFilterMode(key)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {loading ? (
        <div className="card audit-empty-state">Loading storeroom stock items…</div>
      ) : visibleItems.length === 0 ? (
        <div className="card audit-empty-state">No inventory items match this filter.</div>
      ) : (
        <div className="audit-card-list">
          {visibleItems.map((item) => {
            const { row, key, sysQty, rawInput, actualQty, diff, status } = item;
            const unit = row.unit_name || "";
            const step = getAuditStepForUnit(unit);
            return (
              <article key={key} className={`audit-item-card status-${status}`}>
                <div className="audit-item-head">
                  <div className="audit-item-info">
                    <strong>{row.item_name}</strong>
                    <span className="audit-item-meta">
                      {row.category_name || "Uncategorized"}
                      {!locationId && row.location_name ? ` · ${row.location_name}` : ""}
                    </span>
                  </div>
                  <button
                    type="button"
                    className={`audit-match-btn${status === "matched" ? " is-matched" : ""}`}
                    aria-label={`Confirm ${row.item_name} matches system count`}
                    title="Tap if shelf count matches system count"
                    onClick={() => markMatched(row)}
                  >
                    <Check size={20} strokeWidth={2.7} />
                  </button>
                </div>

                <div className={`audit-variance-strip status-${status}`}>
                  <span>System: {formatAuditQty(sysQty, unit)}</span>
                  <span>·</span>
                  <span>Actual: {actualQty !== null ? formatAuditQty(actualQty, unit) : "—"}</span>
                  {diff !== null && (
                    <>
                      <span>·</span>
                      <strong className={`audit-diff-text status-${status}`}>
                        {formatAuditDiff(diff, unit)}
                      </strong>
                    </>
                  )}
                </div>

                <div className="audit-stepper-row">
                  <button
                    type="button"
                    className="audit-step-btn"
                    aria-label={`Decrease ${row.item_name}`}
                    onClick={() => stepCount(row, -step)}
                  >
                    <Minus size={18} />
                  </button>
                  <div className="audit-qty-input-wrap">
                    <input
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="any"
                      placeholder={String(sysQty)}
                      value={rawInput}
                      onChange={(e) => updateCount(key, e.target.value)}
                      aria-label={`Actual count for ${row.item_name}`}
                    />
                    {unit ? <span className="audit-unit-tag">{unit}</span> : null}
                  </div>
                  <button
                    type="button"
                    className="audit-step-btn"
                    aria-label={`Increase ${row.item_name}`}
                    onClick={() => stepCount(row, step)}
                  >
                    <Plus size={18} />
                  </button>
                  {rawInput !== "" && (
                    <button
                      type="button"
                      className="audit-reset-btn"
                      title="Clear count"
                      aria-label={`Clear count for ${row.item_name}`}
                      onClick={() => updateCount(key, "")}
                    >
                      <X size={16} />
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      <div className="audit-sticky-bar">
        <div className="audit-sticky-summary">
          <strong>
            {stats.changed} change{stats.changed === 1 ? "" : "s"} ready
          </strong>
          <span>
            {stats.shortages} short · {stats.surpluses} surplus · {stats.matched} matched
          </span>
        </div>
        <button
          type="button"
          className="primary audit-post-btn"
          disabled={stats.changed === 0 || posting}
          onClick={() => {
            triggerHaptic("light");
            setReviewOpen(true);
          }}
        >
          <Send size={16} />
          <span>Review &amp; Post ({stats.changed})</span>
        </button>
      </div>

      <Modal
        open={reviewOpen}
        title={`Post ${changedItems.length} Stock Adjustment${changedItems.length === 1 ? "" : "s"}`}
        onClose={() => !posting && setReviewOpen(false)}
      >
        <div className="audit-review-modal">
          <label className="audit-note-field">
            <span>Reconciliation note</span>
            <input
              type="text"
              value={auditNote}
              onChange={(e) => setAuditNote(e.target.value)}
              placeholder="Physical shelf audit reconciliation"
              disabled={posting}
            />
          </label>
          <div className="audit-review-list">
            {changedItems.map((it) => {
              const unit = it.row.unit_name || "";
              return (
                <div key={it.key} className="audit-review-row">
                  <div>
                    <strong>{it.row.item_name}</strong>
                    <small>
                      System: {formatAuditQty(it.sysQty, unit)} → Actual:{" "}
                      {formatAuditQty(it.actualQty, unit)}
                    </small>
                  </div>
                  <strong className={`audit-diff-text status-${it.status}`}>
                    {formatAuditDiff(it.diff, unit)}
                  </strong>
                </div>
              );
            })}
          </div>
          {isOffline && (
            <small className="audit-offline-hint">
              You are offline. Adjustments will be queued and synced automatically when online.
            </small>
          )}
          <div className="form-actions" style={{ justifyContent: "flex-end", marginTop: 12 }}>
            <button
              type="button"
              className="secondary"
              disabled={posting}
              onClick={() => setReviewOpen(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="primary"
              disabled={posting || changedItems.length === 0}
              onClick={() => void postAllAdjustments()}
            >
              {posting ? "Posting…" : `Post All (${changedItems.length})`}
            </button>
          </div>
        </div>
      </Modal>
    </section>
  );
}
