/**
 * @file frontend/src/pages/DailyDiet/PrepAheadBanner.jsx
 * @description Slim collapsible strip at the bottom of Daily Diet that peeks at tomorrow's
 *              planned Breakfast/Lunch and flags ingredients needing overnight soak, thaw, or ferment prep.
 */

import React, { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  Droplets,
  Moon,
  Snowflake,
  Sparkles,
} from "lucide-react";
import { api } from "../../lib/api";
import { triggerHaptic } from "../../lib/haptics";
import { formatDateKolkata, shiftIsoDate } from "../../utils/dates";
import "./prepAheadBanner.css";

const TARGET_MEALS = new Set(["Breakfast", "Lunch"]);

const SOAK_REGEX =
  /\b(chana|chhola|chole|kabuli|chickpea|rajma|kidney bean|lobia|black[- ]?eyed|moong|mug|masoor|musur|cholar|urad|biuli|kalai|toor|arhar|dal|daal|lentil|matar|motor|dried pea|sabudana|sago|chire|chira|poha|flattened rice|soya chunk|soybean|posto|poppy seed|tamarind|tetul|kaju|cashew|almond|badam|kishmish|raisin)\b/i;

const THAW_REGEX = /\b(frozen|thaw|defrost|ice[- ]?cream|frozen peas|frozen corn|frozen paneer)\b/i;

const FERMENT_REGEX = /\b(idli|dosa|uttapam|dhokla|appam|bhatura|jalebi|dahi vada|doi bora)\b/i;

const STEP_PREP_REGEX = /\b(soak(?:ed|ing)?\s+overnight|overnight\s+soak|ferment|marinate\s+overnight|thaw|defrost)\b/i;

function classifyIngredient(ingName, recipeText) {
  const name = String(ingName || "").trim();
  if (!name) return null;
  if (THAW_REGEX.test(name)) return { type: "thaw", label: "Thaw" };
  if (SOAK_REGEX.test(name)) return { type: "soak", label: "Soak" };
  if (/\b(rice|chal|gobindobhog|basmati)\b/i.test(name) && FERMENT_REGEX.test(recipeText)) {
    return { type: "ferment", label: "Soak & Ferment" };
  }
  return null;
}

function getStorageKey(tomorrowDate, locationId) {
  return `daily_diet_prep_ahead_done:${tomorrowDate}:${locationId || "all"}`;
}

