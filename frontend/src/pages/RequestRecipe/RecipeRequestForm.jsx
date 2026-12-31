/**
 * @file frontend/src/pages/RecipeRequest/RecipeRequestForm.jsx
 * @description Submit-a-recipe-request form card with recipe search, location, date, and diet timing selectors.
 */

import React from "react";
import { Search, Send, Utensils } from "lucide-react";
import RequiredStar from "../../components/RequiredStar/RequiredStar";
import { formatLocationOptionLabel } from "../../lib/locationTracker";
import { DIET_TIMINGS, addDaysIso, todayIsoKolkata } from "./recipeRequestHelpers";

export default function RecipeRequestForm({
  allTodayTimingsDisabled,
  autoShiftedToTomorrowRef,
  currentToday,
  dietTiming,
  disabledTodayTimings,
  effectiveMinDate,
  effectiveRequestDate,
  filteredRecipes,
  formError,
  freeRecipeName,
  globalLocation,
  handleSubmit,
  isOffline,
  isSelectedDateToday,
  loadingAvailability,
  locationId,
  locations,
  notes,
  recipes = [],
  recipeSearch,
  selectedRecipeId,
  setDietTiming,
  setFormError,
  setFreeRecipeName,
  setLocationId,
  setNotes,
  setRecipeSearch,
  setRequestDate,
  setSelectedRecipeId,
  setSourceMode,
  sourceMode,
  submitting,
  userPickedDateRef,
  userPickedLocationRef,
  userPickedTimingRef,
}) {
  return (
      <section className="card recipe-request-card">
        <div className="recipe-request-header">
          <div className="recipe-request-title-wrap">
            <Utensils size={20} className="recipe-request-icon" />
            <div>
              <h2>Request a Recipe</h2>
              <p className="recipe-request-subtitle">
                Pick a date, location, and diet timing, then choose a recipe from Recipe Master or
                type a custom recipe name. Admins and managers are notified immediately.
              </p>
            </div>
          </div>
        </div>

        <form className="recipe-request-form" onSubmit={handleSubmit}>
          <div className="recipe-request-grid">
            <label>
              <span>
                Date <RequiredStar />
              </span>
              <input
                type="date"
                required
                min={effectiveMinDate}
                disabled={isOffline}
                value={effectiveRequestDate}
                onChange={(e) => {
                  if (isOffline) return;
                  const nextDate = e.target.value;
                  const currentToday = todayIsoKolkata();
                  const currentMin = allTodayTimingsDisabled
                    ? addDaysIso(currentToday, 1)
                    : currentToday;
                  if (/^\d{4}-\d{2}-\d{2}$/.test(nextDate) && nextDate < currentMin) {
                    setRequestDate(currentMin);
                    setFormError(
                      allTodayTimingsDisabled
                        ? "All diet timings for today already have actual stock-out data at this location. Please choose tomorrow or a future date."
                        : "Past dates cannot be selected. Please choose today or a future date.",
                    );
                    return;
                  }
                  userPickedDateRef.current = true;
                  autoShiftedToTomorrowRef.current = false;
                  setFormError((prev) =>
                    prev.startsWith("Past dates cannot be selected") ||
                    prev.startsWith("All diet timings for today")
                      ? ""
                      : prev,
                  );
                  setRequestDate(nextDate);
                }}
              />
              {allTodayTimingsDisabled ? (
                <small className="recipe-request-timing-note">
                  All diet timings for today already have actual stock-out data at this location.
                  Today is disabled and tomorrow is selected by default.
                </small>
              ) : null}
            </label>

            <label>
              <span>
                Location <RequiredStar />
              </span>
              <select
                required
                disabled={globalLocation.isLocked}
                value={globalLocation.isLocked ? globalLocation.id : locationId}
                onChange={(e) => {
                  if (globalLocation.isLocked) return;
                  userPickedLocationRef.current = true;
                  setLocationId(e.target.value);
                }}
              >
                <option value="">Select location</option>
                {locations.map((loc) => (
                  <option key={loc.id} value={String(loc.id)}>
                    {formatLocationOptionLabel(loc)}
                  </option>
                ))}
              </select>
            </label>

            <label>
              <span>
                Diet Timing <RequiredStar />
              </span>
              <select
                required
                value={dietTiming}
                disabled={loadingAvailability && isSelectedDateToday}
                onChange={(e) => {
                  userPickedTimingRef.current = true;
                  setDietTiming(e.target.value);
                }}
              >
                {DIET_TIMINGS.map((timing) => {
                  const isTimingDisabled =
                    isSelectedDateToday && disabledTodayTimings.has(timing);
                  return (
                    <option key={timing} value={timing} disabled={isTimingDisabled}>
                      {isTimingDisabled ? `${timing} (Stocked out)` : timing}
                    </option>
                  );
                })}
              </select>
              {isSelectedDateToday && disabledTodayTimings.size > 0 && !allTodayTimingsDisabled ? (
                <small className="recipe-request-timing-note">
                  Disabled timings already have actual stock-out data for today at this location.
                </small>
              ) : null}
            </label>
          </div>

          <div className="recipe-request-source-wrap">
            <span className="recipe-request-label">
              Recipe Name <RequiredStar />
            </span>
            <div className="settings-segmented recipe-request-mode" role="group" aria-label="Recipe source">
              <button
                type="button"
                className={sourceMode === "master" ? "active" : ""}
                onClick={() => setSourceMode("master")}
                aria-pressed={sourceMode === "master"}
              >
                Select from Recipe Master
              </button>
              <button
                type="button"
                className={sourceMode === "free" ? "active" : ""}
                onClick={() => setSourceMode("free")}
                aria-pressed={sourceMode === "free"}
              >
                Enter Free Text
              </button>
            </div>
          </div>

          {sourceMode === "master" ? (
            <div className="recipe-request-master-picker">
              <div className="recipe-request-search-box">
                <Search size={15} />
                <input
                  type="text"
                  placeholder="Search Recipe Master by name..."
                  value={recipeSearch}
                  onChange={(e) => setRecipeSearch(e.target.value)}
                />
              </div>
              <select
                value={selectedRecipeId}
                onChange={(e) => setSelectedRecipeId(e.target.value)}
                required
              >
                <option value="">
                  {recipes.length
                    ? `Select a recipe (${filteredRecipes.length} shown)`
                    : "Loading recipes..."}
                </option>
                {filteredRecipes.map((r) => (
                  <option key={String(r.id)} value={String(r.id)}>
                    {r.name}
                    {r.meal ? ` (${r.meal})` : ""}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <label>
              <input
                type="text"
                required
                placeholder="Type the recipe name you want to request..."
                value={freeRecipeName}
                onChange={(e) => setFreeRecipeName(e.target.value)}
                maxLength={160}
              />
            </label>
          )}

          <label>
            <span>Notes (optional)</span>
            <textarea
              rows={2}
              placeholder="Any dietary preference, spice level, or serving notes..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={400}
            />
          </label>

          {formError ? <div className="recipe-request-error">{formError}</div> : null}

          <div className="recipe-request-actions">
            <button type="submit" className="primary" disabled={submitting || (isSelectedDateToday && disabledTodayTimings.has(dietTiming))}>
              <Send size={15} />
              <span>{submitting ? "Submitting…" : "Submit Recipe Request"}</span>
            </button>
          </div>
        </form>
      </section>
  );
}
