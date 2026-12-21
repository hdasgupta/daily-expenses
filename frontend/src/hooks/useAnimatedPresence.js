/**
 * @file frontend/src/hooks/useAnimatedPresence.js
 * @description Custom React hook for Use Animated Presence.
 * @exports useAnimatedPresence
 */

import { useEffect, useState } from "react";

export function useAnimatedPresence(value, durationMs = 190) {
  const isOpen = Boolean(value);
  const [retainedValue, setRetainedValue] = useState(isOpen ? value : null);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setRetainedValue(value);
      setClosing(false);
      return undefined;
    }
    if (!retainedValue) return undefined;
    setClosing(true);
    const timer = window.setTimeout(() => {
      setRetainedValue(null);
      setClosing(false);
    }, durationMs);
    return () => window.clearTimeout(timer);
  }, [isOpen, value, durationMs, retainedValue]);

  return {
    mounted: isOpen || Boolean(retainedValue),
    closing,
    value: isOpen ? value : retainedValue,
  };
}