export default function PrepAheadBanner({
  date,
  locationId,
  recipesMap,
  resolveEntryRecipe,
  isOffline,
  onJumpToTomorrow,
}) {
  const tomorrowDate = useMemo(() => (date ? shiftIsoDate(date, 1) : ""), [date]);
  const [expanded, setExpanded] = useState(false);
  const [tomorrowEntries, setTomorrowEntries] = useState([]);
  const [doneKeys, setDoneKeys] = useState(() => new Set());

  // Load persisted checked prep items for (tomorrowDate, locationId)
  useEffect(() => {
    if (!tomorrowDate) {
      setDoneKeys(new Set());
      return;
    }
    try {
      const raw = localStorage.getItem(getStorageKey(tomorrowDate, locationId));
      const parsed = raw ? JSON.parse(raw) : [];
      setDoneKeys(new Set(Array.isArray(parsed) ? parsed : []));
    } catch {
      setDoneKeys(new Set());
    }
  }, [tomorrowDate, locationId]);

  // Peek at tomorrow's Breakfast/Lunch silently
  useEffect(() => {
    if (!tomorrowDate || isOffline) {
      setTomorrowEntries([]);
      return undefined;
    }
    let cancelled = false;
    const qs = new URLSearchParams({ date: tomorrowDate });
    if (locationId) qs.set("locationId", String(locationId));
    api(`/diet-chart?${qs.toString()}`, { silent: true })
      .then((res) => {
        if (cancelled) return;
        const list = Array.isArray(res) ? res : [];
        setTomorrowEntries(list.filter((e) => TARGET_MEALS.has(e.meal)));
      })
      .catch(() => {
        if (!cancelled) setTomorrowEntries([]);
      });
    return () => {
      cancelled = true;
    };
  }, [tomorrowDate, locationId, isOffline]);

  // Extract and deduplicate flagged overnight prep items
  const prepItems = useMemo(() => {
    const byKey = new Map();

    for (const entry of tomorrowEntries) {
      const resolved = resolveEntryRecipe(entry, recipesMap);
      const recipeName = String(resolved?.name || "").trim();
      if (!recipeName) continue;
      const mealName = entry.meal || "Breakfast";
      const ingredients = Array.isArray(resolved?.ingredients) ? resolved.ingredients : [];
      const stepsText = (Array.isArray(resolved?.steps) ? resolved.steps : [])
        .map((s) => (typeof s === "string" ? s : s?.text || ""))
        .join(" ");
      const recipeText = `${recipeName} ${resolved?.category || ""} ${stepsText}`;

      let matchedAnyIngredient = false;
      for (const ing of ingredients) {
        const ingName = typeof ing === "string" ? ing : String(ing?.name || ing?.ingredient || "").trim();
        if (!ingName) continue;
        const kind = classifyIngredient(ingName, recipeText);
        if (!kind) continue;
        matchedAnyIngredient = true;

        const key = `${kind.type}:${ingName.toLowerCase()}`;
        const qtyPart =
          typeof ing === "object" && ing?.quantity
            ? `${ing.quantity}${ing.unit ? ` ${ing.unit}` : ""}`
            : "";
        const dishTag = `${mealName}: ${recipeName}${qtyPart ? ` (${qtyPart})` : ""}`;

        if (!byKey.has(key)) {
          byKey.set(key, {
            key,
            name: ingName,
            type: kind.type,
            typeLabel: kind.label,
            dishes: [dishTag],
          });
        } else {
          const cur = byKey.get(key);
          if (!cur.dishes.includes(dishTag)) cur.dishes.push(dishTag);
        }
      }

      // Fallback: if recipe title/steps explicitly require overnight ferment/soak/marinate
      if (!matchedAnyIngredient && (FERMENT_REGEX.test(recipeName) || STEP_PREP_REGEX.test(stepsText))) {
        const isThaw = THAW_REGEX.test(stepsText);
        const type = isThaw ? "thaw" : FERMENT_REGEX.test(recipeName) ? "ferment" : "soak";
        const typeLabel = type === "thaw" ? "Thaw" : type === "ferment" ? "Ferment / Batter" : "Overnight Prep";
        const key = `${type}:recipe:${recipeName.toLowerCase()}`;
        if (!byKey.has(key)) {
          byKey.set(key, {
            key,
            name: recipeName,
            type,
            typeLabel,
            dishes: [`${mealName} · Overnight prep noted in recipe`],
          });
        }
      }
    }

    const order = { soak: 0, ferment: 1, thaw: 2 };
    return Array.from(byKey.values()).sort(
      (a, b) => (order[a.type] ?? 9) - (order[b.type] ?? 9) || a.name.localeCompare(b.name),
    );
  }, [tomorrowEntries, recipesMap, resolveEntryRecipe]);

  const toggleDone = (key) => {
    triggerHaptic("light");
    setDoneKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      try {
        localStorage.setItem(getStorageKey(tomorrowDate, locationId), JSON.stringify([...next]));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  if (!prepItems.length) return null;

  const remainingCount = prepItems.filter((it) => !doneKeys.has(it.key)).length;
  const allDone = remainingCount === 0;

  return (
    <section
      className={`prep-ahead-strip${expanded ? " is-expanded" : ""}${allDone ? " is-all-done" : ""}`}
      aria-label="Tomorrow's Soak and Thaw Prep"
    >
      <button
        type="button"
        className="prep-ahead-toggle"
        aria-expanded={expanded}
        onClick={() => {
          triggerHaptic("light");
          setExpanded((v) => !v);
        }}
      >
        <div className="prep-ahead-toggle-left">
          <span className="prep-ahead-icon" aria-hidden="true">
            <Moon size={15} />
          </span>
          <div className="prep-ahead-title-block">
            <strong>Tomorrow&apos;s Soak &amp; Thaw</strong>
            <span className="prep-ahead-sub">
              {formatDateKolkata(tomorrowDate)} · Breakfast &amp; Lunch
            </span>
          </div>
        </div>

        <div className="prep-ahead-toggle-right">
          <span className={`prep-ahead-count-pill${allDone ? " is-done" : ""}`}>
            {allDone
              ? "All prepped"
              : `${remainingCount} of ${prepItems.length} item${prepItems.length === 1 ? "" : "s"}`}
          </span>
          {expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
        </div>
      </button>

      {expanded && (
        <div className="prep-ahead-body">
          <div className="prep-ahead-list">
            {prepItems.map((item) => {
              const isDone = doneKeys.has(item.key);
              return (
                <button
                  key={item.key}
                  type="button"
                  role="checkbox"
                  aria-checked={isDone}
                  className={`prep-ahead-row${isDone ? " is-done" : ""}`}
                  onClick={() => toggleDone(item.key)}
                >
                  <span className={`prep-ahead-check${isDone ? " is-done" : ""}`} aria-hidden="true">
                    {isDone ? <Check size={14} strokeWidth={3} /> : null}
                  </span>
                  <div className="prep-ahead-row-info">
                    <div className="prep-ahead-row-top">
                      <strong className="prep-ahead-ing-name">{item.name}</strong>
                      <span className={`prep-ahead-kind-pill kind-${item.type}`}>
                        {item.type === "thaw" ? (
                          <Snowflake size={11} />
                        ) : item.type === "ferment" ? (
                          <Sparkles size={11} />
                        ) : (
                          <Droplets size={11} />
                        )}
                        <span>{item.typeLabel}</span>
                      </span>
                    </div>
                    <div className="prep-ahead-dishes">{item.dishes.join(" · ")}</div>
                  </div>
                </button>
              );
            })}
          </div>

          {typeof onJumpToTomorrow === "function" && (
            <div className="prep-ahead-footer">
              <button
                type="button"
                className="prep-ahead-jump-btn"
                onClick={() => onJumpToTomorrow(tomorrowDate)}
              >
                <span>Open Tomorrow&apos;s Daily Diet</span>
                <ArrowRight size={14} />
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
