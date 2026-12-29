/**
 * @file frontend/src/components/ThemedDatePicker/ThemedDatePicker.jsx
 * @description Global theme-aware calendar & month popup replacing OS/Android native dialogs for all <input type="date"> and <input type="month"> fields.
 * @exports ThemedDatePicker
 */

import React, { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { todayKolkata } from "../../utils/dates";
import "./themedDatePicker.css";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_MONTH_RE = /^\d{4}-\d{2}$/;
const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const SHORT_MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];
const SHORT_DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WEEKDAY_LETTERS = ["S", "M", "T", "W", "T", "F", "S"];

function pad2(n) {
  return String(n).padStart(2, "0");
}

function toIsoDate(y, m, d) {
  return `${y}-${pad2(m + 1)}-${pad2(d)}`;
}

function toIsoMonth(y, m) {
  return `${y}-${pad2(m + 1)}`;
}

function parseIsoDate(iso) {
  const s = String(iso || "").trim();
  if (!ISO_DATE_RE.test(s)) return null;
  const [y, m, d] = s.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  return { y, m: m - 1, d, dow: dt.getDay() };
}

function parseIsoMonth(iso) {
  const s = String(iso || "").trim();
  if (!ISO_MONTH_RE.test(s)) return null;
  const [y, m] = s.split("-").map(Number);
  if (!y || m < 1 || m > 12) return null;
  return { y, m: m - 1 };
}

function formatHeaderDate(iso) {
  const p = parseIsoDate(iso);
  if (!p) return "Select date";
  return `${SHORT_DAYS[p.dow]}, ${p.d} ${SHORT_MONTHS[p.m]}`;
}

function formatHeaderMonth(iso) {
  const p = parseIsoMonth(iso);
  if (!p) return "Select month";
  return `${MONTH_NAMES[p.m]} ${p.y}`;
}

