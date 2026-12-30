/**
 * @file frontend/src/components/Layout/useLayoutPreferencesSync.js
 * @description Hook managing settings modal state, UI preferences (animations, Raja, auto-update, pagination, gestures, haptics, collapsibility, minimal pages), and global location options.
 */

import { useEffect, useState } from "react";
import { HOLIDAY_THEME_CHANGED_EVENT } from "../../hooks/useHolidayTheme";
import { isGesturesEnabled, setGesturesEnabled as applyGesturesEnabled } from "../../hooks/useGesturesPreference";
import { isHapticsEnabled, setHapticsEnabled as applyHapticsEnabled } from "../../hooks/useHapticsPreference";
import { setGlobalLocationFilter, useGlobalLocationFilter } from "../../hooks/useGlobalLocationFilter";
import { api } from "../../lib/api";
import { isPaginationEnabled, setPaginationEnabled as applyPaginationEnabled } from "../../hooks/usePaginationPreference";
import {
  MINIMAL_PAGES_CHANGED_EVENT,
  getCachedMinimalPagesRules,
  getCachedUserMinimalPagesRules,
} from "../../lib/minimalPages";
import { isAutoUpdateCheckEnabled, setAutoUpdateCheckEnabled } from "../AppUpdatePrompt/AppUpdatePrompt";
export function useLayoutPreferencesSync({
  user,
  activeBaseTheme,
  activeHolidayTheme,
  appliedTheme,
  compatibleHolidayThemes,
  holidayThemeId,
  setHolidayActive,
  setHolidayThemeId,
}) {
  useEffect(() => {
    if (!compatibleHolidayThemes.some((t) => t.id === holidayThemeId)) {
      const next = compatibleHolidayThemes[0];
      if (next) setHolidayThemeId(next.id);
    }
  }, [activeBaseTheme.dark, compatibleHolidayThemes, holidayThemeId]);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [animationsEnabled, setAnimationsEnabled] = useState(() => {
    try {
      return window.localStorage.getItem("ui:animations_enabled") !== "false";
    } catch {
      return true;
    }
  });
  const [rajaVisible, setRajaVisible] = useState(() => {
    try {
      return window.localStorage.getItem("ui:raja_visible") !== "false";
    } catch {
      return true;
    }
  });
  useEffect(() => {
    try {
      window.localStorage.setItem("ui:raja_visible", rajaVisible ? "true" : "false");
    } catch {
      // ignore storage errors
    }
  }, [rajaVisible]);

  const [autoUpdateEnabled, setAutoUpdateEnabled] = useState(() => isAutoUpdateCheckEnabled());
  useEffect(() => {
    try {
      window.localStorage.setItem(AUTO_UPDATE_STORAGE_KEY, autoUpdateEnabled ? "true" : "false");
    } catch {
      // ignore storage errors
    }
    try {
      window.dispatchEvent(
        new CustomEvent(AUTO_UPDATE_CHANGED_EVENT, {
          detail: { enabled: autoUpdateEnabled },
        }),
      );
    } catch {
      // ignore
    }
  }, [autoUpdateEnabled]);
  const [paginationEnabled, setPaginationEnabledState] = useState(() => isPaginationEnabled());
  useEffect(() => {
    applyPaginationEnabled(paginationEnabled);
  }, [paginationEnabled]);
  const [gesturesEnabled, setGesturesEnabledState] = useState(() => isGesturesEnabled());
  useEffect(() => {
    applyGesturesEnabled(gesturesEnabled);
  }, [gesturesEnabled]);
  const [hapticsEnabled, setHapticsEnabledState] = useState(() => isHapticsEnabled());
  useEffect(() => {
    applyHapticsEnabled(hapticsEnabled);
  }, [hapticsEnabled]);
  const globalLocation = useGlobalLocationFilter();
  const [settingsLocations, setSettingsLocations] = useState([]);

  useEffect(() => {
    if (!user) return undefined;
    let active = true;
    api("/marketing-locations", { silent: true })
      .then((res) => {
        if (!active) return;
        const list = Array.isArray(res) ? res : [];
        setSettingsLocations(list);
        if (globalLocation.isLocked) {
          const matched = list.find((loc) => String(loc.id) === String(globalLocation.id));
          if (matched && matched.name && matched.name !== globalLocation.name) {
            setGlobalLocationFilter({ id: String(matched.id), name: matched.name });
          }
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user?.id, settingsOpen]);
  const [collapsibleEnabled, setCollapsibleEnabled] = useState(() => {
    try {
      return window.localStorage.getItem("ui:collapsible_enabled") !== "false";
    } catch {
      return true;
    }
  });
  const roleLower = String(user?.role || "").trim().toLowerCase();
  const isAdminOrManager = roleLower === "admin" || roleLower === "manager";
  const pageViewStorageKey = `ui:minimal_pages:${user?.id || "anon"}`;
  const [minimalPages, setMinimalPages] = useState(() => {
    try {
      return window.localStorage.getItem(pageViewStorageKey) === "true";
    } catch {
      return false;
    }
  });
  const isMinimalPagesActive = Boolean(user?.id) && minimalPages;
  const [minimalPagesRules, setMinimalPagesRules] = useState(() => getCachedMinimalPagesRules());
  const [userMinimalPagesRules, setUserMinimalPagesRules] = useState(() =>
    getCachedUserMinimalPagesRules(),
  );

  useEffect(() => {
    const onMinimalChanged = (e) => {
      if (e?.detail?.rules) setMinimalPagesRules(e.detail.rules);
      else setMinimalPagesRules(getCachedMinimalPagesRules());
      if (e?.detail?.userRules) setUserMinimalPagesRules(e.detail.userRules);
      else setUserMinimalPagesRules(getCachedUserMinimalPagesRules());
    };
    window.addEventListener(MINIMAL_PAGES_CHANGED_EVENT, onMinimalChanged);
    return () => window.removeEventListener(MINIMAL_PAGES_CHANGED_EVENT, onMinimalChanged);
  }, []);

  useEffect(() => {
    try {
      setMinimalPages(window.localStorage.getItem(pageViewStorageKey) === "true");
    } catch {
      setMinimalPages(false);
    }
  }, [pageViewStorageKey]);

  useEffect(() => {
    document.documentElement.classList.toggle("minimal-pages", isMinimalPagesActive);
    try {
      if (user?.id) {
        window.localStorage.setItem(pageViewStorageKey, minimalPages ? "true" : "false");
      }
    } catch {
      // ignore storage errors
    }
    try {
      window.dispatchEvent(
        new CustomEvent("ui:page-view-changed", { detail: { minimal: isMinimalPagesActive } }),
      );
    } catch {
      // ignore
    }
  }, [isMinimalPagesActive, user?.id, minimalPages, pageViewStorageKey]);

  useEffect(() => {
    const onHolidayThemeChanged = (e) => {
      const next =
        typeof e?.detail?.active === "boolean"
          ? e.detail.active
          : document.documentElement.classList.contains("holiday-theme");
      setHolidayActive(next);
    };
    window.addEventListener(HOLIDAY_THEME_CHANGED_EVENT, onHolidayThemeChanged);
    return () => {
      window.removeEventListener(HOLIDAY_THEME_CHANGED_EVENT, onHolidayThemeChanged);
    };
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = appliedTheme.id;
    document.documentElement.classList.toggle("dark", appliedTheme.dark);
    try {
      window.localStorage.setItem("ui:theme_preset", activeBaseTheme.id);
      window.localStorage.setItem("ui:holiday_theme_preset", activeHolidayTheme.id);
      window.localStorage.setItem("theme", activeBaseTheme.dark ? "dark" : "light");
    } catch {
      // ignore storage errors
    }
  }, [appliedTheme, activeBaseTheme, activeHolidayTheme]);


  return {
    settingsOpen,
    setSettingsOpen,
    animationsEnabled,
    setAnimationsEnabled,
    rajaVisible,
    setRajaVisible,
    autoUpdateEnabled,
    setAutoUpdateEnabled,
    paginationEnabled,
    setPaginationEnabledState,
    gesturesEnabled,
    setGesturesEnabledState,
    hapticsEnabled,
    setHapticsEnabledState,
    globalLocation,
    settingsLocations,
    collapsibleEnabled,
    setCollapsibleEnabled,
    minimalPages,
    setMinimalPages,
    isMinimalPagesActive,
    minimalPagesRules,
    userMinimalPagesRules,
  };
}
