import { useEffect, useMemo, useState } from "react";
import { api } from "../lib/api";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const HOLIDAYS_EVENT = "daily-expenses:holidays-updated";
const HOLIDAYS_CACHE_KEY = "daily-expenses:holidays-cache";

let memoryHolidays = null;
let inflightPromise = null;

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
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d && dt.getDay() === 0;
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

export function useHolidayTheme(isoDate) {
  const holidays = useHolidaysList();
  const cleanDate = String(isoDate || "").trim();

  const info = useMemo(() => {
    if (!ISO_DATE_RE.test(cleanDate)) {
      return { isHolidayTheme: false, isSunday: false, isHoliday: false, holiday: null, label: "" };
    }
    const isSunday = isSundayDate(cleanDate);
    const holiday = holidays.find((h) => String(h.holidayDate || "").slice(0, 10) === cleanDate) || null;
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
    const root = document.documentElement;
    if (info.isHolidayTheme) {
      root.classList.add("holiday-theme");
    } else {
      root.classList.remove("holiday-theme");
    }
    return () => {
      root.classList.remove("holiday-theme");
    };
  }, [info.isHolidayTheme]);

  return info;
}