function setNativeInputValue(input, nextValue) {
  if (!input) return;
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
  if (setter) {
    setter.call(input, nextValue);
  } else {
    input.value = nextValue;
  }
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

function isDateOutOfRange(iso, minIso, maxIso) {
  if (minIso && ISO_DATE_RE.test(minIso) && iso < minIso) return true;
  if (maxIso && ISO_DATE_RE.test(maxIso) && iso > maxIso) return true;
  return false;
}

function isMonthOutOfRange(ym, minAttr, maxAttr) {
  const minYm = minAttr ? String(minAttr).slice(0, 7) : "";
  const maxYm = maxAttr ? String(maxAttr).slice(0, 7) : "";
  if (minYm && ISO_MONTH_RE.test(minYm) && ym < minYm) return true;
  if (maxYm && ISO_MONTH_RE.test(maxYm) && ym > maxYm) return true;
  return false;
}

export default function ThemedDatePicker() {
  const targetInputRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState("date"); // "date" | "month"
  const [selectedValue, setSelectedValue] = useState("");
  const [viewYear, setViewYear] = useState(() => new Date().getFullYear());
  const [viewMonth, setViewMonth] = useState(() => new Date().getMonth());
  const [minAttr, setMinAttr] = useState("");
  const [maxAttr, setMaxAttr] = useState("");
  const [required, setRequired] = useState(false);
  const [showYears, setShowYears] = useState(false);

  const todayIso = useMemo(() => todayKolkata(), [open]);
  const currentYm = todayIso.slice(0, 7);

  const openForInput = (input) => {
    if (!input || input.disabled || input.readOnly) return;
    const inputType = input.type === "month" ? "month" : "date";
    targetInputRef.current = input;
    const fallbackDate = ISO_DATE_RE.test(todayKolkata())
      ? todayKolkata()
      : toIsoDate(new Date().getFullYear(), new Date().getMonth(), new Date().getDate());

    if (inputType === "month") {
      const current = ISO_MONTH_RE.test(input.value) ? input.value : "";
      const fallbackMonth = fallbackDate.slice(0, 7);
      const anchor = parseIsoMonth(current || fallbackMonth) || {
        y: new Date().getFullYear(),
        m: new Date().getMonth(),
      };
      setMode("month");
      setSelectedValue(current || fallbackMonth);
      setViewYear(anchor.y);
      setViewMonth(anchor.m);
    } else {
      const current = ISO_DATE_RE.test(input.value) ? input.value : "";
      const anchor = parseIsoDate(current || fallbackDate) || {
        y: new Date().getFullYear(),
        m: new Date().getMonth(),
        d: new Date().getDate(),
      };
      setMode("date");
      setSelectedValue(current || fallbackDate);
      setViewYear(anchor.y);
      setViewMonth(anchor.m);
    }

    setMinAttr(input.getAttribute("min") || "");
    setMaxAttr(input.getAttribute("max") || "");
    setRequired(Boolean(input.required));
    setShowYears(false);
    setOpen(true);
    try {
      input.blur();
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    const isTarget = (target) =>
      target instanceof HTMLInputElement &&
      (target.type === "date" || target.type === "month") &&
      target.dataset.nativeDate !== "true" &&
      !target.disabled &&
      !target.readOnly;

    const onCaptureClick = (e) => {
      if (!isTarget(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
      openForInput(e.target);
    };

    const onCaptureKeyDown = (e) => {
      if (!isTarget(e.target)) return;
      if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown") {
        e.preventDefault();
        e.stopPropagation();
        openForInput(e.target);
      }
    };

    document.addEventListener("click", onCaptureClick, true);
    document.addEventListener("keydown", onCaptureKeyDown, true);
    return () => {
      document.removeEventListener("click", onCaptureClick, true);
      document.removeEventListener("keydown", onCaptureKeyDown, true);
    };
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const onEsc = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [open]);

  const cells = useMemo(() => {
    const firstDow = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const list = [];
    for (let i = 0; i < firstDow; i++) list.push(null);
    for (let d = 1; d <= daysInMonth; d++) list.push(d);
    return list;
  }, [viewYear, viewMonth]);

  const yearChoices = useMemo(() => {
    const cur = new Date().getFullYear();
    const start = Math.min(cur - 15, viewYear - 5);
    const end = Math.max(cur + 10, viewYear + 5);
    const arr = [];
    for (let y = start; y <= end; y++) arr.push(y);
    return arr;
  }, [viewYear]);

  if (!open) return null;

  const stepMonth = (delta) => {
    let m = viewMonth + delta;
    let y = viewYear;
    if (m < 0) {
      m = 11;
      y -= 1;
    } else if (m > 11) {
      m = 0;
      y += 1;
    }
    setViewYear(y);
    setViewMonth(m);
  };

  const minYm =
    minAttr && (ISO_DATE_RE.test(minAttr) || ISO_MONTH_RE.test(minAttr))
      ? String(minAttr).slice(0, 7)
      : "";
  const minYear = minYm ? Number(minYm.slice(0, 4)) : null;
  const isPrevMonthDisabled = Boolean(minYm && toIsoMonth(viewYear, viewMonth) <= minYm);
  const isPrevYearDisabled = Boolean(minYear !== null && viewYear <= minYear);

  const isSelectedInvalid =
    mode === "month"
      ? !ISO_MONTH_RE.test(selectedValue) || isMonthOutOfRange(selectedValue, minAttr, maxAttr)
      : !ISO_DATE_RE.test(selectedValue) || isDateOutOfRange(selectedValue, minAttr, maxAttr);

  const handleSet = () => {
    const input = targetInputRef.current;
    if (input && !isSelectedInvalid) {
      setNativeInputValue(input, selectedValue);
    }
    setOpen(false);
  };

  const handleClear = () => {
    const input = targetInputRef.current;
    if (input && !required) {
      setNativeInputValue(input, "");
    }
    setOpen(false);
  };

  const headerYear =
    mode === "month"
      ? parseIsoMonth(selectedValue)?.y ?? viewYear
      : parseIsoDate(selectedValue)?.y ?? viewYear;
  const headerPrimary =
    mode === "month" ? formatHeaderMonth(selectedValue) : formatHeaderDate(selectedValue);

  return (
    <div
      className="tdp-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={mode === "month" ? "Choose month" : "Choose date"}
      onClick={(e) => {
        if (e.target === e.currentTarget) setOpen(false);
      }}
    >
      <div className="tdp-dialog">
        <div className="tdp-header">
          <button
            type="button"
            className={`tdp-year-btn${showYears ? " is-active" : ""}`}
            onClick={() => setShowYears((v) => !v)}
          >
            {headerYear}
          </button>
          <div className="tdp-header-date">{headerPrimary}</div>
        </div>

        {showYears ? (
          <div className="tdp-year-grid" role="listbox" aria-label="Select year">
            {yearChoices.map((yr) => {
              const active = yr === viewYear;
              const yearDisabled = minYear !== null && yr < minYear;
              return (
                <button
                  key={yr}
                  type="button"
                  role="option"
                  disabled={yearDisabled}
                  aria-selected={active}
                  className={`tdp-year-item${active ? " is-selected" : ""}`}
                  onClick={() => {
                    setViewYear(yr);
                    setShowYears(false);
                  }}
                >
                  {yr}
                </button>
              );
            })}
          </div>
        ) : mode === "month" ? (
          <div className="tdp-body">
            <div className="tdp-nav">
              <button
                type="button"
                className="tdp-nav-btn"
                aria-label="Previous year"
                disabled={isPrevYearDisabled}
                onClick={() => setViewYear((y) => y - 1)}
              >
                <ChevronLeft size={20} />
              </button>
              <button
                type="button"
                className="tdp-month-label"
                onClick={() => setShowYears(true)}
                title="Click to choose year"
              >
                {viewYear}
              </button>
              <button
                type="button"
                className="tdp-nav-btn"
                aria-label="Next year"
                onClick={() => setViewYear((y) => y + 1)}
              >
                <ChevronRight size={20} />
              </button>
            </div>

            <div className="tdp-month-grid" role="listbox" aria-label="Select month">
              {SHORT_MONTHS.map((label, idx) => {
                const ym = toIsoMonth(viewYear, idx);
                const disabled = isMonthOutOfRange(ym, minAttr, maxAttr);
                const isSelected = ym === selectedValue;
                const isCurrent = ym === currentYm;
                return (
                  <button
                    key={ym}
                    type="button"
                    disabled={disabled}
                    aria-label={`${MONTH_NAMES[idx]} ${viewYear}`}
                    aria-pressed={isSelected}
                    className={[
                      "tdp-month-item",
                      isSelected ? "is-selected" : "",
                      isCurrent ? "is-today" : "",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    onClick={() => setSelectedValue(ym)}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="tdp-body">
            <div className="tdp-nav">
              <button
                type="button"
                className="tdp-nav-btn"
                aria-label="Previous month"
                disabled={isPrevMonthDisabled}
                onClick={() => stepMonth(-1)}
              >
                <ChevronLeft size={20} />
              </button>
              <button
                type="button"
                className="tdp-month-label"
                onClick={() => setShowYears(true)}
                title="Click to choose year"
              >
                {MONTH_NAMES[viewMonth]} {viewYear}
              </button>
              <button
                type="button"
                className="tdp-nav-btn"
                aria-label="Next month"
                onClick={() => stepMonth(1)}
              >
                <ChevronRight size={20} />
              </button>
            </div>

            <div className="tdp-weekdays" aria-hidden="true">
              {WEEKDAY_LETTERS.map((ch, idx) => (
                <span key={idx} className={idx === 0 ? "is-sunday" : ""}>
                  {ch}
                </span>
              ))}
            </div>

            <div className="tdp-grid">
              {cells.map((day, idx) => {
                if (day === null) return <span key={`e-${idx}`} className="tdp-cell-empty" />;
                const iso = toIsoDate(viewYear, viewMonth, day);
                const disabled = isDateOutOfRange(iso, minAttr, maxAttr);
                const isSelected = iso === selectedValue;
                const isToday = iso === todayIso;
                const isSunday = idx % 7 === 0;
                return (
                  <button
                    key={iso}
                    type="button"
                    disabled={disabled}
                    aria-label={formatHeaderDate(iso)}
                    aria-pressed={isSelected}
                    className={[
                      "tdp-day",
                      isSelected ? "is-selected" : "",
                      isToday ? "is-today" : "",
                      isSunday ? "is-sunday" : "",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    onClick={() => setSelectedValue(iso)}
                  >
                    {day}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="tdp-footer">
          {!required ? (
            <button type="button" className="tdp-action-btn tdp-clear-btn" onClick={handleClear}>
              CLEAR
            </button>
          ) : (
            <span />
          )}
          <div className="tdp-footer-right">
            <button type="button" className="tdp-action-btn" onClick={() => setOpen(false)}>
              CANCEL
            </button>
            <button
              type="button"
              className="tdp-action-btn tdp-set-btn"
              disabled={isSelectedInvalid}
              onClick={handleSet}
            >
              SET
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
