/**
 * @file frontend/src/components/ThemedDatePicker/ThemedDatePicker.jsx
 * @description Global theme-aware calendar popup replacing OS/Android native date picker dialogs for all <input type="date"> fields.
 * @exports ThemedDatePicker
 */

import React, { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { todayKolkata } from "../../utils/dates";
import "./themedDatePicker.css";

const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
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

function toIso(y, m, d) {
  return `${y}-${pad2(m + 1)}-${pad2(d)}`;
}

function parseIso(iso) {
  const s = String(iso || "").trim();
  if (!ISO_RE.test(s)) return null;
  const [y, m, d] = s.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  return { y, m: m - 1, d, dow: dt.getDay() };
}

function formatHeaderDate(iso) {
  const p = parseIso(iso);
  if (!p) return "Select date";
  return `${SHORT_DAYS[p.dow]}, ${p.d} ${SHORT_MONTHS[p.m]}`;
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

function isOutOfRange(iso, minIso, maxIso) {
  if (minIso && ISO_RE.test(minIso) && iso < minIso) return true;
  if (maxIso && ISO_RE.test(maxIso) && iso > maxIso) return true;
  return false;
}

export default function ThemedDatePicker() {
  const targetInputRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [selectedIso, setSelectedIso] = useState("");
  const [viewYear, setViewYear] = useState(() => new Date().getFullYear());
  const [viewMonth, setViewMonth] = useState(() => new Date().getMonth());
  const [minIso, setMinIso] = useState("");
  const [maxIso, setMaxIso] = useState("");
  const [required, setRequired] = useState(false);
  const [showYears, setShowYears] = useState(false);

  const todayIso = useMemo(() => todayKolkata(), [open]);

  const openForInput = (input) => {
    if (!input || input.disabled || input.readOnly) return;
    targetInputRef.current = input;
    const current = ISO_RE.test(input.value) ? input.value : "";
    const fallback = ISO_RE.test(todayKolkata()) ? todayKolkata() : toIso(new Date().getFullYear(), new Date().getMonth(), new Date().getDate());
    const anchor = parseIso(current || fallback) || { y: new Date().getFullYear(), m: new Date().getMonth(), d: new Date().getDate() };
    setSelectedIso(current || fallback);
    setViewYear(anchor.y);
    setViewMonth(anchor.m);
    setMinIso(input.getAttribute("min") || "");
    setMaxIso(input.getAttribute("max") || "");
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
    const onCaptureClick = (e) => {
      const target = e.target;
      if (!(target instanceof HTMLInputElement)) return;
      if (target.type !== "date") return;
      if (target.dataset.nativeDate === "true") return;
      if (target.disabled || target.readOnly) return;
      e.preventDefault();
      e.stopPropagation();
      openForInput(target);
    };

    const onCaptureKeyDown = (e) => {
      const target = e.target;
      if (!(target instanceof HTMLInputElement)) return;
      if (target.type !== "date") return;
      if (target.dataset.nativeDate === "true") return;
      if (target.disabled || target.readOnly) return;
      if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown") {
        e.preventDefault();
        e.stopPropagation();
        openForInput(target);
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
      if (e.key === "Escape") {
        setOpen(false);
      }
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

  const handleSet = () => {
    const input = targetInputRef.current;
    if (input && ISO_RE.test(selectedIso) && !isOutOfRange(selectedIso, minIso, maxIso)) {
      setNativeInputValue(input, selectedIso);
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

  const selectedParsed = parseIso(selectedIso);
  const headerYear = selectedParsed ? selectedParsed.y : viewYear;

  return (
    <div
      className="tdp-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Choose date"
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
          <div className="tdp-header-date">{formatHeaderDate(selectedIso)}</div>
        </div>

        {showYears ? (
          <div className="tdp-year-grid" role="listbox" aria-label="Select year">
            {yearChoices.map((yr) => {
              const active = yr === viewYear;
              return (
                <button
                  key={yr}
                  type="button"
                  role="option"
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
        ) : (
          <div className="tdp-body">
            <div className="tdp-nav">
              <button
                type="button"
                className="tdp-nav-btn"
                aria-label="Previous month"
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
                const iso = toIso(viewYear, viewMonth, day);
                const disabled = isOutOfRange(iso, minIso, maxIso);
                const isSelected = iso === selectedIso;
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
                    onClick={() => setSelectedIso(iso)}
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
              disabled={!selectedIso || isOutOfRange(selectedIso, minIso, maxIso)}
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
