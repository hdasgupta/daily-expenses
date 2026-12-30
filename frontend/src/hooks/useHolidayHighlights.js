/**
 * @file frontend/src/hooks/useHolidayHighlights.js
 * @description Custom React hook for Use Holiday Highlights.
 * @exports useHolidayHighlights
 */

import { useEffect } from "react";
import { HOLIDAY_THEME_CHANGED_EVENT, isSundayDate, useHolidaysList } from "./useHolidayTheme";

const ISO_DATE_RE = /\b(\d{4})-(\d{2})-(\d{2})\b/g;
const DMY_DATE_RE = /\b(\d{2})[/-](\d{2})[/-](\d{4})\b/g;
const MONTH_MAP = {
  jan: "01",
  feb: "02",
  mar: "03",
  apr: "04",
  may: "05",
  jun: "06",
  jul: "07",
  aug: "08",
  sep: "09",
  oct: "10",
  nov: "11",
  dec: "12",
};
const TEXT_DATE_RE =
  /\b(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(\d{4})\b/gi;
const TEXT_DATE_US_RE =
  /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(\d{1,2}),?\s+(\d{4})\b/gi;

function isValidIso(y, m, d) {
  const yr = Number(y);
  const mo = Number(m);
  const dy = Number(d);
  if (yr < 2000 || yr > 2100 || mo < 1 || mo > 12 || dy < 1 || dy > 31) return false;
  const dt = new Date(yr, mo - 1, dy);
  return dt.getFullYear() === yr && dt.getMonth() === mo - 1 && dt.getDate() === dy;
}

function toIso(y, m, d) {
  const mm = String(m).padStart(2, "0");
  const dd = String(d).padStart(2, "0");
  return isValidIso(y, mm, dd) ? `${y}-${mm}-${dd}` : null;
}

function extractIsoDatesFromText(text) {
  const raw = String(text || "");
  if (!raw || raw.length > 160) return [];
  const found = new Set();

  ISO_DATE_RE.lastIndex = 0;
  let m;
  while ((m = ISO_DATE_RE.exec(raw)) !== null) {
    const iso = toIso(m[1], m[2], m[3]);
    if (iso) found.add(iso);
  }

  DMY_DATE_RE.lastIndex = 0;
  while ((m = DMY_DATE_RE.exec(raw)) !== null) {
    const iso = toIso(m[3], m[2], m[1]);
    if (iso) found.add(iso);
  }

  TEXT_DATE_RE.lastIndex = 0;
  while ((m = TEXT_DATE_RE.exec(raw)) !== null) {
    const mm = MONTH_MAP[m[2].slice(0, 3).toLowerCase()];
    if (mm) {
      const iso = toIso(m[3], mm, m[1]);
      if (iso) found.add(iso);
    }
  }

  TEXT_DATE_US_RE.lastIndex = 0;
  while ((m = TEXT_DATE_US_RE.exec(raw)) !== null) {
    const mm = MONTH_MAP[m[1].slice(0, 3).toLowerCase()];
    if (mm) {
      const iso = toIso(m[3], mm, m[2]);
      if (iso) found.add(iso);
    }
  }

  return Array.from(found);
}

function classifyIsoDate(iso, holidayMap) {
  if (!iso) return null;
  const holiday = holidayMap.get(iso) || null;
  const isSun = isSundayDate(iso);
  if (!holiday && !isSun) return null;
  if (holiday && isSun) return `Sunday · ${holiday.name}`;
  if (holiday) return `Holiday · ${holiday.name}`;
  return "Sunday";
}

function getTextDateReason(text, holidayMap) {
  const dates = extractIsoDatesFromText(text);
  for (const iso of dates) {
    const reason = classifyIsoDate(iso, holidayMap);
    if (reason) return reason;
  }
  return null;
}

function setAutoTitle(el, reason) {
  if (reason) {
    if (!el.hasAttribute("title") || el.dataset.holidayTitle === "1") {
      el.setAttribute("title", reason);
      el.dataset.holidayTitle = "1";
    }
  } else if (el.dataset.holidayTitle === "1") {
    el.removeAttribute("title");
    delete el.dataset.holidayTitle;
  }
}

const EXCLUDED_HOLIDAY_HIGHLIGHT_PATHS = new Set([
  "/stock-out-variance",
  "/diet-chart-excel",
  "/recipe-cost",
  "/recipe-cost/daily",
  "/recipe-cost/weekly",
  "/recipe-cost/monthly",
  "/recipe-cost/yearly",
  "/recipe-cost/drilldown",
  "/weekly-recipe-cost",
  "/weekly-recipe-cost/drilldown",
]);

export function useHolidayHighlights(mainRef, path) {
  const holidays = useHolidaysList();

  useEffect(() => {
    const root = mainRef?.current;
    if (!root) return undefined;

    if (EXCLUDED_HOLIDAY_HIGHLIGHT_PATHS.has(path)) {
      root
        .querySelectorAll(
          ".holiday-date-input, .holiday-section, .holiday-table-col, .holiday-table-row",
        )
        .forEach((el) => {
          el.classList.remove(
            "holiday-date-input",
            "holiday-section",
            "holiday-table-col",
            "holiday-table-row",
          );
          setAutoTitle(el, null);
        });
      return undefined;
    }

    const holidayMap = new Map();
    for (const h of holidays || []) {
      const iso = String(h?.holidayDate || "").slice(0, 10);
      if (iso) holidayMap.set(iso, h);
    }

    let rafId = null;

    const applyHighlights = () => {
      // 1. Date inputs & their containing sections / cards / forms / modals
      const highlightedSections = new Map();
      const dateInputs = root.querySelectorAll('input[type="date"]');
      dateInputs.forEach((input) => {
        const val = String(input.value || "").slice(0, 10);
        const reason = classifyIsoDate(val, holidayMap);
        input.classList.toggle("holiday-date-input", Boolean(reason));
        setAutoTitle(input, reason);

        const section = input.closest("form, .card, section.mvr-panel, .sors-card, .modal-card");
        if (section && root.contains(section)) {
          if (reason) {
            if (!highlightedSections.has(section)) {
              highlightedSections.set(section, reason);
            }
          } else if (!highlightedSections.has(section)) {
            highlightedSections.set(section, null);
          }
        }
      });

      // Clear previously highlighted sections that no longer contain any matching date input
      root.querySelectorAll(".holiday-section").forEach((el) => {
        if (!highlightedSections.get(el)) {
          el.classList.remove("holiday-section");
          setAutoTitle(el, null);
        }
      });
      highlightedSections.forEach((reason, section) => {
        if (reason) {
          section.classList.add("holiday-section");
          setAutoTitle(section, reason);
        }
      });

      // 2. Tables: highlight holiday/Sunday columns AND rows
      root.querySelectorAll("table").forEach((table) => {
        if (table.hasAttribute("data-holiday-managed")) {
          table.querySelectorAll(".holiday-table-col, .holiday-table-row").forEach((el) => {
            el.classList.remove("holiday-table-col", "holiday-table-row");
            setAutoTitle(el, null);
          });
          return;
        }
        // Clear old column highlights first
        table.querySelectorAll(".holiday-table-col").forEach((cell) => {
          cell.classList.remove("holiday-table-col");
          setAutoTitle(cell, null);
        });

        const headerRows = table.querySelectorAll("thead tr");
        const holidayCols = new Map();
        headerRows.forEach((tr) => {
          const cells = Array.from(tr.children);
          cells.forEach((cell, idx) => {
            const reason =
              classifyIsoDate(String(cell.dataset?.date || "").slice(0, 10), holidayMap) ||
              getTextDateReason(cell.textContent, holidayMap);
            if (reason) {
              holidayCols.set(idx, reason);
              cell.classList.add("holiday-table-col");
              setAutoTitle(cell, reason);
            }
          });
        });

        const bodyRows = table.querySelectorAll("tbody tr");
        bodyRows.forEach((tr) => {
          const cells = Array.from(tr.children);
          let rowReason = classifyIsoDate(String(tr.dataset?.date || "").slice(0, 10), holidayMap);

          cells.forEach((cell, idx) => {
            const colReason = holidayCols.get(idx);
            if (colReason) {
              cell.classList.add("holiday-table-col");
              setAutoTitle(cell, colReason);
            }
            if (!rowReason) {
              const cellReason =
                classifyIsoDate(String(cell.dataset?.date || "").slice(0, 10), holidayMap) ||
                getTextDateReason(cell.textContent, holidayMap);
              if (cellReason) {
                rowReason = cellReason;
              }
            }
          });

          tr.classList.toggle("holiday-table-row", Boolean(rowReason));
          setAutoTitle(tr, rowReason);
        });
      });
    };

    const scheduleApply = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        applyHighlights();
      });
    };

    applyHighlights();

    const observer = new MutationObserver(() => {
      scheduleApply();
    });
    observer.observe(root, { childList: true, subtree: true, characterData: true });

    root.addEventListener("input", scheduleApply, true);
    root.addEventListener("change", scheduleApply, true);
    window.addEventListener(HOLIDAY_THEME_CHANGED_EVENT, scheduleApply);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      observer.disconnect();
      root.removeEventListener("input", scheduleApply, true);
      root.removeEventListener("change", scheduleApply, true);
      window.removeEventListener(HOLIDAY_THEME_CHANGED_EVENT, scheduleApply);
    };
  }, [mainRef, path, holidays]);
}

export function useHolidaysList() {
  const { holidays } = useHolidayHighlights();
  return Array.isArray(holidays) ? holidays : [];
}
