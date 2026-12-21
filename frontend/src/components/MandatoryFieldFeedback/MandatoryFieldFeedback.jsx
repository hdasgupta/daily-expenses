/**
 * @file frontend/src/components/MandatoryFieldFeedback/MandatoryFieldFeedback.jsx
 * @description Shared React UI component for Mandatory Field Feedback.
 * @exports MandatoryFieldFeedback
 */

import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertCircle } from "lucide-react";

const TOOLTIP_DURATION_MS = 3600;
const TOOLTIP_EXIT_MS = 160;
const SCROLL_TRACK_MS = 600;

function getValidationMessage(el) {
  if (!el) return "This field is required.";
  if (el.validity?.valueMissing) {
    if (el.tagName === "SELECT") {
      return "Please select an option.";
    }
    if (el.type === "file") {
      return "Please choose a file.";
    }
    return "Please fill out this field.";
  }
  return el.validationMessage || "Please check this field.";
}

function findScrollableAncestor(el) {
  let curr = el?.parentElement;
  while (curr && curr !== document.body && curr !== document.documentElement) {
    const style = window.getComputedStyle(curr);
    const overflowY = style.overflowY;
    if (
      (overflowY === "auto" || overflowY === "scroll") &&
      curr.scrollHeight > curr.clientHeight + 4
    ) {
      return curr;
    }
    curr = curr.parentElement;
  }
  return null;
}

function getTopObstructionHeight() {
  const header = document.querySelector(".site-header");
  const headerH = header ? header.getBoundingClientRect().height : 0;
  return headerH + 64;
}

function smoothScrollToField(el) {
  if (!el) return;
  const scrollParent = findScrollableAncestor(el);
  if (scrollParent) {
    const parentRect = scrollParent.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();
    const relativeTop = elRect.top - parentRect.top + scrollParent.scrollTop;
    const targetScrollTop = Math.max(
      0,
      relativeTop - Math.max(72, scrollParent.clientHeight * 0.35),
    );
    scrollParent.scrollTo({ top: targetScrollTop, behavior: "smooth" });
    return;
  }

  const rect = el.getBoundingClientRect();
  const topOffset = getTopObstructionHeight();
  const desiredViewportTop = Math.max(topOffset + 24, window.innerHeight * 0.32);
  const targetY = Math.max(0, window.scrollY + rect.top - desiredViewportTop);
  window.scrollTo({ top: targetY, behavior: "smooth" });
}

function computeTooltipPosition(el) {
  if (!el || !el.isConnected) return null;
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return null;

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const headerBottom = (() => {
    const header = document.querySelector(".site-header");
    return header ? header.getBoundingClientRect().bottom : 0;
  })();

  const maxWidth = Math.min(280, vw - 24);
  const centerX = rect.left + rect.width / 2;
  const clampedLeft = Math.min(
    Math.max(12, centerX - maxWidth / 2),
    Math.max(12, vw - maxWidth - 12),
  );
  const arrowLeft = Math.min(Math.max(16, centerX - clampedLeft), maxWidth - 16);

  const spaceAbove = rect.top - headerBottom;
  const placeBelow = spaceAbove < 64 && vh - rect.bottom > 64;

  return {
    left: clampedLeft,
    top: placeBelow ? rect.bottom + 10 : rect.top - 10,
    width: maxWidth,
    arrowLeft,
    placement: placeBelow ? "bottom" : "top",
  };
}

