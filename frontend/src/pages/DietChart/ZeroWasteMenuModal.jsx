/**
 * @file frontend/src/pages/DietChart/ZeroWasteMenuModal.jsx
 * @description Zero-Waste Auto-Menu Generator modal: previews a 7-day Sunday–Saturday menu
 *              maximizing current/surplus inventory, avoiding 14-day repeats, respecting likes/dislikes,
 *              and flagging holiday festive meals before applying to the Diet Chart.
 */

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarDays, Check, Leaf, RefreshCw, Sparkles, ThumbsUp } from "lucide-react";
import Modal from "../../components/Modal/Modal";
import { api, showToast } from "../../lib/api";
import { formatDateKolkata } from "../../utils/dates";

const MEALS = ["Breakfast", "Lunch", "Evening Snacks", "Dinner"];

export default function ZeroWasteMenuModal({
  open,
  onClose,
  date,
  locationId,
  locationName = "",
  onApplied,
}) {
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState("");
  const [seed, setSeed] = useState(0);
  const [preview, setPreview] = useState(null);
  const [selectedKeys, setSelectedKeys] = useState(() => new Set());

  const loadPreview = useCallback(
    async (nextSeed = 0) => {
      if (!date) return;
      setLoading(true);
      setError("");
      try {
        const res = await api("/diet-chart/zero-waste-preview", {
          method: "POST",
          body: JSON.stringify({
            date,
            locationId: locationId || null,
            seed: nextSeed,
          }),
          silent: true,
        });
        setPreview(res || null);
        const allKeys = new Set();
        for (const day of res?.days || []) {
          for (const meal of MEALS) {
            for (const r of day.meals?.[meal] || []) {
              allKeys.add(`${day.date}|${meal}|${r.recipeId}`);
            }
          }
        }
        setSelectedKeys(allKeys);
      } catch (err) {
        setError(err?.message || "Unable to generate zero-waste menu preview.");
      } finally {
        setLoading(false);
      }
    },
    [date, locationId],
  );

  useEffect(() => {
    if (!open) return;
    setSeed(0);
    void loadPreview(0);
  }, [open, loadPreview]);

  const toggleItem = (key) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const selectedEntries = useMemo(() => {
    const out = [];
    for (const day of preview?.days || []) {
      for (const meal of MEALS) {
        for (const r of day.meals?.[meal] || []) {
          const k = `${day.date}|${meal}|${r.recipeId}`;
          if (selectedKeys.has(k)) {
            out.push({
              date: day.date,
              meal,
              recipeId: r.recipeId,
              servings: r.servings || 2,
            });
          }
        }
      }
    }
    return out;
  }, [preview, selectedKeys]);

  const handleRegenerate = () => {
    const nextSeed = seed + 1;
    setSeed(nextSeed);
    void loadPreview(nextSeed);
  };

  const handleApply = async () => {
    if (!selectedEntries.length || applying) return;
    setApplying(true);
    setError("");
    try {
      const res = await api("/diet-chart/zero-waste-apply", {
        method: "POST",
        body: JSON.stringify({
          locationId: locationId || null,
          entries: selectedEntries,
        }),
        loadingMessage: "Applying Zero-Waste weekly menu…",
      });
      showToast(
        "success",
        `Zero-Waste Menu applied: added ${res?.addedCount || 0} recipe${
          res?.addedCount === 1 ? "" : "s"
        }${res?.skippedCount ? ` (${res.skippedCount} skipped)` : ""}.`,
      );
      if (typeof onApplied === "function") {
        await onApplied();
      }
      onClose();
    } catch (err) {
      setError(err?.message || "Failed to apply Zero-Waste menu.");
    } finally {
      setApplying(false);
    }
  };

  const summary = preview?.summary || {};

  return (
    <Modal
      open={open}
      title={
        <span style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
          <Leaf size={18} style={{ color: "var(--primary)" }} />
          <span>Zero-Waste Auto-Menu Generator</span>
        </span>
      }
      onClose={() => {
        if (!applying) onClose();
      }}
      footer={
        <>
          <button
            type="button"
            className="secondary"
            disabled={loading || applying}
            onClick={handleRegenerate}
            style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
          >
            <RefreshCw size={14} className={loading ? "spin" : ""} />
            Regenerate
          </button>
          <button
            type="button"
            className="secondary"
            disabled={applying}
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="button"
            className="primary"
            disabled={loading || applying || selectedEntries.length === 0}
            onClick={() => void handleApply()}
            style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
          >
            <Check size={15} />
            {applying
              ? "Applying…"
              : `Apply ${selectedEntries.length} Dish${selectedEntries.length === 1 ? "" : "es"}`}
          </button>
        </>
      }
    >
      <div style={{ display: "grid", gap: "12px" }}>
        <div className="muted" style={{ fontSize: "0.85rem" }}>
          {preview?.weekStart && preview?.weekEnd ? (
            <>
              <CalendarDays size={14} style={{ verticalAlign: "-2px", marginRight: 5 }} />
              Future Dates: <strong>{formatDateKolkata(preview.weekStart)}</strong> –{" "}
              <strong>{formatDateKolkata(preview.weekEnd)}</strong>
              {locationName ? ` · ${locationName}` : ""}
            </>
          ) : (
            "Analyzing inventory stock, recipe feedback, 14-day history, and holidays…"
          )}
        </div>

        {error ? (
          <div className="error-banner" role="alert">
            {error}
          </div>
        ) : null}

        {loading && !preview ? (
          <div className="empty-card" style={{ padding: "24px 12px" }}>
            Generating zero-waste weekly menu…
          </div>
        ) : preview ? (
          <>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(125px, 1fr))",
                gap: "8px",
              }}
            >
              <div className="card" style={{ padding: "8px 10px" }}>
                <div className="muted" style={{ fontSize: "0.72rem" }}>Suggested Dishes</div>
                <strong style={{ fontSize: "1.05rem" }}>{summary.totalSuggested || 0}</strong>
              </div>
              <div className="card" style={{ padding: "8px 10px" }}>
                <div className="muted" style={{ fontSize: "0.72rem" }}>Current Stock Used</div>
                <strong style={{ fontSize: "1.05rem" }}>{summary.currentStockUtilizedCount || 0}</strong>
              </div>
              <div className="card" style={{ padding: "8px 10px" }}>
                <div className="muted" style={{ fontSize: "0.72rem" }}>Planned Market Used</div>
                <strong style={{ fontSize: "1.05rem" }}>{summary.plannedStockUtilizedCount || 0}</strong>
              </div>
              <div className="card" style={{ padding: "8px 10px" }}>
                <div className="muted" style={{ fontSize: "0.72rem" }}>14-Day Repeats Avoided</div>
                <strong style={{ fontSize: "1.05rem" }}>{summary.avoidedRepeatCount || 0}</strong>
              </div>
              <div className="card" style={{ padding: "8px 10px" }}>
                <div className="muted" style={{ fontSize: "0.72rem" }}>Festive / Holiday Days</div>
                <strong style={{ fontSize: "1.05rem" }}>{summary.festiveDaysCount || 0}</strong>
              </div>
            </div>

            {Array.isArray(summary.topUtilizedItems) && summary.topUtilizedItems.length > 0 ? (
              <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", alignItems: "center" }}>
                <span className="muted" style={{ fontSize: "0.76rem", fontWeight: 600 }}>
                  Using stock:
                </span>
                {summary.topUtilizedItems.map((it) => (
                  <span
                    key={it.name}
                    className="badge"
                    style={{ fontSize: "0.74rem", padding: "2px 8px" }}
                  >
                    {it.name} ({it.uses}×){it.source === "planned" ? " · Market" : it.source === "both" ? " · Stock+Market" : ""}
                  </span>
                ))}
              </div>
            ) : null}

            <div style={{ display: "grid", gap: "10px", maxHeight: "52vh", overflowY: "auto", paddingRight: "2px" }}>
              {(preview.days || []).map((day) => {
                const hasAnyDish = MEALS.some((m) => (day.meals?.[m] || []).length > 0);
                return (
                  <div
                    key={day.date}
                    className="card"
                    style={{
                      padding: "10px 12px",
                      borderColor: day.isFestive ? "var(--primary)" : undefined,
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: "8px",
                        flexWrap: "wrap",
                        marginBottom: "8px",
                      }}
                    >
                      <strong>
                        {day.weekday} · {formatDateKolkata(day.date)}
                      </strong>
                      {day.isFestive ? (
                        <span
                          className="badge"
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "4px",
                            background: "color-mix(in srgb, var(--primary) 16%, var(--card))",
                            color: "var(--primary)",
                            fontWeight: 600,
                            fontSize: "0.74rem",
                          }}
                        >
                          <Sparkles size={12} />
                          Festive: {day.holidayName}
                        </span>
                      ) : null}
                    </div>

                    {!hasAnyDish ? (
                      <div className="muted" style={{ fontSize: "0.8rem" }}>
                        All meal slots filled or no 100% ingredient-matched recipes available for this day.
                      </div>
                    ) : (
                      <div style={{ display: "grid", gap: "6px" }}>
                        {MEALS.map((meal) => {
                          const list = day.meals?.[meal] || [];
                          if (!list.length) return null;
                          return list.map((r) => {
                            const k = `${day.date}|${meal}|${r.recipeId}`;
                            const checked = selectedKeys.has(k);
                            return (
                              <label
                                key={k}
                                style={{
                                  display: "flex",
                                  alignItems: "flex-start",
                                  gap: "8px",
                                  padding: "6px 8px",
                                  borderRadius: "8px",
                                  border: "1px solid var(--line)",
                                  background: checked ? "var(--soft)" : "transparent",
                                  opacity: checked ? 1 : 0.6,
                                  cursor: "pointer",
                                }}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleItem(k)}
                                  style={{ marginTop: "3px" }}
                                />
                                <div style={{ flex: 1, minWidth: 0 }}>
                                  <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", alignItems: "center" }}>
                                    <span className="muted" style={{ fontSize: "0.74rem", fontWeight: 600 }}>
                                      {meal}:
                                    </span>
                                    <strong style={{ fontSize: "0.86rem" }}>{r.recipeName}</strong>
                                    {r.feedback === "like" ? (
                                      <span
                                        title="Liked recipe"
                                        style={{
                                          display: "inline-flex",
                                          alignItems: "center",
                                          gap: "3px",
                                          fontSize: "0.7rem",
                                          color: "var(--primary)",
                                        }}
                                      >
                                        <ThumbsUp size={11} /> Liked
                                      </span>
                                    ) : null}
                                    {r.isFestiveSpecial ? (
                                      <span
                                        style={{
                                          fontSize: "0.7rem",
                                          fontWeight: 600,
                                          color: "#d97706",
                                        }}
                                      >
                                        ★ Festive Special
                                      </span>
                                    ) : null}
                                  </div>
                                  <div
                                    className="muted"
                                    style={{ fontSize: "0.74rem", marginTop: "2px", display: "flex", flexWrap: "wrap", gap: "6px" }}
                                  >
                                    {r.stockCoveragePct > 0 ? (
                                      <span>Stock match: {r.stockCoveragePct}%</span>
                                    ) : null}
                                    {Array.isArray(r.matchedItems) && r.matchedItems.length > 0 ? (
                                      <span>
                                        Uses:{" "}
                                        {r.matchedItems
                                          .map((m) =>
                                            m.source === "planned"
                                              ? `${m.itemName} (Planned)`
                                              : m.source === "both"
                                                ? `${m.itemName} (Stock+Planned)`
                                                : m.itemName,
                                          )
                                          .join(", ")}
                                      </span>
                                    ) : null}
                                  </div>
                                </div>
                              </label>
                            );
                          });
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        ) : null}
      </div>
    </Modal>
  );
}
