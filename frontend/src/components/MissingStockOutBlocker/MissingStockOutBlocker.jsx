/**
 * @file frontend/src/components/MissingStockOutBlocker/MissingStockOutBlocker.jsx
 * @description Shared React UI component for Missing Stock Out Blocker.
 * @exports MissingStockOutBlocker
 */

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, PackageMinus, Plus, Trash2, ArrowLeft, RefreshCw } from "lucide-react";
import { api, showToast } from "../../lib/api";
import "../../pages/DietChart/dietChart.css";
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
  const [catalogCategories, setCatalogCategories] = useState([]);
  const [itemsByCat, setItemsByCat] = useState({});
  const [catalogUnits, setCatalogUnits] = useState([]);
  const [draftRows, setDraftRows] = useState([]);
  const [batchMeta, setBatchMeta] = useState({ source: "", lastDate: "" });

  const allCatalogItemIds = useMemo(() => {
    const set = new Set();
    Object.values(itemsByCat).forEach((list) => {
      if (Array.isArray(list)) {
        list.forEach((it) => {
          if (it?.id != null) set.add(String(it.id));
        });
      }
    });
    return set;
  }, [itemsByCat]);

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
    if (
      catalogCategories.length > 0 &&
      Object.keys(itemsByCat).length > 0 &&
      catalogUnits.length > 0
    ) {
      return;
    }
    const [catsRes, unitsRes] = await Promise.all([
      api("/meta/categories", { silent: true }).catch(() => []),
      api("/meta/units", { silent: true }).catch(() => []),
    ]);
    const catsList = Array.isArray(catsRes)
      ? catsRes
      : Array.isArray(catsRes?.rows)
        ? catsRes.rows
        : [];
    const visibleCats = catsList.filter(
      (c) => c.show_in_inventory !== false && c.showInInventory !== false,
    );
    const catsToLoad = visibleCats.length > 0 ? visibleCats : catsList;
    const unitsList = Array.isArray(unitsRes)
      ? unitsRes
      : Array.isArray(unitsRes?.rows)
        ? unitsRes.rows
        : [];

    const itemEntries = await Promise.all(
      catsToLoad.map(async (cat) => {
        const res = await api(`/meta/items/${encodeURIComponent(cat.id)}`, { silent: true }).catch(
          () => [],
        );
        const rows = Array.isArray(res) ? res : Array.isArray(res?.rows) ? res.rows : [];
        const visibleRows = rows.filter(
          (it) => it.show_in_inventory !== false && it.showInInventory !== false,
        );
        return [String(cat.id), visibleRows.length > 0 ? visibleRows : rows];
      }),
    );

    const nextItemsByCat = {};
    for (const [catId, list] of itemEntries) {
      nextItemsByCat[catId] = list;
    }

    setCatalogCategories(catsToLoad);
    setItemsByCat(nextItemsByCat);
    setCatalogUnits(unitsList);
  }, [catalogCategories.length, itemsByCat, catalogUnits.length]);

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
      setBatchMeta({
        source: String(res?.source || ""),
        lastDate: String(res?.lastDate || res?.txnDate || ""),
      });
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
            itemName: String(it.itemName || it.item_name || it.name || ""),
            quantity: it.quantity != null && Number(it.quantity) > 0 ? String(it.quantity) : "",
            unitId: it.unitId ? String(it.unitId) : it.unit_id ? String(it.unit_id) : "",
          })),
        );
      } else {
        setDraftRows([
          { key: `row-${Date.now()}-0`, itemId: "", itemName: "", quantity: "", unitId: "" },
        ]);
      }
    } catch {
      setDraftRows([
        { key: `row-${Date.now()}-0`, itemId: "", itemName: "", quantity: "", unitId: "" },
      ]);
    } finally {
      setEntryLoading(false);
    }
  };

  const updateDraft = (key, field, value) => {
    setError("");
    setDraftRows((prev) =>
      prev.map((r) =>
        r.key === key
          ? {
              ...r,
              [field]: value,
              ...(field === "itemId" ? { itemName: "" } : {}),
            }
          : r,
      ),
    );
  };

  const addDraftRow = () => {
    setDraftRows((prev) => [
      ...prev,
      {
        key: `row-${Date.now()}-${prev.length}`,
        itemId: "",
        itemName: "",
        quantity: "",
        unitId: "",
      },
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
                  ? `Update Inventory — ${activeEntry.recipeName}`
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
            <p className="muted" style={{ margin: 0 }}>
              Loading last stock out items…
            </p>
          ) : (
            <form id="msob-stockout-form" className="fc-batch-inv-form" onSubmit={saveStockOut}>
              {batchMeta.source === "planned" ? (
                <p
                  className="muted"
                  style={{ margin: "0 0 6px", fontSize: "0.78rem", lineHeight: 1.25 }}
                >
                  Pre-filled from <strong>Recipe Master planned stock-out list</strong>. Edit, add,
                  or remove items below.
                </p>
              ) : batchMeta.lastDate ? (
                <p
                  className="muted"
                  style={{ margin: "0 0 6px", fontSize: "0.78rem", lineHeight: 1.25 }}
                >
                  Pre-filled from last Stock Out on <strong>{fmtDate(batchMeta.lastDate)}</strong>.
                  Edit, add, or remove items below.
                </p>
              ) : (
                <p
                  className="muted"
                  style={{ margin: "0 0 6px", fontSize: "0.78rem", lineHeight: 1.25 }}
                >
                  No previous Stock Out found for this recipe. Add items below to register Stock
                  Out.
                </p>
              )}
              <div className="table-scroll">
                <table className="data-table fc-batch-inv-table">
                  <thead>
                    <tr>
                      <th>
                        Item <span style={{ color: "var(--danger, #dc2626)" }}>*</span>
                      </th>
                      <th style={{ width: "74px" }}>
                        Qty <span style={{ color: "var(--danger, #dc2626)" }}>*</span>
                      </th>
                      <th style={{ width: "92px" }}>Unit</th>
                      <th style={{ width: "32px" }} />
                    </tr>
                  </thead>
                  <tbody>
                    {draftRows.map((row) => (
                      <tr key={row.key}>
                        <td>
                          <select
                            required
                            disabled={saving}
                            value={row.itemId}
                            onChange={(e) => updateDraft(row.key, "itemId", e.target.value)}
                          >
                            <option value="">Select item</option>
                            {row.itemId && !allCatalogItemIds.has(String(row.itemId)) ? (
                              <option value={String(row.itemId)}>
                                {row.itemName || `Item #${row.itemId}`}
                              </option>
                            ) : null}
                            {catalogCategories.map((cat) => {
                              const catItems = itemsByCat[String(cat.id)] || [];
                              if (!catItems.length) return null;
                              return (
                                <optgroup key={cat.id} label={cat.name}>
                                  {catItems.map((it) => (
                                    <option key={it.id} value={String(it.id)}>
                                      {it.name}
                                    </option>
                                  ))}
                                </optgroup>
                              );
                            })}
                          </select>
                        </td>
                        <td>
                          <input
                            type="number"
                            min="0.001"
                            step="any"
                            placeholder="0"
                            required
                            disabled={saving}
                            value={row.quantity}
                            onChange={(e) => updateDraft(row.key, "quantity", e.target.value)}
                          />
                        </td>
                        <td>
                          <select
                            disabled={saving}
                            value={row.unitId}
                            onChange={(e) => updateDraft(row.key, "unitId", e.target.value)}
                          >
                            <option value="">Unit</option>
                            {catalogUnits.map((u) => (
                              <option key={u.id} value={String(u.id)}>
                                {u.name}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="icon-button"
                            title="Remove row"
                            aria-label="Remove row"
                            disabled={saving || draftRows.length <= 1}
                            onClick={() => removeDraftRow(row.key)}
                          >
                            <Trash2 size={15} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div style={{ marginTop: "8px" }}>
                <button type="button" className="secondary" disabled={saving} onClick={addDraftRow}>
                  <Plus size={15} /> Add item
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
                {saving ? "Submitting…" : "Submit Stock Out"}
              </button>
            </>
          )}
        </footer>
      </div>
    </div>
  );
}
