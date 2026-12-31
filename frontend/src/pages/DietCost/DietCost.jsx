/**
 * @file frontend/src/pages/RecipeCostHub/RecipeCostHub.jsx
 * @description React page component for Recipe Cost Hub.
 * @exports RecipeCostHub
 */

import React, { useCallback, useEffect, useState } from "react";
import { usePersistedModalState } from "../../hooks/usePersistedModalState";
import {
  ArrowRight,
  Calendar,
  CalendarDays,
  CalendarRange,
  Clock,
  IndianRupee,
  SlidersHorizontal,
} from "lucide-react";
import Modal from "../../components/Modal/Modal";
import { api } from "../../lib/api";

const PERIOD_CARDS = [
  {
    key: "daily",
    path: "/recipe-cost/daily",
    title: "Daily Diet Cost",
    subtitle: "Last 7 days analysis",
    description:
      "Day-by-day average recipe cost across Breakfast, Lunch, Evening Snacks, and Dinner for the last 7 days.",
    icon: Clock,
  },
  {
    key: "weekly",
    path: "/recipe-cost/weekly",
    title: "Weekly Diet Cost",
    subtitle: "Last 4 weeks analysis",
    description:
      "Sunday–Saturday weekly breakdown of diet-timing averages, stacked bar chart, and recipe drilldowns for the last 4 weeks.",
    icon: CalendarDays,
  },
  {
    key: "monthly",
    path: "/recipe-cost/monthly",
    title: "Monthly Diet Cost",
    subtitle: "Last 3 months analysis",
    description:
      "Month-by-month average daily recipe cost and meal-timing breakdown across the last 3 months.",
    icon: Calendar,
  },
  {
    key: "yearly",
    path: "/recipe-cost/yearly",
    title: "Yearly Diet Cost",
    subtitle: "Last 2 years analysis",
    description:
      "Year-over-year average daily recipe cost and diet-timing comparison across the last 2 years.",
    icon: CalendarRange,
  },
];

