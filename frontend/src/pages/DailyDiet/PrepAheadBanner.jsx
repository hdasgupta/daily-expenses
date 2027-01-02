/**
 * @file frontend/src/pages/DailyDiet/PrepAheadBanner.jsx
 * @description Slim collapsible strip at the bottom of Daily Diet that peeks at tomorrow's
 *              planned Breakfast/Lunch and flags ingredients needing overnight soak, thaw,
 *              ferment, yeast bloom, or boil prep (eggs, potatoes, root/hard vegetables).
 */

import React, { useEffect, useMemo, useState } from "react";
import { useGlobalCollapsibility } from "../../hooks/useCollapsiblePreference";
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  Droplets,
  Flame,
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

const YEAST_FLOUR_REGEX =
  /\b(yeast|active dry yeast|instant yeast|khameer|sourdough|pizza dough|naan dough|kulcha|pav|bread flour|maida|atta|flour)\b/i;

const BOIL_REGEX =
  /\b(egg|eggs|dim|boiled egg|potato|potatoes|aloo|alu|beetroot|beet|yam|ol|kachu|taro|arbi|raw banana|kancha kola|corn|bhutta|sweet potato|shakarkandi|drumstick|sojne|carrot|cauliflower|gobhi|peas|matar)\b/i;

const STEP_PREP_REGEX =
  /\b(soak(?:ed|ing)?\s+overnight|overnight\s+soak|ferment|marinate\s+overnight|thaw|defrost|bloom yeast|activate yeast|proof yeast|boil(?:ed|ing)?\s+(?:eggs?|potatoes?|aloo|vegetables?|veggies?))\b/i;

function classifyIngredient(ingName, recipeText, hasFlourInRecipe) {
  const name = String(ingName || "").trim();
  if (!name) return null;
  if (THAW_REGEX.test(name)) return { type: "thaw", label: "Thaw" };
  if (/\b(yeast|khameer)\b/i.test(name)) {
    return {
      type: "yeast",
      label: hasFlourInRecipe ? "Yeast + Flour Prep" : "Proof Yeast",
    };
  }
  if (SOAK_REGEX.test(name)) return { type: "soak", label: "Soak" };
  if (/\b(rice|chal|gobindobhog|basmati)\b/i.test(name) && FERMENT_REGEX.test(recipeText)) {
    return { type: "ferment", label: "Soak & Ferment" };
  }
  if (BOIL_REGEX.test(name)) {
    const isEgg = /\b(egg|eggs|dim)\b/i.test(name);
    return {
      type: "boil",
      label: isEgg ? "Boil Egg" : "Boil Veg",
    };
  }
  return null;
}

function getStorageKey(tomorrowDate, locationId) {
  return `daily_diet_prep_ahead_done:${tomorrowDate}:${locationId || "all"}`;
}

function PrepKindIcon({ type }) {
  if (type === "thaw") return <Snowflake size={11} />;
  if (type === "ferment" || type === "yeast") return <Sparkles size={11} />;
  if (type === "boil") return <Flame size={11} />;
  return <Droplets size={11} />;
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
  const collapsibleEnabled = useGlobalCollapsibility();
  const [expanded, setExpanded] = useState(false);
  const effectiveExpanded = !collapsibleEnabled || expanded;
  const [tomorrowEntries, setTomorrowEntries] = useState([]);
  const [doneKeys, setDoneKeys] = useState(() => new Set());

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

      const ingNames = ingredients.map((ing) =>
        typeof ing === "string" ? ing : String(ing?.name || ing?.ingredient || "").trim(),
      );
      const hasFlourInRecipe =
        YEAST_FLOUR_REGEX.test(ingNames.join(" ")) || YEAST_FLOUR_REGEX.test(recipeText);
      const hasYeastInRecipe = /\b(yeast|khameer)\b/i.test(
        `${ingNames.join(" ")} ${recipeText}`,
      );

      let matchedAnyIngredient = false;
      for (const ing of ingredients) {
        const ingName =
          typeof ing === "string" ? ing : String(ing?.name || ing?.ingredient || "").trim();
        if (!ingName) continue;
        const kind = classifyIngredient(ingName, recipeText, hasFlourInRecipe);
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

      if (hasYeastInRecipe && hasFlourInRecipe && !matchedAnyIngredient) {
        const key = `yeast:dough:${recipeName.toLowerCase()}`;
        if (!byKey.has(key)) {
          byKey.set(key, {
            key,
            name: `${recipeName} (Flour + Yeast)`,
            type: "yeast",
            typeLabel: "Yeast + Flour Prep",
            dishes: [`${mealName}: ${recipeName}`],
          });
        }
      }

      if (!matchedAnyIngredient && (FERMENT_REGEX.test(recipeName) || STEP_PREP_REGEX.test(stepsText))) {
        const isThaw = THAW_REGEX.test(stepsText);
        const isYeast = /\b(yeast|proof|bloom|activate)\b/i.test(stepsText);
        const isBoil = /\bboil/i.test(stepsText);
        const type = isThaw
          ? "thaw"
          : isYeast
            ? "yeast"
            : isBoil
              ? "boil"
              : FERMENT_REGEX.test(recipeName)
                ? "ferment"
                : "soak";
        const typeLabel =
          type === "thaw"
            ? "Thaw"
            : type === "yeast"
              ? "Yeast + Flour Prep"
              : type === "boil"
                ? "Boil Prep"
                : type === "ferment"
                  ? "Ferment / Batter"
                  : "Overnight Prep";
        const key = `${type}:recipe:${recipeName.toLowerCase()}`;
        if (!byKey.has(key)) {
          byKey.set(key, {
            key,
            name: recipeName,
            type,
            typeLabel,
            dishes: [`${mealName} · Prep noted in recipe`],
          });
        }
      }
    }

    const order = { soak: 0, yeast: 1, ferment: 2, boil: 3, thaw: 4 };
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
      className={`prep-ahead-strip${effectiveExpanded ? " is-expanded" : ""}${allDone ? " is-all-done" : ""}`}
      aria-label="Tomorrow's Soak, Boil and Prep"
    >
      <button
        type="button"
        className="prep-ahead-toggle"
        aria-expanded={effectiveExpanded}
        onClick={() => {
          if (!collapsibleEnabled) return;
          triggerHaptic("light");
          setExpanded((v) => !v);
        }}
      >
        <div className="prep-ahead-toggle-left">
          <span className="prep-ahead-icon" aria-hidden="true">
            <Moon size={15} />
          </span>
          <div className="prep-ahead-title-block">
            <strong>Tomorrow&apos;s Soak, Boil &amp; Prep</strong>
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
          {collapsibleEnabled ? (effectiveExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />) : null}
        </div>
      </button>

      {effectiveExpanded && (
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
                        <PrepKindIcon type={item.type} />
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
