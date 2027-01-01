/**
 * @file frontend/src/hooks/useCollapsiblePreference.js
 * @description Custom React hook for Use Collapsible Preference.
 * @exports useCollapsibleState, useCollapsibleMap, useGlobalCollapsibility, getCollapsiblePref, setCollapsiblePref
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import { getActiveAccountId } from "../lib/accountStore";

const STORAGE_PREFIX = "ui_collapse_prefs:";
const serverCacheByAccount = new Map();
const inFlightByAccount = new Map();
let saveTimer = null;
let pendingPatchByAccount = new Map();

function storageKey(accountId) {
  return `${STORAGE_PREFIX}${accountId || "anon"}`;
}

function readLocalPrefs(accountId) {
  try {
    const raw = localStorage.getItem(storageKey(accountId));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeLocalPrefs(accountId, prefs) {
  try {
    localStorage.setItem(storageKey(accountId), JSON.stringify(prefs || {}));
  } catch {
    // Ignore storage quota errors
  }
}

async function fetchServerPrefs(accountId) {
  if (!accountId) return {};
  if (serverCacheByAccount.has(accountId)) {
    return serverCacheByAccount.get(accountId);
  }
  if (inFlightByAccount.has(accountId)) {
    return inFlightByAccount.get(accountId);
  }
  const p = api("/me/ui-preferences", { silent: true })
    .then((res) => {
      const prefs = res?.preferences && typeof res.preferences === "object" ? res.preferences : {};
      const merged = { ...readLocalPrefs(accountId), ...prefs };
      serverCacheByAccount.set(accountId, merged);
      writeLocalPrefs(accountId, merged);
      return merged;
    })
    .catch(() => readLocalPrefs(accountId))
    .finally(() => {
      inFlightByAccount.delete(accountId);
    });
  inFlightByAccount.set(accountId, p);
  return p;
}

function persistPatch(accountId, patch) {
  const current = { ...readLocalPrefs(accountId), ...patch };
  writeLocalPrefs(accountId, current);
  if (!accountId) return;
  serverCacheByAccount.set(accountId, current);
  const prevPending = pendingPatchByAccount.get(accountId) || {};
  pendingPatchByAccount.set(accountId, { ...prevPending, ...patch });
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const toSend = pendingPatchByAccount.get(accountId);
    pendingPatchByAccount.delete(accountId);
    if (!toSend) return;
    api("/me/ui-preferences", {
      method: "PUT",
      body: JSON.stringify({ preferences: toSend }),
      silent: true,
      silentToast: true,
    }).catch(() => {});
  }, 350);
}

export function isCollapsibilityEnabled() {
  if (typeof document === "undefined") return true;
  return !document.documentElement.classList.contains("no-collapsible");
}

export function useGlobalCollapsibility() {
  const [enabled, setEnabled] = useState(isCollapsibilityEnabled);
  useEffect(() => {
    const sync = () => setEnabled(isCollapsibilityEnabled());
    window.addEventListener("ui:collapsible-changed", sync);
    return () => window.removeEventListener("ui:collapsible-changed", sync);
  }, []);
  return enabled;
}

export function useCollapsibleState(key, defaultValue = false) {
  const accountId = getActiveAccountId();
  const [value, setValue] = useState(() => {
    const local = readLocalPrefs(accountId);
    return typeof local[key] === "boolean" ? local[key] : defaultValue;
  });
  const touchedRef = useRef(false);

  useEffect(() => {
    let active = true;
    fetchServerPrefs(accountId).then((prefs) => {
      if (!active || touchedRef.current) return;
      if (typeof prefs[key] === "boolean") {
        setValue(prefs[key]);
      }
    });
    return () => {
      active = false;
    };
  }, [accountId, key]);

  const setPersisted = useCallback(
    (nextOrUpdater) => {
      touchedRef.current = true;
      setValue((prev) => {
        const next =
          typeof nextOrUpdater === "function"
            ? Boolean(nextOrUpdater(prev))
            : Boolean(nextOrUpdater);
        persistPatch(accountId, { [key]: next });
        return next;
      });
    },
    [accountId, key],
  );

  const globalEnabled = useGlobalCollapsibility();
  const safeSet = useCallback(
    (nextOrUpdater) => {
      if (!isCollapsibilityEnabled()) return;
      setPersisted(nextOrUpdater);
    },
    [setPersisted],
  );
  return [globalEnabled ? value : false, safeSet];
}

export function useCollapsibleMap(mapKey) {
  const accountId = getActiveAccountId();
  const [mapState, setMapState] = useState(() => {
    const local = readLocalPrefs(accountId);
    return local[mapKey] && typeof local[mapKey] === "object" ? local[mapKey] : {};
  });

  useEffect(() => {
    let active = true;
    fetchServerPrefs(accountId).then((prefs) => {
      if (!active) return;
      if (prefs[mapKey] && typeof prefs[mapKey] === "object") {
        setMapState(prefs[mapKey]);
      }
    });
    return () => {
      active = false;
    };
  }, [accountId, mapKey]);

  const toggleKey = useCallback(
    (itemKey) => {
      setMapState((prev) => {
        const next = { ...prev, [itemKey]: !prev[itemKey] };
        persistPatch(accountId, { [mapKey]: next });
        return next;
      });
    },
    [accountId, mapKey],
  );

  const globalEnabled = useGlobalCollapsibility();
  const safeSetMap = useCallback(
    (...args) => {
      if (!isCollapsibilityEnabled()) return;
      toggleKey(...args);
    },
    [toggleKey],
  );
  return [globalEnabled ? mapState : {}, safeSetMap];
}

export function getCollapsiblePref(key, defaultValue = false) {
  const accountId = getActiveAccountId();
  const local = readLocalPrefs(accountId);
  return typeof local[key] === "boolean" ? local[key] : defaultValue;
}

export function setCollapsiblePref(key, value) {
  const accountId = getActiveAccountId();
  persistPatch(accountId, { [key]: Boolean(value) });
}