export default function RecipeCostHub({ navigate }) {
  const [mappingModalOpen, setMappingModalOpen] = usePersistedModalState("mappingModalOpen", false);
  const [mappingLoading, setMappingLoading] = useState(false);
  const [mappingSaving, setMappingSaving] = useState(false);
  const [mappingError, setMappingError] = useState("");
  const [categories, setCategories] = useState([]);
  const [categoryItems, setCategoryItems] = useState([]);
  const [mappingForm, setMappingForm] = useState({
    categoryId: "",
    breakfastItemId: "",
    lunchItemId: "",
    eveningSnacksItemId: "",
    dinnerItemId: "",
  });

  const loadItemsForCategory = useCallback(async (catId, autoMatchIfEmpty = false) => {
    if (!catId) {
      setCategoryItems([]);
      return;
    }
    try {
      const items = await api(`/meta/items/${encodeURIComponent(catId)}`, {
        silent: true,
      });
      const list = Array.isArray(items) ? items : [];
      setCategoryItems(list);
      if (autoMatchIfEmpty && list.length) {
        const findByNames = (names) =>
          list.find((it) =>
            names.includes(
              String(it.name || "")
                .trim()
                .toLowerCase(),
            ),
          )?.id || "";
        setMappingForm((prev) => ({
          ...prev,
          breakfastItemId: prev.breakfastItemId || String(findByNames(["breakfast"]) || ""),
          lunchItemId: prev.lunchItemId || String(findByNames(["lunch"]) || ""),
          eveningSnacksItemId:
            prev.eveningSnacksItemId ||
            String(findByNames(["evening snacks", "evening snack", "evening_snacks"]) || ""),
          dinnerItemId: prev.dinnerItemId || String(findByNames(["dinner"]) || ""),
        }));
      }
    } catch {
      setCategoryItems([]);
    }
  }, []);

  useEffect(() => {
    if (!mappingModalOpen) return;
    let cancelled = false;
    setMappingLoading(true);
    setMappingError("");
    (async () => {
      try {
        const [catsRes, mapRes] = await Promise.all([
          categories.length
            ? Promise.resolve(categories)
            : api("/meta/categories", { silent: true }),
          api("/weekly-recipe-cost/special-mapping", { silent: true }),
        ]);
        if (cancelled) return;
        const catList = Array.isArray(catsRes) ? catsRes : [];
        if (!categories.length && catList.length) setCategories(catList);
        const current = mapRes || {};
        const nextForm = {
          categoryId: String(current.categoryId || ""),
          breakfastItemId: String(current.breakfastItemId || ""),
          lunchItemId: String(current.lunchItemId || ""),
          eveningSnacksItemId: String(current.eveningSnacksItemId || ""),
          dinnerItemId: String(current.dinnerItemId || ""),
        };
        setMappingForm(nextForm);
        if (nextForm.categoryId) {
          await loadItemsForCategory(nextForm.categoryId, false);
        } else {
          setCategoryItems([]);
        }
      } catch (err) {
        if (!cancelled) setMappingError(err?.message || "Unable to load special meal mapping.");
      } finally {
        if (!cancelled) setMappingLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [mappingModalOpen]);

  const openMappingModal = () => {
    setMappingError("");
    setMappingModalOpen(true);
  };

  const handleSaveMapping = async (e) => {
    e?.preventDefault();
    setMappingSaving(true);
    setMappingError("");
    try {
      await api("/weekly-recipe-cost/special-mapping", {
        method: "PUT",
        body: JSON.stringify(mappingForm),
        loadingMessage: "Saving special meal mapping…",
      });
      setMappingModalOpen(false);
    } catch (err) {
      setMappingError(err?.message || "Unable to save special meal mapping.");
    } finally {
      setMappingSaving(false);
    }
  };

  return (
    <section>
      <div className="page-heading">
        <div>
          <h1 style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <IndianRupee size={22} />
            Diet Cost
          </h1>
          <p>
            Select a time range to view stacked diet-timing cost charts, period breakdowns, and
            recipe-level drilldowns.
          </p>
        </div>
        <div className="form-actions">
          <button type="button" className="secondary" onClick={() => void openMappingModal()}>
            <SlidersHorizontal size={15} /> Special Meal Mapping
          </button>
        </div>
      </div>

      <div className="dashboard-report-list">
        {PERIOD_CARDS.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.key}
              type="button"
              className="card"
              onClick={() => navigate(card.path)}
              style={{
                textAlign: "left",
                cursor: "pointer",
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                gap: 10,
                padding: 18,
                transition: "transform 0.12s ease, box-shadow 0.12s ease",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  justifyContent: "space-between",
                  gap: 12,
                }}
              >
                <div>
                  <div
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 8,
                      fontWeight: 700,
                      fontSize: "1.05rem",
                      color: "var(--text)",
                    }}
                  >
                    <Icon size={18} style={{ color: "var(--primary)" }} />
                    <span>{card.title}</span>
                  </div>
                  <div style={{ marginTop: 4 }}>
                    <span className="chip" style={{ fontSize: "0.78rem" }}>
                      {card.subtitle}
                    </span>
                  </div>
                </div>
                <ArrowRight
                  size={18}
                  style={{ color: "var(--primary)", flexShrink: 0, marginTop: 2 }}
                />
              </div>
              <p style={{ margin: 0, color: "var(--muted)", fontSize: "0.9rem", lineHeight: 1.45 }}>
                {card.description}
              </p>
            </button>
          );
        })}
      </div>

      <Modal
        open={mappingModalOpen}
        title="Special Meal Mapping"
        onClose={() => !mappingSaving && setMappingModalOpen(false)}
        footer={
          <>
            <button
              type="button"
              className="secondary"
              disabled={mappingSaving || mappingLoading}
              onClick={() => {
                setMappingForm({
                  categoryId: "",
                  breakfastItemId: "",
                  lunchItemId: "",
                  eveningSnacksItemId: "",
                  dinnerItemId: "",
                });
                setCategoryItems([]);
              }}
            >
              Clear
            </button>
            <button
              type="button"
              className="secondary"
              disabled={mappingSaving}
              onClick={() => setMappingModalOpen(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="primary"
              disabled={mappingSaving || mappingLoading}
              onClick={handleSaveMapping}
            >
              {mappingSaving ? "Saving…" : "Save Mapping"}
            </button>
          </>
        }
      >
        <p style={{ marginTop: 0, color: "var(--muted)", fontSize: "0.9rem" }}>
          Select a Food Category and map which Expense items represent Breakfast, Lunch, Evening
          Snacks, and Dinner. Any expense matching these items will be added directly to Recipe
          Cost.
        </p>
        {mappingError ? (
          <div className="error-notice" style={{ marginBottom: 12 }}>
            {mappingError}
          </div>
        ) : null}
        {mappingLoading ? (
          <div style={{ padding: "12px 0", color: "var(--muted)" }}>Loading categories…</div>
        ) : (
          <form className="form-stack" onSubmit={handleSaveMapping}>
            <label>
              Food Category
              <select
                value={mappingForm.categoryId}
                onChange={(e) => {
                  const nextCat = e.target.value;
                  setMappingForm({
                    categoryId: nextCat,
                    breakfastItemId: "",
                    lunchItemId: "",
                    eveningSnacksItemId: "",
                    dinnerItemId: "",
                  });
                  void loadItemsForCategory(nextCat, true);
                }}
              >
                <option value="">Select Food Category</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="two-col">
              <label>
                Breakfast Item
                <select
                  value={mappingForm.breakfastItemId}
                  disabled={!mappingForm.categoryId}
                  onChange={(e) =>
                    setMappingForm((prev) => ({ ...prev, breakfastItemId: e.target.value }))
                  }
                >
                  <option value="">
                    {mappingForm.categoryId ? "None" : "Select a food category first"}
                  </option>
                  {categoryItems.map((it) => (
                    <option key={it.id} value={it.id}>
                      {it.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Lunch Item
                <select
                  value={mappingForm.lunchItemId}
                  disabled={!mappingForm.categoryId}
                  onChange={(e) =>
                    setMappingForm((prev) => ({ ...prev, lunchItemId: e.target.value }))
                  }
                >
                  <option value="">
                    {mappingForm.categoryId ? "None" : "Select a food category first"}
                  </option>
                  {categoryItems.map((it) => (
                    <option key={it.id} value={it.id}>
                      {it.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Evening Snacks Item
                <select
                  value={mappingForm.eveningSnacksItemId}
                  disabled={!mappingForm.categoryId}
                  onChange={(e) =>
                    setMappingForm((prev) => ({ ...prev, eveningSnacksItemId: e.target.value }))
                  }
                >
                  <option value="">
                    {mappingForm.categoryId ? "None" : "Select a food category first"}
                  </option>
                  {categoryItems.map((it) => (
                    <option key={it.id} value={it.id}>
                      {it.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Dinner Item
                <select
                  value={mappingForm.dinnerItemId}
                  disabled={!mappingForm.categoryId}
                  onChange={(e) =>
                    setMappingForm((prev) => ({ ...prev, dinnerItemId: e.target.value }))
                  }
                >
                  <option value="">
                    {mappingForm.categoryId ? "None" : "Select a food category first"}
                  </option>
                  {categoryItems.map((it) => (
                    <option key={it.id} value={it.id}>
                      {it.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </form>
        )}
      </Modal>
    </section>
  );
}
