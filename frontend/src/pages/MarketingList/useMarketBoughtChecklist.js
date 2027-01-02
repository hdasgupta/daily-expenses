/**
 * @file frontend/src/pages/MarketingList/useMarketBoughtChecklist.js
 * @description Optional in-market "Bought Checklist" state persisted in localStorage per date,
 *              allowing users to tick off picked-up items before registering purchases.
 */

import { useCallback, useEffect, useMemo, useState } from "react";

const ENABLED_KEY = "market-mode:bought-checklist-enabled:v1";

function readEnabled() {
  try {
    return localStorage.getItem(ENABLED_KEY) === "true";
  } catch {
    return false;
  }
}

function readIds(storageKey) {
  if (!storageKey) return [];
  try {
    const raw = localStorage.getItem(storageKey);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export function useMarketBoughtChecklist(pendingRows = []) {
  const dateKey = useMemo(() => {
    const firstDate = String(pendingRows[0]?.purchase_date || "").slice(0, 10);
    return firstDate || "today";
  }, [pendingRows]);

  const storageKey = `market-mode:bought-checklist:${dateKey}`;
  const [enabled, setEnabled] = useState(readEnabled);
  const [boughtIds, setBoughtIds] = useState(() => readIds(storageKey));
  const [filter, setFilter] = useState("all"); // "all" | "to-buy" | "in-bag"

  useEffect(() => {
    setBoughtIds(readIds(storageKey));
  }, [storageKey]);

  const pendingIdSet = useMemo(
    () => new Set((pendingRows || []).map((r) => String(r.id))),
    [pendingRows],
  );

  // Automatically drop IDs that have already been registered as purchased or removed
  const boughtSet = useMemo(() => {
    const set = new Set();
    for (const id of boughtIds) {
      if (pendingIdSet.has(id)) set.add(id);
    }
    return set;
  }, [boughtIds, pendingIdSet]);

  const persistIds = useCallback(
    (nextList) => {
      try {
        localStorage.setItem(storageKey, JSON.stringify(nextList));
      } catch {
        // Ignore storage quota errors
      }
    },
    [storageKey],
  );

  const setModeEnabled = useCallback((nextVal) => {
    const next = Boolean(nextVal);
    setEnabled(next);
    if (!next) setFilter("all");
    try {
      localStorage.setItem(ENABLED_KEY, next ? "true" : "false");
    } catch {
      // Ignore storage errors
    }
  }, []);

  const toggleEnabled = useCallback(() => {
    setEnabled((prev) => {
      const next = !prev;
      if (!next) setFilter("all");
      try {
        localStorage.setItem(ENABLED_KEY, next ? "true" : "false");
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const toggleBought = useCallback(
    (id) => {
      const key = String(id);
      setBoughtIds((prev) => {
        const next = prev.includes(key) ? prev.filter((x) => x !== key) : [...prev, key];
        persistIds(next);
        return next;
      });
    },
    [persistIds],
  );

  const clearBought = useCallback(() => {
    setBoughtIds([]);
    setFilter("all");
    persistIds([]);
  }, [persistIds]);

  return {
    enabled,
    setModeEnabled,
    toggleEnabled,
    filter,
    setFilter,
    boughtSet,
    boughtCount: boughtSet.size,
    toggleBought,
    clearBought,
  };
}