export default function MandatoryFieldFeedback() {
  const [tooltip, setTooltip] = useState(null);
  const [closing, setClosing] = useState(false);

  const activeElRef = useRef(null);
  const handledTickRef = useRef(false);
  const hideTimerRef = useRef(null);
  const exitTimerRef = useRef(null);
  const rafTrackRef = useRef(null);
  const ringTimerRef = useRef(null);

  const clearRing = useCallback(() => {
    if (ringTimerRef.current) {
      window.clearTimeout(ringTimerRef.current);
      ringTimerRef.current = null;
    }
    if (activeElRef.current) {
      activeElRef.current.classList.remove("mandatory-field-invalid-ring");
    }
  }, []);

  const clearTimers = useCallback(() => {
    if (hideTimerRef.current) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    if (exitTimerRef.current) {
      window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
    if (rafTrackRef.current) {
      window.cancelAnimationFrame(rafTrackRef.current);
      rafTrackRef.current = null;
    }
  }, []);

  const dismiss = useCallback(() => {
    clearTimers();
    clearRing();
    setClosing((prev) => {
      if (prev) return prev;
      return true;
    });
    exitTimerRef.current = window.setTimeout(() => {
      activeElRef.current = null;
      setTooltip(null);
      setClosing(false);
    }, TOOLTIP_EXIT_MS);
  }, [clearRing, clearTimers]);

  const syncPosition = useCallback(() => {
    const el = activeElRef.current;
    if (!el || !el.isConnected) {
      setTooltip(null);
      return;
    }
    const pos = computeTooltipPosition(el);
    if (!pos) return;
    setTooltip((prev) => (prev ? { ...prev, ...pos } : prev));
  }, []);

  useEffect(() => {
    const onInvalid = (e) => {
      const target = e.target;
      if (!(target instanceof HTMLElement)) return;
      e.preventDefault();

      if (handledTickRef.current) return;
      handledTickRef.current = true;
      window.setTimeout(() => {
        handledTickRef.current = false;
      }, 0);

      clearTimers();
      clearRing();
      setClosing(false);

      activeElRef.current = target;
      target.classList.add("mandatory-field-invalid-ring");
      ringTimerRef.current = window.setTimeout(() => {
        target.classList.remove("mandatory-field-invalid-ring");
      }, 2200);

      smoothScrollToField(target);

      try {
        target.focus({ preventScroll: true });
      } catch {
        // ignore focus errors on non-focusable elements
      }

      const pos = computeTooltipPosition(target) || {
        left: 16,
        top: 100,
        width: 260,
        arrowLeft: 28,
        placement: "bottom",
      };
      setTooltip({
        message: getValidationMessage(target),
        ...pos,
      });

      const trackUntil = performance.now() + SCROLL_TRACK_MS;
      const trackFrame = () => {
        if (!activeElRef.current || !activeElRef.current.isConnected) return;
        const nextPos = computeTooltipPosition(activeElRef.current);
        if (nextPos) {
          setTooltip((prev) => (prev ? { ...prev, ...nextPos } : prev));
        }
        if (performance.now() < trackUntil) {
          rafTrackRef.current = window.requestAnimationFrame(trackFrame);
        } else {
          rafTrackRef.current = null;
        }
      };
      rafTrackRef.current = window.requestAnimationFrame(trackFrame);

      hideTimerRef.current = window.setTimeout(() => {
        dismiss();
      }, TOOLTIP_DURATION_MS);
    };

    const onInputOrChange = (e) => {
      if (activeElRef.current && e.target === activeElRef.current) {
        dismiss();
      }
    };

    const onKeyDown = (e) => {
      if (e.key === "Escape" && activeElRef.current) {
        dismiss();
      }
    };

    const onPointerDown = (e) => {
      if (!activeElRef.current) return;
      const target = e.target;
      if (
        target instanceof HTMLElement &&
        (target === activeElRef.current || target.closest(".mandatory-field-tooltip"))
      ) {
        return;
      }
      dismiss();
    };

    document.addEventListener("invalid", onInvalid, true);
    document.addEventListener("input", onInputOrChange, true);
    document.addEventListener("change", onInputOrChange, true);
    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("pointerdown", onPointerDown, true);

    return () => {
      clearTimers();
      clearRing();
      document.removeEventListener("invalid", onInvalid, true);
      document.removeEventListener("input", onInputOrChange, true);
      document.removeEventListener("change", onInputOrChange, true);
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [clearRing, clearTimers, dismiss]);

  useEffect(() => {
    if (!tooltip) return undefined;
    window.addEventListener("scroll", syncPosition, true);
    window.addEventListener("resize", syncPosition);
    return () => {
      window.removeEventListener("scroll", syncPosition, true);
      window.removeEventListener("resize", syncPosition);
    };
  }, [tooltip, syncPosition]);

  if (!tooltip) return null;

  return createPortal(
    <div
      role="alert"
      aria-live="polite"
      className={`mandatory-field-tooltip is-${tooltip.placement}${closing ? " is-closing" : ""}`}
      style={{
        left: `${tooltip.left}px`,
        top: `${tooltip.top}px`,
        maxWidth: `${tooltip.width}px`,
        "--mandatory-arrow-left": `${tooltip.arrowLeft}px`,
      }}
      onClick={dismiss}
    >
      <AlertCircle size={15} className="mandatory-field-tooltip-icon" aria-hidden="true" />
      <span>{tooltip.message}</span>
    </div>,
    document.body,
  );
}
