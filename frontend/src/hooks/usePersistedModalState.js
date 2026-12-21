/**
 * @file frontend/src/hooks/usePersistedModalState.js
 * @description Custom React hook for Use Persisted Modal State.
 * @exports usePersistedModalState
 */

import { useEffect, useState } from "react";

function getStorageKey(key) {
  const path =
    typeof window !== "undefined" ? String(window.location.pathname || "/").split("?")[0] : "/";
  return `ui:modal:${path}:${key}`;
}

export function usePersistedModalState(key, initialValue) {
  const [state, setState] = useState(() => {
    try {
      const raw = window.localStorage.getItem(getStorageKey(key));
      if (raw !== null) {
        return JSON.parse(raw);
      }
    } catch {
      // ignore storage or JSON parse errors
    }
    return typeof initialValue === "function" ? initialValue() : initialValue;
  });

  useEffect(() => {
    try {
      const storageKey = getStorageKey(key);
      const isEmpty = state === false || state === null || state === undefined || state === "";
      if (isEmpty) {
        window.localStorage.removeItem(storageKey);
      } else {
        window.localStorage.setItem(storageKey, JSON.stringify(state));
      }
    } catch {
      // ignore storage errors
    }
  }, [key, state]);

  return [state, setState];
}
