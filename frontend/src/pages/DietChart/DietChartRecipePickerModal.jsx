/**
 * @file frontend/src/pages/DietChart/DietChartRecipePickerModal.jsx
 * @description Compact searchable recipe picker modal for adding or replacing recipes directly from Diet Chart.
 */

import React, { useEffect, useState } from "react";
import { Search, X } from "lucide-react";
import { api } from "../../lib/api";
import { formatDateLabel } from "./recipeListHelpers";

export default function DietChartRecipePickerModal({
  picker,
  busy,
  existingNames = [],
  onClose,
  onSelect,
}) {
  const [query, setQuery] = useState("");
  const [recipes, setRecipes] = useState([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!picker) {
      setQuery("");
      setRecipes([]);
      return undefined;
    }
    let active = true;
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const qs = new URLSearchParams({ limit: "30" });
        if (query.trim()) qs.set("q", query.trim());
        const res = await api(`/recipes?${qs.toString()}`, { silent: true });
        if (!active) return;
        const list = Array.isArray(res) ? res : Array.isArray(res?.items) ? res.items : [];
        setRecipes(list);
      } catch {
        if (active) setRecipes([]);
      } finally {
        if (active) setLoading(false);
      }
    }, 180);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [picker, query]);

  if (!picker) return null;

  const isReplace = picker.mode === "replace";
  const dateLabel = formatDateLabel(picker.date).dateText;
  const existingSet = new Set(existingNames.map((n) => String(n || "").trim().toLowerCase()));

  return (
    <div
      className="diet-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={isReplace ? "Replace Recipe" : "Add Recipe"}
      style={{ zIndex: 1350 }}
      onMouseDown={(e) => {
        if (!busy && e.target === e.currentTarget) onClose();
      }}
    >
      <section className="diet-modal diet-picker">
        <header>
          <div>
            <h2>{isReplace ? "Replace Recipe" : "Add Recipe"}</h2>
            <p className="diet-muted" style={{ margin: "2px 0 0", fontSize: "0.84rem" }}>
              {isReplace
                ? `Replacing "${picker.targetItem?.name || "Recipe"}" in ${picker.meal} · ${dateLabel}`
                : `${picker.meal} · ${dateLabel}`}
            </p>
          </div>
          <button
            type="button"
            className="icon-button"
            disabled={busy}
            onClick={onClose}
            aria-label="Close recipe picker"
          >
            <X size={18} />
          </button>
        </header>

        <div className="diet-search-input-wrap" style={{ margin: "10px 0" }}>
          <Search size={15} />
          <input
            type="search"
            placeholder="Search recipes by name or ingredient…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoFocus
          />
        </div>

        <div style={{ maxHeight: "55vh", overflowY: "auto", display: "grid", gap: "6px" }}>
          {loading ? (
            <p className="diet-muted" style={{ margin: "10px 0" }}>Loading recipes…</p>
          ) : recipes.length === 0 ? (
            <p className="diet-muted" style={{ margin: "10px 0" }}>No matching recipes found.</p>
          ) : (
            recipes.map((recipe) => {
              const nameLower = String(recipe?.name || "").trim().toLowerCase();
              const isAlreadyInSlot = existingSet.has(nameLower);
              return (
                <button
                  key={recipe.id}
                  type="button"
                  disabled={busy || isAlreadyInSlot}
                  onClick={() => void onSelect(recipe)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "10px",
                    padding: "9px 12px",
                    borderRadius: "10px",
                    border: "1px solid var(--line)",
                    background: "var(--card)",
                    color: "var(--text)",
                    textAlign: "left",
                    cursor: busy || isAlreadyInSlot ? "not-allowed" : "pointer",
                    opacity: isAlreadyInSlot ? 0.55 : 1,
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: "0.92rem" }}>{recipe.name}</div>
                    <div className="diet-muted" style={{ fontSize: "0.78rem" }}>
                      {recipe.category || "Recipe"} · {recipe.region || "Indian"}
                    </div>
                  </div>
                  {isAlreadyInSlot ? (
                    <span className="badge">Scheduled</span>
                  ) : (
                    <span style={{ fontSize: "0.78rem", fontWeight: 600, color: "var(--primary)" }}>
                      {isReplace ? "Replace" : "Add"}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
}
