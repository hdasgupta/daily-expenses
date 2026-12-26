/**
 * @file frontend/src/hooks/useHolidayTheme.js
 * @description Custom React hook for Use Holiday Theme.
 * @exports HOLIDAY_THEME_CHANGED_EVENT, setHolidaysCache, invalidateHolidaysCache, fetchHolidays, isSundayDate, useHolidaysList, +2 more
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../lib/api";
import { todayKolkata } from "../utils/dates.js";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const HOLIDAYS_EVENT = "daily-expenses:holidays-updated";
export const HOLIDAY_THEME_CHANGED_EVENT = "daily-expenses:holiday-theme-changed";
const HOLIDAYS_CACHE_KEY = "daily-expenses:holidays-cache";

// On Sundays and holidays, all pages use the reddish full-page theme
const DATE_SECTION_OR_TABLE_PATHS = new Set();

let memoryHolidays = null;
let inflightPromise = null;

let defaultHolidayActive = false;
let defaultHolidayAllowedOnPath = true;
const pageDateOverrides = new Map();
let nextOverrideId = 1;

function applyResolvedHolidayTheme() {
  if (typeof document === "undefined") return;
  let pageOverrideActive = false;
  if (pageDateOverrides.size > 0) {
    // Latest active date-filter page override
    for (const val of pageDateOverrides.values()) {
      pageOverrideActive = val;
    }
  }
  const nextActive = Boolean(
    (defaultHolidayAllowedOnPath && defaultHolidayActive) || pageOverrideActive,
  );
  // Set the saved custom holiday (or base) theme atomically BEFORE toggling .holiday-theme
  // so the default reddish palette never flashes before React re-renders.
  try {
    if (nextActive) {
      const savedHoliday = window.localStorage.getItem("ui:holiday_theme_preset");
      if (savedHoliday) {
        document.documentElement.dataset.theme = savedHoliday;
      }
    } else {
      const savedBase = window.localStorage.getItem("ui:theme_preset");
      if (savedBase) {
        document.documentElement.dataset.theme = savedBase;
      }
    }
  } catch {
    // ignore storage errors
  }
  document.documentElement.classList.toggle("holiday-theme", nextActive);
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(HOLIDAY_THEME_CHANGED_EVENT, { detail: { active: nextActive } }),
    );
  }
}

function readCachedHolidays() {
  if (Array.isArray(memoryHolidays)) return memoryHolidays;
  try {
    const raw = window.localStorage.getItem(HOLIDAYS_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        memoryHolidays = parsed;
        return parsed;
      }
    }
  } catch {
    // ignore storage errors
  }
  return [];
}

function writeCachedHolidays(rows) {
  const clean = Array.isArray(rows) ? rows : [];
  memoryHolidays = clean;
  try {
    window.localStorage.setItem(HOLIDAYS_CACHE_KEY, JSON.stringify(clean));
  } catch {
    // ignore storage errors
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(HOLIDAYS_EVENT, { detail: clean }));
  }
}

export function setHolidaysCache(rows) {
  writeCachedHolidays(rows);
}

export function invalidateHolidaysCache() {
  inflightPromise = null;
  return fetchHolidays({ force: true });
}

export async function fetchHolidays({ force = false } = {}) {
  if (!force && Array.isArray(memoryHolidays) && memoryHolidays.length > 0) {
    return memoryHolidays;
  }
  if (!force && inflightPromise) {
    return inflightPromise;
  }
  inflightPromise = api("/meta/holidays", { silent: true })
    .then((rows) => {
      const list = Array.isArray(rows) ? rows : [];
      writeCachedHolidays(list);
      return list;
    })
    .catch(() => readCachedHolidays())
    .finally(() => {
      inflightPromise = null;
    });
  return inflightPromise;
}

export function isSundayDate(isoDate) {
  const clean = String(isoDate || "").trim();
  if (!ISO_DATE_RE.test(clean)) return false;
  const [y, m, d] = clean.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return (
    dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d && dt.getDay() === 0
  );
}

export function useHolidaysList() {
  const [holidays, setHolidays] = useState(() => readCachedHolidays());

  useEffect(() => {
    let active = true;
    fetchHolidays({ force: false }).then((rows) => {
      if (active) setHolidays(rows);
    });
    const onUpdated = (e) => {
      if (active) {
        setHolidays(Array.isArray(e.detail) ? e.detail : readCachedHolidays());
      }
    };
    window.addEventListener(HOLIDAYS_EVENT, onUpdated);
    return () => {
      active = false;
      window.removeEventListener(HOLIDAYS_EVENT, onUpdated);
    };
  }, []);

  return holidays;
}

export function useDefaultHolidayTheme(path) {
  const holidays = useHolidaysList();
  const cleanPath = String(path || "/").split("?")[0] || "/";

  useEffect(() => {
    const today = todayKolkata();
    const isSun = isSundayDate(today);
    const isHol = (holidays || []).some((h) => String(h?.holidayDate || "").slice(0, 10) === today);
    defaultHolidayActive = isSun || isHol;
    defaultHolidayAllowedOnPath = !DATE_SECTION_OR_TABLE_PATHS.has(cleanPath);
    applyResolvedHolidayTheme();
  }, [cleanPath, holidays]);

  useEffect(() => {
    return () => {
      defaultHolidayActive = false;
      applyResolvedHolidayTheme();
    };
  }, []);
}

export function useHolidayTheme(isoDate) {
  const holidays = useHolidaysList();
  const cleanDate = String(isoDate || "").trim();
  const overrideIdRef = useRef(null);
  if (overrideIdRef.current === null) {
    overrideIdRef.current = nextOverrideId++;
  }

  const info = useMemo(() => {
    if (!ISO_DATE_RE.test(cleanDate)) {
      return { isHolidayTheme: false, isSunday: false, isHoliday: false, holiday: null, label: "" };
    }
    const isSunday = isSundayDate(cleanDate);
    const holiday =
      holidays.find((h) => String(h.holidayDate || "").slice(0, 10) === cleanDate) || null;
    const isHoliday = Boolean(holiday);
    const isHolidayTheme = isSunday || isHoliday;
    let label = "";
    if (isHoliday && isSunday) {
      label = `Sunday · ${holiday.name}`;
    } else if (isHoliday) {
      label = `Holiday · ${holiday.name}`;
    } else if (isSunday) {
      label = "Sunday";
    }
    return { isHolidayTheme, isSunday, isHoliday, holiday, label };
  }, [cleanDate, holidays]);

  useEffect(() => {
    const id = overrideIdRef.current;
    if (!ISO_DATE_RE.test(cleanDate)) {
      pageDateOverrides.delete(id);
      applyResolvedHolidayTheme();
      return;
    }
    // Update override in place so switching dates never flickers back to defaultHolidayActive
    pageDateOverrides.set(id, info.isHolidayTheme);
    applyResolvedHolidayTheme();
  }, [cleanDate, info.isHolidayTheme]);

  useEffect(() => {
    const id = overrideIdRef.current;
    return () => {
      pageDateOverrides.delete(id);
      applyResolvedHolidayTheme();
    };
  }, []);

  return info;
}
