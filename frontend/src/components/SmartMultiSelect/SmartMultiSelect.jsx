/**
 * @file frontend/src/components/SmartMultiSelect/SmartMultiSelect.jsx
 * @description Shared React UI component for Smart Multi Select.
 * @exports SmartMultiSelect
 */

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search, X } from "lucide-react";

export default function SmartMultiSelect({
  label,
  icon: Icon,
  placeholder,
  options,
  selectedIds,
  onChange,
  disabled = false,
  disabledHint = "",
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const containerRef = useRef(null);

  useEffect(() => {
    if (disabled && open) setOpen(false);
  }, [disabled, open]);

  useEffect(() => {
    if (!open) return undefined;
    const handlePointerDown = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("touchstart", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("touchstart", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const selectedSet = useMemo(() => new Set((selectedIds || []).map(String)), [selectedIds]);

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((opt) =>
      String(opt.label || "")
        .toLowerCase()
        .includes(q),
    );
  }, [options, query]);

  const selectedOptions = useMemo(
    () => options.filter((opt) => selectedSet.has(String(opt.id))),
    [options, selectedSet],
  );

  const toggleOption = (id) => {
    if (disabled) return;
    const key = String(id);
    if (selectedSet.has(key)) {
      onChange(selectedIds.filter((item) => String(item) !== key));
    } else {
      onChange([...selectedIds, key]);
    }
  };

  const selectAllMatching = () => {
    if (disabled) return;
    const next = new Set(selectedIds.map(String));
    filteredOptions.forEach((opt) => next.add(String(opt.id)));
    onChange(Array.from(next));
  };

  const clearSelection = (event) => {
    if (event) event.stopPropagation();
    if (disabled) return;
    onChange([]);
  };

  return (
    <div
      className={`smart-multiselect${open ? " is-open" : ""}${
        selectedIds.length ? " has-selection" : ""
      }${disabled ? " is-disabled" : ""}`}
      ref={containerRef}
    >
      <div className="smart-multiselect-header">
        <span className="smart-multiselect-label">
          {Icon ? <Icon size={14} /> : null}
          {label}
        </span>
        <span className="smart-multiselect-count-badge">
          {selectedIds.length === 0
            ? "All"
            : selectedIds.length === options.length && options.length > 0
              ? `All (${options.length})`
              : `${selectedIds.length} selected`}
        </span>
      </div>

      <button
        type="button"
        className="smart-multiselect-trigger"
        disabled={disabled}
        title={disabled && disabledHint ? disabledHint : undefined}
        onClick={() => {
          if (!disabled) setOpen((prev) => !prev);
        }}
        aria-haspopup="listbox"
        aria-expanded={!disabled && open}
      >
        <div className="smart-multiselect-trigger-content">
          {selectedOptions.length === 0 ? (
            <span className="smart-multiselect-placeholder">{placeholder}</span>
          ) : (
            <div className="smart-multiselect-chips">
              {selectedOptions.slice(0, 3).map((opt) => (
                <span
                  key={opt.id}
                  className="smart-multiselect-chip"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!disabled) toggleOption(opt.id);
                  }}
                >
                  <span>{opt.label}</span>
                  {!disabled ? <X size={12} /> : null}
                </span>
              ))}
              {selectedOptions.length > 3 ? (
                <span className="smart-multiselect-chip more">
                  +{selectedOptions.length - 3} more
                </span>
              ) : null}
            </div>
          )}
        </div>

        <div className="smart-multiselect-trigger-actions">
          {!disabled && selectedIds.length > 0 ? (
            <span
              role="button"
              tabIndex={0}
              title="Clear selection"
              className="smart-multiselect-inline-clear"
              onClick={clearSelection}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") clearSelection(e);
              }}
            >
              <X size={14} />
            </span>
          ) : null}
          <ChevronDown size={16} className={`smart-multiselect-chevron${open ? " rotated" : ""}`} />
        </div>
      </button>

      {disabled && disabledHint ? (
        <small className="smart-multiselect-disabled-hint">{disabledHint}</small>
      ) : null}

      {!disabled && open ? (
        <div className="smart-multiselect-popover">
          <div className="smart-multiselect-search">
            <Search size={14} />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={`Search ${label.toLowerCase()}…`}
            />
            {query ? (
              <button
                type="button"
                className="smart-multiselect-search-clear"
                onClick={() => setQuery("")}
                title="Clear search"
              >
                <X size={13} />
              </button>
            ) : null}
          </div>

          <div className="smart-multiselect-toolbar">
            <button
              type="button"
              className="smart-multiselect-action-btn"
              onClick={selectAllMatching}
              disabled={!filteredOptions.length}
            >
              {query ? "Select matching" : "Select all"}
            </button>
            <button
              type="button"
              className="smart-multiselect-action-btn"
              onClick={() => onChange([])}
              disabled={!selectedIds.length}
            >
              Clear all
            </button>
            <span className="smart-multiselect-toolbar-meta">
              {selectedIds.length}/{options.length}
            </span>
          </div>

          <div className="smart-multiselect-options">
            {filteredOptions.length ? (
              filteredOptions.map((opt) => {
                const isSelected = selectedSet.has(String(opt.id));
                return (
                  <button
                    type="button"
                    key={opt.id}
                    className={`smart-multiselect-option${isSelected ? " is-selected" : ""}`}
                    onClick={() => toggleOption(opt.id)}
                  >
                    <span className={`smart-multiselect-checkbox${isSelected ? " checked" : ""}`}>
                      {isSelected ? <Check size={12} strokeWidth={3} /> : null}
                    </span>
                    <span className="smart-multiselect-option-label">{opt.label}</span>
                  </button>
                );
              })
            ) : (
              <div className="smart-multiselect-empty">No matching {label.toLowerCase()}</div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
