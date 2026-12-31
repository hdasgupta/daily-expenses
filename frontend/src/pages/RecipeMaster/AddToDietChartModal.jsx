/**
 * @file frontend/src/pages/RecipeMaster/AddToDietChartModal.jsx
 * @description Modal to add a recipe to the Diet Chart for a selected date, location, and meal timing.
 */

import React, { useEffect, useState } from "react";
import {
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  Clock3,
  MapPin,
  X,
} from "lucide-react";
import { api } from "../../lib/api";
import { describeAutoMatchReason, formatLocationOptionLabel } from "../../lib/locationTracker";
import { isOneWeekOldOrOlder, todayKolkata } from "../../utils/dates";
import { useAnimatedPresence } from "../../hooks/useAnimatedPresence";
import { useGlobalLocationFilter } from "../../hooks/useGlobalLocationFilter";
import { useOfflineStatus } from "../../hooks/useOfflineStatus";
import RequiredStar from "../../components/RequiredStar/RequiredStar";

export const MEAL_OPTIONS = [
  { value: "Breakfast", label: "Breakfast (Morning)" },
  { value: "Lunch", label: "Lunch (Noon)" },
  { value: "Evening Snacks", label: "Evening Snacks (Afternoon / Evening)" },
  { value: "Dinner", label: "Dinner (Night)" },
];

