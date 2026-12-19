import React, { useCallback, useEffect, useState } from "react";
import { AlertTriangle, PackageMinus, Plus, Trash2, ArrowLeft, RefreshCw } from "lucide-react";
import { api, showToast } from "../../lib/api";
import "./missingStockOutBlocker.css";

function fmtDate(iso) {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return iso || "";
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12));
  return new Intl.DateTimeFormat("en-IN", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    timeZone: "UTC",
  }).format(dt);
}

export default function MissingStockOutBlocker({ user, path }) {
  const [missingRecipes, setMissingRecipes] = useState([]);
  const [loading, setLoading] = useState(false);
  const [activeEntry, setActiveEntry] = useState(null);
  const [entryLoading, setEntryLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [removingId, setRemovingId] = useState("");
  const [error, setError] = useState("");
  const [catalogItems, setCatalogItems] = useState([]);
  const [catalogUnits, setCatalogUnits] = useState([]);
  const [draftRows, setDraftRows] = useState([]);

  const fetchMissing = useCallback(async () => {
    if (!user) {
      setMissingRecipes([]);
      return;
    }
    setLoading(true);
    try {
      const res = await api("/inventory?mode=past-7-days-missing-stock-out", { silent: true });
      const list = Array.isArray(res?.missingRecipes) ? res.missingRecipes : [];
      setMissingRecipes(list);
      if (list.length === 0) {
        setActiveEntry(null);
      }
    } catch {
      // Do not lock the user out if the check endpoint fails transiently
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void fetchMissing();
  }, [fetchMissing, path]);

  useEffect(() => {
    if (missingRecipes.length === 0) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const blockEscape = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("keydown", blockEscape, true);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", blockEscape, true);
    };
  }, [missingRecipes.length]);

  const ensureCatalogs = useCallback(async () => {
    if (catalogItems.length > 0 && catalogUnits.length > 0) return;
    const [itemsRes, unitsRes] = await Promise.all([
      api("/items", { silent: true }).catch(() => []),
      api("/units", { silent: true }).catch(() => []),
    ]);
    const itemsList = Array.isArray(itemsRes)
      ? itemsRes
      : Array.isArray(itemsRes?.items)
        ? itemsRes.items
        : [];
    const unitsList = Array.isArray(unitsRes)
      ? unitsRes
      : Array.isArray(unitsRes?.units)
        ? unitsRes.units
        : [];
    setCatalogItems(itemsList);
    setCatalogUnits(unitsList);
  }, [catalogItems.length, catalogUnits.length]);

  const openStockOutForm = async (entry) => {
    setError("");
    setActiveEntry(entry);
    setDraftRows([]);
    setEntryLoading(true);
    try {
      await ensureCatalogs();
      const qs = new URLSearchParams({
        mode: "recipe-last-stock-out",
        recipeName: entry.recipeName,
      });
      if (entry.locationId) qs.set("locationId", entry.locationId);
      const res = await api(`/inventory?${qs.toString()}`, { silent: true }).catch(() => null);
      const suggested = Array.isArray(res?.items)
        ? res.items
        : Array.isArray(res?.plannedItems)
          ? res.plannedItems
          : [];
      if (suggested.length > 0) {
        setDraftRows(
          suggested.map((it, idx) => ({
            key: `row-${Date.now()}-${idx}`,
            itemId: it.itemId ? String(it.itemId) : it.item_id ? String(it.item_id) : "",
            quantity:
              it.quantity != null && Number(it.quantity) > 0 ? String(it.quantity) : "",
            unitId: it.unitId ? String(it.unitId) : it.unit_id ? String(it.unit_id) : "",
          })),
        );
      } else {
        setDraftRows([{ key: `row-${Date.now()}-0`, itemId: "", quantity: "", unitId: "" }]);
      }
    } catch {
      setDraftRows([{ key: `row-${Date.now()}-0`, itemId: "", quantity: "", unitId: "" }]);
    } finally {
      setEntryLoading(false);
    }
  };

  const updateDraft = (key, field, value) => {
    setError("");
    setDraftRows((prev) => prev.map((r) => (r.key === key ? { ...r, [field]: value } : r)));
  };

  const addDraftRow = () => {
    setDraftRows((prev) => [
      ...prev,
      { key: `row-${Date.now()}-${prev.length}`, itemId: "", quantity: "", unitId: "" },
    ]);
  };

  const removeDraftRow = (key) => {
    setDraftRows((prev) => (prev.length > 1 ? prev.filter((r) => r.key !== key) : prev));
  };

  const saveStockOut = async (e) => {
    e.preventDefault();
    if (!activeEntry || saving) return;
    const valid = draftRows.filter(
      (r) => r.itemId && String(r.quantity).trim() !== "" && Number(r.quantity) > 0,
    );
    if (!valid.length) {
      setError("Add at least one item with a valid quantity greater than zero.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      for (const row of valid) {
        await api("/inventory/transactions", {
          method: "POST",
          body: JSON.stringify({
            locationId: activeEntry.locationId || null,
            itemId: row.itemId,
            txnType: "stock_out",
            quantity: Number(row.quantity),
            unitId: row.unitId || null,
            txnDate: activeEntry.chartDate,
            foodTiming: activeEntry.meal,
            recipeName: activeEntry.recipeName,
            notes: "Recorded from past 7-day diet chart reminder",
          }),
        });
      }
      showToast("success", `Stock-out saved for ${activeEntry.recipeName}.`);
      setActiveEntry(null);
      setDraftRows([]);
      await fetchMissing();
    } catch (err) {
      setError(err?.message || "Failed to save actual stock-out.");
    } finally {
      setSaving(false);
    }
  };

  const removeRecipeFromChart = async (entry) => {
    if (!entry?.entryId || removingId) return;
    setRemovingId(entry.entryId);
    setError("");
    try {
      await api(`/diet-chart/${entry.entryId}`, { method: "DELETE" });
      showToast("success", `Removed ${entry.recipeName} from diet chart.`);
      if (activeEntry?.entryId === entry.entryId) {
        setActiveEntry(null);
        setDraftRows([]);
      }
      await fetchMissing();
    } catch (err) {
      setError(err?.message || "Unable to remove recipe from diet chart.");
    } finally {
      setRemovingId("");
    }
  };

  if (!user || missingRecipes.length === 0) return null;

  return (
    <div
      className="msob-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Mandatory actual stock-out reminder"
    >
      <div className="msob-dialog" onClick={(e) => e.stopPropagation()}>
        <header className="msob-header">
          <div className="msob-title-wrap">
            <AlertTriangle size={22} className="msob-alert-icon" />
            <div>
              <h2 className="msob-title">
                {activeEntry
                  ? `Actual Stock-Out: ${activeEntry.recipeName}`
                  : "Pending Stock-Out Required (Past 7 Days)"}
              </h2>
              <p className="msob-subtitle">
                {activeEntry
                  ? `${fmtDate(activeEntry.chartDate)} · ${activeEntry.meal} · ${activeEntry.locationName}`
                  : "Record actual stock-out or remove each recipe below to continue using the app."}
              </p>
            </div>
          </div>
          <span className="msob-badge">{missingRecipes.length} pending</span>
        </header>

        <div className="msob-body">
          {error ? <div className="notice error-notice">{error}</div> : null}

          {!activeEntry ? (
            <div className="msob-list">
              {missingRecipes.map((entry) => (
                <div key={entry.entryId} className="msob-row">
                  <div className="msob-row-info">
                    <span className="msob-row-name">{entry.recipeName}</span>
                    <span className="msob-row-meta">
                      {fmtDate(entry.chartDate)} · {entry.meal} · {entry.locationName}
                    </span>
                  </div>
                  <div className="msob-row-actions">
                    <button
                      type="button"
                      className="msob-icon-btn is-fill"
                      title={`Fill actual stock-out for ${entry.recipeName}`}
                      aria-label={`Fill actual stock-out for ${entry.recipeName}`}
                      disabled={Boolean(removingId)}
                      onClick={() => void openStockOutForm(entry)}
                    >
                      <PackageMinus size={17} />
                    </button>
                    <button
                      type="button"
                      className="msob-icon-btn is-remove"
                      title={`Remove ${entry.recipeName} from diet chart`}
                      aria-label={`Remove ${entry.recipeName} from diet chart`}
                      disabled={removingId === entry.entryId}
                      onClick={() => void removeRecipeFromChart(entry)}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : entryLoading ? (
            <p className="muted" style={{ margin: 0, fontSize: "0.88rem" }}>
              Loading recipe ingredients…
            </p>
          ) : (
            <form id="msob-stockout-form" className="msob-form-panel" onSubmit={saveStockOut}>
              {draftRows.map((row) => (
                <div key={row.key} className="msob-item-row">
                  <select
                    value={row.itemId}
                    disabled={saving}
                    onChange={(e) => updateDraft(row.key, "itemId", e.target.value)}
                    required
                  >
                    <option value="">Select item</option>
                    {catalogItems.map((it) => (
                      <option key={it.id} value={String(it.id)}>
                        {it.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    placeholder="Qty"
                    value={row.quantity}
                    disabled={saving}
                    onChange={(e) => updateDraft(row.key, "quantity", e.target.value)}
                    required
                  />
                  <select
                    value={row.unitId}
                    disabled={saving}
                    onChange={(e) => updateDraft(row.key, "unitId", e.target.value)}
                  >
                    <option value="">Unit</option>
                    {catalogUnits.map((u) => (
                      <option key={u.id} value={String(u.id)}>
                        {u.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="msob-icon-btn is-remove"
                    title="Remove row"
                    disabled={saving || draftRows.length <= 1}
                    onClick={() => removeDraftRow(row.key)}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}
              <div>
                <button
                  type="button"
                  className="secondary"
                  disabled={saving}
                  onClick={addDraftRow}
                >
                  <Plus size={15} /> Add ingredient
                </button>
              </div>
            </form>
          )}
        </div>

        <footer className="msob-footer">
          {!activeEntry ? (
            <>
              <span style={{ fontSize: "0.78rem", color: "var(--muted, #64748b)" }}>
                Action required — cannot dismiss until resolved.
              </span>
              <button
                type="button"
                className="secondary"
                disabled={loading}
                onClick={() => void fetchMissing()}
              >
                <RefreshCw size={14} /> {loading ? "Checking…" : "Re-check"}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="secondary"
                disabled={saving}
                onClick={() => {
                  setActiveEntry(null);
                  setDraftRows([]);
                  setError("");
                }}
              >
                <ArrowLeft size={15} /> Back
              </button>
              <button
                type="submit"
                form="msob-stockout-form"
                className="primary"
                disabled={saving || entryLoading}
              >
                {saving ? "Saving…" : "Save Actual Stock-Out"}
              </button>
            </>
          )}
        </footer>
      </div>
    </div>
  );
}