export function AddToDietChartModal({ recipe, locations, onClose, onSubmit, saving, error }) {
  const isOffline = useOfflineStatus();
  const globalLocation = useGlobalLocationFilter();
  const [form, setForm] = useState({
    date: todayKolkata(),
    locationId: "",
    meal: "Breakfast",
    servings: recipe?.servings || 2,
  });

  useEffect(() => {
    if (!isOffline) return;
    const todayIso = todayKolkata();
    setForm((f) => (f.date === todayIso ? f : { ...f, date: todayIso }));
  }, [isOffline]);
  const [autoHint, setAutoHint] = useState("");
  useEffect(() => {
    if (!globalLocation.isLocked) return;
    setAutoHint("Locked by Settings location filter");
    setForm((f) =>
      String(f.locationId) === globalLocation.id ? f : { ...f, locationId: globalLocation.id },
    );
  }, [globalLocation.isLocked, globalLocation.id, form.locationId]);
  const [scheduledMeals, setScheduledMeals] = useState(new Set());
  const [scheduledEntries, setScheduledEntries] = useState([]);
  const [checkingMeals, setCheckingMeals] = useState(false);

  useEffect(() => {
    if (!recipe) return;
    const recommendedLoc =
      locations.find((loc) => loc.auto_recommended) ||
      locations.find((loc) => loc.is_nearest) ||
      locations.find((loc) => loc.is_most_frequent) ||
      locations[0] ||
      null;

    let defaultMeal = "Breakfast";
    const currentHour = new Date().getHours();
    if (currentHour >= 5 && currentHour < 11) {
      defaultMeal = "Breakfast";
    } else if (currentHour >= 11 && currentHour < 15) {
      defaultMeal = "Lunch";
    } else if (currentHour >= 15 && currentHour < 18) {
      defaultMeal = "Evening Snacks";
    } else if (currentHour >= 18) {
      defaultMeal = "Dinner";
    }

    if (recommendedLoc) {
      setAutoHint(describeAutoMatchReason(recommendedLoc));
    } else {
      setAutoHint("");
    }

    setForm({
      date: todayKolkata(),
      locationId: recommendedLoc ? String(recommendedLoc.id) : "",
      meal: defaultMeal,
      servings: Number(recipe.servings) || 2,
    });
  }, [recipe, locations]);

  // Check food times where this recipe is already scheduled for the selected date & location
  useEffect(() => {
    if (!recipe || !form.date) return;
    let active = true;
    setCheckingMeals(true);
    const dateQuery = encodeURIComponent(String(form.date).slice(0, 10));
    const locQuery = form.locationId
      ? `&locationId=${encodeURIComponent(form.locationId)}&strictLocation=true`
      : "";
    api(`/diet-chart?date=${dateQuery}${locQuery}`, { silent: true })
      .then((rows) => {
        if (!active) return;
        const safeRows = Array.isArray(rows) ? rows : [];
        setScheduledEntries(safeRows);
        const busy = new Set();
        const targetId = String(recipe.id || "").trim();
        const targetName = String(activeRecipe.name || "")
          .trim()
          .toLowerCase();
        for (const row of safeRows) {
          const rowRecipe = row.recipe || row.recipe_snapshot || {};
          const rowRecipeId = String(row.recipeId || rowRecipe.id || "").trim();
          const rowRecipeName = String(rowRecipe.name || "")
            .trim()
            .toLowerCase();
          if (
            (targetId && rowRecipeId && targetId === rowRecipeId) ||
            (targetName && rowRecipeName && targetName === rowRecipeName)
          ) {
            if (row.meal) busy.add(row.meal);
          }
        }
        setScheduledMeals(busy);

        // If currently selected meal is already scheduled, automatically switch to first available
        setForm((current) => {
          if (busy.has(current.meal)) {
            const firstAvailable = MEAL_OPTIONS.find((opt) => !busy.has(opt.value));
            if (firstAvailable) {
              return { ...current, meal: firstAvailable.value };
            }
          }
          return current;
        });
      })
      .catch(() => {
        if (active) {
          setScheduledMeals(new Set());
          setScheduledEntries([]);
        }
      })
      .finally(() => {
        if (active) setCheckingMeals(false);
      });

    return () => {
      active = false;
    };
  }, [recipe, form.date, form.locationId]);

  const isDateLocked = isOneWeekOldOrOlder(form.date);

  const { mounted, closing, value: activeRecipe } = useAnimatedPresence(recipe, 190);
  if (!mounted || !activeRecipe) return null;
  const closingClass = closing ? " is-closing" : "";

  return (
    <div
      className={`diet-modal-backdrop diet-add-chart-modal-backdrop${closingClass}`}
      onMouseDown={(e) => !closing && e.target === e.currentTarget && !saving && onClose()}
    >
      <form
        className={`diet-modal diet-add-chart-modal${closingClass}`}
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit(form);
        }}
      >
        <header>
          <div>
            <h2>Add recipe to Diet Chart</h2>
            <p className="diet-muted">
              Add <strong>{activeRecipe.name}</strong> to the diet chart for the selected date,
              location, and meal time.
            </p>
          </div>
          <button
            type="button"
            className="icon-button"
            onClick={onClose}
            disabled={saving}
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </header>

        {error && (
          <div className="diet-error" style={{ margin: "0 0 10px" }}>
            {error}
          </div>
        )}

        <label>
          <span>
            <CalendarDays size={15} /> Date <RequiredStar />
          </span>
          <input
            required
            type="date"
            value={isOffline ? todayKolkata() : form.date}
            onChange={(e) => {
              if (isOffline) return;
              setForm((f) => ({ ...f, date: e.target.value }));
            }}
            disabled={saving || isOffline}
          />
          {isDateLocked && (
            <small className="diet-auto-location-hint" style={{ color: "var(--danger, #dc2626)" }}>
              Food chart entries that are 1 week old or older cannot be edited.
            </small>
          )}
        </label>

        <label>
          <span>
            <MapPin size={15} /> Location <RequiredStar />
          </span>
          <select
            required
            value={globalLocation.isLocked ? globalLocation.id : form.locationId}
            onChange={(e) => {
              if (globalLocation.isLocked) return;
              setAutoHint("");
              setForm((f) => ({ ...f, locationId: e.target.value }));
            }}
            disabled={globalLocation.isLocked || saving}
          >
            <option value="">Choose location</option>
            {locations.map((location) => (
              <option key={location.id} value={location.id}>
                {formatLocationOptionLabel(location)}
              </option>
            ))}
          </select>
          {autoHint && <small className="diet-auto-location-hint">{autoHint}</small>}
        </label>

        <label>
          <span>
            <Clock3 size={15} /> Food taking time <RequiredStar />
            {checkingMeals && <small className="diet-muted"> (checking availability…)</small>}
          </span>
          <select
            required
            value={form.meal}
            onChange={(e) => setForm((f) => ({ ...f, meal: e.target.value }))}
            disabled={saving || scheduledMeals.size >= MEAL_OPTIONS.length}
          >
            {MEAL_OPTIONS.map((opt) => {
              const isScheduled = scheduledMeals.has(opt.value);
              return (
                <option key={opt.value} value={opt.value} disabled={isScheduled}>
                  {opt.label}
                  {isScheduled ? " — Already scheduled" : ""}
                </option>
              );
            })}
          </select>
          {scheduledMeals.size >= MEAL_OPTIONS.length && (
            <small className="diet-auto-location-hint" style={{ color: "var(--danger, #dc2626)" }}>
              {activeRecipe.name} is already scheduled for all meal times on {form.date}. Choose
              another date.
            </small>
          )}
          {scheduledMeals.size > 0 && scheduledMeals.size < MEAL_OPTIONS.length && (
            <small className="diet-muted">
              Unavailable for: {[...scheduledMeals].join(", ")} (already scheduled).
            </small>
          )}
        </label>

        {(() => {
          const mealRows = scheduledEntries.filter(
            (row) => String(row.meal || "").trim() === String(form.meal || "").trim(),
          );
          return (
            <div
              style={{
                padding: "9px 12px",
                borderRadius: 8,
                border: "1px solid var(--border, #d9dde3)",
                background: "var(--diet-surface, #f8fafc)",
                fontSize: "0.84rem",
                marginBottom: 10,
              }}
            >
              <strong style={{ display: "block", marginBottom: 4 }}>
                Already in Diet Chart for {form.meal} ({mealRows.length})
              </strong>
              {checkingMeals ? (
                <span className="diet-muted">Checking Diet Chart…</span>
              ) : mealRows.length ? (
                <ul style={{ margin: 0, paddingLeft: 18 }}>
                  {mealRows.map((row, idx) => {
                    const rObj = row.recipe || row.recipe_snapshot || {};
                    const rName = rObj.name || "Recipe";
                    return (
                      <li key={row.id || `${rName}-${idx}`}>
                        {rName}
                        {row.servings ? ` (Serves ${row.servings})` : ""}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <span className="diet-muted">
                  No recipes selected yet for {form.meal} on this date and location.
                </span>
              )}
            </div>
          );
        })()}

        <label>
          <span>Servings</span>
          <input
            type="number"
            min="0.25"
            step="0.25"
            value={form.servings}
            onChange={(e) => setForm((f) => ({ ...f, servings: e.target.value }))}
            disabled={saving}
          />
        </label>

        <footer>
          <button type="button" className="diet-secondary" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button
            type="submit"
            className="diet-primary"
            disabled={
              saving ||
              isDateLocked ||
              !form.date ||
              !form.locationId ||
              !form.meal ||
              scheduledMeals.has(form.meal) ||
              scheduledMeals.size >= MEAL_OPTIONS.length
            }
          >
            <CalendarClock size={16} />
            {saving ? "Adding to diet chart…" : "Add to Diet Chart"}
          </button>
        </footer>
      </form>
    </div>
  );
}

